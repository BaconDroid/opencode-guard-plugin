// On-demand cleanup pass over EXISTING test files. This module classifies the
// files, feeds the real `test-checker --strip` run a whole-file payload, and
// renders what the binary reports. The approval gate lives in the binary: only
// candidates covered by a committed `.test-checker.json` `remove` entry are
// rewritten. The plugin never edits a file itself and never relaxes the gate.
//
// Fail-open: a missing, stale or pre-`--strip` binary reports why nothing was
// rewritten instead of failing the command or throwing into the host.

import { tool } from "@opencode-ai/plugin"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { relative } from "node:path"
import { isSecretFile, listRepositoryFiles } from "./audit"
import { getTestCheckerPath } from "./cli"
import { COMMENT_CHECKER_EVENT } from "./constants"
import type { StripPolicy } from "./core/config"
import { detectLanguage, isSupportedLanguage } from "./core/diff"
import type { ResolvedTestGuard } from "./core/dispatch"
import { REMOVAL_BLOCKING_MARKERS, textHasBypass } from "./core/guard-lifecycle"
import { runProcess } from "./core/runner"
import { isHarnessPath, isSelectedTestPath, isTestConfigPath } from "./rules/tests/patterns"
import type { HookInput } from "./types"

const CLEANUP_TIMEOUT_MS = 30_000

// The binary appends this summary to stderr for every `--strip` run. Its
// absence is how an older binary (unknown `--strip`) is detected. The summary
// gained a ` (<policy>)` suffix when `--strip-policy` shipped, so the marker
// stops before it and the suffix is what proves the binary honoured the flag.
const SUMMARY_MARKER = "[test-checker] cleanup pass"
const SUMMARY_LINE = /\[test-checker\] cleanup pass(?: \(([a-z]+)\))?:/

// `--strip` first shipped in test-checker 0.4.0 (v0.3.x has no cleanup summary).
const STRIP_CAPABLE_VERSION = [0, 4, 0]
const REMOVED_LINE = /^\s+(?:removed|proposed): (.+) \[([^\]]+)\]\s*$/
const KEPT_LINE = /^\s+kept awaiting approval: (.+) \[([^\]]+)\]\s*$/
const NOTE_LINE = /^\s+note: (.+)\s*$/

export interface CleanupItem {
  name: string
  rule: string
}

export interface CleanupStderrSummary {
  removed: CleanupItem[]
  kept: CleanupItem[]
  note?: string
  // False when stderr carried no `[test-checker] cleanup pass:` summary, which
  // is the expected output of a binary that predates `--strip`.
  summary: boolean
  // The policy the binary named in its summary; absent when it predates
  // `--strip-policy` and so applied its own default.
  policy?: string
}

export interface CleanupFileReport {
  filePath: string
  display: string
  removed: CleanupItem[]
  kept: CleanupItem[]
  summary: boolean
  note?: string
  error?: string
  policy?: string
  // Whether the file on disk differed after the binary ran.
  contentChanged?: boolean
  // Set when the run's reported effect does not match the file on disk.
  warning?: string
}

export interface CleanupReport {
  directory: string
  files: CleanupFileReport[]
  skipped: string[]
  binaryAvailable: boolean
  unsupported: boolean
  version?: string
  generatedAt: string
  stripPolicy: StripPolicy
  // The policy the binary echoed back, when it echoes one at all: a build that
  // predates `--strip-policy` ignores the flag and reports no level.
  reportedPolicy?: string
  // True when the binary was asked to propose removals instead of writing.
  propose?: boolean
}

export type CleanupRun =
  | { kind: "output"; stderr: string; exitCode: number }
  | { kind: "did-not-run"; reason: string }

export interface CleanupDeps {
  run?: (
    input: HookInput,
    binaryPath: string,
    timeoutMs: number,
    policy: StripPolicy,
    propose: boolean,
  ) => Promise<CleanupRun>
}

export interface CleanupOptions {
  directory: string
  // Empty means `DEFAULT_TEST_PATTERNS`; a resolved test guard passes its
  // configured `test_patterns` instead.
  testPatterns?: string[]
  paths?: string[]
  cliPath?: string
  timeoutMs?: number
  // `balanced` unless a configured test guard asks for another tier.
  stripPolicy?: StripPolicy
  // Dry run: pass `--propose` so the binary reports what it would remove and writes nothing.
  propose?: boolean
}

