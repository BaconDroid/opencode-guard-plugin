// Read-only audit of comments and tests; never edits or logs content.

import { tool } from "@opencode-ai/plugin"
import { lstatSync, readdirSync, statSync } from "node:fs"
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { commentHookInput, getCommentCheckerPath, runCommentChecker, runTestChecker, testCheckerHookInput } from "./cli"
import type { TestCheckerRunner } from "./core/analyzer"
import { detectLanguage, isSupportedLanguage, readFileIfExists, type Language } from "./core/diff"
import type { ResolvedTestGuard } from "./core/dispatch"
import { matchesGlob } from "./core/glob"
import { tryResolveConfig } from "./core/guard-lifecycle"
import { appendSection, appendTable, decodeXml, parseXmlAttributes } from "./core/text"
import { detectTestCommand } from "./core/test-command"
import {
  PLACEHOLDER_PATTERN,
  isHarnessPath,
  isSelectedTestPath,
  isTestConfigPath,
  isTestFileForAnalysis,
} from "./rules/tests/patterns"
import type { TestCheckerResult } from "./types"

const EXCLUDED_DIRS = new Set(["node_modules", ".git", "dist", "build", "vendor", ".cache", "coverage"])
const SECRET_PATTERNS = [/(?:^|\/)\.env(?:\.|$)/, /\.pem$/, /\.key$/, /(?:^|\/)id_(?:rsa|ed25519)$/, /\.p12$/]
export const MAX_FILES = 500

export interface AuditFile {
  filePath: string
  display: string
  language: Language
  // Harness files are selected without language resolution but are not test files.
  isTestFile?: boolean
  testEligible?: boolean
}

export interface CommentFinding {
  filePath: string
  line: number
  action: "remove" | "adjust" | "keep"
  confidence: "high" | "medium" | "low"
  text: string
}

export interface TestAuditFinding extends CommentFinding {
  rule: string
}

export interface AuditReport {
  scope: string
  comments: CommentFinding[]
  tests: TestAuditFinding[]
  skipped: string[]
  didNotRun: string[]
  generatedAt: string
  truncated?: boolean
  testCommand?: string | null
}

export function isSecretFile(filePath: string): boolean {
  return SECRET_PATTERNS.some(pattern => pattern.test(filePath))
}

interface SkipEntry {
  path: string
  reason: string
  isDirectory: boolean
}

function formatSkip(entry: SkipEntry): string {
  return `${entry.path} (${entry.reason}; skipped)`
}

function describePath(root: string, candidate: string): string {
  const rel = relative(root, candidate)
  return rel.length > 0 && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) ? rel : candidate
}

function recordSkip(
  skipped: SkipEntry[] | undefined,
  root: string,
  candidate: string,
  reason: string,
  isDirectory: boolean,
): void {
  skipped?.push({ path: describePath(root, candidate), reason, isDirectory })
}

function isSymlinkDirectory(filePath: string): boolean {
  try {
    return statSync(filePath).isDirectory()
  } catch {
    return true
  }
}

