// CI parity: run the same test guard over a git diff, for pre-merge use
// (`opencode-guard-plugin guard check --diff`).

import { existsSync, readFileSync } from "node:fs"
import { isAbsolute, join, relative } from "node:path"
import { commentHookInput, getCommentCheckerPath, runCommentChecker, runTestChecker } from "../cli"
import { COMMENT_CHECKER_EVENT } from "../constants"
import type { TestCheckerRunner } from "./analyzer"
import { extractChange, isSupportedLanguage, stripComments, type ExtractedChange, type Language } from "./diff"
import { formatFindings, type Finding } from "./feedback"
import {
  DEFAULT_TEST_PATTERNS,
  isHarnessPath,
  isSelectedTestPath,
  isTestConfigPath,
  isTestFileForAnalysis,
} from "../rules/tests/patterns"
import { buildRuleChecks } from "../rules/tests/rule-ids"
import type { CheckResult, HookInput, TestCheckerResult } from "../types"

function run(args: string[], cwd: string): { stdout: string; exitCode: number } {
  const result = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "ignore" })
  return { stdout: result.stdout.toString(), exitCode: result.exitCode }
}

function changedFiles(directory: string, base: string): string[] {
  const files = new Set<string>()
  const diff = run(["git", "diff", "--name-only", base], directory)
  if (diff.exitCode === 0) {
    for (const line of diff.stdout.split("\n")) if (line.trim()) files.add(line.trim())
  }
  const untracked = run(["git", "ls-files", "--others", "--exclude-standard"], directory)
  if (untracked.exitCode === 0) {
    for (const line of untracked.stdout.split("\n")) if (line.trim()) files.add(line.trim())
  }
  return [...files]
}

function readOldRevision(directory: string, base: string, relativePath: string): string {
  const result = run(["git", "show", `${base}:${relativePath}`], directory)
  return result.exitCode === 0 ? result.stdout : ""
}

function readWorktree(filePath: string): string | undefined {
  try {
    return existsSync(filePath) ? readFileSync(filePath, "utf8") : ""
  } catch {
    return undefined
  }
}

// Changed files the shared gate selects: test files in a supported language,
// plus harness/config files, which the binary checks without language
// resolution.
export function changedTestChanges(directory: string, base: string, testPatterns: string[]): ExtractedChange[] {
  return diffChanges(directory, base).filter(
    change =>
      isSelectedTestPath(change.filePath, testPatterns) &&
      (isHarnessPath(change.filePath) || isTestConfigPath(change.filePath) || isSupportedLanguage(change.language)),
  )
}

export function diffChanges(directory: string, base: string): ExtractedChange[] {
  const changes: ExtractedChange[] = []
  for (const relativePath of changedFiles(directory, base)) {
    const absolute = isAbsolute(relativePath) ? relativePath : join(directory, relativePath)
    const newText = readWorktree(absolute)
    if (newText === undefined) continue
    const oldText = readOldRevision(directory, base, relativePath)
    if (oldText.length === 0 && newText.length === 0) continue
    changes.push(
      extractChange({
        filePath: absolute,
        oldText,
        newText,
        isNew: oldText.length === 0,
        isDelete: newText.length === 0,
      }),
    )
  }
  return changes
}

