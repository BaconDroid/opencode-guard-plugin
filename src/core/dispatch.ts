// Test-guard orchestration: config-driven rule dispatch shared by the
// `tool.execute.before` (block) and `tool.execute.after` (warn) hooks.

import { APPLY_PATCH_TOOL_NAME, DEFAULT_DEDUP_WINDOW_MS } from "../constants"
import { runAnalyzer, type TestCheckerRunner } from "./analyzer"
import { GuardBudget } from "./budget"
import { applyBypassLines, bypassMatchers, scanBypassLines, type Bypass } from "./bypass"
import { callMemoKey, type CallMemo } from "./call-memo"
import type { GuardBaseConfig, Severity } from "./config"
import { createDebugLog, testDebugEnabled } from "./debug"
import { firstString, readFileIfExists } from "./diff"
import { appendFeedback, didNotRunMessage, type Finding } from "./feedback"
import { allowFailureNotice, extractAfterChanges, outputFailed, REMOVAL_BLOCKING_MARKERS, resolveGuardConfig, SessionOnce } from "./guard-lifecycle"
import { PendingCallStore, type PendingToolCall } from "./pending"
import { formatBypassNote, renderAnalyzerResults, renderBypassFooter } from "./result-pipeline"
import { isTriggeredTool } from "./triggers"
import { isHarnessPath, isTestConfigPath, isTestFileForAnalysis } from "../rules/tests/patterns"
import { createTestEngineAnalyzer } from "../rules/tests/analyzer"
import { resolveRuleSeverity } from "../rules/tests/rule-ids"
import type { ToolExecuteInput, ToolExecuteOutput, ToolGuard } from "../types"

const debugLog = createDebugLog("test-guard", testDebugEnabled())

const PLUGIN_MARKERS = bypassMatchers("test-guard")

export interface ResolvedTestGuard extends GuardBaseConfig {
  testPatterns: string[]
  testCommand?: string | null
  checks: Record<string, Severity>
  directory?: string
}

export const DEFAULT_TEST_GUARD: ResolvedTestGuard = {
  enabled: false,
  testPatterns: [],
  checks: {},
  maxWarningsPerFile: 0,
  stripPolicy: "balanced",
  autoFix: "off",
  minConfidence: "medium",
  failureNotice: "once",
}

export type TestGuard = ToolGuard

export interface TestGuardDeps {
  runTestChecker?: TestCheckerRunner
  memo?: CallMemo
}