const UTF8_STRICT = new TextDecoder("utf-8", { fatal: true })
const UTF8_LOSSY = new TextDecoder("utf-8")
const INVALID_UTF8_REASON = "invalid UTF-8 filename"
function recordInvalidPath(skipped: SkipEntry[] | undefined): void {
  skipped?.push({ path: "<invalid UTF-8 path>", reason: INVALID_UTF8_REASON, isDirectory: false })
}
function shouldReportInvalidPath(lossyRel: string, ignoredGlob: string | undefined, isDirectory: boolean): boolean {
  const relevant = ignoredGlob !== undefined && globRelevantSkippedPath(ignoredGlob, lossyRel, isDirectory)
  return isIgnoredPath(lossyRel) ? relevant : ignoredGlob === undefined || relevant
}
function rawEntryIsDirectory(dir: string, raw: Uint8Array): boolean {
  try {
    const base = dir.endsWith(sep) ? dir : dir + sep
    return lstatSync(Buffer.concat([Buffer.from(base), raw])).isDirectory()
  } catch {
    return false
  }
}
function walk(
  dir: string,
  out: string[],
  limit: number,
  skipped?: SkipEntry[],
  root: string = dir,
  ignoredGlob?: string,
  seen?: Set<string>,
): void {
  if (out.length >= limit) return
  let entries: string[]
  const invalidEntries: Uint8Array[] = []
  try {
    entries = []
    for (const raw of readdirSync(dir, { encoding: "buffer" })) {
      try {
        entries.push(UTF8_STRICT.decode(raw))
      } catch {
        invalidEntries.push(raw)
      }
    }
    entries.sort()
  } catch {
    recordSkip(skipped, root, dir, "unreadable directory", true)
    return
  }
  for (const raw of invalidEntries) {
    const lossyRel = describePath(root, join(dir, UTF8_LOSSY.decode(raw)))
    const isDirectory = rawEntryIsDirectory(dir, raw)
    if (shouldReportInvalidPath(lossyRel, ignoredGlob, isDirectory)) recordInvalidPath(skipped)
  }
  for (const entry of entries) {
    if (out.length >= limit) return
    const hidden = entry.startsWith(".") && entry !== ".env.example"
    if (hidden && !ignoredGlob) continue
    const full = join(dir, entry)
    let stat
    try {
      stat = lstatSync(full)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        recordSkip(skipped, root, full, "unreadable path", true)
      }
      continue
    }
    if (stat.isSymbolicLink()) {
      recordSkip(skipped, root, full, "symlink", isSymlinkDirectory(full))
      continue
    }
    if (stat.isDirectory() || hidden) {
      const excluded = hidden || (stat.isDirectory() && EXCLUDED_DIRS.has(entry))
      if (excluded) {
        if (ignoredGlob && globRelevantSkippedPath(ignoredGlob, describePath(root, full), stat.isDirectory())) {
          recordSkip(skipped, root, full, "excluded or hidden path", stat.isDirectory())
        }
        continue
      }
    }
    if (stat.isDirectory()) walk(full, out, limit, skipped, root, ignoredGlob, seen)
    else if (stat.isFile()) {
      if (seen?.has(full)) continue
      out.push(full)
      seen?.add(full)
    }
  }
}

function isWithinDirectory(directory: string, candidate: string): string | undefined {
  const rel = relative(directory, candidate)
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined
  return rel
}

// Reject symlinked or outside paths before reading; missing paths stay eligible for reporting.
function pathRejectionReason(directory: string, candidate: string): string | undefined {
  const rel = isWithinDirectory(directory, candidate)
  if (rel === undefined) return "outside repository"
  if (rel.length === 0) return undefined
  let current = directory
  const segments = rel.split(sep)
  for (let i = 0; i < segments.length; i++) {
    current = join(current, segments[i]!)
    let stat
    try {
      stat = lstatSync(current)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
      return "unreadable path"
    }
    if (stat.isSymbolicLink()) return "symlink"
    if (i < segments.length - 1 && !stat.isDirectory()) return "path ancestor is not a directory"
  }
  return undefined
}

function isIgnoredPath(relPath: string, isDirectory = false): boolean {
  const segments = relPath.replace(/\\/g, "/").split("/")
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index]!
    const last = index === segments.length - 1
    if ((!last || isDirectory) && EXCLUDED_DIRS.has(segment)) return true
    if (segment.startsWith(".") && !(segment === ".env.example" && last && !isDirectory)) return true
  }
  return false
}
function splitNulEntries(data: Uint8Array): Uint8Array[] {
  const entries: Uint8Array[] = []
  let start = 0
  for (let index = 0; index <= data.length; index++) {
    if (index < data.length && data[index] !== 0) continue
    if (index > start) entries.push(data.subarray(start, index))
    start = index + 1
  }
  return entries
}
interface TrackedEntry {
  raw: Uint8Array
  line?: string
}

