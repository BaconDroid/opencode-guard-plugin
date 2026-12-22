import { spawn } from "bun"
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { isAbsolute, join, relative, sep } from "node:path"
import { homedir } from "node:os"
import { createDebugLog, commentDebugEnabled } from "./core/debug"
import { COMMENT_CHECKER_BINARY_NAME, COMMENT_CHECKER_FALLBACK_VERSION } from "./constants"

const debugLog = createDebugLog("comment-checker:downloader", commentDebugEnabled())

const LATEST_TTL_MS = 24 * 60 * 60 * 1000
const LATEST_FETCH_TIMEOUT_MS = 5_000
const LATEST_CACHE_FILE = "latest.json"

interface PlatformInfo {
  os: string
  arch: string
  ext: "tar.gz" | "zip"
}

const PLATFORM_MAP: Record<string, PlatformInfo> = {
  "darwin-arm64": { os: "darwin", arch: "arm64", ext: "tar.gz" },
  "darwin-x64": { os: "darwin", arch: "amd64", ext: "tar.gz" },
  "linux-arm64": { os: "linux", arch: "arm64", ext: "tar.gz" },
  "linux-x64": { os: "linux", arch: "amd64", ext: "tar.gz" },
  "win32-x64": { os: "windows", arch: "amd64", ext: "zip" },
}

interface BinarySpec {
  // Release asset prefix, cache-path segment and log subject.
  label: string
  repo: string
  // The engines use separate subdirectories so one engine's stale-cache
  // cleanup can never remove the other's binary.
  cacheSubdir: string
  binaryName: () => string
  versionEnvVar?: string
  // Absent means the download is refused when nothing resolves a version,
  // rather than fetching a stale binary.
  fallbackVersion?: string
  disabledHint: string
}

const COMMENT_CHECKER_SPEC: BinarySpec = {
  label: "comment-checker",
  repo: "BaconDroid/comment-checker",
  cacheSubdir: "bin",
  binaryName: () => COMMENT_CHECKER_BINARY_NAME,
  fallbackVersion: COMMENT_CHECKER_FALLBACK_VERSION,
  disabledHint: "Comment checking disabled.",
}

// The test-checker has no npm package, so `TEST_CHECKER_VERSION` is its only
// sync version source and there is no fallback version to download.
const TEST_CHECKER_SPEC: BinarySpec = {
  label: "test-checker",
  repo: "BaconDroid/test-checker",
  cacheSubdir: "test-checker",
  binaryName: () => getTestCheckerBinaryName(),
  versionEnvVar: "TEST_CHECKER_VERSION",
  disabledHint: "Test checking disabled.",
}

function getPluginCacheRoot(): string {
  const xdgCache = process.env.XDG_CACHE_HOME
  const base = xdgCache || join(homedir(), ".cache")
  return join(base, "opencode-guard-plugin")
}

function cacheDirFor(spec: BinarySpec): string {
  return join(getPluginCacheRoot(), spec.cacheSubdir)
}

export function getCacheDir(): string {
  return cacheDirFor(COMMENT_CHECKER_SPEC)
}

export function getTestCheckerCacheDir(): string {
  return cacheDirFor(TEST_CHECKER_SPEC)
}

export function getTestCheckerBinaryName(): string {
  return process.platform === "win32" ? "test-checker.exe" : "test-checker"
}

function getCachedBinaryPathFor(spec: BinarySpec, version?: string | null): string | null {
  if (!version) return null
  const binaryPath = join(cacheDirFor(spec), version, spec.binaryName())
  return existsSync(binaryPath) ? binaryPath : null
}

export function getCachedBinaryPath(version?: string | null): string | null {
  return getCachedBinaryPathFor(COMMENT_CHECKER_SPEC, version)
}

export function getCachedTestCheckerPath(version?: string | null): string | null {
  return getCachedBinaryPathFor(TEST_CHECKER_SPEC, version)
}

// The version segment of a cache path (`<cacheDir>/<version>/<binary>`), or
// null for a binary resolved outside the cache (e.g. a test `cliPath`). Used to
// compare the binary's own `--version` with the version the plugin pinned.
function getCachedVersionForPath(binaryPath: string, cacheDir: string): string | null {
  const rel = relative(cacheDir, binaryPath)
  if (rel.length === 0 || isAbsolute(rel) || rel.startsWith(`..${sep}`) || rel === "..") return null
  const segments = rel.split(sep)
  return segments.length >= 2 ? (segments[0] ?? null) : null
}

export function getCommentCheckerVersionFromCachePath(binaryPath: string): string | null {
  return getCachedVersionForPath(binaryPath, getCacheDir())
}

export function getTestCheckerVersionFromCachePath(binaryPath: string): string | null {
  return getCachedVersionForPath(binaryPath, getTestCheckerCacheDir())
}

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/

