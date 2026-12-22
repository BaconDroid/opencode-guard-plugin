// Comment guard: runs the comment-checker binary on added lines and appends
// its warning to the tool output, with opt-in bypass markers. Extracted from
// `index.ts` so the test guard can reuse the shared modules.

import { APPLY_PATCH_TOOL_NAME, DEFAULT_CLI_TIMEOUT_MS, DEFAULT_DEDUP_WINDOW_MS } from "../../constants"
import { commentHookInput, getCommentCheckerPath, runCommentChecker, type RunOptions } from "../../cli"
import { runAnalyzer, type Analyzer } from "../../core/analyzer"
import { GuardBudget } from "../../core/budget"
import { applyBypass, bypassMatchers, type Bypass } from "../../core/bypass"
import { callMemoKey, type CallMemo } from "../../core/call-memo"
import type { GuardBaseConfig, MinConfidence } from "../../core/config"
import { createDebugLog, commentDebugEnabled } from "../../core/debug"
import { detectLanguage, diffLines, firstString, isCommentLine, readFileIfExists, readString, type ExtractedChange } from "../../core/diff"
import { appendGuardMessage, didNotRunMessage } from "../../core/feedback"
import { matchPathFilter } from "../../core/glob"
import { allowFailureNotice, contentHasBypass, contentHasDisableMarker, extractAfterChanges, outputFailed, REMOVAL_BLOCKING_MARKERS, resolveGuardConfig, SessionOnce } from "../../core/guard-lifecycle"
import { PendingCallStore, type PendingToolCall } from "../../core/pending"
import { formatBypassNote, renderAnalyzerResults, renderBypassFooter } from "../../core/result-pipeline"
import { isTriggeredTool } from "../../core/triggers"
import type { CheckResult, HookInput, ToolExecuteInput, ToolExecuteOutput, ToolGuard } from "../../types"

const debugLog = createDebugLog("comment-guard", commentDebugEnabled())

// Inline/file bypass, mirroring the test guard's `test-guard: allow` /
// `test-guard-disable-file`. A comment whose added lines are all within
// +/-2 lines of an allow marker suppresses the file's warning; a file-level
// disable marker suppresses it outright.
const MATCHERS = bypassMatchers("comment-guard")

function bypassState(
  newText: string,
  oldText: string,
  language: ReturnType<typeof detectLanguage>,
  diskDisabled = false,
): { suppress: boolean; notes: Bypass[] } {
  const bypass = applyBypass(newText, MATCHERS)

  const { added } = diffLines(oldText, newText)
  const addedComments = added.filter(line => isCommentLine(line, language))
  const lines = newText.split("\n")
  const used = new Set<number>()
  const lineNumbers: number[] = []
  for (const comment of addedComments) {
    const index = lines.findIndex((line, i) => !used.has(i) && line === comment)
    if (index >= 0) used.add(index)
    lineNumbers.push(index >= 0 ? index + 1 : 0)
  }

  // Comment policy: a disable-file marker, or every added comment covered.
  const suppress =
    diskDisabled || bypass.fileDisabled || (lineNumbers.length > 0 && lineNumbers.every(line => bypass.covers(line)))
  return { suppress, notes: bypass.notes }
}

function commentBypassFooter(filePath: string, notes: Bypass[]): string {
  return renderBypassFooter("Comment guard bypass recorded", notes.map(note => formatBypassNote(filePath, note)))
}

export interface ResolvedCommentConfig extends GuardBaseConfig {
  dedupWindowMs: number
  triggerTools: Set<string>
  paths: string[]
  timeoutMs: number
  minConfidence?: MinConfidence
  directory?: string
}

const COMMENT_RULE = "comment"

// Every comment opener any shipped grammar (including injected script/style
// regions) recognizes. A file whose whole text contains none of these cannot
// yield a comment node, so the spawn is skipped; anything else spawns.
const COMMENT_OPENERS = /\/\/|\/\*|#|--|<!--|\{-|\(\*|=begin|"""|'''/
const CHECKER_CONFIG_FILE = ".comment-checker.json"
const COMMENT_STRIP_MARKER = "[comment-checker] strip:"

function basename(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"))
  return index >= 0 ? filePath.slice(index + 1) : filePath
}

// `fullText` is the whole post-change file when known. `undefined` fails open
// (spawn) so an unread file is never skipped.
function mayContainComment(change: ExtractedChange, fullText: string | undefined): boolean {
  if (basename(change.filePath) === CHECKER_CONFIG_FILE) return true
  if (change.language === "unknown" || fullText === undefined) return true
  return COMMENT_OPENERS.test(fullText)
}

function commentStripSummary(message: string): string | undefined {
  const index = message.indexOf(COMMENT_STRIP_MARKER)
  if (index < 0) return undefined
  const summary = message.slice(index).trim()
  return summary.length > 0 ? summary : undefined
}