function readGitTrackedEntries(directory: string): TrackedEntry[] | undefined {
  try {
    const result = Bun.spawnSync(["git", "ls-files", "-z"], { cwd: directory, stdout: "pipe", stderr: "ignore" })
    if (result.exitCode !== 0) return undefined
    return splitNulEntries(result.stdout).map(raw => {
      try {
        return { raw, line: UTF8_STRICT.decode(raw) }
      } catch {
        return { raw }
      }
    })
  } catch {
    return undefined
  }
}

function collectTrackedFiles(
  directory: string,
  entries: TrackedEntry[],
  skipped: SkipEntry[] | undefined,
  options: {
    ignoredGlob?: string
    match?: (relPath: string) => boolean
    limit: number
    seen?: Set<string>
  },
): string[] {
  const files: string[] = []
  for (const entry of entries) {
    if (files.length >= options.limit) break
    if (entry.line === undefined) {
      if (shouldReportInvalidPath(UTF8_LOSSY.decode(entry.raw), options.ignoredGlob, false)) {
        recordInvalidPath(skipped)
      }
      continue
    }
    const filePath = join(directory, entry.line)
    const rel = describePath(directory, filePath)
    if (isIgnoredPath(rel)) {
      if (options.ignoredGlob && globRelevantSkippedPath(options.ignoredGlob, rel, false)) {
        recordSkip(skipped, directory, filePath, "excluded or hidden path", false)
      }
      continue
    }
    if (options.match && !options.match(rel)) continue
    if (options.seen?.has(filePath)) continue
    const issue = pathRejectionReason(directory, filePath)
    if (issue) {
      const isDirectory = issue === "symlink" ? isSymlinkDirectory(filePath) : true
      recordSkip(skipped, directory, filePath, issue, isDirectory)
      continue
    }
    try {
      if (lstatSync(filePath).isFile()) {
        files.push(filePath)
        options.seen?.add(filePath)
      } else recordSkip(skipped, directory, filePath, "not a regular file", true)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        files.push(filePath)
        options.seen?.add(filePath)
      } else recordSkip(skipped, directory, filePath, "unreadable path", true)
    }
  }
  return files
}

function globPatternCanMatchDescendant(patternSegments: string[], directorySegments: string[]): boolean {
  const match = (patternIndex: number, directoryIndex: number): boolean => {
    if (directoryIndex === directorySegments.length) return patternIndex < patternSegments.length
    if (patternIndex === patternSegments.length) return false
    const patternSegment = patternSegments[patternIndex]!
    if (patternSegment === "**") {
      return match(patternIndex + 1, directoryIndex) || match(patternIndex, directoryIndex + 1)
    }
    return (
      matchesGlob(patternSegment, directorySegments[directoryIndex]!) &&
      match(patternIndex + 1, directoryIndex + 1)
    )
  }
  return match(0, 0)
}

function globEmbeddedDoubleStar(pattern: string): boolean {
  return pattern.split("/").some(segment => segment !== "**" && segment.includes("**"))
}

function globWithinFixedPrefix(pattern: string, path: string): boolean {
  const wildcard = pattern.search(/[*?]/)
  const literal = wildcard === -1 ? pattern : pattern.slice(0, wildcard)
  const slash = literal.lastIndexOf("/")
  if (slash < 0) return true
  const prefix = literal.slice(0, slash + 1)
  const prefixDir = prefix.slice(0, -1)
  return path === prefixDir || path.startsWith(prefix) || prefix.startsWith(`${path}/`)
}