const ASSERTION_LINE_PATTERNS: RegExp[] = [
  /\bassert\w*\s*\(/,
  /\bassert\s+/,
  /\bexpect\s*\(/,
  /\bassertEqual\b/,
  /\bassertRaises\b/,
  /\bverify\b/,
  /\bassertThat\b/,
  /\bself\.assert\w+/,
]

function assertionLines(lines: string[], language: Language): Set<string> {
  const set = new Set<string>()
  for (const line of lines) {
    const code = stripComments(line, language).trim()
    if (code.length > 0 && ASSERTION_LINE_PATTERNS.some(pattern => pattern.test(code))) set.add(code)
  }
  return set
}

// Anti-FP (plan section 6): a test moved across files must not count as a
// deleted/gutted test. If every removed assertion reappears in another changed
// file, the finding is suppressed.
function isMovedTest(change: ExtractedChange, addedByFile: Map<string, Set<string>>): boolean {
  const removed = assertionLines(change.removedLines, change.language)
  if (removed.size === 0) return false
  const others = new Set<string>()
  for (const [path, added] of addedByFile) {
    if (path === change.filePath) continue
    for (const line of added) others.add(line)
  }
  for (const line of removed) if (!others.has(line)) return false
  return true
}

export interface DiffCheckOptions {
  directory: string
  base?: string
  testPatterns?: string[]
  includeAdvisory?: boolean
  format?: "markdown" | "json"
}

export interface DiffCheckResult {
  output: string
  findings: Finding[]
}

export interface DiffCheckDeps {
  runTest?: TestCheckerRunner
}

function testCheckerPayload(change: ExtractedChange, directory: string, isTestFile: boolean): HookInput {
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
    session_id: "guard-check",
    tool_name: toolName,
    transcript_path: "",
    cwd: directory,
    hook_event_name: COMMENT_CHECKER_EVENT,
    is_test_file: isTestFile,
    tool_input: toolInput,
  }
}

export async function runDiffCheck(options: DiffCheckOptions, deps: DiffCheckDeps = {}): Promise<DiffCheckResult> {
  const directory = options.directory
  const base = options.base ?? "HEAD"
  const testPatterns = options.testPatterns && options.testPatterns.length > 0 ? options.testPatterns : [...DEFAULT_TEST_PATTERNS]
  const checks = buildRuleChecks()
  const minConfidence = options.includeAdvisory ? "low" : "medium"
  const runTest = deps.runTest ?? runTestChecker

  const changes = changedTestChanges(directory, base, testPatterns)

  const addedByFile = new Map<string, Set<string>>()
  for (const change of changes) addedByFile.set(change.filePath, assertionLines(change.addedLines, change.language))

  const findings: Finding[] = []
  const didNotRun = new Set<string>()
  for (const change of changes) {
    const file = relative(directory, change.filePath) || change.filePath
    let outcome: TestCheckerResult
    try {
      outcome = await runTest(
        testCheckerPayload(change, directory, isTestFileForAnalysis(change.filePath, testPatterns)),
        { minConfidence },
      )
    } catch (error) {
      didNotRun.add(`${file}: ${error instanceof Error ? error.message : "test-checker failed"}`)
      continue
    }
    if (outcome.kind === "did-not-run") {
      didNotRun.add(`${file}: ${outcome.reason}`)
      continue
    }
    for (const finding of outcome.findings) {
      if (finding.rule === "gutted-test" && isMovedTest(change, addedByFile)) {
        continue
      }
      const lines = change.newText.split("\n")
      const source = finding.line > 0 ? lines[finding.line - 1] ?? "" : ""
      findings.push({
        rule: finding.rule,
        filePath: file,
        line: finding.line,
        message: finding.message,
        severity: checks[finding.rule] ?? "warn",
        excerpt: stripComments(source, change.language).trim() || finding.message,
        ...(finding.confidence ? { confidence: finding.confidence } : {}),
      })
    }
  }

  if (options.format === "json") {
    return { findings, output: JSON.stringify({ findings, did_not_run: [...didNotRun] }, null, 2) }
  }

  const header = `# Test guard check (${base})`
  const notes: string[] = []
  if (didNotRun.size > 0) {
    notes.push("## Did not run", "", ...[...didNotRun].map(reason => `- ${reason}`), "")
    notes.push("Nothing below is evidence of a clean diff: the check never ran.")
    notes.push("")
  }
  const body =
    findings.length > 0
      ? formatFindings(findings)
      : didNotRun.size > 0
        ? "No findings, but the check did not run - see Did not run above."
        : "No findings."
  return { findings, output: `${header}\n\n${[...notes, body].filter(Boolean).join("\n")}` }
}

// CI parity for the comment guard: run the comment-checker binary over the
// added lines of every supported changed file. Fail-open: a missing binary or
// an error yields no findings.
export interface CommentDiffDeps {
  runCheck?: (change: ExtractedChange) => Promise<CheckResult>
}

export interface CommentDiffResult {
  output: string
  count: number
}

async function defaultCommentCheck(change: ExtractedChange, directory: string): Promise<CheckResult> {
  const cliPath = await getCommentCheckerPath()
  if (!cliPath || !existsSync(cliPath)) {
    return { hasComments: false, message: "", didNotRun: { reason: "comment-checker binary not found" } }
  }
  return runCommentChecker(
    commentHookInput({
      sessionID: "guard-check",
      toolName: "Edit",
      cwd: directory,
      toolInput: { file_path: change.filePath, old_string: change.oldText, new_string: change.newText },
    }),
    { cliPath },
  )
}

export async function runCommentDiffCheck(
  options: { directory: string; base?: string; format?: "markdown" | "json" },
  deps: CommentDiffDeps = {},
): Promise<CommentDiffResult> {
  const directory = options.directory
  const base = options.base ?? "HEAD"
  const runCheck = deps.runCheck ?? ((change: ExtractedChange) => defaultCommentCheck(change, directory))
  const changes = diffChanges(directory, base).filter(
    change => isSupportedLanguage(change.language) && change.addedLines.length > 0,
  )

  const entries: Array<{ file: string; message: string }> = []
  const didNotRun = new Set<string>()
  for (const change of changes) {
    try {
      const result = await runCheck(change)
      const file = relative(directory, change.filePath) || change.filePath
      if (result.didNotRun) didNotRun.add(`${file}: ${result.didNotRun.reason}`)
      if (result.hasComments && result.message) {
        entries.push({ file, message: result.message })
      }
    } catch {
      // fail-open: a failing check never breaks the CLI
    }
  }

  if (options.format === "json") {
    return {
      output: JSON.stringify({ comments: entries, did_not_run: [...didNotRun] }, null, 2),
      count: entries.length,
    }
  }

  const header = `# Comment guard check (${base})`
  const notes: string[] = []
  if (didNotRun.size > 0) {
    notes.push("## Did not run", "", ...[...didNotRun].map(reason => `- ${reason}`), "")
    notes.push("Nothing below is evidence of a clean diff: the check never ran.")
    notes.push("")
  }
  const body =
    entries.length === 0
      ? didNotRun.size > 0
        ? "No findings, but the check did not run - see Did not run above."
        : "No findings."
      : entries.map(entry => `## ${entry.file}\n\n${entry.message}`).join("\n\n")
  return { output: `${header}\n\n${[...notes, body].filter(Boolean).join("\n")}`, count: entries.length }
}
