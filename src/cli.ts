import { existsSync } from "node:fs"
import {
  cleanupStaleCache,
  cleanupTestCheckerStaleCache,
  ensureCommentCheckerBinary,
  ensureTestCheckerBinary,
  getCachedBinaryPath,
  getCachedTestCheckerPath,
  getCommentCheckerVersionFromCachePath,
  getLatestCommentCheckerVersion,
  getLatestTestCheckerVersion,
  getPreferredCommentCheckerVersionSync,
  getPreferredTestCheckerVersionSync,
  getTestCheckerVersionFromCachePath,
} from "./downloader"
import { runProcess } from "./core/runner"
import { createDebugLog, commentDebugEnabled } from "./core/debug"
import { decodeXml, parseXmlAttributes, summaryFrom } from "./core/text"
import type { MinConfidence, StripPolicy } from "./core/config"
import type { ExtractedChange } from "./core/diff"
import { COMMENT_CHECKER_EVENT, REMOVAL_MIN_VERSIONS } from "./constants"
import type { CheckResult, HookInput, TestCheckerFinding, TestCheckerResult } from "./types"

const debugLog = createDebugLog("comment-checker:cli", commentDebugEnabled())

// Builds the comment-checker hook payload. Shared by the live hook, the audit
// and the CI check so the event name and shape stay in one place.
export function commentHookInput(options: {
  sessionID: string
  toolName: string
  cwd: string
  toolInput: HookInput["tool_input"]
}): HookInput {
  return {
    session_id: options.sessionID,
    tool_name: options.toolName,
    transcript_path: "",
    cwd: options.cwd,
    hook_event_name: COMMENT_CHECKER_EVENT,
    tool_input: options.toolInput,
  }
}

export function testCheckerHookInput(options: {
  sessionID: string
  toolName: string
  cwd: string
  isTestFile: boolean
  toolInput: HookInput["tool_input"]
}): HookInput {
  return {
    session_id: options.sessionID,
    tool_name: options.toolName,
    transcript_path: "",
    cwd: options.cwd,
    hook_event_name: COMMENT_CHECKER_EVENT,
    is_test_file: options.isTestFile,
    tool_input: options.toolInput,
  }
}

export function changeTestCheckerHookInput(
  change: Pick<ExtractedChange, "filePath" | "isNew" | "oldText" | "newText">,
  options: { sessionID: string; cwd: string; isTestFile: boolean },
): HookInput {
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
  return testCheckerHookInput({
    sessionID: options.sessionID,
    toolName,
    cwd: options.cwd,
    isTestFile: options.isTestFile,
    toolInput,
  })
}

interface BinaryResolverSpec {
  label: string
  preferredVersionSync: () => string | null
  cachedPathFor: (version: string) => string | null
  latestVersion: () => Promise<string | null>
  ensure: (version: string) => Promise<string | null>
  cleanupStale: (version: string) => void
}

interface BinaryResolver {
  findSync: () => string | null
  getPath: () => Promise<string | null>
  getPathSync: () => string | null
  startBackgroundInit: () => void
}