function globRelevantSkippedPath(pattern: string, path: string, isDirectory: boolean): boolean {
  const normalizedPattern = pattern.replace(/\\/g, "/")
  const normalizedPath = path.replace(/\\/g, "/")
  if (matchesGlob(normalizedPattern, normalizedPath)) return true
  if (!isDirectory) return false
  if (globEmbeddedDoubleStar(normalizedPattern)) return globWithinFixedPrefix(normalizedPattern, normalizedPath)
  return globPatternCanMatchDescendant(normalizedPattern.split("/"), normalizedPath.split("/"))
}

function normalizeGlobPattern(directory: string, entry: string): { pattern: string } | { reason: string } {
  if (entry.split(/[\\/]/).includes("..")) return { reason: "outside repository" }
  const abs = resolve(directory, entry)
  if (isWithinDirectory(directory, abs) === undefined) return { reason: "outside repository" }
  const issue = pathRejectionReason(directory, abs)
  if (issue) return { reason: issue }
  const pattern = relative(directory, abs).replace(/\\/g, "/")
  if (pattern.length === 0) return { reason: "outside repository" }
  return { pattern }
}
function globLiteralDirectoryPrefix(pattern: string): string | undefined {
  const wildcard = pattern.search(/[*?]/)
  if (wildcard === -1) return undefined
  const literal = pattern.slice(0, wildcard)
  const slash = literal.lastIndexOf("/")
  if (slash <= 0) return undefined
  return literal.slice(0, slash)
}

function checkGlobPrefix(
  directory: string,
  pattern: string,
  skipped: SkipEntry[],
): "stop" | undefined {
  const prefixRel = globLiteralDirectoryPrefix(pattern)
  if (!prefixRel) return undefined
  const prefixPath = join(directory, prefixRel)
  let stat
  try {
    stat = lstatSync(prefixPath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === "ENOENT") recordSkip(skipped, directory, prefixPath, "missing", true)
    else recordSkip(skipped, directory, prefixPath, "unreadable path", true)
    return "stop"
  }
  if (stat.isSymbolicLink()) {
    recordSkip(skipped, directory, prefixPath, "symlink", isSymlinkDirectory(prefixPath))
    return "stop"
  }
  if (!stat.isDirectory()) {
    recordSkip(skipped, directory, prefixPath, "path ancestor is not a directory", false)
    return "stop"
  }
  if (isIgnoredPath(prefixRel, true)) {
    recordSkip(skipped, directory, prefixPath, "excluded or hidden path", true)
  }
  return undefined
}

function expandGlobEntry(
  directory: string,
  pattern: string,
  skipped: SkipEntry[],
  limit: number,
  getTrackedEntries: () => TrackedEntry[] | undefined,
  seen: Set<string>,
): { files: string[]; capped: boolean } {
  limit = Math.max(0, limit)
  const localSkipped: SkipEntry[] = []
  const mergeSkipped = () => {
    const seenSkipped = new Set(skipped.map(formatSkip))
    for (const entry of localSkipped) {
      if (
        entry.reason !== INVALID_UTF8_REASON &&
        entry.path !== directory &&
        !globRelevantSkippedPath(pattern, entry.path, entry.isDirectory)
      ) {
        continue
      }
      const formatted = formatSkip(entry)
      if (seenSkipped.has(formatted)) continue
      seenSkipped.add(formatted)
      skipped.push(entry)
    }
  }
  if (checkGlobPrefix(directory, pattern, localSkipped) === "stop") {
    mergeSkipped()
    return { files: [], capped: false }
  }
  const tracked = getTrackedEntries()
  if (tracked) {
    const files = collectTrackedFiles(directory, tracked, localSkipped, {
      ignoredGlob: pattern,
      match: rel => matchesGlob(pattern, rel),
      limit,
      seen,
    })
    mergeSkipped()
    return { files, capped: false }
  }
  const candidates: string[] = []
  walk(directory, candidates, MAX_FILES + 1, localSkipped, directory, pattern)
  const capped = candidates.length > MAX_FILES
  const prefix = directory.endsWith(sep) ? directory : directory + sep
  const matched = candidates.filter(file => {
    const rel = file.startsWith(prefix) ? file.slice(prefix.length) : file
    return matchesGlob(pattern, rel.replace(/\\/g, "/")) && !seen.has(file)
  })
  const files = matched.slice(0, limit)
  for (const file of files) seen.add(file)
  mergeSkipped()
  return { files, capped }
}