export const DEFAULT_COMMENT_CONFIG: ResolvedCommentConfig = {
  enabled: false,
  maxWarningsPerFile: 0,
  dedupWindowMs: DEFAULT_DEDUP_WINDOW_MS,
  triggerTools: new Set(),
  paths: [],
  timeoutMs: DEFAULT_CLI_TIMEOUT_MS,
  autoFix: "off",
  stripPolicy: "balanced",
  minConfidence: "low",
  failureNotice: "once",
}

// An empty list means every file; otherwise the file must match one glob.
function isCheckedPath(filePath: string, paths: string[]): boolean {
  return matchPathFilter(paths, filePath)
}

// Wraps the comment-checker binary as an analyzer. It only produces the raw CLI
// message (or the reason it could not run); the guard keeps its budget, bypass
// handling and raw append.
export type CommentCheckRunner = (input: HookInput, options?: RunOptions) => Promise<CheckResult>
export type CommentCheckerPathResolver = () => Promise<string | null>

export function createCommentBinaryAnalyzer(
  getConfig: () => ResolvedCommentConfig,
  run: CommentCheckRunner = runCommentChecker,
  resolvePath: CommentCheckerPathResolver = getCommentCheckerPath,
): Analyzer {
  return {
    isEnabled: () => getConfig().enabled,
    analyze: async ctx => {
      const config = getConfig()
      const cliPath = await resolvePath()
      if (!cliPath) debugLog("comment-checker path not resolved; the guard will report did-not-run")

      const hookInput = commentHookInput({
        sessionID: ctx.sessionID,
        toolName: ctx.tool,
        cwd: config.directory ?? process.cwd(),
        toolInput: (ctx.args ?? {}) as HookInput["tool_input"],
      })

      const autoFix = config.autoFix ?? "off"
      const strip = autoFix !== "off" && ctx.strip !== false
      const result = await run(hookInput, {
        cliPath: cliPath ?? undefined,
        prompt: config.customPrompt,
        timeoutMs: config.timeoutMs,
        minConfidence: config.minConfidence ?? "low",
        strip,
        propose: strip && autoFix === "propose",
        stripPolicy: strip ? config.stripPolicy : undefined,
      })
      if (result.didNotRun) return { didNotRun: result.didNotRun.reason }
      return {
        ...(result.hasComments && result.message ? { raw: result.message } : {}),
        ...(result.notice ? { notice: result.notice } : {}),
      }
    },
  }
}

export type CommentGuard = ToolGuard

export interface CommentGuardDeps {
  runCheck?: CommentCheckRunner
  resolvePath?: CommentCheckerPathResolver
  memo?: CallMemo
}