// Concurrent hook calls share one download: the resolved path and the in-flight
// init both live per binary for the process lifetime.
function createBinaryResolver(spec: BinaryResolverSpec): BinaryResolver {
  let resolvedPath: string | null = null
  let initPromise: Promise<string | null> | null = null

  function findSync(): string | null {
    const version = spec.preferredVersionSync()
    if (!version) {
      debugLog(`cannot resolve a ${spec.label} version; binary unavailable`)
      return null
    }

    const cachedPath = spec.cachedPathFor(version)
    if (cachedPath) {
      debugLog(`found ${spec.label} in cache:`, cachedPath)
      spec.cleanupStale(version)
      return cachedPath
    }

    debugLog(`no ${spec.label} binary found in known locations`)
    return null
  }

  async function getPath(): Promise<string | null> {
    if (resolvedPath !== null) {
      return resolvedPath
    }

    if (initPromise) {
      return initPromise
    }

    initPromise = (async () => {
      const cachedPath = findSync()
      if (cachedPath && existsSync(cachedPath)) {
        resolvedPath = cachedPath
        debugLog(`using sync-resolved ${spec.label} path:`, cachedPath)
        return cachedPath
      }

      const version = await spec.latestVersion()
      if (!version) {
        debugLog(`cannot resolve a ${spec.label} version; binary unavailable`)
        return null
      }

      const syncPath = findSync()
      if (syncPath && existsSync(syncPath)) {
        resolvedPath = syncPath
        debugLog(`using sync-resolved ${spec.label} path:`, syncPath)
        return syncPath
      }

      debugLog(`triggering lazy ${spec.label} download...`)
      const downloadedPath = await spec.ensure(version)
      if (downloadedPath) {
        resolvedPath = downloadedPath
        debugLog(`using downloaded ${spec.label} path:`, downloadedPath)
        return downloadedPath
      }

      debugLog(`no ${spec.label} binary available`)
      return null
    })()

    return initPromise
  }

  function getPathSync(): string | null {
    return resolvedPath ?? findSync()
  }

  function startBackgroundInit(): void {
    if (initPromise) return
    initPromise = getPath()
    initPromise.then(path => {
      debugLog(`${spec.label} background init complete:`, path || "no binary")
    }).catch(err => {
      debugLog(`${spec.label} background init error:`, err)
    })
  }

  return { findSync, getPath, getPathSync, startBackgroundInit }
}

const commentCheckerResolver = createBinaryResolver({
  label: "comment-checker",
  preferredVersionSync: getPreferredCommentCheckerVersionSync,
  cachedPathFor: version => getCachedBinaryPath(version),
  latestVersion: getLatestCommentCheckerVersion,
  ensure: version => ensureCommentCheckerBinary(version),
  cleanupStale: cleanupStaleCache,
})

// The test guard's binary. Unlike the comment-checker there is no npm
// package to source a version from: the latest-release redirect and the
// TEST_CHECKER_VERSION env override are the only sources.
const testCheckerResolver = createBinaryResolver({
  label: "test-checker",
  preferredVersionSync: getPreferredTestCheckerVersionSync,
  cachedPathFor: version => getCachedTestCheckerPath(version),
  latestVersion: getLatestTestCheckerVersion,
  ensure: version => ensureTestCheckerBinary(version),
  cleanupStale: cleanupTestCheckerStaleCache,
})

export function getCommentCheckerPath(): Promise<string | null> {
  return commentCheckerResolver.getPath()
}

export function getCommentCheckerPathSync(): string | null {
  return commentCheckerResolver.getPathSync()
}

export function startBackgroundInit(): void {
  commentCheckerResolver.startBackgroundInit()
}

export function getTestCheckerPath(): Promise<string | null> {
  return testCheckerResolver.getPath()
}

export function getTestCheckerPathSync(): string | null {
  return testCheckerResolver.getPathSync()
}

export function startTestCheckerBackgroundInit(): void {
  testCheckerResolver.startBackgroundInit()
}

export async function resolveTestCheckerPath(
  cliPath: string | undefined,
  syncPath: () => string | null = getTestCheckerPathSync,
  resolvePath: () => Promise<string | null> = getTestCheckerPath,
): Promise<string | null> {
  if (cliPath !== undefined) return cliPath
  const cached = syncPath()
  if (cached) return cached
  try {
    return await resolvePath()
  } catch {
    return null
  }
}

// The checkers only run a removal pass with `--strip`; `--propose` reports the
// planned removals instead, and `--strip-policy` is ignored without `--strip`.
interface RemovalOptions {
  strip?: boolean
  propose?: boolean
  stripPolicy?: StripPolicy
}

export interface RunOptions extends RemovalOptions {
  cliPath?: string
  prompt?: string
  timeoutMs?: number
  minConfidence?: MinConfidence
  // The version the plugin pinned for this binary. Defaults to the version
  // segment of a cache path; binaries resolved elsewhere are not checked.
  expectedVersion?: string
}