export interface RepositoryFileList {
  files: string[]
  truncated: boolean
  skipped: string[]
}

export function enumerateRepositoryFiles(directory: string, paths: string[] | undefined): RepositoryFileList {
  const normalizedPaths = requirePathsArgument(paths)
  directory = resolve(directory)
  const collected: string[] = []
  const skipped: SkipEntry[] = []
  const limit = MAX_FILES + 1
  if (normalizedPaths) {
    let globCapped = false
    const seen = new Set<string>()
    let cachedTracked: TrackedEntry[] | undefined | null = null
    const getTrackedEntries = () => {
      if (cachedTracked === null) cachedTracked = readGitTrackedEntries(directory)
      return cachedTracked
    }
    for (const entry of normalizedPaths) {
      if (collected.length >= limit) break
      if (/[*?]/.test(entry)) {
        const normalized = normalizeGlobPattern(directory, entry)
        if ("reason" in normalized) {
          recordSkip(skipped, directory, resolve(directory, entry), normalized.reason, false)
          continue
        }
        const expanded = expandGlobEntry(
          directory,
          normalized.pattern,
          skipped,
          Math.max(0, limit - collected.length),
          getTrackedEntries,
          seen,
        )
        collected.push(...expanded.files)
        if (expanded.capped) globCapped = true
        if (collected.length >= limit) break
        continue
      }
      const abs = resolve(directory, entry)
      const issue = pathRejectionReason(directory, abs)
      if (issue) {
        recordSkip(skipped, directory, abs, issue, true)
        continue
      }
      try {
        const stat = lstatSync(abs)
        if (stat.isDirectory()) walk(abs, collected, limit, skipped, directory, undefined, seen)
        else if (stat.isFile()) {
          if (collected.length < limit && !seen.has(abs)) {
            seen.add(abs)
            collected.push(abs)
          }
        } else recordSkip(skipped, directory, abs, "not a regular file", true)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          recordSkip(skipped, directory, abs, "missing", false)
        } else {
          recordSkip(skipped, directory, abs, "unreadable path", true)
        }
      }
    }
    return {
      files: collected.slice(0, MAX_FILES),
      truncated: collected.length > MAX_FILES || globCapped,
      skipped: skipped.map(formatSkip),
    }
  }

  const trackedEntries = readGitTrackedEntries(directory)
  if (trackedEntries) {
    const tracked = collectTrackedFiles(directory, trackedEntries, skipped, { limit })
    return {
      files: tracked.slice(0, MAX_FILES),
      truncated: tracked.length > MAX_FILES,
      skipped: skipped.map(formatSkip),
    }
  }

  walk(directory, collected, limit, skipped, directory)
  return {
    files: collected.slice(0, MAX_FILES),
    truncated: collected.length > MAX_FILES,
    skipped: skipped.map(formatSkip),
  }
}

export function listRepositoryFiles(directory: string, paths: string[] | undefined): string[] {
  return enumerateRepositoryFiles(directory, paths).files
}

const COMMENT_BLOCK = /<comment\s+([^>]*)>([\s\S]*?)<\/comment>/g

export interface ParsedComment {
  line: number
  text: string
  reason?: string
  severity?: string
}