// A version becomes a cache path segment and part of the asset URL, so only a
// plain x.y.z passes; anything else could escape the cache directory.
function isPlainVersion(value: unknown): value is string {
  return typeof value === "string" && VERSION_PATTERN.test(value)
}

export function parseLatestTag(location: string | null): string | null {
  if (!location) return null
  const match = location.match(/\/tag\/v?(\d+\.\d+\.\d+)$/)
  return match ? match[1] : null
}

interface LatestCache {
  version: string
  checkedAt: number
}

function getLatestCachePath(spec: BinarySpec): string {
  return join(cacheDirFor(spec), LATEST_CACHE_FILE)
}

function readLatestCache(spec: BinarySpec): LatestCache | null {
  try {
    const parsed = JSON.parse(readFileSync(getLatestCachePath(spec), "utf8")) as Partial<LatestCache>
    if (isPlainVersion(parsed.version) && typeof parsed.checkedAt === "number") {
      return { version: parsed.version, checkedAt: parsed.checkedAt }
    }
  } catch {
    debugLog(`no ${spec.label} latest-version cache`)
  }
  return null
}

function writeLatestCache(spec: BinarySpec, version: string): void {
  try {
    const dir = cacheDirFor(spec)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(getLatestCachePath(spec), JSON.stringify({ version, checkedAt: Date.now() }))
  } catch (err) {
    debugLog(`failed to cache ${spec.label} latest version:`, err)
  }
}

function getPinnedVersion(spec: BinarySpec): string | null {
  if (!spec.versionEnvVar) return null
  const version = process.env[spec.versionEnvVar]?.trim()
  return isPlainVersion(version) ? version : null
}

function getPreferredVersionSyncFor(spec: BinarySpec): string | null {
  // An explicit env pin outranks a cached "latest" release.
  return getPinnedVersion(spec) ?? readLatestCache(spec)?.version ?? spec.fallbackVersion ?? null
}

export function getPreferredCommentCheckerVersionSync(): string {
  return getPreferredVersionSyncFor(COMMENT_CHECKER_SPEC) ?? COMMENT_CHECKER_FALLBACK_VERSION
}

export function getPreferredTestCheckerVersionSync(): string | null {
  return getPreferredVersionSyncFor(TEST_CHECKER_SPEC)
}

export function getTestCheckerVersion(): string | null {
  return getPinnedVersion(TEST_CHECKER_SPEC)
}

async function getLatestVersionFor(spec: BinarySpec): Promise<string | null> {
  const pinned = getPinnedVersion(spec)
  if (pinned) return pinned

  const cached = readLatestCache(spec)
  if (cached && Date.now() - cached.checkedAt < LATEST_TTL_MS) {
    return cached.version
  }

  try {
    const response = await fetch(`https://github.com/${spec.repo}/releases/latest`, {
      redirect: "manual",
      signal: AbortSignal.timeout(LATEST_FETCH_TIMEOUT_MS),
    })
    const version = parseLatestTag(response.headers.get("location"))
    if (version) {
      debugLog(`resolved latest ${spec.label} release:`, version)
      writeLatestCache(spec, version)
      return version
    }
    debugLog(`could not parse latest ${spec.label} release location:`, response.headers.get("location"))
  } catch (err) {
    debugLog(`failed to resolve latest ${spec.label} release:`, err)
  }

  if (cached) return cached.version
  return spec.fallbackVersion ?? null
}

export async function getLatestCommentCheckerVersion(): Promise<string> {
  return (await getLatestVersionFor(COMMENT_CHECKER_SPEC)) ?? COMMENT_CHECKER_FALLBACK_VERSION
}

export async function getLatestTestCheckerVersion(): Promise<string | null> {
  return getLatestVersionFor(TEST_CHECKER_SPEC)
}

function cleanupStaleCacheFor(spec: BinarySpec, version: string): void {
  const cacheDir = cacheDirFor(spec)
  let entries: string[]
  try {
    entries = readdirSync(cacheDir)
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry === version || entry === LATEST_CACHE_FILE) continue
    try {
      rmSync(join(cacheDir, entry), { recursive: true, force: true })
    } catch (err) {
      debugLog(`Failed to remove stale ${spec.label} cache entry:`, entry, err)
    }
  }
}

export function cleanupStaleCache(version: string): void {
  cleanupStaleCacheFor(COMMENT_CHECKER_SPEC, version)
}

export function cleanupTestCheckerStaleCache(version: string): void {
  cleanupStaleCacheFor(TEST_CHECKER_SPEC, version)
}