// First stderr line, for a compact "did not run" reason.
function firstLine(text: string): string {
  return text.trim().split("\n")[0]?.trim() ?? ""
}

function removalArgs(options: RemovalOptions): string[] {
  const args: string[] = []
  if (options.strip === true) {
    args.push("--strip")
  }
  if (options.propose === true) {
    args.push("--propose")
  }
  if (options.strip === true && options.stripPolicy !== undefined) {
    args.push("--strip-policy", options.stripPolicy)
  }
  return args
}

// One `--version` probe per binary path per process. The probe result never
// blocks a check on its own: an unreadable version is treated as "unknown".
const binaryVersionCache = new Map<string, string | null>()

export type CheckerBinaryName = keyof typeof REMOVAL_MIN_VERSIONS

async function readBinaryVersion(
  binaryPath: string,
  binaryName: string,
  timeoutMs?: number,
): Promise<string | null> {
  if (binaryVersionCache.has(binaryPath)) return binaryVersionCache.get(binaryPath) ?? null
  const outcome = await runProcess([binaryPath, "--version"], { timeoutMs })
  let version: string | null = null
  if (outcome !== "timeout" && outcome.exitCode === 0) {
    const match = outcome.stdout.trim().match(/^(\S+)\s+(\S+)$/)
    if (match && match[1] === binaryName) version = match[2] ?? null
  }
  binaryVersionCache.set(binaryPath, version)
  return version
}