export function parseCommentsXml(xml: string): ParsedComment[] {
  const comments: ParsedComment[] = []
  const re = new RegExp(COMMENT_BLOCK.source, "g")
  let match: RegExpExecArray | null
  while ((match = re.exec(xml)) !== null) {
    const attributes = parseXmlAttributes(match[1]!)
    const line = Number(attributes["line-number"] ?? attributes.number)
    if (!Number.isFinite(line)) continue
    const reason = attributes.reason
    const severity = attributes.severity
    comments.push({
      line,
      text: decodeXml(match[2]!).trim(),
      ...(reason ? { reason } : {}),
      ...(severity ? { severity } : {}),
    })
  }
  return comments
}

export function classifyComment(comment: { text: string; reason?: string; severity?: string }): {
  action: CommentFinding["action"]
  confidence: CommentFinding["confidence"]
} {
  if (comment.text.trim().length === 0) return { action: "remove", confidence: "high" }
  const severity = (comment.severity ?? "").toLowerCase()
  if (severity === "high") return { action: "remove", confidence: "high" }
  if (severity === "medium") return { action: "adjust", confidence: "medium" }
  return { action: "remove", confidence: "low" }
}

function validExcerpt(text: string): boolean {
  return text.trim().length > 0 && !PLACEHOLDER_PATTERN.test(text.trim())
}

export async function auditTestFile(
  file: AuditFile,
  includeAdvisory: boolean,
  deps: TestAuditDeps = {},
): Promise<{ findings: TestAuditFinding[]; didNotRun?: string }> {
  const content = readFileIfExists(file.filePath)
  if (content === undefined) return { findings: [], didNotRun: "file is missing or unreadable" }
  const input = testCheckerHookInput({
    sessionID: "guard-audit",
    toolName: "Write",
    cwd: deps.directory ?? process.cwd(),
    isTestFile: file.isTestFile ?? true,
    toolInput: { file_path: file.filePath, content },
  })
  const runTest = deps.runTest ?? runTestChecker
  let outcome: TestCheckerResult
  try {
    outcome = await runTest(input, { minConfidence: includeAdvisory ? "low" : "medium" })
  } catch (error) {
    return { findings: [], didNotRun: error instanceof Error ? error.message : "test-checker failed" }
  }
  if (outcome.kind === "did-not-run") return { findings: [], didNotRun: outcome.reason }

  const findings: TestAuditFinding[] = []
  for (const finding of outcome.findings) {
    if (!validExcerpt(finding.message)) continue
    const confidence = finding.confidence === "high" || finding.confidence === "low" ? finding.confidence : "medium"
    findings.push({
      filePath: file.filePath,
      line: finding.line,
      rule: finding.rule,
      action: confidence === "high" ? "remove" : "adjust",
      confidence,
      text: finding.message,
    })
  }
  return { findings }
}

export interface CommentAuditDeps {
  directory?: string
  runCheck?: (filePath: string, content: string) => Promise<CheckOutcome>
}

export interface TestAuditDeps {
  directory?: string
  runTest?: TestCheckerRunner
}

export interface AuditDeps extends CommentAuditDeps, TestAuditDeps {}

// Keep did-not-run separate: an empty list would look like a clean file.
export interface CheckOutcome {
  findings: ParsedComment[]
  didNotRun?: string
}

async function defaultRunCheck(filePath: string, content: string, directory: string): Promise<CheckOutcome> {
  const cliPath = await getCommentCheckerPath()
  if (!cliPath) {
    return { findings: [], didNotRun: "comment-checker binary not found" }
  }
  const result = await runCommentChecker(
    commentHookInput({
      sessionID: "guard-audit",
      toolName: "Write",
      cwd: directory,
      toolInput: { file_path: filePath, content },
    }),
  )
  if (result.didNotRun) return { findings: [], didNotRun: result.didNotRun.reason }
  if (!result.hasComments) return { findings: [] }
  return { findings: parseCommentsXml(result.message) }
}

