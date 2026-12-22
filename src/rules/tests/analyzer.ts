// Adapter that exposes the `test-checker` binary as an analyzer. Dispatch (the
// live hook), the audit and the CI check all evaluate a change through the
// binary instead of running in-process rules.

import type { AutoFix, MinConfidence, Severity, StripPolicy } from "../../core/config"
import type { Finding } from "../../core/feedback"
import type { Analyzer, AnalyzerContext, TestCheckerRunner } from "../../core/analyzer"
import { applyBypass, bypassMatchers } from "../../core/bypass"
import { COMMENT_CHECKER_EVENT } from "../../constants"
import { stripComments, type ExtractedChange } from "../../core/diff"
import type { HookInput, TestCheckerFinding, TestCheckerResult } from "../../types"
import { runTestChecker } from "../../cli"
import { isHarnessPath, isTestConfigPath, isTestPath } from "./patterns"
import { resolveRuleSeverity } from "./rule-ids"

const BYPASS_MATCHERS = bypassMatchers("test-guard")

function severityFor(checks: Record<string, Severity>, ruleId: string): Severity {
  return resolveRuleSeverity(checks, ruleId).severity
}

export interface TestEngineConfig {
  enabled: boolean
  testPatterns: string[]
  checks: Record<string, Severity>
  // Audit and CI already selected test files, so they force `isTestFile` true.
  // When unset, the path is matched against `testPatterns`.
  isTestFile?: boolean
  minConfidence?: MinConfidence
  autoFix?: AutoFix
  stripPolicy?: StripPolicy
  directory?: string
  timeoutMs?: number
}

// Reconstructs the hook payload the test-checker binary expects from an
// extracted change: a new file is a `Write`, anything else an `Edit`.
// `isTestFile` is the plugin's classification: harness/config paths are sent as
// non-test so the binary reaches its `harness-edited`/`gate-weakened` branch
// instead of the test-file analysis.
function buildTestCheckerInput(change: ExtractedChange, ctx: AnalyzerContext, isTestFile: boolean, cwd: string): HookInput {
  const toolInput: HookInput["tool_input"] = { file_path: change.filePath }
  let toolName: string
  if (change.isNew) {
    toolName = "Write"
    toolInput.content = change.newText
  } else {
    toolName = "Edit"
    toolInput.old_string = change.oldText
    toolInput.new_string = change.newText
  }
  return {
    session_id: ctx.sessionID,
    tool_name: toolName,
    transcript_path: "",
    cwd,
    hook_event_name: COMMENT_CHECKER_EVENT,
    // The plugin already classified the path; the binary honors this so custom
    // `test_patterns` cannot cause a false negative. Harness paths are not test
    // files, and the binary only runs its harness rules when this is false.
    is_test_file: isTestFile,
    tool_input: toolInput,
  }
}

// The excerpt shown to the user: the offending source line (comment-stripped,
// whitespace-collapsed), not the binary's human message. Falls back to the
// message when the line is 0, out of range or blank.
function excerptFromSource(change: ExtractedChange, line: number, fallback: string): string {
  if (line <= 0) return fallback
  const lines = change.newText.split("\n")
  if (line > lines.length) return fallback
  const stripped = stripComments(lines[line - 1] ?? "", change.language).replace(/\s+/g, " ").trim()
  return stripped.length > 0 ? stripped : fallback
}

function binaryToFindings(
  findings: TestCheckerFinding[],
  change: ExtractedChange,
  checks: Record<string, Severity>,
): Finding[] {
  return findings.map(finding => ({
    rule: finding.rule,
    filePath: change.filePath,
    line: finding.line,
    message: finding.message,
    severity: severityFor(checks, finding.rule),
    excerpt: excerptFromSource(change, finding.line, finding.message),
    ...(finding.confidence ? { confidence: finding.confidence } : {}),
  }))
}

// The test guard's only detection path: ask the `test-checker` binary about a
// test, harness or config change. When the binary cannot run or its output is
// unparseable, the result carries `didNotRun` so the guard can say nothing
// checked the write. Non-test, non-harness changes, deletes and empty-newText
// changes are out of the binary's scope and report no findings.
export function createTestEngineAnalyzer(
  getConfig: () => TestEngineConfig,
  run: TestCheckerRunner = runTestChecker,
): Analyzer {
  return {
    id: "test-engine",
    trigger: "after",
    isEnabled: () => getConfig().enabled,
    analyze: async ctx => {
      const change = ctx.change
      if (!change) return {}
      const config = getConfig()
      const isTestFile = config.isTestFile ?? isTestPath(change.filePath, config.testPatterns)
      // Harness/config edits are not test files, but the binary has rules for
      // them that only run when it receives the change. Classification here wins
      // over `isTestFile` so a test-pattern match (e.g. `tests/conftest.py`)
      // cannot route a harness file down the test-file analysis path.
      const isHarnessFile = isHarnessPath(change.filePath)
      const isConfigFile = isTestConfigPath(change.filePath)
      const shouldCheck =
        (isTestFile || isHarnessFile || isConfigFile) && !change.isDelete && change.newText.trim().length > 0
      if (!shouldCheck) return {}

      let outcome: TestCheckerResult | null = null
      try {
        const autoFix = config.autoFix ?? "off"
        const strip = autoFix !== "off" && ctx.strip !== false
        outcome = await run(
          buildTestCheckerInput(change, ctx, isTestFile && !isHarnessFile && !isConfigFile, config.directory ?? process.cwd()),
          {
            strip,
            propose: strip && autoFix === "propose",
            stripPolicy: strip ? config.stripPolicy : undefined,
            minConfidence: config.minConfidence ?? "medium",
            timeoutMs: config.timeoutMs,
          },
        )
      } catch {
        // Fail-open: a binary failure reports did-not-run and checks nothing.
        outcome = null
      }
      if (outcome?.kind === "findings") {
        const bypass = applyBypass(change.newText, BYPASS_MATCHERS)
        const findings = binaryToFindings(outcome.findings, change, config.checks).filter(
          finding => !bypass.fileDisabled && !bypass.covers(finding.line),
        )
        return {
          findings,
          bypasses: bypass.notes,
          ...(outcome.summary ? { summary: outcome.summary } : {}),
          ...(outcome.withheld ? { notice: outcome.withheld } : {}),
        }
      }
      if (outcome?.kind === "did-not-run") return { didNotRun: outcome.reason }
      return { didNotRun: "test-checker could not be run" }
    },
  }
}