export function parseCleanupSummary(stderr: string): CleanupStderrSummary {
  const removed: CleanupItem[] = []
  const kept: CleanupItem[] = []
  let note: string | undefined
  let summary = false

  let policy: string | undefined
  for (const line of stderr.split("\n")) {
    if (line.includes(SUMMARY_MARKER)) {
      summary = true
      policy = SUMMARY_LINE.exec(line)?.[1] ?? policy
      continue
    }
    const removedMatch = REMOVED_LINE.exec(line)
    if (removedMatch) {
      removed.push({ name: removedMatch[1]!.trim(), rule: removedMatch[2]!.trim() })
      continue
    }
    const keptMatch = KEPT_LINE.exec(line)
    if (keptMatch) {
      kept.push({ name: keptMatch[1]!.trim(), rule: keptMatch[2]!.trim() })
      continue
    }
    if (note === undefined) {
      const noteMatch = NOTE_LINE.exec(line)
      if (noteMatch) note = noteMatch[1]!.trim()
    }
  }

  return { removed, kept, ...(note ? { note } : {}), summary, ...(policy ? { policy } : {}) }
}

// Same payload shape as the live analyzer's `buildTestCheckerInput`: a whole
// file Write. The binary reads the file on disk as the source of truth.
function cleanupPayload(filePath: string, cwd: string, content: string): HookInput {
  return {
    session_id: "guard-cleanup",
    tool_name: "Write",
    transcript_path: "",
    cwd,
    hook_event_name: COMMENT_CHECKER_EVENT,
    is_test_file: true,
    tool_input: { file_path: filePath, content },
  }
}

async function defaultRun(
  input: HookInput,
  binaryPath: string,
  timeoutMs: number,
  policy: StripPolicy,
  propose: boolean,
): Promise<CleanupRun> {
  if (!existsSync(binaryPath)) {
    return { kind: "did-not-run", reason: `binary not found at ${binaryPath}` }
  }

  const args = [binaryPath, "--strip", "--strip-policy", policy]
  if (propose) args.push("--propose")
  const outcome = await runProcess(args, {
    stdin: JSON.stringify(input),
    timeoutMs,
  })
  if (outcome === "timeout") {
    return { kind: "did-not-run", reason: "timed out or could not be spawned" }
  }
  if (outcome.exitCode !== 0 && outcome.exitCode !== 2) {
    const detail = outcome.stderr.trim().split("\n")[0]?.trim() ?? ""
    return { kind: "did-not-run", reason: `exited with code ${outcome.exitCode}${detail ? `: ${detail}` : ""}` }
  }
  return { kind: "output", stderr: outcome.stderr, exitCode: outcome.exitCode }
}

async function resolveBinary(cliPath: string | undefined): Promise<string | null> {
  if (cliPath) return cliPath
  const override = process.env.TC_BINARY?.trim()
  if (override) return override
  try {
    return await getTestCheckerPath()
  } catch {
    return null
  }
}

function display(filePath: string, directory: string): string {
  return relative(directory, filePath) || filePath
}


function readVersion(binaryPath: string): string | undefined {
  const result = spawnSync(binaryPath, ["--version"], { encoding: "utf8", timeout: 5_000 })
  if (result.error || typeof result.stdout !== "string") return undefined
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(result.stdout)
  return match ? match[0] : undefined
}


function meetsVersion(version: string, floor: number[]): boolean {
  const parts = version.split(".").map(Number)
  for (let index = 0; index < floor.length; index += 1) {
    const have = parts[index] ?? 0
    const need = floor[index] ?? 0
    if (have !== need) return have > need
  }
  return true
}