export async function auditComments(
  file: AuditFile,
  deps: CommentAuditDeps = {},
): Promise<{ findings: CommentFinding[]; didNotRun?: string }> {
  const content = readFileIfExists(file.filePath)
  if (content === undefined) return { findings: [], didNotRun: "file is missing or unreadable" }
  const directory = deps.directory ?? process.cwd()
  const runCheck =
    deps.runCheck ?? ((filePath: string, text: string) => defaultRunCheck(filePath, text, directory))
  let outcome: CheckOutcome
  try {
    outcome = await runCheck(file.filePath, content)
  } catch (error) {
    return { findings: [], didNotRun: error instanceof Error ? error.message : "checker failed" }
  }
  const findings: CommentFinding[] = []
  for (const comment of outcome.findings) {
    if (!validExcerpt(comment.text)) continue
    const { action, confidence } = classifyComment(comment)
    findings.push({ filePath: file.filePath, line: comment.line, action, confidence, text: comment.text })
  }
  return outcome.didNotRun ? { findings, didNotRun: outcome.didNotRun } : { findings }
}

export function renderAudit(
  report: AuditReport,
  format: "markdown" | "json" = "markdown",
  directory: string = process.cwd(),
): string {
  if (format === "json") return JSON.stringify(report, null, 2)

  const lines: string[] = []
  lines.push("# Test guard audit")
  lines.push("")
  lines.push(`Scope: ${report.scope} — generated ${report.generatedAt}`)
  if (report.testCommand) lines.push(`Test command: \`${report.testCommand}\``)
  if (report.truncated) lines.push(`Scope was truncated at the ${MAX_FILES}-file safety cap; results are incomplete.`)
  lines.push("")

  if (report.comments.length > 0) {
    appendTable(
      lines,
      "Comments",
      ["file:line", "action", "confidence", "excerpt"],
      report.comments.map(finding => [
        `${display(finding.filePath, directory)}:${finding.line}`,
        finding.action,
        finding.confidence,
        finding.text,
      ]),
    )
  }

  if (report.tests.length > 0) {
    appendTable(
      lines,
      "Tests",
      ["file:line", "rule", "action", "confidence", "excerpt"],
      report.tests.map(finding => [
        `${display(finding.filePath, directory)}:${finding.line}`,
        finding.rule,
        finding.action,
        finding.confidence,
        finding.text,
      ]),
    )
  }

  appendSection(
    lines,
    "Skipped",
    report.skipped.map(skipped => `- ${skipped}`),
  )

  appendSection(
    lines,
    "Did not run",
    report.didNotRun.map(reason => `- ${reason}`),
  )
  if (report.didNotRun.length > 0) {
    lines.push("Nothing below is evidence of a clean file: the check never ran.")
    lines.push("")
  }

  if (report.comments.length === 0 && report.tests.length === 0) {
    lines.push(
      report.didNotRun.length > 0
        ? "No findings, but the check did not run - see Did not run above."
        : report.truncated
          ? "No findings in the truncated file subset; the scope is incomplete."
          : report.skipped.length > 0
            ? "No findings in the files checked; see Skipped above."
            : "No findings. Nothing to clean up.",
    )
  } else {
    const high = [...report.comments, ...report.tests].filter(finding => finding.confidence === "high")
    if (high.length === 0) {
      lines.push("")
      lines.push(
        "No high-confidence cleanup: everything listed is advisory. If none of it changes the cost",
      )
      lines.push("of the next edit, leave it alone rather than tidying for its own sake.")
    }
  }

  return lines.join("\n")
}

function display(filePath: string, directory: string): string {
  return relative(directory, filePath) || filePath
}

export interface AuditRunOptions {
  scope: "comments" | "tests" | "both"
  paths?: string[]
  format?: "markdown" | "json"
  includeAdvisory?: boolean
  directory: string
  getConfig: () => ResolvedTestGuard
}

