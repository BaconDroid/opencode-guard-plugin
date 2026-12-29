
import type { AutoFix, MinConfidence, Severity, StripPolicy } from "../../core/config"
import type { Finding } from "../../core/feedback"
import type { Analyzer, TestCheckerRunner } from "../../core/analyzer"
import { applyBypass, bypassMatchers } from "../../core/bypass"
import { stripComments, type ExtractedChange } from "../../core/diff"
import type { TestCheckerFinding, TestCheckerResult } from "../../types"
import { changeTestCheckerHookInput, runTestChecker } from "../../cli"
import { isHarnessPath, isTestConfigPath, isTestPath } from "./patterns"
import { resolveRuleSeverity } from "./rule-ids"

const BYPASS_MATCHERS = bypassMatchers("test-guard")

export interface TestEngineConfig {
  enabled: boolean
  testPatterns: string[]
  checks: Record<string, Severity>
  isTestFile?: boolean
  minConfidence?: MinConfidence
  autoFix?: AutoFix
  stripPolicy?: StripPolicy
  directory?: string
  timeoutMs?: number
}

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
    severity: resolveRuleSeverity(checks, finding.rule).severity,
    excerpt: excerptFromSource(change, finding.line, finding.message),
    ...(finding.confidence ? { confidence: finding.confidence } : {}),
  }))
}

export function createTestEngineAnalyzer(
  getConfig: () => TestEngineConfig,
  run: TestCheckerRunner = runTestChecker,
): Analyzer {
  return {
    isEnabled: () => getConfig().enabled,
    analyze: async ctx => {
      const change = ctx.change
      if (!change) return {}
      const config = getConfig()
      const isTestFile = config.isTestFile ?? isTestPath(change.filePath, config.testPatterns)
      const isHarnessFile = isHarnessPath(change.filePath)
      const isConfigFile = isTestConfigPath(change.filePath)
      if (!isTestFile && !isHarnessFile && !isConfigFile) return {}

      let outcome: TestCheckerResult | null = null
      try {
        const autoFix = config.autoFix ?? "off"
        const strip = autoFix !== "off" && ctx.strip !== false
        outcome = await run(
          changeTestCheckerHookInput(change, {
            sessionID: ctx.sessionID,
            cwd: config.directory ?? process.cwd(),
            isTestFile: isTestFile && !isHarnessFile && !isConfigFile,
          }),
          {
            strip,
            propose: strip && autoFix === "propose",
            stripPolicy: strip ? config.stripPolicy : undefined,
            minConfidence: config.minConfidence ?? "medium",
            timeoutMs: config.timeoutMs,
          },
        )
      } catch {
        outcome = null
      }
      if (outcome?.kind === "findings") {
        const bypass = ctx.bypass ?? applyBypass(change.newText, BYPASS_MATCHERS)
        const findings = binaryToFindings(outcome.findings, change, config.checks).filter(
          finding => !bypass.fileDisabled && !bypass.covers(finding.line),
        )
        const notices = [outcome.withheld, outcome.skipped].filter((notice): notice is string => Boolean(notice))
        return {
          findings,
          bypasses: bypass.notes,
          ...(outcome.summary ? { summary: outcome.summary } : {}),
          ...(notices.length > 0 ? { notice: notices.join("\n") } : {}),
        }
      }
      if (outcome?.kind === "did-not-run") return { didNotRun: outcome.reason }
      return { didNotRun: "test-checker could not be run" }
    },
  }
}