export async function collectCleanup(options: CleanupOptions, deps: CleanupDeps = {}): Promise<CleanupReport> {
  const directory = options.directory
  const testPatterns = options.testPatterns ?? []
  const run = deps.run ?? defaultRun
  const policy = options.stripPolicy ?? "balanced"
  const propose = options.propose === true

  const skipped: string[] = []
  const testFiles: string[] = []
  for (const filePath of listRepositoryFiles(directory, options.paths)) {
    if (isSecretFile(filePath)) {
      skipped.push(`${display(filePath, directory)} (secret file pattern)`)
      continue
    }
    if (!isSelectedTestPath(filePath, testPatterns)) continue
    if (isHarnessPath(filePath) || isTestConfigPath(filePath)) {
      skipped.push(`${display(filePath, directory)} (harness/config; nothing to strip)`)
      continue
    }
    if (!isSupportedLanguage(detectLanguage(filePath))) continue
    testFiles.push(filePath)
  }

  const binaryPath = await resolveBinary(options.cliPath)
  if (!binaryPath) {
    return {
      directory,
      files: [],
      skipped,
      binaryAvailable: false,
      unsupported: false,
      generatedAt: new Date().toISOString(),
      stripPolicy: policy,
    }
  }

  const files: CleanupFileReport[] = []
  for (const filePath of testFiles) {
    let content: string
    try {
      content = readFileSync(filePath, "utf8")
    } catch {
      skipped.push(`${display(filePath, directory)} (unreadable)`)
      continue
    }
    if (textHasBypass(content, REMOVAL_BLOCKING_MARKERS)) {
      skipped.push(`${display(filePath, directory)} (bypass marker; left untouched)`)
      continue
    }

    const file: CleanupFileReport = {
      filePath,
      display: display(filePath, directory),
      removed: [],
      kept: [],
      summary: false,
      contentChanged: false,
    }
    const outcome = await run(
      cleanupPayload(filePath, directory, content),
      binaryPath,
      options.timeoutMs ?? CLEANUP_TIMEOUT_MS,
      policy,
      propose,
    )
    if (outcome.kind === "did-not-run") {
      file.error = outcome.reason
      files.push(file)
      continue
    }

    const parsed = parseCleanupSummary(outcome.stderr)
    file.removed = parsed.removed
    file.kept = parsed.kept
    file.summary = parsed.summary
    if (parsed.note) file.note = parsed.note
    if (parsed.policy) file.policy = parsed.policy

    let after: string | undefined
    try {
      after = readFileSync(filePath, "utf8")
    } catch {
      after = undefined
    }
    const contentChanged = after !== content
    file.contentChanged = contentChanged
    if (after === undefined) {
      file.warning = "the file could not be read after the cleanup pass"
    } else if (propose && contentChanged) {
      file.warning = "the binary rewrote the file during a propose run; it may predate --propose"
    } else if (content !== "" && after === "") {
      file.warning = "the file became empty after the cleanup pass although it was not empty before"
    } else if (!propose && parsed.removed.length > 0 && !contentChanged) {
      file.warning = `the binary reported ${parsed.removed.length} removed item(s) but the file content is unchanged`
    }
    files.push(file)
  }

  const missingSummary = files.length > 0 && files.every(file => !file.summary && !file.error)
  const reportedPolicy = files.find(file => file.policy)?.policy
  // Only a binary that never produced a summary pays the version probe; a capable
  // binary keeps exactly one invocation per file.
  const version = missingSummary ? readVersion(binaryPath) : undefined

  return {
    directory,
    files,
    skipped,
    binaryAvailable: true,
    unsupported: missingSummary,
    version,
    generatedAt: new Date().toISOString(),
    stripPolicy: policy,
    ...(reportedPolicy ? { reportedPolicy } : {}),
    ...(propose ? { propose: true } : {}),
  }
}