async function extractTarGz(archivePath: string, destDir: string): Promise<void> {
  debugLog("Extracting tar.gz:", archivePath, "to", destDir)

  const proc = spawn(["tar", "-xzf", archivePath, "-C", destDir], {
    stdout: "pipe",
    stderr: "pipe",
  })

  const exitCode = await proc.exited
  if (exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text()
    throw new Error(`tar extraction failed (exit ${exitCode}): ${stderr}`)
  }
}

async function extractZip(archivePath: string, destDir: string): Promise<void> {
  debugLog("Extracting zip:", archivePath, "to", destDir)

  const proc = process.platform === "win32"
    ? spawn(["powershell", "-command", `Expand-Archive -Path '${archivePath}' -DestinationPath '${destDir}' -Force`], {
        stdout: "pipe",
        stderr: "pipe",
      })
    : spawn(["unzip", "-o", archivePath, "-d", destDir], {
        stdout: "pipe",
        stderr: "pipe",
      })

  const exitCode = await proc.exited
  if (exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text()
    throw new Error(`zip extraction failed (exit ${exitCode}): ${stderr}`)
  }
}

function resolveDownloadVersion(spec: BinarySpec, versionOverride?: string): string | null {
  return versionOverride ?? getPinnedVersion(spec) ?? spec.fallbackVersion ?? null
}

async function downloadBinary(spec: BinarySpec, versionOverride?: string): Promise<string | null> {
  const platformKey = `${process.platform}-${process.arch}`
  const platformInfo = PLATFORM_MAP[platformKey]

  if (!platformInfo) {
    debugLog("Unsupported platform:", platformKey)
    return null
  }

  const version = resolveDownloadVersion(spec, versionOverride)
  if (!version) {
    debugLog(`Cannot resolve a ${spec.label} version; refusing to download a stale binary`)
    return null
  }

  const cacheDir = join(cacheDirFor(spec), version)
  const binaryPath = join(cacheDir, spec.binaryName())

  if (existsSync(binaryPath)) {
    debugLog("Binary already cached at:", binaryPath)
    return binaryPath
  }

  const { os, arch, ext } = platformInfo
  const assetName = `${spec.label}_v${version}_${os}_${arch}.${ext}`
  const downloadUrl = `https://github.com/${spec.repo}/releases/download/v${version}/${assetName}`

  debugLog("Downloading from:", downloadUrl)
  console.log(`[opencode-guard-plugin] Downloading ${spec.label} binary...`)

  try {
    if (!existsSync(cacheDir)) {
      mkdirSync(cacheDir, { recursive: true })
    }

    const response = await fetch(downloadUrl, { redirect: "follow" })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    }

    const archivePath = join(cacheDir, assetName)
    const arrayBuffer = await response.arrayBuffer()
    await Bun.write(archivePath, arrayBuffer)

    debugLog("Downloaded archive to:", archivePath)

    if (ext === "tar.gz") {
      await extractTarGz(archivePath, cacheDir)
    } else {
      await extractZip(archivePath, cacheDir)
    }

    if (existsSync(archivePath)) {
      unlinkSync(archivePath)
    }

    if (process.platform !== "win32" && existsSync(binaryPath)) {
      chmodSync(binaryPath, 0o755)
    }

    debugLog("Successfully downloaded binary to:", binaryPath)
    console.log(`[opencode-guard-plugin] ${spec.label} binary ready.`)

    cleanupStaleCacheFor(spec, version)

    return binaryPath
  } catch (err) {
    debugLog(`Failed to download ${spec.label}:`, err)
    console.error(`[opencode-guard-plugin] Failed to download ${spec.label}: ${err instanceof Error ? err.message : err}`)
    console.error(`[opencode-guard-plugin] ${spec.disabledHint}`)
    return null
  }
}

export function downloadCommentChecker(versionOverride?: string): Promise<string | null> {
  return downloadBinary(COMMENT_CHECKER_SPEC, versionOverride)
}

export function downloadTestChecker(versionOverride?: string): Promise<string | null> {
  return downloadBinary(TEST_CHECKER_SPEC, versionOverride)
}

async function ensureBinary(spec: BinarySpec, versionOverride?: string): Promise<string | null> {
  const version = versionOverride ?? (await getLatestVersionFor(spec))
  if (!version) return null

  const cachedPath = getCachedBinaryPathFor(spec, version)
  if (cachedPath) {
    debugLog(`Using cached ${spec.label} binary:`, cachedPath)
    cleanupStaleCacheFor(spec, version)
    return cachedPath
  }

  return downloadBinary(spec, version)
}

export function ensureCommentCheckerBinary(versionOverride?: string): Promise<string | null> {
  return ensureBinary(COMMENT_CHECKER_SPEC, versionOverride)
}

export function ensureTestCheckerBinary(versionOverride?: string): Promise<string | null> {
  return ensureBinary(TEST_CHECKER_SPEC, versionOverride)
}