export async function runAudit(options: AuditRunOptions, deps: AuditDeps = {}): Promise<string> {
  const paths = requirePathsArgument(options.paths)
  const scope = options.scope ?? "both"
  const format = options.format ?? "markdown"
  const includeAdvisory = options.includeAdvisory ?? false
  const config = tryResolveConfig(options.getConfig)

  const testPatterns = config?.testPatterns ?? []
  const { files, truncated, skipped } = enumerateRepositoryFiles(options.directory, paths)

  const audited: AuditFile[] = []
  for (const filePath of files) {
    if (isSecretFile(filePath)) {
      skipped.push(`${display(filePath, options.directory)} (secret file pattern)`)
      continue
    }
    const language = detectLanguage(filePath)
    const commentEligible = isSupportedLanguage(language)
    const nonTestGate = isHarnessPath(filePath) || isTestConfigPath(filePath)
    const testEligible = scope !== "comments" && isSelectedTestPath(filePath, testPatterns)
    if (!commentEligible && !(nonTestGate && testEligible)) continue
    audited.push({
      filePath,
      display: display(filePath, options.directory),
      language,
      isTestFile: isTestFileForAnalysis(filePath, testPatterns),
      testEligible,
    })
  }

  const comments: CommentFinding[] = []
  const tests: TestAuditFinding[] = []
  const didNotRun = new Set<string>()

  for (const file of audited) {
    try {
      if (scope === "comments" || scope === "both") {
        const outcome = await auditComments(file, { ...deps, directory: deps.directory ?? options.directory })
        comments.push(...outcome.findings)
        if (outcome.didNotRun) didNotRun.add(`${file.display}: ${outcome.didNotRun}`)
      }
      if ((scope === "tests" || scope === "both") && file.testEligible) {
        const outcome = await auditTestFile(file, includeAdvisory, {
          directory: options.directory,
          ...(deps.runTest ? { runTest: deps.runTest } : {}),
        })
        tests.push(...outcome.findings)
        if (outcome.didNotRun) didNotRun.add(`${file.display}: ${outcome.didNotRun}`)
      }
    } catch {
      skipped.push(`${file.display} (unparsable)`)
    }
  }

  return renderAudit(
    {
      scope,
      comments,
      tests,
      skipped,
      didNotRun: [...didNotRun],
      generatedAt: new Date().toISOString(),
      truncated,
      testCommand: config?.testCommand ?? detectTestCommand(options.directory),
    },
    format,
    options.directory,
  )
}

export function parsePathsArgument(paths: string[] | undefined): string[] | null | undefined {
  if (paths === undefined) return undefined
  const parsed = paths.map(path => path.trim()).filter(Boolean)
  return parsed.length > 0 ? parsed : null
}

export function requirePathsArgument(paths: string[] | undefined): string[] | undefined {
  const parsed = parsePathsArgument(paths)
  if (parsed === null) throw new Error("--paths requires at least one non-empty path")
  return parsed
}

export function createGuardAuditTool(options: {
  directory: string
  getConfig: () => ResolvedTestGuard
  deps?: AuditDeps
}) {
  return tool({
    description:
      "Read-only audit of existing comments and tests. Produces review data (markdown or json); never modifies files or applies its plan.",
    args: {
      scope: tool.schema.enum(["comments", "tests", "both"]).optional(),
      paths: tool.schema.array(tool.schema.string()).optional(),
      format: tool.schema.enum(["markdown", "json"]).optional(),
      include_advisory: tool.schema.boolean().optional(),
    },
    execute: async args =>
      runAudit(
        {
          scope: args.scope ?? "both",
          paths: args.paths,
          format: args.format,
          includeAdvisory: args.include_advisory,
          directory: options.directory,
          getConfig: options.getConfig,
        },
        options.deps,
      ),
  })
}

export const GUARD_AUDIT_COMMAND = {
  template:
    "Use the guard_audit tool to audit existing comments and tests in read-only mode. Treat findings as review data, re-read and verify each target, and get user authorization before any edit. Never auto-apply the plan.",
  description: "Audit existing comments and tests and produce a cleanup plan",
}