export function createCommentGuard(
  getConfig: () => ResolvedCommentConfig,
  deps: CommentGuardDeps = {},
): CommentGuard {
  const pendingCalls = new PendingCallStore<PendingToolCall>()
  const budget = new GuardBudget()
  const analyzer = createCommentBinaryAnalyzer(getConfig, deps.runCheck, deps.resolvePath)
  // One "did not run" warning per session, independent of the finding budget.
  const didNotRunWarned = new SessionOnce()
  const noticeWarned = new SessionOnce()
  const memo = deps.memo

  function warnDidNotRun(sessionID: string, output: { output: string }, reason: string): void {
    const mode = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG).failureNotice ?? "once"
    if (!allowFailureNotice(mode, didNotRunWarned, sessionID)) return
    appendGuardMessage(output, didNotRunMessage("comment-checker", reason))
  }

  function warnNotice(sessionID: string, output: { output: string }, notice: string): void {
    const mode = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG).failureNotice ?? "once"
    if (!allowFailureNotice(mode, noticeWarned, sessionID)) return
    appendGuardMessage(output, notice)
  }


  async function reportComments(
    sessionID: string,
    toolName: string,
    toolInput: HookInput["tool_input"],
    output: { output: string },
    change: { oldText: string; newText: string },
    diskText: string | undefined,
  ): Promise<void> {
    try {
      const { appendPrompt, maxWarningsPerFile, dedupWindowMs, autoFix } = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG)
      const filePath = toolInput.file_path ?? ""

      const diskDisabled = toolName.toLowerCase() !== "write" && contentHasDisableMarker(diskText, MATCHERS)
      const bypass = bypassState(change.newText, change.oldText, detectLanguage(filePath), diskDisabled)
      if (bypass.suppress) {
        debugLog("comment guard bypassed for", filePath)
        if (bypass.notes.length > 0) appendGuardMessage(output, commentBypassFooter(filePath, bypass.notes))
        return
      }

      budget.setMaxWarningsPerFile(maxWarningsPerFile)
      budget.setDedupWindowMs(dedupWindowMs)
      const withinBudget = budget.shouldEmit(sessionID, COMMENT_RULE, filePath)
      if (!withinBudget && autoFix === "off") {
        debugLog("warning budget spent for", filePath)
        return
      }

      const result = await runAnalyzer(analyzer, {
        tool: toolName,
        sessionID,
        args: toolInput as Record<string, unknown>,
        strip: bypass.notes.length === 0 && !contentHasBypass(diskText, REMOVAL_BLOCKING_MARKERS),
      })
      if (result?.didNotRun !== undefined) warnDidNotRun(sessionID, output, result.didNotRun)
      if (result?.notice !== undefined) warnNotice(sessionID, output, result.notice)

      const message = renderAnalyzerResults(result ? [result] : [], { appendPrompt })
      if (message.length > 0) {
        if (withinBudget) {
          budget.record(sessionID, COMMENT_RULE, filePath)
          appendGuardMessage(output, message)
          if (bypass.notes.length > 0) appendGuardMessage(output, commentBypassFooter(filePath, bypass.notes))
        } else {
          const summary = commentStripSummary(message)
          if (summary) appendGuardMessage(output, summary)
        }
      }
    } catch (err) {
      debugLog("comment check failed:", err)
    }
  }

  function extractChanges(input: ToolExecuteInput, toolLower: string, output: ToolExecuteOutput, pendingCall: PendingToolCall | undefined): ExtractedChange[] {
    const derive = () => extractAfterChanges(toolLower, output.metadata, pendingCall)
    return memo ? memo.changes(callMemoKey(input.sessionID, input.callID, toolLower), derive) : derive()
  }

  async function before(input: ToolExecuteInput, output: { args: Record<string, unknown> }): Promise<void> {
    try {
      const resolved = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG)
      const { triggerTools } = resolved
      if (!resolved.enabled) return
      const toolLower = input.tool.toLowerCase()
      if (toolLower === APPLY_PATCH_TOOL_NAME || !isTriggeredTool(triggerTools, toolLower)) {
        return
      }

      pendingCalls.prune()
      const filePath = firstString(output.args, "filePath", "file_path", "path")

      if (!filePath) {
        debugLog("no filePath found for tool:", toolLower)
        return
      }

      if (!isCheckedPath(filePath, resolved.paths)) {
        debugLog("path not in comment_checker.paths; skipping:", filePath)
        return
      }

      let preimage: string | undefined
      const content = typeof output.args.content === "string" ? output.args.content : undefined
      if (content !== undefined && COMMENT_OPENERS.test(content)) {
        preimage = memo ? memo.preimage(callMemoKey(input.sessionID, input.callID, toolLower), filePath) : readFileIfExists(filePath)
      }

      pendingCalls.set(input.callID, { args: output.args, preimage })
    } catch (err) {
      debugLog("before failed (fail-open):", err)
    }
  }

  async function after(input: ToolExecuteInput, output: ToolExecuteOutput): Promise<void> {
    try {
      const resolved = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG)
      const { triggerTools } = resolved
      if (!resolved.enabled) return
      const toolLower = input.tool.toLowerCase()
      if (toolLower === APPLY_PATCH_TOOL_NAME) {
        if (!isTriggeredTool(triggerTools, APPLY_PATCH_TOOL_NAME)) return
        budget.touch(input.sessionID)
        if (!outputFailed(output.output)) {
          const changes = extractChanges(input, toolLower, output, undefined)
          const key = callMemoKey(input.sessionID, input.callID, toolLower)
          for (const change of changes) {
            if (change.isDelete || change.newText.length === 0) continue
            if (!isCheckedPath(change.filePath, resolved.paths)) continue
            const diskText = memo ? memo.read(key, change.filePath) : readFileIfExists(change.filePath)
            const gateText = (resolved.autoFix ?? "off") === "off" ? change.newText : diskText
            if (!mayContainComment(change, gateText)) continue
            await reportComments(input.sessionID, APPLY_PATCH_TOOL_NAME, {
              file_path: change.filePath,
              old_string: change.oldText,
              new_string: change.newText,
            }, output, { oldText: change.oldText, newText: change.newText }, diskText)
          }
        } else {
          debugLog("skipping due to tool failure in output")
        }
        return
      }

      const pendingCall = pendingCalls.take(input.callID)
      if (!pendingCall) return

      budget.touch(input.sessionID)

      if (outputFailed(output.output)) {
        debugLog("skipping due to tool failure in output")
        return
      }

      const change = extractChanges(input, toolLower, output, pendingCall)[0]
      if (!change) return

      const filePath = firstString(pendingCall.args, "filePath", "file_path", "path") ?? ""
      const diskText =
        toolLower === "write"
          ? change.newText
          : memo
            ? memo.read(callMemoKey(input.sessionID, input.callID, toolLower), change.filePath)
            : readFileIfExists(change.filePath)
      const gateText = (resolved.autoFix ?? "off") === "off" ? change.newText : diskText
      if (!mayContainComment(change, gateText)) {
        debugLog("no comment token in the file; skipping")
        return
      }

      await reportComments(input.sessionID, toolLower.charAt(0).toUpperCase() + toolLower.slice(1), {
        file_path: filePath,
        content: readString(pendingCall.args, "content"),
        old_string: readString(pendingCall.args, "oldString", "old_string"),
        new_string: readString(pendingCall.args, "newString", "new_string"),
        edits: pendingCall.args.edits as Array<{ old_string: string; new_string: string }> | undefined,
      }, output, { oldText: change.oldText, newText: change.newText }, diskText)
    } catch (err) {
      debugLog("after failed (fail-open):", err)
    }
  }

  return { before, after }
}
