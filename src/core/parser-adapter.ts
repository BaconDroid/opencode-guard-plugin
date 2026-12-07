// Opt-in external parser adapter (AST-grade analysis without bundling a
// parser). The configured command receives the test diff as JSON on stdin and
// returns findings as JSON on stdout. Advisory, fail-open, disabled by default.

import { changedTestChanges } from "./ci"
import type { CommandAdapterConfig } from "./config"
import type { ExtractedChange } from "./diff"
import { parseAdvisoryFindings } from "./advisory-findings"
import { createAdvisoryTool, createIdleAdvisory, idleMessages, type IdleAdvisoryController } from "./idle-advisory"
import { parseJsonSlice, tryParseJson } from "./json"
import { createDebugLog } from "./debug"
import { runShellCommand } from "./runner"

const debugLog = createDebugLog(
  "guard:parser",
  process.env.TEST_GUARD_DEBUG === "1" || process.env.COMMENT_CHECKER_DEBUG === "1",
)

export type ParserAdapterConfig = CommandAdapterConfig

export interface ParserPayloadFile {
  path: string
  language: string
  added: string[]
  removed: string[]
}

export interface ParserFinding {
  file: string
  line: number
  rule: string
  message: string
  confidence: string
}

export type ParserRun = (command: string, payload: string, timeoutMs: number) => Promise<string>

export function buildParserPayload(changes: ExtractedChange[]): string {
  const files: ParserPayloadFile[] = []
  for (const change of changes) {
    if (change.addedLines.length === 0 && change.removedLines.length === 0) continue
    files.push({
      path: change.filePath,
      language: change.language,
      added: change.addedLines,
      removed: change.removedLines,
    })
  }
  return JSON.stringify({ files })
}

export function parseParserFindings(raw: string): ParserFinding[] {
  // An empty payload is a parser that found nothing, not one that failed.
  if (raw.trim().length === 0) return []

  const items = parserItems(raw)
  if (items === undefined) {
    debugLog(
      "external parser output has no recognisable findings, reporting none:",
      raw.slice(0, 200),
    )
    return []
  }

  return parseAdvisoryFindings(items, "message").map(finding => ({
    file: finding.file,
    line: finding.line,
    rule: typeof finding.record.rule === "string" ? finding.record.rule : "external-parser",
    message: finding.text,
    confidence: finding.confidence,
  }))
}

/// The findings array inside parser output, or undefined when no known shape is there.
///
/// The output is read as a whole first so clean JSON is never guessed at, then
/// sliced for output with prose around it. Both known shapes are accepted - a
/// bare array and a wrapped findings object - because deciding by whether a
/// brace opens instead of by the value itself made a bare array resolve to its
/// first inner record, which carries no findings, and dropped every finding.
function parserItems(raw: string): unknown[] | undefined {
  const candidates: unknown[] = []
  const whole = tryParseJson(raw)
  if (whole !== undefined) candidates.push(whole)
  const array = parseJsonSlice(raw, "[", "]")
  if (array !== undefined) candidates.push(array)
  const object = parseJsonSlice(raw, "{", "}")
  if (object !== undefined) candidates.push(object)

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate
    if (
      candidate &&
      typeof candidate === "object" &&
      Array.isArray((candidate as { findings?: unknown }).findings)
    ) {
      return (candidate as { findings: unknown[] }).findings
    }
  }
  return undefined
}

export function formatParserFindings(findings: ParserFinding[]): string {
  const lines = findings.map(finding => `- ${finding.file}:${finding.line} [${finding.rule}] ${finding.message} (${finding.confidence})`)
  return `External parser (advisory, opt-in):\n${lines.join("\n")}`
}

async function defaultRun(command: string, payload: string, timeoutMs: number): Promise<string> {
  const outcome = await runShellCommand(command, { stdin: payload, timeoutMs })
  // A non-zero exit or a timeout is a check that did not happen. Returning the
  // empty stdout here would report it as "no findings", so let the caller's
  // catch log it instead.
  if (outcome === "timeout") throw new Error(`parser timed out after ${timeoutMs}ms`)
  if (outcome.exitCode !== 0) throw new Error(`parser exited ${outcome.exitCode}`)
  return outcome.stdout
}

export async function runParserAdapter(
  changes: ExtractedChange[],
  config: ParserAdapterConfig,
  run: ParserRun = defaultRun,
): Promise<ParserFinding[]> {
  if (!config.enabled || !config.command) return []
  const payload = buildParserPayload(changes)
  if (payload === JSON.stringify({ files: [] })) return []

  try {
    const raw = await run(config.command, payload, config.timeoutMs ?? 30_000)
    return parseParserFindings(raw)
  } catch (error) {
    debugLog("external parser failed, reporting no findings:", error)
    return []
  }
}

export type ParserAdapterController = IdleAdvisoryController

export function createParserAdapter(options: {
  directory: string
  getConfig: () => ParserAdapterConfig
  getTestPatterns: () => string[]
  run?: ParserRun
  cooldownMs?: number
}): ParserAdapterController {
  return createIdleAdvisory({
    ...idleMessages("External parser", "set test_guard.parser.enabled", "no findings"),
    isEnabled: () => options.getConfig().enabled,
    cooldownMs: options.cooldownMs,
    analyze: async () => {
      const changes = changedTestChanges(options.directory, "HEAD", options.getTestPatterns())
      const findings = await runParserAdapter(changes, options.getConfig(), options.run)
      return findings.length > 0 ? formatParserFindings(findings) : null
    },
  })
}

export function createGuardParseTool(controller: ParserAdapterController) {
  return createAdvisoryTool(
    "Run the opt-in external parser adapter over the current test diff. Read-only and advisory; requires test_guard.parser.enabled.",
    controller,
  )
}