export function createTestGuard(
  getResolved: () => ResolvedTestGuard,
  deps: TestGuardDeps = {},
): TestGuard {
  const budget = new GuardBudget()
  const pending = new PendingCallStore<PendingToolCall>()
  const analyzer = createTestEngineAnalyzer(getResolved, deps.runTestChecker)
  // One "did not run" warning per session, independent of the finding budget.
  const didNotRunWarned = new SessionOnce()
  const noticeWarned = new SessionOnce()
  // Unknown ids are logged once per session per id, never once per finding.
  const unknownRuleWarned = new SessionOnce()
  const memo = deps.memo

  function resolve(): ResolvedTestGuard {
    return resolveGuardConfig(getResolved, DEFAULT_TEST_GUARD)
  }

  function before(input: ToolExecuteInput, output: { args: Record<string, unknown> }): void {
    try {
      const resolved = resolve()
      if (!resolved.enabled) return

      const toolLower = input.tool.toLowerCase()
      const args = output.args ?? {}

      if (!isTriggeredTool(resolved.triggerTools, toolLower)) return

      pending.prune()

      let preimage: string | undefined
      const filePath = firstString(args, "filePath", "file_path", "path")
      const relevantPath =
        filePath !== undefined &&
        (isTestFileForAnalysis(filePath, resolved.testPatterns) || isHarnessPath(filePath) || isTestConfigPath(filePath))
      if (toolLower !== APPLY_PATCH_TOOL_NAME && filePath && relevantPath && typeof args.content === "string") {
        preimage = memo ? memo.preimage(callMemoKey(input.sessionID, input.callID, toolLower), filePath) : readFileIfExists(filePath)
      }
      pending.set(input.callID, { args, preimage })
    } catch (err) {
      debugLog("before failed (fail-open):", err)
    }
  }

  async function after(input: ToolExecuteInput, output: ToolExecuteOutput): Promise<void> {
    try {
      const resolved = resolve()
      if (!resolved.enabled) return

      const toolLower = input.tool.toLowerCase()
      let changes: ReturnType<typeof extractAfterChanges> = []
      const failed = outputFailed(output.output)

      if (toolLower === APPLY_PATCH_TOOL_NAME) {
        if (isTriggeredTool(resolved.triggerTools, APPLY_PATCH_TOOL_NAME) && !failed) {
          const derive = () => extractAfterChanges(toolLower, output.metadata, undefined)
          const key = callMemoKey(input.sessionID, input.callID, toolLower)
          changes = memo ? memo.changes(key, derive) : derive()
        }
      } else if (isTriggeredTool(resolved.triggerTools, toolLower)) {
        const call = pending.take(input.callID)
        if (call && !failed) {
          const derive = () => extractAfterChanges(toolLower, output.metadata, call)
          const key = callMemoKey(input.sessionID, input.callID, toolLower)
          changes = memo ? memo.changes(key, derive) : derive()
        }
      } else {
        pending.delete(input.callID)
      }

      const parts: string[] = []
      if (changes.length > 0) {
        budget.touch(input.sessionID)
        budget.setMaxWarningsPerFile(resolved.maxWarningsPerFile)
        budget.setDedupWindowMs(resolved.dedupWindowMs ?? DEFAULT_DEDUP_WINDOW_MS)

        const findings: Finding[] = []
        const bypassNotes: string[] = []
        const summaries: string[] = []
        let didNotRun: string | undefined
        let notice: string | undefined
        const memoKey = callMemoKey(input.sessionID, input.callID, toolLower)
        for (const change of changes) {
          const newLines = change.newText.split("\n")
          const newRemovalBlocked = scanBypassLines(newLines, REMOVAL_BLOCKING_MARKERS).hasMarker
          const diskText =
            toolLower === "write"
              ? change.newText
              : memo
                ? memo.read(memoKey, change.filePath)
                : readFileIfExists(change.filePath)
          const diskLines = diskText === undefined ? undefined : diskText === change.newText ? newLines : diskText.split("\n")
          const diskRemovalBlocked =
            diskText === change.newText
              ? newRemovalBlocked
              : diskLines !== undefined && scanBypassLines(diskLines, REMOVAL_BLOCKING_MARKERS).hasMarker
          const diskDisabled =
            toolLower !== "write" && diskLines !== undefined && scanBypassLines(diskLines, PLUGIN_MARKERS).fileDisabled
          const result = await runAnalyzer(analyzer, {
            tool: input.tool,
            sessionID: input.sessionID,
            change,
            strip: !newRemovalBlocked && !diskRemovalBlocked,
            bypass: applyBypassLines(newLines, PLUGIN_MARKERS),
          })

          const changeFindings: Finding[] = []
          const changeBypasses: Bypass[] = []
          if (result) {
            if (result.findings && !diskDisabled) changeFindings.push(...result.findings)
            if (result.bypasses) changeBypasses.push(...result.bypasses)
            if (result.didNotRun !== undefined) didNotRun ??= result.didNotRun
            if (result.summary) summaries.push(result.summary)
            if (result.notice) notice ??= result.notice
          }

          for (const bypass of changeBypasses) {
            debugLog("bypass", change.filePath, bypass)
            bypassNotes.push(formatBypassNote(change.filePath, bypass))
          }

          const grouped = new Map<string, Finding[]>()
          for (const finding of changeFindings) {
            const list = grouped.get(finding.rule) ?? []
            list.push(finding)
            grouped.set(finding.rule, list)
          }

          for (const [rule, ruleFindings] of grouped) {
            // Exact config key, then a legacy alias, then warn. A binary id the
            // plugin does not know must never be silently disabled.
            const resolution = resolveRuleSeverity(resolved.checks, rule)
            if (!resolution.known && unknownRuleWarned.claim(`${input.sessionID}\u0000${rule}`)) {
              debugLog(`unknown test-checker rule id "${rule}" - enabled at warn`)
            }
            if (resolution.severity === "off") continue
            if (!budget.shouldEmit(input.sessionID, rule, change.filePath)) continue
            budget.record(input.sessionID, rule, change.filePath)
            for (const finding of ruleFindings) findings.push({ ...finding, severity: resolution.severity })
          }
        }

        if (didNotRun !== undefined && allowFailureNotice(resolved.failureNotice, didNotRunWarned, input.sessionID)) {
          parts.push(didNotRunMessage("test-checker", didNotRun))
        }

        let message = renderAnalyzerResults([{ findings }], {
          customPrompt: resolved.customPrompt,
          appendPrompt: resolved.appendPrompt,
        })
        if (bypassNotes.length > 0) {
          const footer = renderBypassFooter("Test guard bypass recorded", bypassNotes)
          message = message.length > 0 ? `${message}\n\n${footer}` : footer
        }
        if (message.length > 0) parts.push(message)
        for (const summary of summaries) parts.push(summary)
        if (notice !== undefined && allowFailureNotice(resolved.failureNotice, noticeWarned, input.sessionID)) parts.push(notice)
      }

      if (parts.length === 0) return
      appendFeedback(output, parts.join("\n\n"))
    } catch (err) {
      debugLog("after failed (fail-open):", err)
    }
  }

  return { before, after }
}