export function renderCleanup(report: CleanupReport): string {
  const lines: string[] = []
  lines.push("# Test guard cleanup")
  lines.push("")
  lines.push(`Generated ${report.generatedAt}`)
  lines.push("")

  const removed = report.files.reduce((count, file) => count + file.removed.length, 0)
  const kept = report.files.reduce((count, file) => count + file.kept.length, 0)

  if (!report.binaryAvailable) {
    if (report.unsupported && report.version !== undefined) {
      const belowFloor = !meetsVersion(report.version, STRIP_CAPABLE_VERSION)
      lines.push(
        belowFloor
          ? `test-checker ${report.version} predates \`--strip\`; install test-checker ${STRIP_CAPABLE_VERSION.join(".")} or newer. Nothing was rewritten.`
          : `test-checker ${report.version} did not report a cleanup pass; nothing was rewritten.`,
      )
      appendSkipped(lines, report.skipped)
      return lines.join("\n")
    }
    lines.push("No test-checker binary available; nothing was checked or rewritten.")
    appendSkipped(lines, report.skipped)
    return lines.join("\n")
  }

  if (report.files.length === 0) {
    lines.push("No test files found. Nothing to clean up.")
    appendSkipped(lines, report.skipped)
    return lines.join("\n")
  }

  if (report.unsupported) {
    lines.push(
      "test-checker did not report a cleanup pass for any test file. The binary may predate `--strip`; nothing was rewritten.",
    )
    lines.push("Upgrade test-checker to the version that added `--strip` and run the cleanup again.")
    appendSkipped(lines, report.skipped)
    return lines.join("\n")
  }

  lines.push(
    report.propose
      ? `Proposed removing ${removed} test block(s); ${kept} kept awaiting approval across ${report.files.length} test file(s).${
          report.files.some(file => file.contentChanged) ? "" : " Nothing was rewritten."
        }`
      : `Removed ${removed} test block(s); ${kept} kept awaiting approval across ${report.files.length} test file(s).`,
  )
  lines.push("")

  if (report.reportedPolicy === undefined) {
    // A build without the flag removes every approved candidate, which is
    // `aggressive`; asking for that tier is already what happens.
    if (report.stripPolicy !== "aggressive") {
      lines.push(
        `The installed test-checker did not echo a \`--strip-policy\` level, so it predates the flag and removed every approved candidate instead of honouring \`${report.stripPolicy}\`. Upgrade it to enforce the configured tier.`,
      )
      lines.push("")
    }
  } else if (report.reportedPolicy !== report.stripPolicy) {
    lines.push(
      `The installed test-checker ran \`${report.reportedPolicy}\` although \`${report.stripPolicy}\` was configured.`,
    )
    lines.push("")
  }

  if (removed > 0) {
    lines.push(`## ${report.propose ? "Proposed removals" : "Removed"} (${removed})`)
    lines.push("")
    lines.push("| file | test | rule |")
    lines.push("|---|---|---|")
    for (const file of report.files) {
      for (const item of file.removed) {
        lines.push(`| ${escapeCell(file.display)} | ${escapeCell(item.name)} | ${item.rule} |`)
      }
    }
    lines.push("")
  }

  if (kept > 0) {
    lines.push(`## Kept awaiting approval (${kept})`)
    lines.push("")
    lines.push("| file | test | rule |")
    lines.push("|---|---|---|")
    for (const file of report.files) {
      for (const item of file.kept) {
        lines.push(`| ${escapeCell(file.display)} | ${escapeCell(item.name)} | ${item.rule} |`)
      }
    }
    lines.push("")
    lines.push(
      'Approve a removal with a "remove" entry (`{"glob","reasons","reason"}`, reason at least 12 characters) in the git root\'s `.test-checker.json`, then run the cleanup again. The `rules` key is still accepted as the legacy alias. The binary enforces the approval; the plugin never rewrites an unapproved candidate.',
    )
    lines.push("")
  }

  const notes = report.files.filter(file => file.note)
  if (notes.length > 0) {
    lines.push("## Notes")
    lines.push("")
    for (const file of notes) lines.push(`- \`${file.display}\`: ${file.note}`)
    lines.push("")
  }

  const errors = report.files.filter(file => file.error)
  if (errors.length > 0) {
    lines.push("## Files that could not be cleaned")
    lines.push("")
    for (const file of errors) lines.push(`- \`${file.display}\`: ${file.error}`)
    lines.push("")
  }

  const noSummary = report.files.filter(file => !file.summary && !file.error)
  if (noSummary.length > 0) {
    lines.push("## No cleanup summary")
    lines.push("")
    lines.push(
      "These files got no cleanup summary from the binary, which happens when it predates `--strip`. Nothing was rewritten.",
    )
    for (const file of noSummary) lines.push(`- \`${file.display}\``)
    lines.push("")
  }

  const warnings = report.files.filter(file => file.warning)
  if (warnings.length > 0) {
    lines.push("## Warnings")
    lines.push("")
    for (const file of warnings) lines.push(`- \`${file.display}\`: warning: ${file.warning}`)
    lines.push("")
  }

  if (removed === 0 && kept === 0 && errors.length === 0 && noSummary.length === 0) {
    lines.push("No cleanup candidates. Nothing to clean up.")
  }

  appendSkipped(lines, report.skipped)
  return lines.join("\n")
}

function appendSkipped(lines: string[], skipped: string[]): void {
  if (skipped.length === 0) return
  lines.push("")
  lines.push("## Skipped")
  lines.push("")
  for (const entry of skipped) lines.push(`- ${entry}`)
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 120)
}

export async function runCleanup(options: CleanupOptions, deps: CleanupDeps = {}): Promise<string> {
  return renderCleanup(await collectCleanup(options, deps))
}

export function createGuardCleanupTool(options: {
  directory: string
  getConfig: () => ResolvedTestGuard
  deps?: CleanupDeps
}) {
  return tool({
    description:
      "Run the test-checker cleanup pass over the repository's test files. Removes only candidates approved by a `remove` entry in `.test-checker.json` and reports the kept candidates awaiting approval. The binary owns the approval gate; the plugin never relaxes it.",
    args: {
      paths: tool.schema.array(tool.schema.string()).optional(),
      propose: tool.schema.boolean().optional(),
    },
    execute: async args => {
      try {
        const config = (() => {
          try {
            return options.getConfig()
          } catch {
            return undefined
          }
        })()
        return await runCleanup(
          {
            directory: options.directory,
            testPatterns: config?.testPatterns ?? [],
            stripPolicy: config?.stripPolicy,
            ...(args?.paths ? { paths: args.paths } : {}),
            ...(args?.propose ? { propose: args.propose } : {}),
          },
          options.deps,
        )
      } catch (err) {
        return `cleanup failed: ${err instanceof Error ? err.message : String(err)}`
      }
    },
  })
}

export const GUARD_CLEANUP_COMMAND = {
  template:
    "Use the guard_cleanup tool to run the test-checker cleanup pass. It removes only the candidates a human approved with a `remove` entry in .test-checker.json and reports the rest as kept awaiting approval. Report the removed and kept items.",
  description: "Remove test-checker cleanup candidates approved in .test-checker.json",
}