function versionParts(version: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function versionAtLeast(actual: string, minimum: string): boolean {
  const a = versionParts(actual)
  const b = versionParts(minimum)
  if (!a || !b) return false
  if (a[0] !== b[0]) return a[0] > b[0]
  if (a[1] !== b[1]) return a[1] > b[1]
  return a[2] >= b[2]
}

export async function removalVersionReason(
  binaryPath: string,
  binaryName: CheckerBinaryName,
  timeoutMs?: number,
): Promise<string | null> {
  const minimum = REMOVAL_MIN_VERSIONS[binaryName]
  const actual = await readBinaryVersion(binaryPath, binaryName, timeoutMs)
  if (actual && versionAtLeast(actual, minimum)) return null
  return `removal pass needs ${binaryName} >= ${minimum} (found ${actual ?? "unknown"})`
}

// Returns a user-facing reason when the cached binary reports a version other
// than the one the plugin pinned, or null when it is unknown/fresh.
async function staleBinaryReason(
  binaryPath: string,
  binaryName: string,
  expectedVersion: string | null,
  timeoutMs: number | undefined,
): Promise<string | null> {
  if (!expectedVersion) return null
  const actual = await readBinaryVersion(binaryPath, binaryName, timeoutMs)
  if (!actual || actual === expectedVersion) return null
  return `cached ${binaryName} binary is ${actual} but the plugin expects ${expectedVersion}`
}

function didNotRunComment(reason: string): CheckResult {
  return { hasComments: false, message: "", didNotRun: { reason } }
}

async function binaryPreamble(options: {
  binaryName: CheckerBinaryName
  binaryPath: string | null
  expectedVersion?: string
  cacheVersion: (binaryPath: string) => string | null
  timeoutMs?: number
  removal?: boolean
}): Promise<{ binaryPath: string } | { reason: string }> {
  const { binaryPath, binaryName } = options
  if (!binaryPath) {
    debugLog(`${binaryName} binary not found`)
    return { reason: "binary not found" }
  }
  if (!existsSync(binaryPath)) {
    debugLog(`${binaryName} binary does not exist:`, binaryPath)
    return { reason: `binary not found at ${binaryPath}` }
  }
  const stale = await staleBinaryReason(
    binaryPath,
    binaryName,
    options.expectedVersion ?? options.cacheVersion(binaryPath),
    options.timeoutMs,
  )
  if (stale) {
    debugLog(stale)
    return { reason: stale }
  }
  if (options.removal) {
    const blocker = await removalVersionReason(binaryPath, binaryName, options.timeoutMs)
    if (blocker) {
      debugLog(blocker)
      return { reason: blocker }
    }
  }
  return { binaryPath }
}

export async function runCommentChecker(input: HookInput, options: RunOptions = {}): Promise<CheckResult> {
  const preamble = await binaryPreamble({
    binaryName: "comment-checker",
    binaryPath: options.cliPath ?? getCommentCheckerPathSync(),
    expectedVersion: options.expectedVersion,
    cacheVersion: getCommentCheckerVersionFromCachePath,
    timeoutMs: options.timeoutMs,
    removal: options.strip === true || options.propose === true,
  })
  if ("reason" in preamble) return didNotRunComment(preamble.reason)
  const { binaryPath } = preamble

  const jsonInput = JSON.stringify(input)
  debugLog("running comment-checker for", input.tool_name, input.tool_input.file_path ?? "", `${jsonInput.length} bytes`)

  const args = [binaryPath]
  if (options.prompt && options.prompt.trim().length > 0) {
    args.push("--prompt", options.prompt)
  }
  args.push(...removalArgs(options), ...minConfidenceArgs(options))

  const outcome = await runProcess(args, { stdin: jsonInput, timeoutMs: options.timeoutMs })
  if (outcome === "timeout") {
    debugLog("comment-checker abandoned after timeout or stream failure")
    return didNotRunComment("timed out or could not be spawned")
  }

  const { stdout, stderr, exitCode } = outcome
  debugLog("exit code:", exitCode, "stdout length:", stdout.length, "stderr length:", stderr.length)

  if (exitCode === 0) {
    const notice = parseSkippedNotice(stderr)
    return { hasComments: false, message: "", ...(notice ? { notice } : {}) }
  }

  if (exitCode === 2) {
    return { hasComments: true, message: stderr }
  }

  debugLog("unexpected exit code:", exitCode, "stderr:", firstLine(stderr))
  const detail = firstLine(stderr)
  return didNotRunComment(`exited with code ${exitCode}${detail ? `: ${detail}` : ""}`)
}

const CLEANUP_SUMMARY_MARKER = "[test-checker] cleanup pass"

export function parseWithheldNotice(stderr: string): string | undefined {
  const line = stderr.split("\n").find(entry => entry.startsWith("[test-checker] Withheld:"))
  return line?.trim()
}

export function parseCleanupSummary(stderr: string): string | undefined {
  return summaryFrom(stderr, CLEANUP_SUMMARY_MARKER)
}

const ROUTINE_SKIP = /^(?:Non-code|Non-test|No content|Unsupported tool|No file path)\b/

export function parseSkippedNotice(stderr: string): string | undefined {
  for (const raw of stderr.split("\n")) {
    const line = raw.trim()
    const marker = line.indexOf("Skipping:")
    if (marker < 0) continue
    const reason = line.slice(marker + "Skipping:".length).trim()
    if (reason.length === 0 || ROUTINE_SKIP.test(reason)) continue
    return line
  }
  return undefined
}

export interface RunTestOptions extends RemovalOptions {
  cliPath?: string
  timeoutMs?: number
  expectedVersion?: string
  minConfidence?: MinConfidence
}

function minConfidenceArgs(options: { minConfidence?: MinConfidence }): string[] {
  return options.minConfidence ? ["--min-confidence", options.minConfidence] : []
}

// Parses the `test-checker` findings XML from stderr:
//   <findings file="a.ts">
//     <finding line-number="2" rule="R" confidence="C">message</finding>
//   </findings>
// One block per file, possibly several. Returns null when nothing parses, so the
// caller reports did-not-run instead of a clean pass.
export function parseTestCheckerFindings(stderr: string, fallbackFile?: string): TestCheckerFinding[] | null {
  const findings: TestCheckerFinding[] = []
  const blockRegex = /<findings\b([^>]*)>([\s\S]*?)<\/findings>/g
  let block: RegExpExecArray | null
  while ((block = blockRegex.exec(stderr)) !== null) {
    const blockAttributes = parseXmlAttributes(block[1]!)
    const file = blockAttributes.file && blockAttributes.file.length > 0 ? blockAttributes.file : fallbackFile ?? ""
    const body = block[2]!
    const findingRegex = /<finding\b([^>]*?)\/>|<finding\b([^>]*)>([\s\S]*?)<\/finding>/g
    let finding: RegExpExecArray | null
    while ((finding = findingRegex.exec(body)) !== null) {
      const attributes = parseXmlAttributes(finding[1] ?? finding[2] ?? "")
      const rule = attributes.rule
      if (!rule || rule.length === 0) continue
      const lineValue = Number(attributes["line-number"])
      const message = finding[3] !== undefined ? decodeXml(finding[3]).trim() : ""
      const confidence = attributes.confidence
      findings.push({
        file,
        line: Number.isFinite(lineValue) ? lineValue : 0,
        rule,
        message,
        ...(confidence ? { confidence } : {}),
      })
    }
  }
  return findings.length > 0 ? findings : null
}

// Runs the test-checker binary on a hook payload.
//
//   exit 0 -> findings []  (clean)
//   exit 2 -> findings     (the `<findings>` XML on stderr, mapped to the
//                           test-guard shape); if nothing parses, did-not-run
//   spawn/ENOENT/timeout/other exit -> did-not-run, so the caller can say so
//                           instead of reporting a silent "no findings"
export async function runTestChecker(input: HookInput, options: RunTestOptions = {}): Promise<TestCheckerResult> {
  const resolvedPath = await resolveTestCheckerPath(options.cliPath)
  const preamble = await binaryPreamble({
    binaryName: "test-checker",
    binaryPath: resolvedPath,
    expectedVersion: options.expectedVersion,
    cacheVersion: getTestCheckerVersionFromCachePath,
    timeoutMs: options.timeoutMs,
    removal: options.strip === true || options.propose === true,
  })
  if ("reason" in preamble) return { kind: "did-not-run", reason: preamble.reason }
  const { binaryPath } = preamble

  const jsonInput = JSON.stringify(input)
  debugLog("running test-checker for", input.tool_name, input.tool_input.file_path ?? "", `${jsonInput.length} bytes`)

  const args = [binaryPath, ...removalArgs(options), ...minConfidenceArgs(options)]
  const outcome = await runProcess(args, { stdin: jsonInput, timeoutMs: options.timeoutMs })
  if (outcome === "timeout") {
    debugLog("test-checker abandoned after timeout or stream failure")
    return { kind: "did-not-run", reason: "timed out or could not be spawned" }
  }

  const { stdout, stderr, exitCode } = outcome
  debugLog("test-checker exit code:", exitCode, "stdout length:", stdout.length, "stderr length:", stderr.length)

  if (exitCode === 0) return findingsResult([], stderr)
  if (exitCode !== 2) {
    debugLog("unexpected test-checker exit code:", exitCode, "stderr:", firstLine(stderr))
    const detail = firstLine(stderr)
    return { kind: "did-not-run", reason: `exited with code ${exitCode}${detail ? `: ${detail}` : ""}` }
  }

  const findings = parseTestCheckerFindings(stderr, input.tool_input.file_path)
  if (findings === null) {
    debugLog("no parseable <finding> in test-checker stderr")
    return { kind: "did-not-run", reason: "exited with code 2 but output could not be parsed" }
  }
  return findingsResult(findings, stderr)
}

function findingsResult(findings: TestCheckerFinding[], stderr: string): TestCheckerResult {
  const summary = parseCleanupSummary(stderr)
  const withheld = parseWithheldNotice(stderr)
  const skipped = parseSkippedNotice(stderr)
  return {
    kind: "findings",
    findings,
    ...(summary ? { summary } : {}),
    ...(withheld ? { withheld } : {}),
    ...(skipped ? { skipped } : {}),
  }
}
