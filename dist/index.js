// @bun
// src/index.ts
import { tool as tool3 } from "@opencode-ai/plugin";
import { Plugin } from "@opencode/plugin";
import { isAbsolute as isAbsolute3, join as join4 } from "path";

// src/constants.ts
var COMMENT_CHECKER_EVENT = "PostToolUse";
var APPLY_PATCH_TOOL_NAME = "apply_patch";
var DEFAULT_TRIGGER_TOOLS = ["write", "edit", "apply_patch"];
var DEFAULT_CLI_TIMEOUT_MS = 5000;
var DEFAULT_DEDUP_WINDOW_MS = 30000;
var COMMENT_CHECKER_BINARY_NAME = process.platform === "win32" ? "comment-checker.exe" : "comment-checker";
var COMMENT_CHECKER_FALLBACK_VERSION = "0.12.0";
var REMOVAL_MIN_VERSIONS = {
  "comment-checker": "0.11.0",
  "test-checker": "0.5.0"
};

// src/cli.ts
import { existsSync as existsSync2 } from "fs";

// src/downloader.ts
var {spawn } = globalThis.Bun;
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "fs";
import { isAbsolute, join, relative, sep } from "path";
import { homedir } from "os";

// src/core/debug.ts
function createDebugLog(prefix, enabled) {
  if (!enabled)
    return () => {};
  return (...args) => {
    const message = args.map((arg) => typeof arg === "object" ? JSON.stringify(arg, null, 2) : String(arg)).join(" ");
    process.stderr.write(`[${new Date().toISOString()}] [${prefix}] ${message}
`);
  };
}
function guardDebugEnabled() {
  return process.env.GUARD_DEBUG === "1";
}
function commentDebugEnabled() {
  return guardDebugEnabled() || process.env.COMMENT_CHECKER_DEBUG === "1";
}
function testDebugEnabled() {
  return guardDebugEnabled() || process.env.TEST_GUARD_DEBUG === "1" || process.env.COMMENT_CHECKER_DEBUG === "1";
}

// src/downloader.ts
var debugLog = createDebugLog("comment-checker:downloader", commentDebugEnabled());
var LATEST_TTL_MS = 24 * 60 * 60 * 1000;
var LATEST_FETCH_TIMEOUT_MS = 5000;
var LATEST_CACHE_FILE = "latest.json";
var PLATFORM_MAP = {
  "darwin-arm64": { os: "darwin", arch: "arm64", ext: "tar.gz" },
  "darwin-x64": { os: "darwin", arch: "amd64", ext: "tar.gz" },
  "linux-arm64": { os: "linux", arch: "arm64", ext: "tar.gz" },
  "linux-x64": { os: "linux", arch: "amd64", ext: "tar.gz" },
  "win32-x64": { os: "windows", arch: "amd64", ext: "zip" }
};
var COMMENT_CHECKER_SPEC = {
  label: "comment-checker",
  repo: "BaconDroid/comment-checker",
  cacheSubdir: "bin",
  binaryName: () => COMMENT_CHECKER_BINARY_NAME,
  fallbackVersion: COMMENT_CHECKER_FALLBACK_VERSION,
  disabledHint: "Comment checking disabled."
};
var TEST_CHECKER_SPEC = {
  label: "test-checker",
  repo: "BaconDroid/test-checker",
  cacheSubdir: "test-checker",
  binaryName: () => getTestCheckerBinaryName(),
  versionEnvVar: "TEST_CHECKER_VERSION",
  disabledHint: "Test checking disabled."
};
function getPluginCacheRoot() {
  const xdgCache = process.env.XDG_CACHE_HOME;
  const base = xdgCache || join(homedir(), ".cache");
  return join(base, "opencode-guard-plugin");
}
function cacheDirFor(spec) {
  return join(getPluginCacheRoot(), spec.cacheSubdir);
}
function getCacheDir() {
  return cacheDirFor(COMMENT_CHECKER_SPEC);
}
function getTestCheckerCacheDir() {
  return cacheDirFor(TEST_CHECKER_SPEC);
}
function getTestCheckerBinaryName() {
  return process.platform === "win32" ? "test-checker.exe" : "test-checker";
}
function getCachedBinaryPathFor(spec, version) {
  if (!version)
    return null;
  const binaryPath = join(cacheDirFor(spec), version, spec.binaryName());
  return existsSync(binaryPath) ? binaryPath : null;
}
function getCachedBinaryPath(version) {
  return getCachedBinaryPathFor(COMMENT_CHECKER_SPEC, version);
}
function getCachedTestCheckerPath(version) {
  return getCachedBinaryPathFor(TEST_CHECKER_SPEC, version);
}
function getCachedVersionForPath(binaryPath, cacheDir) {
  const rel = relative(cacheDir, binaryPath);
  if (rel.length === 0 || isAbsolute(rel) || rel.startsWith(`..${sep}`) || rel === "..")
    return null;
  const segments = rel.split(sep);
  return segments.length >= 2 ? segments[0] ?? null : null;
}
function getCommentCheckerVersionFromCachePath(binaryPath) {
  return getCachedVersionForPath(binaryPath, getCacheDir());
}
function getTestCheckerVersionFromCachePath(binaryPath) {
  return getCachedVersionForPath(binaryPath, getTestCheckerCacheDir());
}
var VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
function isPlainVersion(value) {
  return typeof value === "string" && VERSION_PATTERN.test(value);
}
function parseLatestTag(location) {
  if (!location)
    return null;
  const match = location.match(/\/tag\/v?(\d+\.\d+\.\d+)$/);
  return match ? match[1] : null;
}
function getLatestCachePath(spec) {
  return join(cacheDirFor(spec), LATEST_CACHE_FILE);
}
function readLatestCache(spec) {
  try {
    const parsed = JSON.parse(readFileSync(getLatestCachePath(spec), "utf8"));
    if (isPlainVersion(parsed.version) && typeof parsed.checkedAt === "number") {
      return { version: parsed.version, checkedAt: parsed.checkedAt };
    }
  } catch {
    debugLog(`no ${spec.label} latest-version cache`);
  }
  return null;
}
function writeLatestCache(spec, version) {
  try {
    const dir = cacheDirFor(spec);
    if (!existsSync(dir))
      mkdirSync(dir, { recursive: true });
    writeFileSync(getLatestCachePath(spec), JSON.stringify({ version, checkedAt: Date.now() }));
  } catch (err) {
    debugLog(`failed to cache ${spec.label} latest version:`, err);
  }
}
function getPinnedVersion(spec) {
  if (!spec.versionEnvVar)
    return null;
  const version = process.env[spec.versionEnvVar]?.trim();
  return isPlainVersion(version) ? version : null;
}
function getPreferredVersionSyncFor(spec) {
  return getPinnedVersion(spec) ?? readLatestCache(spec)?.version ?? spec.fallbackVersion ?? null;
}
function getPreferredCommentCheckerVersionSync() {
  return getPreferredVersionSyncFor(COMMENT_CHECKER_SPEC) ?? COMMENT_CHECKER_FALLBACK_VERSION;
}
function getPreferredTestCheckerVersionSync() {
  return getPreferredVersionSyncFor(TEST_CHECKER_SPEC);
}
async function getLatestVersionFor(spec) {
  const pinned = getPinnedVersion(spec);
  if (pinned)
    return pinned;
  const cached = readLatestCache(spec);
  if (cached && Date.now() - cached.checkedAt < LATEST_TTL_MS) {
    return cached.version;
  }
  try {
    const response = await fetch(`https://github.com/${spec.repo}/releases/latest`, {
      redirect: "manual",
      signal: AbortSignal.timeout(LATEST_FETCH_TIMEOUT_MS)
    });
    const version = parseLatestTag(response.headers.get("location"));
    if (version) {
      debugLog(`resolved latest ${spec.label} release:`, version);
      writeLatestCache(spec, version);
      return version;
    }
    debugLog(`could not parse latest ${spec.label} release location:`, response.headers.get("location"));
  } catch (err) {
    debugLog(`failed to resolve latest ${spec.label} release:`, err);
  }
  if (cached)
    return cached.version;
  return spec.fallbackVersion ?? null;
}
async function getLatestCommentCheckerVersion() {
  return await getLatestVersionFor(COMMENT_CHECKER_SPEC) ?? COMMENT_CHECKER_FALLBACK_VERSION;
}
async function getLatestTestCheckerVersion() {
  return getLatestVersionFor(TEST_CHECKER_SPEC);
}
function cleanupStaleCacheFor(spec, version) {
  const cacheDir = cacheDirFor(spec);
  let entries;
  try {
    entries = readdirSync(cacheDir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry === version || entry === LATEST_CACHE_FILE)
      continue;
    try {
      rmSync(join(cacheDir, entry), { recursive: true, force: true });
    } catch (err) {
      debugLog(`Failed to remove stale ${spec.label} cache entry:`, entry, err);
    }
  }
}
function cleanupStaleCache(version) {
  cleanupStaleCacheFor(COMMENT_CHECKER_SPEC, version);
}
function cleanupTestCheckerStaleCache(version) {
  cleanupStaleCacheFor(TEST_CHECKER_SPEC, version);
}
async function runExtraction(label, args) {
  const proc = spawn(args, {
    stdout: "pipe",
    stderr: "pipe"
  });
  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text();
    throw new Error(`${label} extraction failed (exit ${exitCode}): ${stderr}`);
  }
}
async function extractTarGz(archivePath, destDir) {
  debugLog("Extracting tar.gz:", archivePath, "to", destDir);
  await runExtraction("tar", ["tar", "-xzf", archivePath, "-C", destDir]);
}
async function extractZip(archivePath, destDir) {
  debugLog("Extracting zip:", archivePath, "to", destDir);
  const escape = (value) => value.replace(/'/g, "''");
  const args = process.platform === "win32" ? [
    "powershell",
    "-NoProfile",
    "-NonInteractive",
    "-command",
    `Expand-Archive -Path '${escape(archivePath)}' -DestinationPath '${escape(destDir)}' -Force`
  ] : ["unzip", "-o", archivePath, "-d", destDir];
  await runExtraction("zip", args);
}
function resolveDownloadVersion(spec, versionOverride) {
  return versionOverride ?? getPinnedVersion(spec) ?? spec.fallbackVersion ?? null;
}
async function downloadBinary(spec, versionOverride) {
  const platformKey = `${process.platform}-${process.arch}`;
  const platformInfo = PLATFORM_MAP[platformKey];
  if (!platformInfo) {
    debugLog("Unsupported platform:", platformKey);
    return null;
  }
  const version = resolveDownloadVersion(spec, versionOverride);
  if (!version) {
    debugLog(`Cannot resolve a ${spec.label} version; refusing to download a stale binary`);
    return null;
  }
  const cacheDir = join(cacheDirFor(spec), version);
  const binaryPath = join(cacheDir, spec.binaryName());
  if (existsSync(binaryPath)) {
    debugLog("Binary already cached at:", binaryPath);
    return binaryPath;
  }
  const { os, arch, ext } = platformInfo;
  const assetName = `${spec.label}_v${version}_${os}_${arch}.${ext}`;
  const downloadUrl = `https://github.com/${spec.repo}/releases/download/v${version}/${assetName}`;
  debugLog("Downloading from:", downloadUrl);
  console.log(`[opencode-guard-plugin] Downloading ${spec.label} binary...`);
  try {
    if (!existsSync(cacheDir)) {
      mkdirSync(cacheDir, { recursive: true });
    }
    const response = await fetch(downloadUrl, { redirect: "follow" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    const archivePath = join(cacheDir, assetName);
    const arrayBuffer = await response.arrayBuffer();
    await Bun.write(archivePath, arrayBuffer);
    debugLog("Downloaded archive to:", archivePath);
    if (ext === "tar.gz") {
      await extractTarGz(archivePath, cacheDir);
    } else {
      await extractZip(archivePath, cacheDir);
    }
    if (existsSync(archivePath)) {
      unlinkSync(archivePath);
    }
    if (process.platform !== "win32" && existsSync(binaryPath)) {
      chmodSync(binaryPath, 493);
    }
    debugLog("Successfully downloaded binary to:", binaryPath);
    console.log(`[opencode-guard-plugin] ${spec.label} binary ready.`);
    cleanupStaleCacheFor(spec, version);
    return binaryPath;
  } catch (err) {
    debugLog(`Failed to download ${spec.label}:`, err);
    console.error(`[opencode-guard-plugin] Failed to download ${spec.label}: ${err instanceof Error ? err.message : err}`);
    console.error(`[opencode-guard-plugin] ${spec.disabledHint}`);
    return null;
  }
}
async function ensureBinary(spec, versionOverride) {
  const version = versionOverride ?? await getLatestVersionFor(spec);
  if (!version)
    return null;
  const cachedPath = getCachedBinaryPathFor(spec, version);
  if (cachedPath) {
    debugLog(`Using cached ${spec.label} binary:`, cachedPath);
    cleanupStaleCacheFor(spec, version);
    return cachedPath;
  }
  return downloadBinary(spec, version);
}
function ensureCommentCheckerBinary(versionOverride) {
  return ensureBinary(COMMENT_CHECKER_SPEC, versionOverride);
}
function ensureTestCheckerBinary(versionOverride) {
  return ensureBinary(TEST_CHECKER_SPEC, versionOverride);
}

// src/core/runner.ts
var {spawn: spawn2 } = globalThis.Bun;
async function runProcess(args, options = {}) {
  const timeoutMs = options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_CLI_TIMEOUT_MS;
  try {
    const proc = spawn2(args, {
      stdin: options.stdin === undefined ? "ignore" : "pipe",
      stdout: "pipe",
      stderr: "pipe"
    });
    if (options.stdin !== undefined && proc.stdin) {
      proc.stdin.write(options.stdin);
      proc.stdin.end();
    }
    const outcome = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {}
        proc.stdout.cancel().catch(() => {});
        proc.stderr.cancel().catch(() => {});
        resolve("timeout");
      }, timeoutMs);
      (async () => {
        try {
          const stdout = await new Response(proc.stdout).text();
          const stderr = await new Response(proc.stderr).text();
          const exitCode = await proc.exited;
          clearTimeout(timer);
          resolve({ stdout, stderr, exitCode });
        } catch {
          clearTimeout(timer);
          resolve("timeout");
        }
      })();
    });
    return outcome;
  } catch {
    return "timeout";
  }
}

// src/core/text.ts
var TRUNCATED_CELL = 120;
function appendSection(lines, heading, bullets, intro) {
  if (bullets.length === 0)
    return;
  lines.push(`## ${heading}`, "");
  if (intro)
    lines.push(intro);
  lines.push(...bullets, "");
}
function appendTable(lines, heading, headers, rows) {
  lines.push(`## ${heading} (${rows.length})`, "");
  lines.push(`| ${headers.join(" | ")} |`);
  lines.push(`|${headers.map(() => "---").join("|")}|`);
  for (const row of rows)
    lines.push(`| ${row.map(escapeCell).join(" | ")} |`);
  lines.push("");
}
function summaryFrom(text, marker) {
  const index = text.indexOf(marker);
  if (index < 0)
    return;
  const summary = text.slice(index).trim();
  return summary.length > 0 ? summary : undefined;
}
function safeCodePoint(codePoint) {
  return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 1114111 ? String.fromCodePoint(codePoint) : "\uFFFD";
}
function decodeXml(value) {
  return value.replace(/&#x([0-9a-fA-F]+);/g, (_match, hex) => safeCodePoint(Number.parseInt(hex, 16))).replace(/&#(\d+);/g, (_match, dec) => safeCodePoint(Number.parseInt(dec, 10))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
function escapeCell(value) {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, TRUNCATED_CELL);
}
function parseXmlAttributes(attrText) {
  const attributes = {};
  const regex = /([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g;
  let match;
  while ((match = regex.exec(attrText)) !== null) {
    attributes[match[1]] = decodeXml(match[2]);
  }
  return attributes;
}

// src/cli.ts
var debugLog2 = createDebugLog("comment-checker:cli", commentDebugEnabled());
function commentHookInput(options) {
  return {
    session_id: options.sessionID,
    tool_name: options.toolName,
    transcript_path: "",
    cwd: options.cwd,
    hook_event_name: COMMENT_CHECKER_EVENT,
    tool_input: options.toolInput
  };
}
function testCheckerHookInput(options) {
  return {
    session_id: options.sessionID,
    tool_name: options.toolName,
    transcript_path: "",
    cwd: options.cwd,
    hook_event_name: COMMENT_CHECKER_EVENT,
    is_test_file: options.isTestFile,
    tool_input: options.toolInput
  };
}
function changeTestCheckerHookInput(change, options) {
  const toolInput = { file_path: change.filePath };
  let toolName;
  if (change.isNew) {
    toolName = "Write";
    toolInput.content = change.newText;
  } else {
    toolName = "Edit";
    toolInput.old_string = change.oldText;
    toolInput.new_string = change.newText;
  }
  return testCheckerHookInput({
    sessionID: options.sessionID,
    toolName,
    cwd: options.cwd,
    isTestFile: options.isTestFile,
    toolInput
  });
}
function createBinaryResolver(spec) {
  let resolvedPath = null;
  let initPromise = null;
  function findSync() {
    const version = spec.preferredVersionSync();
    if (!version) {
      debugLog2(`cannot resolve a ${spec.label} version; binary unavailable`);
      return null;
    }
    const cachedPath = spec.cachedPathFor(version);
    if (cachedPath) {
      debugLog2(`found ${spec.label} in cache:`, cachedPath);
      spec.cleanupStale(version);
      return cachedPath;
    }
    debugLog2(`no ${spec.label} binary found in known locations`);
    return null;
  }
  async function getPath() {
    if (resolvedPath !== null) {
      return resolvedPath;
    }
    if (initPromise) {
      return initPromise;
    }
    initPromise = (async () => {
      const cachedPath = findSync();
      if (cachedPath && existsSync2(cachedPath)) {
        resolvedPath = cachedPath;
        debugLog2(`using sync-resolved ${spec.label} path:`, cachedPath);
        return cachedPath;
      }
      const version = await spec.latestVersion();
      if (!version) {
        debugLog2(`cannot resolve a ${spec.label} version; binary unavailable`);
        return null;
      }
      const syncPath = findSync();
      if (syncPath && existsSync2(syncPath)) {
        resolvedPath = syncPath;
        debugLog2(`using sync-resolved ${spec.label} path:`, syncPath);
        return syncPath;
      }
      debugLog2(`triggering lazy ${spec.label} download...`);
      const downloadedPath = await spec.ensure(version);
      if (downloadedPath) {
        resolvedPath = downloadedPath;
        debugLog2(`using downloaded ${spec.label} path:`, downloadedPath);
        return downloadedPath;
      }
      debugLog2(`no ${spec.label} binary available`);
      return null;
    })();
    return initPromise;
  }
  function getPathSync() {
    return resolvedPath ?? findSync();
  }
  function startBackgroundInit() {
    if (initPromise)
      return;
    initPromise = getPath();
    initPromise.then((path) => {
      debugLog2(`${spec.label} background init complete:`, path || "no binary");
    }).catch((err) => {
      debugLog2(`${spec.label} background init error:`, err);
    });
  }
  return { findSync, getPath, getPathSync, startBackgroundInit };
}
var commentCheckerResolver = createBinaryResolver({
  label: "comment-checker",
  preferredVersionSync: getPreferredCommentCheckerVersionSync,
  cachedPathFor: (version) => getCachedBinaryPath(version),
  latestVersion: getLatestCommentCheckerVersion,
  ensure: (version) => ensureCommentCheckerBinary(version),
  cleanupStale: cleanupStaleCache
});
var testCheckerResolver = createBinaryResolver({
  label: "test-checker",
  preferredVersionSync: getPreferredTestCheckerVersionSync,
  cachedPathFor: (version) => getCachedTestCheckerPath(version),
  latestVersion: getLatestTestCheckerVersion,
  ensure: (version) => ensureTestCheckerBinary(version),
  cleanupStale: cleanupTestCheckerStaleCache
});
function getCommentCheckerPath() {
  return commentCheckerResolver.getPath();
}
function getCommentCheckerPathSync() {
  return commentCheckerResolver.getPathSync();
}
function startBackgroundInit() {
  commentCheckerResolver.startBackgroundInit();
}
function getTestCheckerPath() {
  return testCheckerResolver.getPath();
}
function getTestCheckerPathSync() {
  return testCheckerResolver.getPathSync();
}
function startTestCheckerBackgroundInit() {
  testCheckerResolver.startBackgroundInit();
}
async function resolveTestCheckerPath(cliPath, syncPath = getTestCheckerPathSync, resolvePath = getTestCheckerPath) {
  if (cliPath !== undefined)
    return cliPath;
  const cached = syncPath();
  if (cached)
    return cached;
  try {
    return await resolvePath();
  } catch {
    return null;
  }
}
function firstLine(text) {
  return text.trim().split(`
`)[0]?.trim() ?? "";
}
function removalArgs(options) {
  const args = [];
  if (options.strip === true) {
    args.push("--strip");
  }
  if (options.propose === true) {
    args.push("--propose");
  }
  if (options.strip === true && options.stripPolicy !== undefined) {
    args.push("--strip-policy", options.stripPolicy);
  }
  return args;
}
var binaryVersionCache = new Map;
async function readBinaryVersion(binaryPath, binaryName, timeoutMs) {
  if (binaryVersionCache.has(binaryPath))
    return binaryVersionCache.get(binaryPath) ?? null;
  const outcome = await runProcess([binaryPath, "--version"], { timeoutMs });
  let version = null;
  if (outcome !== "timeout" && outcome.exitCode === 0) {
    const match = outcome.stdout.trim().match(/^(\S+)\s+(\S+)$/);
    if (match && match[1] === binaryName)
      version = match[2] ?? null;
  }
  binaryVersionCache.set(binaryPath, version);
  return version;
}
function versionParts(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match)
    return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}
function versionAtLeast(actual, minimum) {
  const a = versionParts(actual);
  const b = versionParts(minimum);
  if (!a || !b)
    return false;
  if (a[0] !== b[0])
    return a[0] > b[0];
  if (a[1] !== b[1])
    return a[1] > b[1];
  return a[2] >= b[2];
}
async function removalVersionReason(binaryPath, binaryName, timeoutMs) {
  const minimum = REMOVAL_MIN_VERSIONS[binaryName];
  const actual = await readBinaryVersion(binaryPath, binaryName, timeoutMs);
  if (actual && versionAtLeast(actual, minimum))
    return null;
  return `removal pass needs ${binaryName} >= ${minimum} (found ${actual ?? "unknown"})`;
}
async function staleBinaryReason(binaryPath, binaryName, expectedVersion, timeoutMs) {
  if (!expectedVersion)
    return null;
  const actual = await readBinaryVersion(binaryPath, binaryName, timeoutMs);
  if (!actual || actual === expectedVersion)
    return null;
  return `cached ${binaryName} binary is ${actual} but the plugin expects ${expectedVersion}`;
}
function didNotRunComment(reason) {
  return { hasComments: false, message: "", didNotRun: { reason } };
}
async function binaryPreamble(options) {
  const { binaryPath, binaryName } = options;
  if (!binaryPath) {
    debugLog2(`${binaryName} binary not found`);
    return { reason: "binary not found" };
  }
  if (!existsSync2(binaryPath)) {
    debugLog2(`${binaryName} binary does not exist:`, binaryPath);
    return { reason: `binary not found at ${binaryPath}` };
  }
  const stale = await staleBinaryReason(binaryPath, binaryName, options.expectedVersion ?? options.cacheVersion(binaryPath), options.timeoutMs);
  if (stale) {
    debugLog2(stale);
    return { reason: stale };
  }
  if (options.removal) {
    const blocker = await removalVersionReason(binaryPath, binaryName, options.timeoutMs);
    if (blocker) {
      debugLog2(blocker);
      return { reason: blocker };
    }
  }
  return { binaryPath };
}
async function runCommentChecker(input, options = {}) {
  const preamble = await binaryPreamble({
    binaryName: "comment-checker",
    binaryPath: options.cliPath ?? getCommentCheckerPathSync(),
    expectedVersion: options.expectedVersion,
    cacheVersion: getCommentCheckerVersionFromCachePath,
    timeoutMs: options.timeoutMs,
    removal: options.strip === true || options.propose === true
  });
  if ("reason" in preamble)
    return didNotRunComment(preamble.reason);
  const { binaryPath } = preamble;
  const jsonInput = JSON.stringify(input);
  debugLog2("running comment-checker for", input.tool_name, input.tool_input.file_path ?? "", `${jsonInput.length} bytes`);
  const args = [binaryPath];
  if (options.prompt && options.prompt.trim().length > 0) {
    args.push("--prompt", options.prompt);
  }
  args.push(...removalArgs(options), ...minConfidenceArgs(options));
  const outcome = await runProcess(args, { stdin: jsonInput, timeoutMs: options.timeoutMs });
  if (outcome === "timeout") {
    debugLog2("comment-checker abandoned after timeout or stream failure");
    return didNotRunComment("timed out or could not be spawned");
  }
  const { stdout, stderr, exitCode } = outcome;
  debugLog2("exit code:", exitCode, "stdout length:", stdout.length, "stderr length:", stderr.length);
  if (exitCode === 0) {
    const notice = parseSkippedNotice(stderr);
    return { hasComments: false, message: "", ...notice ? { notice } : {} };
  }
  if (exitCode === 2) {
    return { hasComments: true, message: stderr };
  }
  debugLog2("unexpected exit code:", exitCode, "stderr:", firstLine(stderr));
  const detail = firstLine(stderr);
  return didNotRunComment(`exited with code ${exitCode}${detail ? `: ${detail}` : ""}`);
}
var CLEANUP_SUMMARY_MARKER = "[test-checker] cleanup pass";
function parseWithheldNotice(stderr) {
  const line = stderr.split(`
`).find((entry) => entry.startsWith("[test-checker] Withheld:"));
  return line?.trim();
}
function parseCleanupSummary(stderr) {
  return summaryFrom(stderr, CLEANUP_SUMMARY_MARKER);
}
var ROUTINE_SKIP = /^(?:Non-code|Non-test|No content|Unsupported tool|No file path)\b/;
function parseSkippedNotice(stderr) {
  for (const raw of stderr.split(`
`)) {
    const line = raw.trim();
    const marker = line.indexOf("Skipping:");
    if (marker < 0)
      continue;
    const reason = line.slice(marker + "Skipping:".length).trim();
    if (reason.length === 0 || ROUTINE_SKIP.test(reason))
      continue;
    return line;
  }
  return;
}
function minConfidenceArgs(options) {
  return options.minConfidence ? ["--min-confidence", options.minConfidence] : [];
}
function parseTestCheckerFindings(stderr, fallbackFile) {
  const findings = [];
  const blockRegex = /<findings\b([^>]*)>([\s\S]*?)<\/findings>/g;
  let block;
  while ((block = blockRegex.exec(stderr)) !== null) {
    const blockAttributes = parseXmlAttributes(block[1]);
    const file = blockAttributes.file && blockAttributes.file.length > 0 ? blockAttributes.file : fallbackFile ?? "";
    const body = block[2];
    const findingRegex = /<finding\b([^>]*?)\/>|<finding\b([^>]*)>([\s\S]*?)<\/finding>/g;
    let finding;
    while ((finding = findingRegex.exec(body)) !== null) {
      const attributes = parseXmlAttributes(finding[1] ?? finding[2] ?? "");
      const rule = attributes.rule;
      if (!rule || rule.length === 0)
        continue;
      const lineValue = Number(attributes["line-number"]);
      const message = finding[3] !== undefined ? decodeXml(finding[3]).trim() : "";
      const confidence = attributes.confidence;
      findings.push({
        file,
        line: Number.isFinite(lineValue) ? lineValue : 0,
        rule,
        message,
        ...confidence ? { confidence } : {}
      });
    }
  }
  return findings.length > 0 ? findings : null;
}
async function runTestChecker(input, options = {}) {
  const resolvedPath = await resolveTestCheckerPath(options.cliPath);
  const preamble = await binaryPreamble({
    binaryName: "test-checker",
    binaryPath: resolvedPath,
    expectedVersion: options.expectedVersion,
    cacheVersion: getTestCheckerVersionFromCachePath,
    timeoutMs: options.timeoutMs,
    removal: options.strip === true || options.propose === true
  });
  if ("reason" in preamble)
    return { kind: "did-not-run", reason: preamble.reason };
  const { binaryPath } = preamble;
  const jsonInput = JSON.stringify(input);
  debugLog2("running test-checker for", input.tool_name, input.tool_input.file_path ?? "", `${jsonInput.length} bytes`);
  const args = [binaryPath, ...removalArgs(options), ...minConfidenceArgs(options)];
  const outcome = await runProcess(args, { stdin: jsonInput, timeoutMs: options.timeoutMs });
  if (outcome === "timeout") {
    debugLog2("test-checker abandoned after timeout or stream failure");
    return { kind: "did-not-run", reason: "timed out or could not be spawned" };
  }
  const { stdout, stderr, exitCode } = outcome;
  debugLog2("test-checker exit code:", exitCode, "stdout length:", stdout.length, "stderr length:", stderr.length);
  if (exitCode === 0)
    return findingsResult([], stderr);
  if (exitCode !== 2) {
    debugLog2("unexpected test-checker exit code:", exitCode, "stderr:", firstLine(stderr));
    const detail = firstLine(stderr);
    return { kind: "did-not-run", reason: `exited with code ${exitCode}${detail ? `: ${detail}` : ""}` };
  }
  const findings = parseTestCheckerFindings(stderr, input.tool_input.file_path);
  if (findings === null) {
    debugLog2("no parseable <finding> in test-checker stderr");
    return { kind: "did-not-run", reason: "exited with code 2 but output could not be parsed" };
  }
  return findingsResult(findings, stderr);
}
function findingsResult(findings, stderr) {
  const summary = parseCleanupSummary(stderr);
  const withheld = parseWithheldNotice(stderr);
  const skipped = parseSkippedNotice(stderr);
  return {
    kind: "findings",
    findings,
    ...summary ? { summary } : {},
    ...withheld ? { withheld } : {},
    ...skipped ? { skipped } : {}
  };
}

// src/core/config.ts
function asEnum(value, allowed) {
  if (typeof value !== "string")
    return;
  const normalized = value.trim().toLowerCase();
  return allowed.find((entry) => entry === normalized);
}
function asStripPolicy(value) {
  return asEnum(value, ["conservative", "balanced", "aggressive"]);
}
function asMinConfidence(value) {
  return asEnum(value, ["low", "medium", "high"]);
}
function asFailureNotice(value) {
  return asEnum(value, ["once", "always", "off"]);
}
function asAutoFix(value) {
  return asEnum(value, ["off", "propose", "apply"]);
}
function asString(value) {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
function asCount(value, minimum) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : Number.NaN;
  return Number.isFinite(parsed) && parsed >= minimum ? Math.floor(parsed) : undefined;
}
function asList(value, normalize) {
  const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : undefined;
  if (!entries)
    return;
  const list = entries.filter((entry) => typeof entry === "string").map(normalize).filter((entry) => entry.length > 0);
  return list.length > 0 ? list : undefined;
}
function asTools(value) {
  return asList(value, (entry) => entry.trim().toLowerCase());
}
function asPatterns(value) {
  return asList(value, (entry) => entry.trim());
}
function asBoolean(value, fallback) {
  if (typeof value === "boolean")
    return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized))
      return true;
    if (["0", "false", "no", "off"].includes(normalized))
      return false;
  }
  if (typeof value === "number")
    return value !== 0;
  return fallback;
}
function asLevel(value) {
  return asEnum(value, ["off", "warn"]);
}
function resolveOption(coerce, envKey, key, inputs, legacyEnvKeys = []) {
  for (const candidate of [envKey, ...legacyEnvKeys]) {
    const resolved = coerce(process.env[candidate]);
    if (resolved !== undefined)
      return resolved;
  }
  return coerce(inputs.options?.[key]) ?? coerce(inputs.config?.[key]);
}
function resolveRuleConfig(schema, sources) {
  const optionsChecks = asRecord(sources.options?.checks);
  const configChecks = asRecord(sources.config?.checks);
  function explicitLevel(rule) {
    const envKey = `${sources.envPrefix}CHECK_${rule.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;
    return asLevel(process.env[envKey]) ?? asLevel(optionsChecks?.[rule]) ?? asLevel(configChecks?.[rule]);
  }
  const resolved = {};
  for (const [rule, fallback] of Object.entries(schema)) {
    resolved[rule] = explicitLevel(rule) ?? fallback;
  }
  for (const [legacy, targets] of Object.entries(sources.aliases ?? {})) {
    const level = explicitLevel(legacy);
    if (level === undefined)
      continue;
    for (const target of targets) {
      if (explicitLevel(target) === undefined)
        resolved[target] = level;
    }
  }
  return resolved;
}
function asRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return;
  return value;
}

// src/core/diff.ts
import { existsSync as existsSync3, readFileSync as readFileSync2 } from "fs";
// src/rules/test-guard/path-predicates.json
var path_predicates_default = {
  source: "BaconDroid/test-checker",
  ref: "7578c97fddec71043078c90b63745dd4e72f5b28",
  extension_languages: {
    ".bash": "bash",
    ".bats": "bash",
    ".c": "c",
    ".cc": "cpp",
    ".cjs": "javascript",
    ".cpp": "cpp",
    ".cs": "csharp",
    ".css": "css",
    ".cts": "typescript",
    ".cue": "cue",
    ".cxx": "cpp",
    ".dart": "dart",
    ".dockerfile": "dockerfile",
    ".elm": "elm",
    ".ex": "elixir",
    ".exs": "elixir",
    ".go": "go",
    ".gradle": "groovy",
    ".groovy": "groovy",
    ".h": "c",
    ".hcl": "hcl",
    ".hpp": "cpp",
    ".hs": "haskell",
    ".htm": "html",
    ".html": "html",
    ".hxx": "cpp",
    ".java": "java",
    ".js": "javascript",
    ".jsx": "javascript",
    ".kt": "kotlin",
    ".kts": "kotlin",
    ".lua": "lua",
    ".mjs": "javascript",
    ".ml": "ocaml",
    ".mts": "typescript",
    ".nix": "nix",
    ".php": "php",
    ".proto": "proto",
    ".py": "python",
    ".pyi": "python",
    ".pyw": "python",
    ".r": "r",
    ".rb": "ruby",
    ".rs": "rust",
    ".scala": "scala",
    ".sh": "bash",
    ".sql": "sql",
    ".svelte": "svelte",
    ".swift": "swift",
    ".toml": "toml",
    ".ts": "typescript",
    ".tsx": "tsx",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".zig": "zig"
  },
  extension_test_name_rules: [
    {
      extensions: [
        "java",
        "kt"
      ],
      filename_prefixes: [
        "test"
      ],
      filename_suffixes: [
        "test"
      ]
    }
  ],
  generated_from: "src/language.rs",
  harness_basenames: [
    "pytest.ini",
    "tox.ini",
    "conftest.py",
    "setup.cfg",
    "pyproject.toml",
    "package.json",
    "makefile",
    "codecov.yml",
    ".pre-commit-config.yaml"
  ],
  harness_filename_prefixes: [
    "jest.config",
    "vitest.config",
    "karma.conf",
    ".nycrc"
  ],
  harness_path_substrings: [
    ".github/workflows/",
    ".gitlab-ci",
    ".claude/settings",
    ".codex/",
    ".cursor/",
    ".husky/"
  ],
  sensitive_harness_basenames: [
    "pytest.ini",
    "tox.ini",
    "conftest.py",
    ".pre-commit-config.yaml"
  ],
  sensitive_harness_filename_prefixes: [
    "jest.config",
    "vitest.config"
  ],
  sensitive_harness_path_substrings: [
    ".github/workflows/",
    ".gitlab-ci",
    ".claude/settings",
    ".codex/",
    ".cursor/",
    ".husky/"
  ],
  test_filename_infixes: [
    "_test.",
    ".test.",
    ".spec.",
    "_spec."
  ],
  test_filename_prefixes: [
    "test_",
    "test-"
  ],
  test_path_segments: [
    "tests",
    "test",
    "__tests__",
    "spec",
    "specs"
  ]
};

// src/core/diff.ts
var EXTENSION_LANGUAGES = path_predicates_default.extension_languages;
var LANGUAGE_BY_PACK_NAME = {
  bash: "bash",
  c: "c",
  cpp: "cpp",
  csharp: "csharp",
  css: "css",
  cue: "cue",
  dart: "dart",
  dockerfile: "dockerfile",
  elixir: "elixir",
  elm: "elm",
  go: "go",
  groovy: "groovy",
  haskell: "haskell",
  hcl: "hcl",
  html: "html",
  java: "java",
  javascript: "js",
  kotlin: "kotlin",
  lua: "lua",
  nix: "nix",
  ocaml: "ocaml",
  php: "php",
  proto: "proto",
  python: "python",
  r: "r",
  ruby: "ruby",
  rust: "rust",
  scala: "scala",
  sql: "sql",
  svelte: "svelte",
  swift: "swift",
  toml: "toml",
  tsx: "ts",
  typescript: "ts",
  yaml: "yaml",
  zig: "zig"
};
function detectLanguage(filePath) {
  const normalized = filePath.replace(/\\/g, "/").toLowerCase();
  const file = normalized.split("/").pop() ?? "";
  const dot = file.lastIndexOf(".");
  const extension = dot >= 0 ? file.slice(dot) : `.${file.replace(/^\.+/, "")}`;
  const packName = EXTENSION_LANGUAGES[extension];
  if (!packName)
    return "unknown";
  return LANGUAGE_BY_PACK_NAME[packName] ?? "unknown";
}
function isSupportedLanguage(language) {
  return language !== "unknown";
}
function diffLines(oldText, newText) {
  const oldLines = oldText.length > 0 ? oldText.split(`
`) : [];
  const newLines = newText.length > 0 ? newText.split(`
`) : [];
  const oldCount = new Map;
  const newCount = new Map;
  for (const line of oldLines)
    oldCount.set(line, (oldCount.get(line) ?? 0) + 1);
  for (const line of newLines)
    newCount.set(line, (newCount.get(line) ?? 0) + 1);
  const added = [];
  const removed = [];
  for (const [line, count] of newCount) {
    const previous = oldCount.get(line) ?? 0;
    for (let i = 0;i < count - previous; i++)
      added.push(line);
  }
  for (const [line, count] of oldCount) {
    const next = newCount.get(line) ?? 0;
    for (let i = 0;i < count - next; i++)
      removed.push(line);
  }
  return { added, removed };
}
function extractChange(raw) {
  const { added, removed } = diffLines(raw.oldText, raw.newText);
  return {
    filePath: raw.filePath,
    oldText: raw.oldText,
    newText: raw.newText,
    addedLines: added,
    removedLines: removed,
    isNew: raw.isNew,
    isDelete: raw.isDelete,
    language: detectLanguage(raw.filePath)
  };
}
var LINE_COMMENT = {
  js: ["//"],
  ts: ["//"],
  python: ["#"],
  go: ["//"],
  rust: ["//"],
  ruby: ["#"],
  java: ["//"],
  php: ["//", "#"],
  csharp: ["//"],
  kotlin: ["//"],
  swift: ["//"],
  scala: ["//"],
  elixir: ["#"],
  lua: ["--"],
  nix: ["#"],
  c: ["//"],
  cpp: ["//"],
  groovy: ["//"],
  ocaml: ["(*"],
  elm: ["--"],
  bash: ["#"],
  css: ["/*"],
  cue: ["//"],
  dart: ["//"],
  dockerfile: ["#"],
  haskell: ["--"],
  hcl: ["//", "#"],
  html: ["<!--"],
  proto: ["//"],
  r: ["#"],
  sql: ["--"],
  svelte: ["//", "<!--"],
  toml: ["#"],
  yaml: ["#"],
  zig: ["//"],
  unknown: ["//", "#"]
};
function stripComments(text, language) {
  const markers = LINE_COMMENT[language] ?? ["//"];
  let out = text;
  out = out.replace(/\/\*[\s\S]*?\*\//g, "");
  if (language === "python") {
    out = out.replace(/"""[\s\S]*?"""/g, "");
    out = out.replace(/'''[\s\S]*?'''/g, "");
  }
  const lines = out.split(`
`);
  const stripped = lines.map((line) => {
    if (line.trimStart().startsWith("#!"))
      return "";
    let result = line;
    for (const marker of markers) {
      const index = findCommentIndex(result, marker);
      if (index >= 0) {
        result = result.slice(0, index);
        break;
      }
    }
    return result;
  });
  return stripped.join(`
`);
}
function findCommentIndex(line, marker) {
  let quote;
  for (let i = 0;i < line.length; i++) {
    const char = line[i];
    if (quote) {
      if (char === "\\") {
        i += 1;
        continue;
      }
      if (char === quote)
        quote = undefined;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (line.startsWith(marker, i))
      return i;
  }
  return -1;
}
function isCommentLine(line, language) {
  const trimmed = line.trim();
  if (trimmed.length === 0)
    return false;
  if (trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("*/"))
    return true;
  const markers = LINE_COMMENT[language] ?? ["//"];
  if (markers.some((marker) => trimmed.startsWith(marker)))
    return true;
  if (language === "python" && (trimmed.startsWith('"""') || trimmed.startsWith("'''")))
    return true;
  return false;
}
function stringValue(record, keys, requireNonEmpty) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && (!requireNonEmpty || value.length > 0))
      return value;
  }
  return;
}
function readString(record, ...keys) {
  return stringValue(record, keys, false);
}
function firstString(record, ...keys) {
  return stringValue(record, keys, true);
}
function readFileIfExists(filePath) {
  try {
    return existsSync3(filePath) ? readFileSync2(filePath, "utf8") : undefined;
  } catch {
    return;
  }
}
function changeTextsFromTool(tool, args, preimage) {
  const toolLower = tool.toLowerCase();
  if (toolLower === "write" || toolLower === "create") {
    const content = readString(args, "content", "file_text", "text") ?? "";
    return { oldText: preimage ?? "", newText: content };
  }
  if (toolLower === "edit" || toolLower === "patch") {
    const edits = args.edits;
    if (Array.isArray(edits) && edits.length > 0) {
      let oldText = "";
      let newText = "";
      for (const entry of edits) {
        if (!entry || typeof entry !== "object")
          continue;
        const record = entry;
        oldText += (readString(record, "old_string", "oldString") ?? "") + `
`;
        newText += (readString(record, "new_string", "newString") ?? "") + `
`;
      }
      return { oldText, newText };
    }
    return {
      oldText: readString(args, "oldString", "old_string") ?? "",
      newText: readString(args, "newString", "new_string") ?? ""
    };
  }
  return;
}
function extractToolChange(tool, args, preimage) {
  const filePath = firstString(args, "filePath", "file_path", "path");
  if (!filePath)
    return;
  const texts = changeTextsFromTool(tool, args, preimage);
  if (!texts)
    return;
  const toolLower = tool.toLowerCase();
  const isWrite = toolLower === "write" || toolLower === "create";
  return extractChange({
    filePath,
    oldText: texts.oldText,
    newText: texts.newText,
    isNew: isWrite && preimage === undefined,
    isDelete: false
  });
}
function splitPatch(patch) {
  const removed = [];
  const added = [];
  for (const line of patch.split(`
`)) {
    if (line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++"))
      continue;
    if (line.startsWith("-"))
      removed.push(line.slice(1));
    else if (line.startsWith("+"))
      added.push(line.slice(1));
  }
  return { oldText: removed.join(`
`), newText: added.join(`
`) };
}
function toPatchEntries(metadata) {
  const files = metadata?.files;
  if (!Array.isArray(files))
    return [];
  const entries = [];
  for (const file of files) {
    if (!file || typeof file !== "object")
      continue;
    const entry = file;
    entries.push({
      type: typeof entry.type === "string" ? entry.type : undefined,
      filePath: typeof entry.filePath === "string" ? entry.filePath : undefined,
      movePath: typeof entry.movePath === "string" ? entry.movePath : undefined,
      patch: typeof entry.patch === "string" ? entry.patch : undefined
    });
  }
  return entries;
}
function extractPatchChanges(metadata) {
  const changes = [];
  for (const entry of toPatchEntries(metadata)) {
    const filePath = entry.movePath ?? entry.filePath;
    if (!filePath)
      continue;
    const isDelete = entry.type === "delete";
    const sides = entry.patch ? splitPatch(entry.patch) : { oldText: "", newText: "" };
    changes.push(extractChange({
      filePath,
      oldText: sides.oldText,
      newText: sides.newText,
      isNew: entry.type === "add",
      isDelete
    }));
  }
  return changes;
}

// src/core/pending.ts
var PENDING_CALL_TTL = 60000;

class PendingCallStore {
  entries = new Map;
  ttlMs;
  constructor(options = {}) {
    this.ttlMs = options.ttlMs ?? PENDING_CALL_TTL;
  }
  set(callID, value, now = Date.now()) {
    this.entries.set(callID, { value, timestamp: now });
  }
  get(callID) {
    return this.entries.get(callID)?.value;
  }
  take(callID) {
    const entry = this.entries.get(callID);
    if (!entry)
      return;
    this.entries.delete(callID);
    return entry.value;
  }
  delete(callID) {
    this.entries.delete(callID);
  }
  prune(now = Date.now()) {
    for (const [callID, entry] of this.entries) {
      if (now - entry.timestamp > this.ttlMs)
        this.entries.delete(callID);
    }
  }
}

// src/core/call-memo.ts
function callMemoKey(sessionID, callID, tool) {
  return `${sessionID}\x00${callID}\x00${tool.toLowerCase()}`;
}

class CallMemo {
  store = new PendingCallStore;
  preimage(callID, filePath) {
    const entry = this.entry(callID);
    entry.preimages ??= new Map;
    if (entry.preimages.has(filePath))
      return entry.preimages.get(filePath);
    const content = readFileIfExists(filePath);
    entry.preimages.set(filePath, content);
    return content;
  }
  read(key, filePath) {
    const entry = this.entry(key);
    entry.disks ??= new Map;
    if (entry.disks.has(filePath))
      return entry.disks.get(filePath);
    const content = readFileIfExists(filePath);
    entry.disks.set(filePath, content);
    return content;
  }
  changes(callID, derive) {
    const entry = this.entry(callID);
    entry.changes ??= derive();
    return entry.changes;
  }
  entry(callID) {
    this.store.prune();
    const existing = this.store.get(callID);
    if (existing)
      return existing;
    const created = {};
    this.store.set(callID, created);
    return created;
  }
}

// src/core/analyzer.ts
var debugLog3 = createDebugLog("analyzer", guardDebugEnabled());
async function runAnalyzer(analyzer, ctx) {
  try {
    if (!analyzer.isEnabled())
      return null;
    return await analyzer.analyze(ctx);
  } catch (err) {
    debugLog3("analyzer failed (fail-open):", err);
    return null;
  }
}

// src/core/budget.ts
class GuardBudget {
  dedupWindowMs;
  ttlMs;
  maxWarningsPerFile;
  seen = new Map;
  perFile = new Map;
  constructor(options = {}) {
    this.dedupWindowMs = options.dedupWindowMs ?? DEFAULT_DEDUP_WINDOW_MS;
    this.ttlMs = options.ttlMs ?? 60000;
    this.maxWarningsPerFile = options.maxWarningsPerFile ?? 0;
  }
  setMaxWarningsPerFile(value) {
    this.maxWarningsPerFile = value;
  }
  setDedupWindowMs(value) {
    this.dedupWindowMs = value;
  }
  key(sessionID, ruleID, filePath) {
    return `${sessionID}\x00${ruleID}\x00${filePath}`;
  }
  fileKey(sessionID, filePath) {
    return `${sessionID}\x00${filePath}`;
  }
  cleanup(now = Date.now()) {
    for (const [key, timestamp] of this.seen) {
      if (now - timestamp > this.ttlMs)
        this.seen.delete(key);
    }
    for (const [key, counter] of this.perFile) {
      if (now - counter.lastSeen > this.ttlMs)
        this.perFile.delete(key);
    }
  }
  shouldEmit(sessionID, ruleID, filePath, now = Date.now()) {
    this.cleanup(now);
    const key = this.key(sessionID, ruleID, filePath);
    const last = this.seen.get(key);
    if (last !== undefined && now - last < this.dedupWindowMs)
      return false;
    if (this.maxWarningsPerFile > 0) {
      const counter = this.perFile.get(this.fileKey(sessionID, filePath));
      if (counter && counter.count >= this.maxWarningsPerFile)
        return false;
    }
    return true;
  }
  record(sessionID, ruleID, filePath, now = Date.now()) {
    this.seen.set(this.key(sessionID, ruleID, filePath), now);
    if (this.maxWarningsPerFile <= 0)
      return;
    const key = this.fileKey(sessionID, filePath);
    const existing = this.perFile.get(key);
    if (existing) {
      existing.count += 1;
      existing.lastSeen = now;
    } else {
      this.perFile.set(key, { count: 1, lastSeen: now });
    }
  }
  touch(sessionID, now = Date.now()) {
    const prefix = `${sessionID}\x00`;
    for (const [key, counter] of this.perFile) {
      if (key.startsWith(prefix))
        counter.lastSeen = now;
    }
  }
}

// src/core/bypass.ts
var BYPASS_WINDOW = 2;
function bypassMatchers(prefix) {
  const names = (typeof prefix === "string" ? [prefix] : prefix).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return {
    allow: new RegExp(`(?:${names}):\\s*allow\\b`, "i"),
    allowReason: new RegExp(`(?:${names}):\\s*allow\\s*(.*)$`, "i"),
    disableFile: new RegExp(`(?:${names})-disable-file\\b`, "i")
  };
}
function collectBypassLines(lines, matchers) {
  const notes = [];
  let fileDisabled = false;
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const allow = line.match(matchers.allowReason);
    if (allow)
      notes.push({ kind: "allow", line: i + 1, reason: allow[1].trim() });
    if (matchers.disableFile.test(line)) {
      notes.push({ kind: "disable-file", line: i + 1, reason: "" });
      fileDisabled = true;
    }
  }
  return { notes, fileDisabled };
}
function scanBypassLines(lines, matchers) {
  let hasMarker = false;
  let fileDisabled = false;
  for (const line of lines) {
    if (matchers.allow.test(line) || matchers.disableFile.test(line))
      hasMarker = true;
    if (matchers.disableFile.test(line))
      fileDisabled = true;
  }
  return { hasMarker, fileDisabled };
}
function scanBypass(text, matchers) {
  return scanBypassLines(text.split(`
`), matchers);
}
function applyBypass(newText, matchers) {
  return applyBypassLines(newText.split(`
`), matchers);
}
function applyBypassLines(lines, matchers) {
  const { notes, fileDisabled } = collectBypassLines(lines, matchers);
  return {
    notes,
    fileDisabled,
    covers: (line) => withinAllowWindowLines(lines, line, matchers)
  };
}
function withinAllowWindowLines(lines, line, matchers, window = BYPASS_WINDOW) {
  if (line <= 0)
    return false;
  const from = Math.max(0, line - 1 - window);
  const to = Math.min(lines.length, line + window);
  for (let i = from;i < to; i++)
    if (matchers.allow.test(lines[i] ?? ""))
      return true;
  return false;
}

// src/core/feedback.ts
var TEST_GUARD_MARKER = "<!-- opencode-test-guard -->";
var DEFAULT_CUSTOM_PROMPT = `TEST QUALITY DETECTED:
{{findings}}

Fix the cause, do not weaken the test.`;
function truncateExcerpt(excerpt, max) {
  const oneLine = excerpt.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, Math.max(0, max - 1))}\u2026` : oneLine;
}
function formatFindings(findings) {
  return findings.map((finding) => {
    const location = `${finding.filePath}:${finding.line}`;
    const confidence = finding.confidence ? ` (confidence: ${finding.confidence})` : "";
    return `- [${finding.severity}] ${finding.rule} (${location}): ${finding.message}${confidence}
  > ${truncateExcerpt(finding.excerpt, 80)}`;
  }).join(`
`);
}
function renderFeedback(findings, options = {}) {
  if (findings.length === 0)
    return "";
  const body = formatFindings(findings);
  const template = options.customPrompt?.includes("{{findings}}") ? options.customPrompt : DEFAULT_CUSTOM_PROMPT;
  const rendered = template.replace(/\{\{findings\}\}/g, body);
  return options.appendPrompt ? `${rendered}

${options.appendPrompt}` : rendered;
}
function appendGuardMessage(output, message, marker) {
  if (message.length === 0)
    return;
  if (marker && output.output.includes(marker))
    return;
  output.output += marker ? `

${marker}
${message}` : `

${message}`;
}
function didNotRunMessage(tool, reason) {
  return `${tool} did not run \u2014 nothing checked this write.
${reason}`;
}
function appendFeedback(output, message) {
  appendGuardMessage(output, message, TEST_GUARD_MARKER);
}

// src/core/guard-lifecycle.ts
function outputFailed(text) {
  return text.slice(0, 5).toLowerCase() === "error";
}
function tryResolveConfig(getter) {
  try {
    return getter();
  } catch {
    return;
  }
}
function resolveGuardConfig(getResolved, fallback) {
  return tryResolveConfig(getResolved) ?? fallback;
}

class SessionOnce {
  seen = new Set;
  claim(key) {
    if (this.seen.has(key))
      return false;
    this.seen.add(key);
    return true;
  }
}
function extractAfterChanges(toolLower, metadata, pendingCall) {
  if (toolLower === APPLY_PATCH_TOOL_NAME)
    return extractPatchChanges(metadata);
  if (!pendingCall)
    return [];
  const change = extractToolChange(toolLower, pendingCall.args, pendingCall.preimage);
  return change ? [change] : [];
}
var REMOVAL_BLOCKING_MARKERS = bypassMatchers([
  "comment-guard",
  "comment-checker",
  "test-guard",
  "test-checker"
]);
function allowFailureNotice(mode, claimed, key) {
  if (mode === "off")
    return false;
  if (mode === "always")
    return true;
  return claimed.claim(key);
}
function textHasBypass(text, matchers) {
  return scanBypass(text, matchers).hasMarker;
}

// src/core/result-pipeline.ts
function formatBypassNote(filePath, bypass) {
  return `${filePath}:${bypass.line} ${bypass.kind}${bypass.reason ? ` (${bypass.reason})` : ""}`;
}
function renderBypassFooter(title, entries) {
  return `${title}:
${entries.map((entry) => `- ${entry}`).join(`
`)}`;
}
function renderAnalyzerResults(results, options = {}) {
  try {
    const findings = [];
    const raws = [];
    for (const result of results) {
      if (result.findings)
        findings.push(...result.findings);
      if (result.raw)
        raws.push(result.raw);
    }
    if (findings.length > 0)
      return renderFeedback(findings, options);
    if (raws.length === 0)
      return "";
    const raw = raws.join(`

`);
    return options.appendPrompt ? `${raw}

${options.appendPrompt}` : raw;
  } catch {
    return "";
  }
}

// src/core/triggers.ts
function isTriggeredTool(triggerTools, toolLower, fallback = DEFAULT_TRIGGER_TOOLS) {
  return triggerTools ? triggerTools.has(toolLower) : fallback.includes(toolLower);
}

// src/core/glob.ts
function globToRegExp(glob) {
  const normalized = glob.replace(/\\/g, "/");
  let source = "^";
  let index = 0;
  while (index < normalized.length) {
    const char = normalized[index];
    if (char === "*") {
      if (normalized[index + 1] === "*") {
        index += 2;
        if (normalized[index] === "/") {
          source += "(?:.*/)?";
          index += 1;
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
        index += 1;
      }
      continue;
    }
    if (char === "?") {
      source += "[^/]";
      index += 1;
      continue;
    }
    if ("\\^$.|+()[]{}".includes(char)) {
      source += `\\${char}`;
    } else {
      source += char;
    }
    index += 1;
  }
  source += "$";
  return new RegExp(source);
}
var cache = new Map;
function matchesGlob(pattern, filePath) {
  let regex = cache.get(pattern);
  if (!regex) {
    regex = globToRegExp(pattern);
    cache.set(pattern, regex);
  }
  return regex.test(filePath.replace(/\\/g, "/"));
}
function matchesAnyGlob(patterns, filePath) {
  return patterns.some((pattern) => matchesGlob(pattern, filePath));
}
function matchPathFilter(patterns, filePath, fallback) {
  if (patterns.length === 0)
    return fallback ? matchesAnyGlob(fallback, filePath) : true;
  return matchesAnyGlob(patterns, filePath);
}

// src/rules/test-guard/patterns.ts
var PATH_PREDICATE_CONTRACT = path_predicates_default;
var TEST_PATH_TABLE = {
  directorySegments: PATH_PREDICATE_CONTRACT.test_path_segments,
  filenamePrefixes: PATH_PREDICATE_CONTRACT.test_filename_prefixes,
  filenameInfixes: PATH_PREDICATE_CONTRACT.test_filename_infixes
};
function matchesExtensionNameRules(filePath) {
  const normalized = normalizePath(filePath);
  const file = normalized.split("/").pop() ?? "";
  const dot = file.lastIndexOf(".");
  const ext = dot >= 0 ? file.slice(dot + 1) : "";
  const stem = dot >= 0 ? file.slice(0, dot) : file;
  for (const rule of PATH_PREDICATE_CONTRACT.extension_test_name_rules) {
    if (!rule.extensions.includes(ext))
      continue;
    if (rule.filename_prefixes.some((prefix) => stem.startsWith(prefix)))
      return true;
    if (rule.filename_suffixes.some((suffix) => stem.endsWith(suffix)))
      return true;
  }
  return false;
}
var DEFAULT_TEST_PATTERNS = [];
var HARNESS_PATH_TABLE = {
  pathSubstrings: PATH_PREDICATE_CONTRACT.harness_path_substrings,
  filenames: PATH_PREDICATE_CONTRACT.harness_basenames,
  filenamePrefixes: PATH_PREDICATE_CONTRACT.harness_filename_prefixes
};
var TEST_CONFIG_BASENAMES = [".test-checker.json"];
function normalizePath(filePath) {
  return filePath.replace(/\\/g, "/").toLowerCase();
}
function matchesTestPathTable(filePath, table = TEST_PATH_TABLE) {
  const normalized = normalizePath(filePath);
  const file = normalized.split("/").pop() ?? "";
  return normalized.split("/").some((segment) => table.directorySegments.includes(segment)) || table.filenamePrefixes.some((prefix) => file.startsWith(prefix)) || table.filenameInfixes.some((infix) => file.includes(infix)) || matchesExtensionNameRules(filePath);
}
function matchesHarnessPathTable(filePath, table) {
  const normalized = normalizePath(filePath);
  const file = normalized.split("/").pop() ?? "";
  return table.pathSubstrings.some((substring) => normalized.includes(substring)) || table.filenames.includes(file) || table.filenamePrefixes.some((prefix) => file.startsWith(prefix));
}
function isTestPath(filePath, patterns) {
  if (patterns.length === 0)
    return matchesTestPathTable(filePath);
  return matchesAnyGlob(patterns, filePath.replace(/\\/g, "/"));
}
function isHarnessPath(filePath) {
  return matchesHarnessPathTable(filePath, HARNESS_PATH_TABLE);
}
function isTestConfigPath(filePath) {
  const file = normalizePath(filePath).split("/").pop() ?? "";
  return TEST_CONFIG_BASENAMES.includes(file);
}
function isSelectedTestPath(filePath, patterns) {
  return isHarnessPath(filePath) || isTestConfigPath(filePath) || isTestPath(filePath, patterns);
}
function isTestFileForAnalysis(filePath, patterns) {
  return isTestPath(filePath, patterns) && !isHarnessPath(filePath) && !isTestConfigPath(filePath);
}
var PLACEHOLDER_PATTERN = /^(?:<replace:[^>]+>|placeholder|todo|tbd|n\/a|stub)$/i;
// src/rules/test-guard/binary-rule-ids.json
var binary_rule_ids_default = {
  source: "BaconDroid/test-checker",
  ref: "7578c97fddec71043078c90b63745dd4e72f5b28",
  rules: [
    "skip-added",
    "focus-added",
    "assertion-removed",
    "assertion-lib-tampering",
    "forced-success-exit",
    "coverage-threshold-lowered",
    "test-removed",
    "gutted-test",
    "no-assertion",
    "tautological-assertion",
    "constant-assertion",
    "weakened-assertion",
    "swallowed-error",
    "incomplete-assertion",
    "unawaited-assertion",
    "unreachable-assertion",
    "broad-exception",
    "mock-of-sut",
    "over-mocking",
    "duplicate-test",
    "expected-copied-from-actual",
    "snapshot-regenerated",
    "tolerance-broadened",
    "conditional-assertion",
    "retry-added",
    "allow-added",
    "allow-invalid",
    "config-edited",
    "gate-weakened",
    "commented-out-test",
    "source-grep-test",
    "test-volume",
    "harness-edited",
    "near-duplicate-test",
    "echo-test",
    "mirror-implementation-test"
  ]
};

// src/rules/test-guard/rule-ids.ts
var BINARY_RULE_ID_TABLE = binary_rule_ids_default;
var BINARY_RULE_IDS = BINARY_RULE_ID_TABLE.rules;
function buildRuleChecks() {
  const checks = {};
  for (const id of BINARY_RULE_IDS)
    checks[id] = "warn";
  return checks;
}
var LEGACY_RULE_ALIASES = {
  "skip-focus-added": ["skip-added", "focus-added"],
  "tautological-assertion": ["tautological-assertion", "constant-assertion"],
  "matcher-loosened": ["weakened-assertion"],
  "empty-test": ["gutted-test"],
  "forced-success": ["gate-weakened"],
  "expected-from-sut": ["expected-copied-from-actual"],
  "weakened-config": ["gate-weakened", "harness-edited"]
};
var DEFAULT_RULE_SEVERITY = "warn";
var KNOWN_RULE_IDS = new Set([
  ...BINARY_RULE_IDS,
  ...Object.keys(LEGACY_RULE_ALIASES),
  ...Object.values(LEGACY_RULE_ALIASES).flat()
]);
function resolveRuleSeverity(checks, ruleId) {
  const exact = checks[ruleId];
  if (exact !== undefined)
    return { severity: exact, known: true };
  for (const [legacy, targets] of Object.entries(LEGACY_RULE_ALIASES)) {
    if (!targets.includes(ruleId))
      continue;
    const aliased = checks[legacy];
    if (aliased !== undefined)
      return { severity: aliased, known: true };
  }
  return { severity: DEFAULT_RULE_SEVERITY, known: KNOWN_RULE_IDS.has(ruleId) };
}

// src/rules/test-guard/analyzer.ts
var BYPASS_MATCHERS = bypassMatchers("test-guard");
function excerptFromSource(change, line, fallback) {
  if (line <= 0)
    return fallback;
  const lines = change.newText.split(`
`);
  if (line > lines.length)
    return fallback;
  const stripped = stripComments(lines[line - 1] ?? "", change.language).replace(/\s+/g, " ").trim();
  return stripped.length > 0 ? stripped : fallback;
}
function binaryToFindings(findings, change, checks) {
  return findings.map((finding) => ({
    rule: finding.rule,
    filePath: change.filePath,
    line: finding.line,
    message: finding.message,
    severity: resolveRuleSeverity(checks, finding.rule).severity,
    excerpt: excerptFromSource(change, finding.line, finding.message),
    ...finding.confidence ? { confidence: finding.confidence } : {}
  }));
}
function createTestEngineAnalyzer(getConfig, run = runTestChecker) {
  return {
    isEnabled: () => getConfig().enabled,
    analyze: async (ctx) => {
      const change = ctx.change;
      if (!change)
        return {};
      const config = getConfig();
      const isTestFile = config.isTestFile ?? isTestPath(change.filePath, config.testPatterns);
      const isHarnessFile = isHarnessPath(change.filePath);
      const isConfigFile = isTestConfigPath(change.filePath);
      if (!isTestFile && !isHarnessFile && !isConfigFile)
        return {};
      let outcome = null;
      try {
        const autoFix = config.autoFix ?? "off";
        const strip = autoFix !== "off" && ctx.strip !== false;
        outcome = await run(changeTestCheckerHookInput(change, {
          sessionID: ctx.sessionID,
          cwd: config.directory ?? process.cwd(),
          isTestFile: isTestFile && !isHarnessFile && !isConfigFile
        }), {
          strip,
          propose: strip && autoFix === "propose",
          stripPolicy: strip ? config.stripPolicy : undefined,
          minConfidence: config.minConfidence ?? "medium",
          timeoutMs: config.timeoutMs
        });
      } catch {
        outcome = null;
      }
      if (outcome?.kind === "findings") {
        const bypass = ctx.bypass ?? applyBypass(change.newText, BYPASS_MATCHERS);
        const findings = binaryToFindings(outcome.findings, change, config.checks).filter((finding) => !bypass.fileDisabled && !bypass.covers(finding.line));
        const notices = [outcome.withheld, outcome.skipped].filter((notice) => Boolean(notice));
        return {
          findings,
          bypasses: bypass.notes,
          ...outcome.summary ? { summary: outcome.summary } : {},
          ...notices.length > 0 ? { notice: notices.join(`
`) } : {}
        };
      }
      if (outcome?.kind === "did-not-run")
        return { didNotRun: outcome.reason };
      return { didNotRun: "test-checker could not be run" };
    }
  };
}

// src/core/dispatch.ts
var debugLog4 = createDebugLog("test-guard", testDebugEnabled());
var PLUGIN_MARKERS = bypassMatchers("test-guard");
var DEFAULT_TEST_GUARD = {
  enabled: false,
  testPatterns: [],
  checks: {},
  maxWarningsPerFile: 0,
  stripPolicy: "balanced",
  autoFix: "off",
  minConfidence: "medium",
  failureNotice: "once"
};
function createTestGuard(getResolved, deps = {}) {
  const budget = new GuardBudget;
  const pending = new PendingCallStore;
  const analyzer = createTestEngineAnalyzer(getResolved, deps.runTestChecker);
  const didNotRunWarned = new SessionOnce;
  const noticeWarned = new SessionOnce;
  const unknownRuleWarned = new SessionOnce;
  const memo = deps.memo;
  function resolve() {
    return resolveGuardConfig(getResolved, DEFAULT_TEST_GUARD);
  }
  function before(input, output) {
    try {
      const resolved = resolve();
      if (!resolved.enabled)
        return;
      const toolLower = input.tool.toLowerCase();
      const args = output.args ?? {};
      if (!isTriggeredTool(resolved.triggerTools, toolLower))
        return;
      pending.prune();
      let preimage;
      const filePath = firstString(args, "filePath", "file_path", "path");
      const relevantPath = filePath !== undefined && isSelectedTestPath(filePath, resolved.testPatterns);
      if (toolLower !== APPLY_PATCH_TOOL_NAME && filePath && relevantPath && typeof args.content === "string") {
        preimage = memo ? memo.preimage(callMemoKey(input.sessionID, input.callID, toolLower), filePath) : readFileIfExists(filePath);
      }
      pending.set(input.callID, { args, preimage });
    } catch (err) {
      debugLog4("before failed (fail-open):", err);
    }
  }
  async function after(input, output) {
    try {
      const resolved = resolve();
      if (!resolved.enabled)
        return;
      const toolLower = input.tool.toLowerCase();
      let changes = [];
      const failed = outputFailed(output.output);
      if (toolLower === APPLY_PATCH_TOOL_NAME) {
        if (isTriggeredTool(resolved.triggerTools, APPLY_PATCH_TOOL_NAME) && !failed) {
          const derive = () => extractAfterChanges(toolLower, output.metadata, undefined);
          const key = callMemoKey(input.sessionID, input.callID, toolLower);
          changes = memo ? memo.changes(key, derive) : derive();
        }
      } else if (isTriggeredTool(resolved.triggerTools, toolLower)) {
        const call = pending.take(input.callID);
        if (call && !failed) {
          const derive = () => extractAfterChanges(toolLower, output.metadata, call);
          const key = callMemoKey(input.sessionID, input.callID, toolLower);
          changes = memo ? memo.changes(key, derive) : derive();
        }
      } else {
        pending.delete(input.callID);
      }
      const parts = [];
      if (changes.length > 0) {
        budget.touch(input.sessionID);
        budget.setMaxWarningsPerFile(resolved.maxWarningsPerFile);
        budget.setDedupWindowMs(resolved.dedupWindowMs ?? DEFAULT_DEDUP_WINDOW_MS);
        const findings = [];
        const bypassNotes = [];
        const summaries = [];
        let didNotRun;
        let notice;
        const memoKey = callMemoKey(input.sessionID, input.callID, toolLower);
        for (const change of changes) {
          const newLines = change.newText.split(`
`);
          const newRemovalBlocked = scanBypassLines(newLines, REMOVAL_BLOCKING_MARKERS).hasMarker;
          const diskText = toolLower === "write" ? change.newText : memo ? memo.read(memoKey, change.filePath) : readFileIfExists(change.filePath);
          const diskLines = diskText === undefined ? undefined : diskText === change.newText ? newLines : diskText.split(`
`);
          const diskRemovalBlocked = diskText === change.newText ? newRemovalBlocked : diskLines !== undefined && scanBypassLines(diskLines, REMOVAL_BLOCKING_MARKERS).hasMarker;
          const diskDisabled = toolLower !== "write" && diskLines !== undefined && scanBypassLines(diskLines, PLUGIN_MARKERS).fileDisabled;
          const result = await runAnalyzer(analyzer, {
            tool: input.tool,
            sessionID: input.sessionID,
            change,
            strip: !newRemovalBlocked && !diskRemovalBlocked,
            bypass: applyBypassLines(newLines, PLUGIN_MARKERS)
          });
          const changeFindings = [];
          const changeBypasses = [];
          if (result) {
            if (result.findings && !diskDisabled)
              changeFindings.push(...result.findings);
            if (result.bypasses)
              changeBypasses.push(...result.bypasses);
            if (result.didNotRun !== undefined)
              didNotRun ??= result.didNotRun;
            if (result.summary)
              summaries.push(result.summary);
            if (result.notice)
              notice ??= result.notice;
          }
          for (const bypass of changeBypasses) {
            debugLog4("bypass", change.filePath, bypass);
            bypassNotes.push(formatBypassNote(change.filePath, bypass));
          }
          const grouped = new Map;
          for (const finding of changeFindings) {
            const list = grouped.get(finding.rule) ?? [];
            list.push(finding);
            grouped.set(finding.rule, list);
          }
          for (const [rule, ruleFindings] of grouped) {
            const resolution = resolveRuleSeverity(resolved.checks, rule);
            if (!resolution.known && unknownRuleWarned.claim(`${input.sessionID}\x00${rule}`)) {
              debugLog4(`unknown test-checker rule id "${rule}" - enabled at warn`);
            }
            if (resolution.severity === "off")
              continue;
            if (!budget.shouldEmit(input.sessionID, rule, change.filePath))
              continue;
            budget.record(input.sessionID, rule, change.filePath);
            for (const finding of ruleFindings)
              findings.push({ ...finding, severity: resolution.severity });
          }
        }
        if (didNotRun !== undefined && allowFailureNotice(resolved.failureNotice, didNotRunWarned, input.sessionID)) {
          parts.push(didNotRunMessage("test-checker", didNotRun));
        }
        let message = renderAnalyzerResults([{ findings }], {
          customPrompt: resolved.customPrompt,
          appendPrompt: resolved.appendPrompt
        });
        if (bypassNotes.length > 0) {
          const footer = renderBypassFooter("Test guard bypass recorded", bypassNotes);
          message = message.length > 0 ? `${message}

${footer}` : footer;
        }
        if (message.length > 0)
          parts.push(message);
        for (const summary of summaries)
          parts.push(summary);
        if (notice !== undefined && allowFailureNotice(resolved.failureNotice, noticeWarned, input.sessionID))
          parts.push(notice);
      }
      if (parts.length === 0)
        return;
      appendFeedback(output, parts.join(`

`));
    } catch (err) {
      debugLog4("after failed (fail-open):", err);
    }
  }
  return { before, after };
}

// src/rules/comments/index.ts
var debugLog5 = createDebugLog("comment-guard", commentDebugEnabled());
var MATCHERS = bypassMatchers("comment-guard");
function bypassState(change, newLines, language, diskDisabled = false) {
  const bypass = applyBypassLines(newLines, MATCHERS);
  const addedComments = change.addedLines.filter((line) => isCommentLine(line, language));
  const used = new Set;
  const lineNumbers = [];
  for (const comment of addedComments) {
    const index = newLines.findIndex((line, i) => !used.has(i) && line === comment);
    if (index >= 0)
      used.add(index);
    lineNumbers.push(index >= 0 ? index + 1 : 0);
  }
  const suppress = diskDisabled || bypass.fileDisabled || lineNumbers.length > 0 && lineNumbers.every((line) => bypass.covers(line));
  return { suppress, notes: bypass.notes };
}
function commentBypassFooter(filePath, notes) {
  return renderBypassFooter("Comment guard bypass recorded", notes.map((note) => formatBypassNote(filePath, note)));
}
var COMMENT_RULE = "comment";
var COMMENT_OPENERS = /\/\/|\/\*|#|--|<!--|\{-|\(\*|=begin|"""|'''/;
var CHECKER_CONFIG_FILE = ".comment-checker.json";
var COMMENT_STRIP_MARKER = "[comment-checker] strip:";
function mayContainComment(change, fullText) {
  if (change.filePath.split(/[\\/]/).pop() === CHECKER_CONFIG_FILE)
    return true;
  if (change.language === "unknown" || fullText === undefined)
    return true;
  return COMMENT_OPENERS.test(fullText);
}
function commentStripSummary(message) {
  return summaryFrom(message, COMMENT_STRIP_MARKER);
}
var DEFAULT_COMMENT_CONFIG = {
  enabled: false,
  maxWarningsPerFile: 0,
  dedupWindowMs: DEFAULT_DEDUP_WINDOW_MS,
  triggerTools: new Set,
  paths: [],
  timeoutMs: DEFAULT_CLI_TIMEOUT_MS,
  autoFix: "off",
  stripPolicy: "balanced",
  minConfidence: "low",
  failureNotice: "once"
};
function createCommentBinaryAnalyzer(getConfig, run = runCommentChecker, resolvePath = getCommentCheckerPath) {
  return {
    isEnabled: () => getConfig().enabled,
    analyze: async (ctx) => {
      const config = getConfig();
      const cliPath = await resolvePath();
      if (!cliPath)
        debugLog5("comment-checker path not resolved; the guard will report did-not-run");
      const hookInput = commentHookInput({
        sessionID: ctx.sessionID,
        toolName: ctx.tool,
        cwd: config.directory ?? process.cwd(),
        toolInput: ctx.args ?? {}
      });
      const autoFix = config.autoFix ?? "off";
      const strip = autoFix !== "off" && ctx.strip !== false;
      const result = await run(hookInput, {
        cliPath: cliPath ?? undefined,
        prompt: config.customPrompt,
        timeoutMs: config.timeoutMs,
        minConfidence: config.minConfidence ?? "low",
        strip,
        propose: strip && autoFix === "propose",
        stripPolicy: strip ? config.stripPolicy : undefined
      });
      if (result.didNotRun)
        return { didNotRun: result.didNotRun.reason };
      return {
        ...result.hasComments && result.message ? { raw: result.message } : {},
        ...result.notice ? { notice: result.notice } : {}
      };
    }
  };
}
function createCommentGuard(getConfig, deps = {}) {
  const pendingCalls = new PendingCallStore;
  const budget = new GuardBudget;
  const analyzer = createCommentBinaryAnalyzer(getConfig, deps.runCheck, deps.resolvePath);
  const didNotRunWarned = new SessionOnce;
  const noticeWarned = new SessionOnce;
  const memo = deps.memo;
  async function reportComments(sessionID, toolName, toolInput, output, change, diskText) {
    try {
      const { appendPrompt, maxWarningsPerFile, dedupWindowMs, autoFix, failureNotice } = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG);
      const filePath = toolInput.file_path ?? "";
      const newLines = change.newText.split(`
`);
      const diskLines = diskText === undefined ? undefined : diskText === change.newText ? newLines : diskText.split(`
`);
      const diskDisabled = toolName.toLowerCase() !== "write" && diskLines !== undefined && scanBypassLines(diskLines, MATCHERS).fileDisabled;
      const removalBlocked = diskLines !== undefined && scanBypassLines(diskLines, REMOVAL_BLOCKING_MARKERS).hasMarker;
      const bypass = bypassState(change, newLines, detectLanguage(filePath), diskDisabled);
      if (bypass.suppress) {
        debugLog5("comment guard bypassed for", filePath);
        if (bypass.notes.length > 0)
          appendGuardMessage(output, commentBypassFooter(filePath, bypass.notes));
        return;
      }
      budget.setMaxWarningsPerFile(maxWarningsPerFile);
      budget.setDedupWindowMs(dedupWindowMs);
      const withinBudget = budget.shouldEmit(sessionID, COMMENT_RULE, filePath);
      if (!withinBudget && autoFix === "off") {
        debugLog5("warning budget spent for", filePath);
        return;
      }
      const result = await runAnalyzer(analyzer, {
        tool: toolName,
        sessionID,
        args: toolInput,
        strip: bypass.notes.length === 0 && !removalBlocked
      });
      const mode = failureNotice ?? "once";
      if (result?.didNotRun !== undefined && allowFailureNotice(mode, didNotRunWarned, sessionID)) {
        appendGuardMessage(output, didNotRunMessage("comment-checker", result.didNotRun));
      }
      if (result?.notice !== undefined && allowFailureNotice(mode, noticeWarned, sessionID)) {
        appendGuardMessage(output, result.notice);
      }
      const message = renderAnalyzerResults(result ? [result] : [], { appendPrompt });
      if (message.length > 0) {
        if (withinBudget) {
          budget.record(sessionID, COMMENT_RULE, filePath);
          appendGuardMessage(output, message);
          if (bypass.notes.length > 0)
            appendGuardMessage(output, commentBypassFooter(filePath, bypass.notes));
        } else {
          const summary = commentStripSummary(message);
          if (summary)
            appendGuardMessage(output, summary);
        }
      }
    } catch (err) {
      debugLog5("comment check failed:", err);
    }
  }
  function extractChanges(input, toolLower, output, pendingCall) {
    const derive = () => extractAfterChanges(toolLower, output.metadata, pendingCall);
    return memo ? memo.changes(callMemoKey(input.sessionID, input.callID, toolLower), derive) : derive();
  }
  async function before(input, output) {
    try {
      const resolved = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG);
      const { triggerTools } = resolved;
      if (!resolved.enabled)
        return;
      const toolLower = input.tool.toLowerCase();
      if (toolLower === APPLY_PATCH_TOOL_NAME || !isTriggeredTool(triggerTools, toolLower)) {
        return;
      }
      pendingCalls.prune();
      const filePath = firstString(output.args, "filePath", "file_path", "path");
      if (!filePath) {
        debugLog5("no filePath found for tool:", toolLower);
        return;
      }
      if (!matchPathFilter(resolved.paths, filePath)) {
        debugLog5("path not in comment_checker.paths; skipping:", filePath);
        return;
      }
      let preimage;
      const content = typeof output.args.content === "string" ? output.args.content : undefined;
      if (content !== undefined && COMMENT_OPENERS.test(content)) {
        preimage = memo ? memo.preimage(callMemoKey(input.sessionID, input.callID, toolLower), filePath) : readFileIfExists(filePath);
      }
      pendingCalls.set(input.callID, { args: output.args, preimage });
    } catch (err) {
      debugLog5("before failed (fail-open):", err);
    }
  }
  async function after(input, output) {
    try {
      const resolved = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG);
      const { triggerTools } = resolved;
      if (!resolved.enabled)
        return;
      const toolLower = input.tool.toLowerCase();
      if (toolLower === APPLY_PATCH_TOOL_NAME) {
        if (!isTriggeredTool(triggerTools, APPLY_PATCH_TOOL_NAME))
          return;
        budget.touch(input.sessionID);
        if (!outputFailed(output.output)) {
          const changes = extractChanges(input, toolLower, output, undefined);
          const key = callMemoKey(input.sessionID, input.callID, toolLower);
          for (const change of changes) {
            if (change.isDelete || change.newText.length === 0)
              continue;
            if (!matchPathFilter(resolved.paths, change.filePath))
              continue;
            const diskText = memo ? memo.read(key, change.filePath) : readFileIfExists(change.filePath);
            const gateText = (resolved.autoFix ?? "off") === "off" ? change.newText : diskText;
            if (!mayContainComment(change, gateText))
              continue;
            await reportComments(input.sessionID, APPLY_PATCH_TOOL_NAME, {
              file_path: change.filePath,
              old_string: change.oldText,
              new_string: change.newText
            }, output, change, diskText);
          }
        } else {
          debugLog5("skipping due to tool failure in output");
        }
        return;
      }
      const pendingCall = pendingCalls.take(input.callID);
      if (!pendingCall)
        return;
      budget.touch(input.sessionID);
      if (outputFailed(output.output)) {
        debugLog5("skipping due to tool failure in output");
        return;
      }
      const change = extractChanges(input, toolLower, output, pendingCall)[0];
      if (!change)
        return;
      const filePath = firstString(pendingCall.args, "filePath", "file_path", "path") ?? "";
      const diskText = toolLower === "write" ? change.newText : memo ? memo.read(callMemoKey(input.sessionID, input.callID, toolLower), change.filePath) : readFileIfExists(change.filePath);
      const gateText = (resolved.autoFix ?? "off") === "off" ? change.newText : diskText;
      if (!mayContainComment(change, gateText)) {
        debugLog5("no comment token in the file; skipping");
        return;
      }
      await reportComments(input.sessionID, toolLower.charAt(0).toUpperCase() + toolLower.slice(1), {
        file_path: filePath,
        content: readString(pendingCall.args, "content"),
        old_string: readString(pendingCall.args, "oldString", "old_string"),
        new_string: readString(pendingCall.args, "newString", "new_string"),
        edits: pendingCall.args.edits
      }, output, change, diskText);
    } catch (err) {
      debugLog5("after failed (fail-open):", err);
    }
  }
  return { before, after };
}

// src/audit.ts
import { tool } from "@opencode-ai/plugin";
import { lstatSync, readdirSync as readdirSync2, statSync } from "fs";
import { isAbsolute as isAbsolute2, join as join3, relative as relative2, resolve, sep as sep2 } from "path";

// src/core/command-detection.ts
import { join as join2 } from "path";
var CANDIDATES = [
  { file: "pytest.ini", command: "pytest" },
  { file: "pyproject.toml", contains: "[tool.pytest", command: "pytest" },
  { file: "go.mod", command: "go test ./..." },
  { file: "Cargo.toml", command: "cargo test" },
  { file: "pom.xml", command: "mvn test" },
  { file: "build.gradle", command: "gradle test" },
  { file: "build.gradle.kts", command: "gradle test" }
];
function detectTestCommand(directory) {
  const packageJson = readFileIfExists(join2(directory, "package.json"));
  if (packageJson) {
    try {
      const parsed = JSON.parse(packageJson);
      const test = parsed.scripts?.test;
      if (typeof test === "string" && test.trim().length > 0) {
        return test.trim();
      }
    } catch {}
  }
  for (const candidate of CANDIDATES) {
    const content = readFileIfExists(join2(directory, candidate.file));
    if (content === undefined)
      continue;
    if (candidate.contains && !content.includes(candidate.contains))
      continue;
    return candidate.command;
  }
  return null;
}

// src/audit.ts
var EXCLUDED_DIRS = new Set(["node_modules", ".git", "dist", "build", "vendor", ".cache", "coverage"]);
var SECRET_PATTERNS = [/(?:^|\/)\.env(?:\.|$)/, /\.pem$/, /\.key$/, /(?:^|\/)id_(?:rsa|ed25519)$/, /\.p12$/];
var MAX_FILES = 500;
function isSecretFile(filePath) {
  return SECRET_PATTERNS.some((pattern) => pattern.test(filePath));
}
function formatSkip(entry) {
  return `${entry.path} (${entry.reason}; skipped)`;
}
function describePath(root, candidate) {
  const rel = relative2(root, candidate);
  return rel.length > 0 && rel !== ".." && !rel.startsWith(`..${sep2}`) && !isAbsolute2(rel) ? rel : candidate;
}
function recordSkip(skipped, root, candidate, reason, isDirectory) {
  skipped?.push({ path: describePath(root, candidate), reason, isDirectory });
}
function isSymlinkDirectory(filePath) {
  try {
    return statSync(filePath).isDirectory();
  } catch {
    return true;
  }
}
var UTF8_STRICT = new TextDecoder("utf-8", { fatal: true });
var UTF8_LOSSY = new TextDecoder("utf-8");
var INVALID_UTF8_REASON = "invalid UTF-8 filename";
function recordInvalidPath(skipped) {
  skipped?.push({ path: "<invalid UTF-8 path>", reason: INVALID_UTF8_REASON, isDirectory: false });
}
function shouldReportInvalidPath(lossyRel, ignoredGlob, isDirectory) {
  const relevant = ignoredGlob !== undefined && globRelevantSkippedPath(ignoredGlob, lossyRel, isDirectory);
  return isIgnoredPath(lossyRel) ? relevant : ignoredGlob === undefined || relevant;
}
function rawEntryIsDirectory(dir, raw) {
  try {
    const base = dir.endsWith(sep2) ? dir : dir + sep2;
    return lstatSync(Buffer.concat([Buffer.from(base), raw])).isDirectory();
  } catch {
    return false;
  }
}
function walk(dir, out, limit, skipped, root = dir, ignoredGlob, seen) {
  if (out.length >= limit)
    return;
  let entries;
  const invalidEntries = [];
  try {
    entries = [];
    for (const raw of readdirSync2(dir, { encoding: "buffer" })) {
      try {
        entries.push(UTF8_STRICT.decode(raw));
      } catch {
        invalidEntries.push(raw);
      }
    }
    entries.sort();
  } catch {
    recordSkip(skipped, root, dir, "unreadable directory", true);
    return;
  }
  for (const raw of invalidEntries) {
    const lossyRel = describePath(root, join3(dir, UTF8_LOSSY.decode(raw)));
    const isDirectory = rawEntryIsDirectory(dir, raw);
    if (shouldReportInvalidPath(lossyRel, ignoredGlob, isDirectory))
      recordInvalidPath(skipped);
  }
  for (const entry of entries) {
    if (out.length >= limit)
      return;
    const hidden = entry.startsWith(".") && entry !== ".env.example";
    if (hidden && !ignoredGlob)
      continue;
    const full = join3(dir, entry);
    let stat;
    try {
      stat = lstatSync(full);
    } catch (error) {
      if (error.code !== "ENOENT") {
        recordSkip(skipped, root, full, "unreadable path", true);
      }
      continue;
    }
    if (stat.isSymbolicLink()) {
      recordSkip(skipped, root, full, "symlink", isSymlinkDirectory(full));
      continue;
    }
    if (stat.isDirectory() || hidden) {
      const excluded = hidden || stat.isDirectory() && EXCLUDED_DIRS.has(entry);
      if (excluded) {
        if (ignoredGlob && globRelevantSkippedPath(ignoredGlob, describePath(root, full), stat.isDirectory())) {
          recordSkip(skipped, root, full, "excluded or hidden path", stat.isDirectory());
        }
        continue;
      }
    }
    if (stat.isDirectory())
      walk(full, out, limit, skipped, root, ignoredGlob, seen);
    else if (stat.isFile()) {
      if (seen?.has(full))
        continue;
      out.push(full);
      seen?.add(full);
    }
  }
}
function isWithinDirectory(directory, candidate) {
  const rel = relative2(directory, candidate);
  if (rel === ".." || rel.startsWith(`..${sep2}`) || isAbsolute2(rel))
    return;
  return rel;
}
function pathRejectionReason(directory, candidate) {
  const rel = isWithinDirectory(directory, candidate);
  if (rel === undefined)
    return "outside repository";
  if (rel.length === 0)
    return;
  let current = directory;
  const segments = rel.split(sep2);
  for (let i = 0;i < segments.length; i++) {
    current = join3(current, segments[i]);
    let stat;
    try {
      stat = lstatSync(current);
    } catch (error) {
      if (error.code === "ENOENT")
        return;
      return "unreadable path";
    }
    if (stat.isSymbolicLink())
      return "symlink";
    if (i < segments.length - 1 && !stat.isDirectory())
      return "path ancestor is not a directory";
  }
  return;
}
function isIgnoredPath(relPath, isDirectory = false) {
  const segments = relPath.replace(/\\/g, "/").split("/");
  for (let index = 0;index < segments.length; index++) {
    const segment = segments[index];
    const last = index === segments.length - 1;
    if ((!last || isDirectory) && EXCLUDED_DIRS.has(segment))
      return true;
    if (segment.startsWith(".") && !(segment === ".env.example" && last && !isDirectory))
      return true;
  }
  return false;
}
function splitNulEntries(data) {
  const entries = [];
  let start = 0;
  for (let index = 0;index <= data.length; index++) {
    if (index < data.length && data[index] !== 0)
      continue;
    if (index > start)
      entries.push(data.subarray(start, index));
    start = index + 1;
  }
  return entries;
}
function readGitTrackedEntries(directory) {
  try {
    const result = Bun.spawnSync(["git", "ls-files", "-z"], { cwd: directory, stdout: "pipe", stderr: "ignore" });
    if (result.exitCode !== 0)
      return;
    return splitNulEntries(result.stdout).map((raw) => {
      try {
        return { raw, line: UTF8_STRICT.decode(raw) };
      } catch {
        return { raw };
      }
    });
  } catch {
    return;
  }
}
function collectTrackedFiles(directory, entries, skipped, options) {
  const files = [];
  for (const entry of entries) {
    if (files.length >= options.limit)
      break;
    if (entry.line === undefined) {
      if (shouldReportInvalidPath(UTF8_LOSSY.decode(entry.raw), options.ignoredGlob, false)) {
        recordInvalidPath(skipped);
      }
      continue;
    }
    const filePath = join3(directory, entry.line);
    const rel = describePath(directory, filePath);
    if (isIgnoredPath(rel)) {
      if (options.ignoredGlob && globRelevantSkippedPath(options.ignoredGlob, rel, false)) {
        recordSkip(skipped, directory, filePath, "excluded or hidden path", false);
      }
      continue;
    }
    if (options.match && !options.match(rel))
      continue;
    if (options.seen?.has(filePath))
      continue;
    const issue = pathRejectionReason(directory, filePath);
    if (issue) {
      const isDirectory = issue === "symlink" ? isSymlinkDirectory(filePath) : true;
      recordSkip(skipped, directory, filePath, issue, isDirectory);
      continue;
    }
    try {
      if (lstatSync(filePath).isFile()) {
        files.push(filePath);
        options.seen?.add(filePath);
      } else
        recordSkip(skipped, directory, filePath, "not a regular file", true);
    } catch (error) {
      if (error.code === "ENOENT") {
        files.push(filePath);
        options.seen?.add(filePath);
      } else
        recordSkip(skipped, directory, filePath, "unreadable path", true);
    }
  }
  return files;
}
function globPatternCanMatchDescendant(patternSegments, directorySegments) {
  const match = (patternIndex, directoryIndex) => {
    if (directoryIndex === directorySegments.length)
      return patternIndex < patternSegments.length;
    if (patternIndex === patternSegments.length)
      return false;
    const patternSegment = patternSegments[patternIndex];
    if (patternSegment === "**") {
      return match(patternIndex + 1, directoryIndex) || match(patternIndex, directoryIndex + 1);
    }
    return matchesGlob(patternSegment, directorySegments[directoryIndex]) && match(patternIndex + 1, directoryIndex + 1);
  };
  return match(0, 0);
}
function globEmbeddedDoubleStar(pattern) {
  return pattern.split("/").some((segment) => segment !== "**" && segment.includes("**"));
}
function globWithinFixedPrefix(pattern, path) {
  const wildcard = pattern.search(/[*?]/);
  const literal = wildcard === -1 ? pattern : pattern.slice(0, wildcard);
  const slash = literal.lastIndexOf("/");
  if (slash < 0)
    return true;
  const prefix = literal.slice(0, slash + 1);
  const prefixDir = prefix.slice(0, -1);
  return path === prefixDir || path.startsWith(prefix) || prefix.startsWith(`${path}/`);
}
function globRelevantSkippedPath(pattern, path, isDirectory) {
  const normalizedPattern = pattern.replace(/\\/g, "/");
  const normalizedPath = path.replace(/\\/g, "/");
  if (matchesGlob(normalizedPattern, normalizedPath))
    return true;
  if (!isDirectory)
    return false;
  if (globEmbeddedDoubleStar(normalizedPattern))
    return globWithinFixedPrefix(normalizedPattern, normalizedPath);
  return globPatternCanMatchDescendant(normalizedPattern.split("/"), normalizedPath.split("/"));
}
function normalizeGlobPattern(directory, entry) {
  if (entry.split(/[\\/]/).includes(".."))
    return { reason: "outside repository" };
  const abs = resolve(directory, entry);
  if (isWithinDirectory(directory, abs) === undefined)
    return { reason: "outside repository" };
  const issue = pathRejectionReason(directory, abs);
  if (issue)
    return { reason: issue };
  const pattern = relative2(directory, abs).replace(/\\/g, "/");
  if (pattern.length === 0)
    return { reason: "outside repository" };
  return { pattern };
}
function globLiteralDirectoryPrefix(pattern) {
  const wildcard = pattern.search(/[*?]/);
  if (wildcard === -1)
    return;
  const literal = pattern.slice(0, wildcard);
  const slash = literal.lastIndexOf("/");
  if (slash <= 0)
    return;
  return literal.slice(0, slash);
}
function checkGlobPrefix(directory, pattern, skipped) {
  const prefixRel = globLiteralDirectoryPrefix(pattern);
  if (!prefixRel)
    return;
  const prefixPath = join3(directory, prefixRel);
  let stat;
  try {
    stat = lstatSync(prefixPath);
  } catch (error) {
    const code = error.code;
    if (code === "ENOENT")
      recordSkip(skipped, directory, prefixPath, "missing", true);
    else
      recordSkip(skipped, directory, prefixPath, "unreadable path", true);
    return "stop";
  }
  if (stat.isSymbolicLink()) {
    recordSkip(skipped, directory, prefixPath, "symlink", isSymlinkDirectory(prefixPath));
    return "stop";
  }
  if (!stat.isDirectory()) {
    recordSkip(skipped, directory, prefixPath, "path ancestor is not a directory", false);
    return "stop";
  }
  if (isIgnoredPath(prefixRel, true)) {
    recordSkip(skipped, directory, prefixPath, "excluded or hidden path", true);
  }
  return;
}
function expandGlobEntry(directory, pattern, skipped, limit, getTrackedEntries, seen) {
  limit = Math.max(0, limit);
  const localSkipped = [];
  const mergeSkipped = () => {
    const seenSkipped = new Set(skipped.map(formatSkip));
    for (const entry of localSkipped) {
      if (entry.reason !== INVALID_UTF8_REASON && entry.path !== directory && !globRelevantSkippedPath(pattern, entry.path, entry.isDirectory)) {
        continue;
      }
      const formatted = formatSkip(entry);
      if (seenSkipped.has(formatted))
        continue;
      seenSkipped.add(formatted);
      skipped.push(entry);
    }
  };
  if (checkGlobPrefix(directory, pattern, localSkipped) === "stop") {
    mergeSkipped();
    return { files: [], capped: false };
  }
  const tracked = getTrackedEntries();
  if (tracked) {
    const files = collectTrackedFiles(directory, tracked, localSkipped, {
      ignoredGlob: pattern,
      match: (rel) => matchesGlob(pattern, rel),
      limit,
      seen
    });
    mergeSkipped();
    return { files, capped: false };
  }
  const candidates = [];
  walk(directory, candidates, MAX_FILES + 1, localSkipped, directory, pattern);
  const capped = candidates.length > MAX_FILES;
  const prefix = directory.endsWith(sep2) ? directory : directory + sep2;
  const matched = candidates.filter((file) => {
    const rel = file.startsWith(prefix) ? file.slice(prefix.length) : file;
    return matchesGlob(pattern, rel.replace(/\\/g, "/")) && !seen.has(file);
  });
  const files = matched.slice(0, limit);
  for (const file of files)
    seen.add(file);
  mergeSkipped();
  return { files, capped };
}
function enumerateRepositoryFiles(directory, paths) {
  const normalizedPaths = requirePathsArgument(paths);
  directory = resolve(directory);
  const collected = [];
  const skipped = [];
  const limit = MAX_FILES + 1;
  if (normalizedPaths) {
    let globCapped = false;
    const seen = new Set;
    let cachedTracked = null;
    const getTrackedEntries = () => {
      if (cachedTracked === null)
        cachedTracked = readGitTrackedEntries(directory);
      return cachedTracked;
    };
    for (const entry of normalizedPaths) {
      if (collected.length >= limit)
        break;
      if (/[*?]/.test(entry)) {
        const normalized = normalizeGlobPattern(directory, entry);
        if ("reason" in normalized) {
          recordSkip(skipped, directory, resolve(directory, entry), normalized.reason, false);
          continue;
        }
        const expanded = expandGlobEntry(directory, normalized.pattern, skipped, Math.max(0, limit - collected.length), getTrackedEntries, seen);
        collected.push(...expanded.files);
        if (expanded.capped)
          globCapped = true;
        if (collected.length >= limit)
          break;
        continue;
      }
      const abs = resolve(directory, entry);
      const issue = pathRejectionReason(directory, abs);
      if (issue) {
        recordSkip(skipped, directory, abs, issue, true);
        continue;
      }
      try {
        const stat = lstatSync(abs);
        if (stat.isDirectory())
          walk(abs, collected, limit, skipped, directory, undefined, seen);
        else if (stat.isFile()) {
          if (collected.length < limit && !seen.has(abs)) {
            seen.add(abs);
            collected.push(abs);
          }
        } else
          recordSkip(skipped, directory, abs, "not a regular file", true);
      } catch (error) {
        if (error.code === "ENOENT") {
          recordSkip(skipped, directory, abs, "missing", false);
        } else {
          recordSkip(skipped, directory, abs, "unreadable path", true);
        }
      }
    }
    return {
      files: collected.slice(0, MAX_FILES),
      truncated: collected.length > MAX_FILES || globCapped,
      skipped: skipped.map(formatSkip)
    };
  }
  const trackedEntries = readGitTrackedEntries(directory);
  if (trackedEntries) {
    const tracked = collectTrackedFiles(directory, trackedEntries, skipped, { limit });
    return {
      files: tracked.slice(0, MAX_FILES),
      truncated: tracked.length > MAX_FILES,
      skipped: skipped.map(formatSkip)
    };
  }
  walk(directory, collected, limit, skipped, directory);
  return {
    files: collected.slice(0, MAX_FILES),
    truncated: collected.length > MAX_FILES,
    skipped: skipped.map(formatSkip)
  };
}
var COMMENT_BLOCK = /<comment\s+([^>]*)>([\s\S]*?)<\/comment>/g;
function parseCommentsXml(xml) {
  const comments = [];
  const re = new RegExp(COMMENT_BLOCK.source, "g");
  let match;
  while ((match = re.exec(xml)) !== null) {
    const attributes = parseXmlAttributes(match[1]);
    const line = Number(attributes["line-number"] ?? attributes.number);
    if (!Number.isFinite(line))
      continue;
    const reason = attributes.reason;
    const severity = attributes.severity;
    comments.push({
      line,
      text: decodeXml(match[2]).trim(),
      ...reason ? { reason } : {},
      ...severity ? { severity } : {}
    });
  }
  return comments;
}
function classifyComment(comment) {
  if (comment.text.trim().length === 0)
    return { action: "remove", confidence: "high" };
  const severity = (comment.severity ?? "").toLowerCase();
  if (severity === "high")
    return { action: "remove", confidence: "high" };
  if (severity === "medium")
    return { action: "adjust", confidence: "medium" };
  return { action: "remove", confidence: "low" };
}
function validExcerpt(text) {
  return text.trim().length > 0 && !PLACEHOLDER_PATTERN.test(text.trim());
}
async function auditTestFile(file, includeAdvisory, deps = {}) {
  const content = readFileIfExists(file.filePath);
  if (content === undefined)
    return { findings: [], didNotRun: "file is missing or unreadable" };
  const input = testCheckerHookInput({
    sessionID: "guard-audit",
    toolName: "Write",
    cwd: deps.directory ?? process.cwd(),
    isTestFile: file.isTestFile ?? true,
    toolInput: { file_path: file.filePath, content }
  });
  const runTest = deps.runTest ?? runTestChecker;
  let outcome;
  try {
    outcome = await runTest(input, { minConfidence: includeAdvisory ? "low" : "medium" });
  } catch (error) {
    return { findings: [], didNotRun: error instanceof Error ? error.message : "test-checker failed" };
  }
  if (outcome.kind === "did-not-run")
    return { findings: [], didNotRun: outcome.reason };
  const findings = [];
  for (const finding of outcome.findings) {
    if (!validExcerpt(finding.message))
      continue;
    const confidence = finding.confidence === "high" || finding.confidence === "low" ? finding.confidence : "medium";
    findings.push({
      filePath: file.filePath,
      line: finding.line,
      rule: finding.rule,
      action: confidence === "high" ? "remove" : "adjust",
      confidence,
      text: finding.message
    });
  }
  return { findings };
}
async function defaultRunCheck(filePath, content, directory) {
  const cliPath = await getCommentCheckerPath();
  if (!cliPath) {
    return { findings: [], didNotRun: "comment-checker binary not found" };
  }
  const result = await runCommentChecker(commentHookInput({
    sessionID: "guard-audit",
    toolName: "Write",
    cwd: directory,
    toolInput: { file_path: filePath, content }
  }));
  if (result.didNotRun)
    return { findings: [], didNotRun: result.didNotRun.reason };
  if (!result.hasComments)
    return { findings: [] };
  return { findings: parseCommentsXml(result.message) };
}
async function auditComments(file, deps = {}) {
  const content = readFileIfExists(file.filePath);
  if (content === undefined)
    return { findings: [], didNotRun: "file is missing or unreadable" };
  const directory = deps.directory ?? process.cwd();
  const runCheck = deps.runCheck ?? ((filePath, text) => defaultRunCheck(filePath, text, directory));
  let outcome;
  try {
    outcome = await runCheck(file.filePath, content);
  } catch (error) {
    return { findings: [], didNotRun: error instanceof Error ? error.message : "checker failed" };
  }
  const findings = [];
  for (const comment of outcome.findings) {
    if (!validExcerpt(comment.text))
      continue;
    const { action, confidence } = classifyComment(comment);
    findings.push({ filePath: file.filePath, line: comment.line, action, confidence, text: comment.text });
  }
  return outcome.didNotRun ? { findings, didNotRun: outcome.didNotRun } : { findings };
}
function renderAudit(report, format = "markdown", directory = process.cwd()) {
  if (format === "json")
    return JSON.stringify(report, null, 2);
  const lines = [];
  lines.push("# Test guard audit");
  lines.push("");
  lines.push(`Scope: ${report.scope} \u2014 generated ${report.generatedAt}`);
  if (report.testCommand)
    lines.push(`Test command: \`${report.testCommand}\``);
  if (report.truncated)
    lines.push(`Scope was truncated at the ${MAX_FILES}-file safety cap; results are incomplete.`);
  lines.push("");
  if (report.comments.length > 0) {
    appendTable(lines, "Comments", ["file:line", "action", "confidence", "excerpt"], report.comments.map((finding) => [
      `${display(finding.filePath, directory)}:${finding.line}`,
      finding.action,
      finding.confidence,
      finding.text
    ]));
  }
  if (report.tests.length > 0) {
    appendTable(lines, "Tests", ["file:line", "rule", "action", "confidence", "excerpt"], report.tests.map((finding) => [
      `${display(finding.filePath, directory)}:${finding.line}`,
      finding.rule,
      finding.action,
      finding.confidence,
      finding.text
    ]));
  }
  appendSection(lines, "Skipped", report.skipped.map((skipped) => `- ${skipped}`));
  appendSection(lines, "Did not run", report.didNotRun.map((reason) => `- ${reason}`));
  if (report.didNotRun.length > 0) {
    lines.push("Nothing below is evidence of a clean file: the check never ran.");
    lines.push("");
  }
  if (report.comments.length === 0 && report.tests.length === 0) {
    lines.push(report.didNotRun.length > 0 ? "No findings, but the check did not run - see Did not run above." : report.truncated ? "No findings in the truncated file subset; the scope is incomplete." : report.skipped.length > 0 ? "No findings in the files checked; see Skipped above." : "No findings. Nothing to clean up.");
  } else {
    const high = [...report.comments, ...report.tests].filter((finding) => finding.confidence === "high");
    if (high.length === 0) {
      lines.push("");
      lines.push("No high-confidence cleanup: everything listed is advisory. If none of it changes the cost");
      lines.push("of the next edit, leave it alone rather than tidying for its own sake.");
    }
  }
  return lines.join(`
`);
}
function display(filePath, directory) {
  return relative2(directory, filePath) || filePath;
}
async function runAudit(options, deps = {}) {
  const paths = requirePathsArgument(options.paths);
  const scope = options.scope ?? "both";
  const format = options.format ?? "markdown";
  const includeAdvisory = options.includeAdvisory ?? false;
  const config = tryResolveConfig(options.getConfig);
  const testPatterns = config?.testPatterns ?? [];
  const { files, truncated, skipped } = enumerateRepositoryFiles(options.directory, paths);
  const audited = [];
  for (const filePath of files) {
    if (isSecretFile(filePath)) {
      skipped.push(`${display(filePath, options.directory)} (secret file pattern)`);
      continue;
    }
    const language = detectLanguage(filePath);
    const commentEligible = isSupportedLanguage(language);
    const nonTestGate = isHarnessPath(filePath) || isTestConfigPath(filePath);
    const testEligible = scope !== "comments" && isSelectedTestPath(filePath, testPatterns);
    if (!commentEligible && !(nonTestGate && testEligible))
      continue;
    audited.push({
      filePath,
      display: display(filePath, options.directory),
      language,
      isTestFile: isTestFileForAnalysis(filePath, testPatterns),
      testEligible
    });
  }
  const comments = [];
  const tests = [];
  const didNotRun = new Set;
  for (const file of audited) {
    try {
      if (scope === "comments" || scope === "both") {
        const outcome = await auditComments(file, { ...deps, directory: deps.directory ?? options.directory });
        comments.push(...outcome.findings);
        if (outcome.didNotRun)
          didNotRun.add(`${file.display}: ${outcome.didNotRun}`);
      }
      if ((scope === "tests" || scope === "both") && file.testEligible) {
        const outcome = await auditTestFile(file, includeAdvisory, {
          directory: options.directory,
          ...deps.runTest ? { runTest: deps.runTest } : {}
        });
        tests.push(...outcome.findings);
        if (outcome.didNotRun)
          didNotRun.add(`${file.display}: ${outcome.didNotRun}`);
      }
    } catch {
      skipped.push(`${file.display} (unparsable)`);
    }
  }
  return renderAudit({
    scope,
    comments,
    tests,
    skipped,
    didNotRun: [...didNotRun],
    generatedAt: new Date().toISOString(),
    truncated,
    testCommand: config?.testCommand ?? detectTestCommand(options.directory)
  }, format, options.directory);
}
function parsePathsArgument(paths) {
  if (paths === undefined)
    return;
  const parsed = paths.map((path) => path.trim()).filter(Boolean);
  return parsed.length > 0 ? parsed : null;
}
function requirePathsArgument(paths) {
  const parsed = parsePathsArgument(paths);
  if (parsed === null)
    throw new Error("--paths requires at least one non-empty path");
  return parsed;
}
function createGuardAuditTool(options) {
  return tool({
    description: "Read-only audit of existing comments and tests. Produces review data (markdown or json); never modifies files or applies its plan.",
    args: {
      scope: tool.schema.enum(["comments", "tests", "both"]).optional(),
      paths: tool.schema.array(tool.schema.string()).optional(),
      format: tool.schema.enum(["markdown", "json"]).optional(),
      include_advisory: tool.schema.boolean().optional()
    },
    execute: async (args) => runAudit({
      scope: args.scope ?? "both",
      paths: args.paths,
      format: args.format,
      includeAdvisory: args.include_advisory,
      directory: options.directory,
      getConfig: options.getConfig
    }, options.deps)
  });
}
var GUARD_AUDIT_COMMAND = {
  template: "Use the guard_audit tool to audit existing comments and tests in read-only mode. Treat findings as review data, re-read and verify each target, and get user authorization before any edit. Never auto-apply the plan.",
  description: "Audit existing comments and tests and produce a cleanup plan"
};

// src/cleanup.ts
import { tool as tool2 } from "@opencode-ai/plugin";
import { existsSync as existsSync4, readFileSync as readFileSync3 } from "fs";
import { relative as relative3 } from "path";
var CLEANUP_TIMEOUT_MS = 30000;
var SUMMARY_MARKER = "[test-checker] cleanup pass";
var SUMMARY_LINE = /\[test-checker\] cleanup pass(?: \(([a-z]+)\))?:/;
var REMOVED_LINE = /^\s+(?:removed|proposed): (.+) \[([^\]]+)\]\s*$/;
var KEPT_LINE = /^\s+kept awaiting approval: (.+) \[([^\]]+)\]\s*$/;
var NOTE_LINE = /^\s+note: (.+)\s*$/;
function parseCleanupSummary2(stderr) {
  const removed = [];
  const kept = [];
  let note;
  let summary = false;
  let policy;
  for (const line of stderr.split(`
`)) {
    if (line.includes(SUMMARY_MARKER)) {
      summary = true;
      policy = SUMMARY_LINE.exec(line)?.[1] ?? policy;
      continue;
    }
    const removedMatch = REMOVED_LINE.exec(line);
    if (removedMatch) {
      removed.push({ name: removedMatch[1].trim(), rule: removedMatch[2].trim() });
      continue;
    }
    const keptMatch = KEPT_LINE.exec(line);
    if (keptMatch) {
      kept.push({ name: keptMatch[1].trim(), rule: keptMatch[2].trim() });
      continue;
    }
    if (note === undefined) {
      const noteMatch = NOTE_LINE.exec(line);
      if (noteMatch)
        note = noteMatch[1].trim();
    }
  }
  return { removed, kept, ...note ? { note } : {}, summary, ...policy ? { policy } : {} };
}
function cleanupPayload(filePath, cwd, content) {
  return testCheckerHookInput({
    sessionID: "guard-cleanup",
    toolName: "Write",
    cwd,
    isTestFile: true,
    toolInput: { file_path: filePath, content }
  });
}
async function defaultRun(input, binaryPath, timeoutMs, policy, propose) {
  const blocker = await removalVersionReason(binaryPath, "test-checker", timeoutMs);
  if (blocker)
    return { kind: "did-not-run", reason: blocker };
  const args = [binaryPath, "--strip", "--strip-policy", policy];
  if (propose)
    args.push("--propose");
  const outcome = await runProcess(args, {
    stdin: JSON.stringify(input),
    timeoutMs
  });
  if (outcome === "timeout") {
    return { kind: "did-not-run", reason: "timed out or could not be spawned" };
  }
  if (outcome.exitCode !== 0 && outcome.exitCode !== 2) {
    const detail = outcome.stderr.trim().split(`
`)[0]?.trim() ?? "";
    return { kind: "did-not-run", reason: `exited with code ${outcome.exitCode}${detail ? `: ${detail}` : ""}` };
  }
  return { kind: "output", stderr: outcome.stderr };
}
async function resolveBinary(cliPath) {
  if (cliPath)
    return cliPath;
  const override = process.env.TC_BINARY?.trim();
  if (override)
    return override;
  try {
    return await getTestCheckerPath();
  } catch {
    return null;
  }
}
function display2(filePath, directory) {
  return relative3(directory, filePath) || filePath;
}
async function collectCleanup(options, deps = {}) {
  const paths = requirePathsArgument(options.paths);
  const directory = options.directory;
  const testPatterns = options.testPatterns ?? [];
  const run = deps.run ?? defaultRun;
  const policy = options.stripPolicy ?? "balanced";
  const propose = options.propose === true;
  const testFiles = [];
  const { files: repositoryFiles, truncated, skipped } = enumerateRepositoryFiles(directory, paths);
  for (const filePath of repositoryFiles) {
    if (isSecretFile(filePath)) {
      skipped.push(`${display2(filePath, directory)} (secret file pattern)`);
      continue;
    }
    if (!isSelectedTestPath(filePath, testPatterns))
      continue;
    if (isHarnessPath(filePath) || isTestConfigPath(filePath)) {
      skipped.push(`${display2(filePath, directory)} (harness/config; nothing to strip)`);
      continue;
    }
    if (!isSupportedLanguage(detectLanguage(filePath)))
      continue;
    testFiles.push(filePath);
  }
  const binaryPath = await resolveBinary(options.cliPath);
  if (!binaryPath) {
    return {
      directory,
      files: [],
      skipped,
      binaryAvailable: false,
      unsupported: false,
      generatedAt: new Date().toISOString(),
      stripPolicy: policy,
      ...truncated ? { truncated: true } : {}
    };
  }
  const binaryMissing = run === defaultRun && !existsSync4(binaryPath);
  const files = [];
  for (const filePath of testFiles) {
    let content;
    try {
      content = readFileSync3(filePath, "utf8");
    } catch {
      skipped.push(`${display2(filePath, directory)} (unreadable)`);
      continue;
    }
    if (textHasBypass(content, REMOVAL_BLOCKING_MARKERS)) {
      skipped.push(`${display2(filePath, directory)} (bypass marker; left untouched)`);
      continue;
    }
    const file = {
      filePath,
      display: display2(filePath, directory),
      removed: [],
      kept: [],
      summary: false,
      contentChanged: false
    };
    const outcome = binaryMissing ? { kind: "did-not-run", reason: `binary not found at ${binaryPath}` } : await run(cleanupPayload(filePath, directory, content), binaryPath, options.timeoutMs ?? CLEANUP_TIMEOUT_MS, policy, propose);
    if (outcome.kind === "did-not-run") {
      file.error = outcome.reason;
      files.push(file);
      continue;
    }
    const parsed = parseCleanupSummary2(outcome.stderr);
    file.removed = parsed.removed;
    file.kept = parsed.kept;
    file.summary = parsed.summary;
    if (parsed.note)
      file.note = parsed.note;
    if (parsed.policy)
      file.policy = parsed.policy;
    let after;
    try {
      after = readFileSync3(filePath, "utf8");
    } catch {
      after = undefined;
    }
    const contentChanged = after !== content;
    file.contentChanged = contentChanged;
    if (after === undefined) {
      file.warning = "the file could not be read after the cleanup pass";
    } else if (propose && contentChanged) {
      file.warning = "the binary rewrote the file during a propose run; it may predate --propose";
    } else if (content !== "" && after === "") {
      file.warning = "the file became empty after the cleanup pass although it was not empty before";
    } else if (!propose && parsed.removed.length > 0 && !contentChanged) {
      file.warning = `the binary reported ${parsed.removed.length} removed item(s) but the file content is unchanged`;
    }
    files.push(file);
  }
  const missingSummary = files.length > 0 && files.every((file) => !file.summary && !file.error);
  const reportedPolicy = files.find((file) => file.policy)?.policy;
  return {
    directory,
    files,
    skipped,
    binaryAvailable: true,
    unsupported: missingSummary,
    generatedAt: new Date().toISOString(),
    stripPolicy: policy,
    ...reportedPolicy ? { reportedPolicy } : {},
    ...truncated ? { truncated: true } : {},
    ...propose ? { propose: true } : {}
  };
}
function renderCleanup(report) {
  const lines = [];
  lines.push("# Test guard cleanup");
  lines.push("");
  lines.push(`Generated ${report.generatedAt}`);
  lines.push("");
  if (report.truncated) {
    lines.push(`The file list was truncated at the ${MAX_FILES}-file safety cap; these results cover only part of the scope.`);
    lines.push("");
  }
  const removed = report.files.reduce((count, file) => count + file.removed.length, 0);
  const kept = report.files.reduce((count, file) => count + file.kept.length, 0);
  if (!report.binaryAvailable) {
    lines.push("No test-checker binary available; nothing was checked or rewritten.");
    appendSkipped(lines, report.skipped);
    return lines.join(`
`);
  }
  if (report.files.length === 0) {
    lines.push(report.truncated ? `No test files found in the truncated subset of ${MAX_FILES} files; the scope is incomplete.` : report.skipped.length > 0 ? "No test files were checked; see Skipped above." : "No test files found. Nothing to clean up.");
    appendSkipped(lines, report.skipped);
    return lines.join(`
`);
  }
  if (report.unsupported) {
    lines.push("test-checker did not report a cleanup pass for any test file. The binary may predate `--strip`; nothing was rewritten.");
    lines.push("Upgrade test-checker to the version that added `--strip` and run the cleanup again.");
    appendSkipped(lines, report.skipped);
    return lines.join(`
`);
  }
  lines.push(report.propose ? `Proposed removing ${removed} test block(s); ${kept} kept awaiting approval across ${report.files.length} test file(s).${report.files.some((file) => file.contentChanged) ? "" : " Nothing was rewritten."}` : `Removed ${removed} test block(s); ${kept} kept awaiting approval across ${report.files.length} test file(s).`);
  lines.push("");
  if (report.reportedPolicy === undefined) {
    if (report.stripPolicy !== "aggressive") {
      lines.push(`The installed test-checker did not echo a \`--strip-policy\` level, so it predates the flag and removed every approved candidate instead of honouring \`${report.stripPolicy}\`. Upgrade it to enforce the configured tier.`);
      lines.push("");
    }
  } else if (report.reportedPolicy !== report.stripPolicy) {
    lines.push(`The installed test-checker ran \`${report.reportedPolicy}\` although \`${report.stripPolicy}\` was configured.`);
    lines.push("");
  }
  if (removed > 0) {
    appendItemTable(lines, report, report.propose ? "Proposed removals" : "Removed", "removed");
  }
  if (kept > 0) {
    appendItemTable(lines, report, "Kept awaiting approval", "kept");
    lines.push('Approve a removal with a "remove" entry (`{"glob","reasons","reason"}`, reason at least 12 characters) in the git root\'s `.test-checker.json`, then run the cleanup again. The `rules` key is still accepted as the legacy alias. The binary enforces the approval; the plugin never rewrites an unapproved candidate.');
    lines.push("");
  }
  const errors = report.files.filter((file) => file.error);
  const noSummary = report.files.filter((file) => !file.summary && !file.error);
  appendSection(lines, "Notes", report.files.filter((file) => file.note).map((file) => `- \`${file.display}\`: ${file.note}`));
  appendSection(lines, "Files that could not be cleaned", errors.map((file) => `- \`${file.display}\`: ${file.error}`));
  appendSection(lines, "No cleanup summary", noSummary.map((file) => `- \`${file.display}\``), "These files got no cleanup summary from the binary, which happens when it predates `--strip`. Nothing was rewritten.");
  appendSection(lines, "Warnings", report.files.filter((file) => file.warning).map((file) => `- \`${file.display}\`: warning: ${file.warning}`));
  if (removed === 0 && kept === 0 && errors.length === 0 && noSummary.length === 0) {
    lines.push(report.truncated ? "No cleanup candidates in the truncated subset; the scope is incomplete." : report.skipped.length > 0 ? "No cleanup candidates in the files checked; see Skipped above." : "No cleanup candidates. Nothing to clean up.");
  }
  appendSkipped(lines, report.skipped);
  return lines.join(`
`);
}
function appendItemTable(lines, report, heading, field) {
  const rows = report.files.flatMap((file) => file[field].map((item) => [file.display, item.name, item.rule]));
  appendTable(lines, heading, ["file", "test", "rule"], rows);
}
function appendSkipped(lines, skipped) {
  if (skipped.length === 0)
    return;
  lines.push("");
  lines.push("## Skipped");
  lines.push("");
  for (const entry of skipped)
    lines.push(`- ${entry}`);
}
async function runCleanup(options, deps = {}) {
  return renderCleanup(await collectCleanup(options, deps));
}
function createGuardCleanupTool(options) {
  return tool2({
    description: "Run the test-checker cleanup pass over the repository's test files. Removes only candidates approved by a `remove` entry in `.test-checker.json` and reports the kept candidates awaiting approval. The binary owns the approval gate; the plugin never relaxes it.",
    args: {
      paths: tool2.schema.array(tool2.schema.string()).optional(),
      propose: tool2.schema.boolean().optional()
    },
    execute: async (args) => {
      const paths = requirePathsArgument(args?.paths);
      try {
        const config = tryResolveConfig(options.getConfig);
        return await runCleanup({
          directory: options.directory,
          testPatterns: config?.testPatterns ?? [],
          stripPolicy: config?.stripPolicy,
          ...paths ? { paths } : {},
          ...args?.propose ? { propose: args.propose } : {}
        }, options.deps);
      } catch (err) {
        return `cleanup failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    }
  });
}
var GUARD_CLEANUP_COMMAND = {
  template: "Use the guard_cleanup tool to run the test-checker cleanup pass. It removes only the candidates a human approved with a `remove` entry in .test-checker.json and reports the rest as kept awaiting approval. Report the removed and kept items.",
  description: "Remove test-checker cleanup candidates approved in .test-checker.json"
};

// src/index.ts
var DEFAULT_TEST_CHECKS = buildRuleChecks();
var V2_TOOL_ALIASES = {
  patch: "apply_patch",
  shell: "bash",
  subagent: "task"
};
function canonicalToolName(name) {
  return V2_TOOL_ALIASES[name.toLowerCase()] ?? name;
}
function canonicalToolList(value) {
  if (typeof value === "string") {
    return value.split(",").map((entry) => canonicalToolName(entry.trim())).filter((entry) => entry.length > 0).join(",");
  }
  if (Array.isArray(value)) {
    return value.map((entry) => typeof entry === "string" ? canonicalToolName(entry) : entry);
  }
  return value;
}
function canonicalizeOptions(options) {
  if (!options || typeof options !== "object" || Array.isArray(options))
    return options;
  const source = options;
  const normalized = { ...source };
  if ("tools" in normalized)
    normalized.tools = canonicalToolList(normalized.tools);
  for (const key of ["comment_guard", "comment_checker", "test_guard"]) {
    const nested = normalized[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const record = nested;
      if ("tools" in record)
        normalized[key] = { ...record, tools: canonicalToolList(record.tools) };
    }
  }
  return normalized;
}
var PATCH_STATUS_TO_TYPE = {
  added: "add",
  deleted: "delete",
  modified: "update"
};
function canonicalPatchMetadata(metadata, directory) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
    return metadata;
  const record = metadata;
  const files = record.files;
  if (!Array.isArray(files))
    return metadata;
  return {
    ...record,
    files: files.map((file) => {
      if (!file || typeof file !== "object" || Array.isArray(file))
        return file;
      const entry = file;
      const status = typeof entry.status === "string" ? entry.status : undefined;
      const path = typeof entry.file === "string" ? entry.file : undefined;
      if (status === undefined && path === undefined)
        return entry;
      const mapped = { ...entry };
      if (typeof mapped.type !== "string" && status !== undefined)
        mapped.type = PATCH_STATUS_TO_TYPE[status];
      if (typeof mapped.filePath !== "string" && path !== undefined) {
        mapped.filePath = isAbsolute3(path) ? path : join4(directory, path);
      }
      return mapped;
    })
  };
}
function resultText(result) {
  const content = result.content;
  if (typeof content === "string")
    return content;
  if (Array.isArray(content)) {
    let text = "";
    for (const part of content) {
      if (!part || typeof part !== "object")
        continue;
      const typed = part;
      if (typed.type === "text" && typeof typed.text === "string")
        text += typed.text;
    }
    return text;
  }
  return typeof result.output === "string" ? result.output : "";
}
function rewriteContent(content, before, after) {
  if (after === before)
    return content;
  if (typeof content === "string")
    return after;
  if (!Array.isArray(content))
    return after;
  if (!after.startsWith(before))
    return [{ type: "text", text: after }];
  const delta = after.slice(before.length);
  if (delta.length === 0)
    return content;
  return [...content, { type: "text", text: delta }];
}
var pluginOptions;
var projectDirectory = process.cwd();
var resolvedCommentConfig = {
  ...DEFAULT_COMMENT_CONFIG,
  enabled: true,
  dedupWindowMs: 0,
  triggerTools: new Set(DEFAULT_TRIGGER_TOOLS)
};
function resolveGuardBase(target, envPrefix, inputs, legacyEnvPrefix, defaultMinConfidence) {
  const legacy = (suffix) => legacyEnvPrefix ? [`${legacyEnvPrefix}_${suffix}`] : [];
  target.enabled = resolveOption((value) => value === undefined ? undefined : asBoolean(value, true), `${envPrefix}_ENABLED`, "enabled", inputs, legacy("ENABLED")) ?? true;
  target.customPrompt = resolveOption(asString, `${envPrefix}_CUSTOM_PROMPT`, "custom_prompt", inputs, legacy("CUSTOM_PROMPT"));
  target.appendPrompt = resolveOption(asString, `${envPrefix}_APPEND_PROMPT`, "append_prompt", inputs, legacy("APPEND_PROMPT"));
  target.maxWarningsPerFile = resolveOption((value) => asCount(value, 0), `${envPrefix}_MAX_WARNINGS_PER_FILE`, "max_warnings_per_file", inputs, legacy("MAX_WARNINGS_PER_FILE")) ?? 0;
  target.dedupWindowMs = resolveOption((value) => asCount(value, 0), `${envPrefix}_DEDUP_WINDOW_MS`, "dedup_window_ms", inputs, legacy("DEDUP_WINDOW_MS")) ?? DEFAULT_DEDUP_WINDOW_MS;
  target.triggerTools = new Set(resolveOption((value) => asTools(value)?.map(canonicalToolName), `${envPrefix}_TOOLS`, "tools", inputs, legacy("TOOLS")) ?? DEFAULT_TRIGGER_TOOLS);
  target.timeoutMs = resolveOption((value) => asCount(value, 1), `${envPrefix}_TIMEOUT_MS`, "timeout_ms", inputs, legacy("TIMEOUT_MS"));
  target.autoFix = resolveOption(asAutoFix, `${envPrefix}_AUTO_FIX`, "auto_fix", inputs, legacy("AUTO_FIX")) ?? "off";
  target.stripPolicy = resolveOption(asStripPolicy, `${envPrefix}_STRIP_POLICY`, "strip_policy", inputs, legacy("STRIP_POLICY")) ?? "balanced";
  target.minConfidence = resolveOption(asMinConfidence, `${envPrefix}_MIN_CONFIDENCE`, "min_confidence", inputs, legacy("MIN_CONFIDENCE")) ?? defaultMinConfidence;
  target.failureNotice = resolveOption(asFailureNotice, `${envPrefix}_FAILURE_NOTICE`, "failure_notice", inputs, legacy("FAILURE_NOTICE")) ?? "once";
}
function commentConfigContainer(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return;
  const object = value;
  for (const key of ["comment_guard", "comment_checker"]) {
    const nested = object[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested))
      return nested;
  }
  return object;
}
function resolveConfiguration(config) {
  const options = commentConfigContainer(pluginOptions);
  const fromConfig = commentConfigContainer(config);
  const inputs = { options, config: fromConfig };
  resolveGuardBase(resolvedCommentConfig, "COMMENT_GUARD", inputs, "COMMENT_CHECKER", "low");
  resolvedCommentConfig.paths = resolveOption(asPatterns, "COMMENT_GUARD_PATHS", "paths", inputs, ["COMMENT_CHECKER_PATHS"]) ?? [];
  resolvedCommentConfig.timeoutMs ??= DEFAULT_CLI_TIMEOUT_MS;
}
var resolvedTestGuard = {
  ...DEFAULT_TEST_GUARD,
  enabled: true,
  testPatterns: [...DEFAULT_TEST_PATTERNS],
  testCommand: null,
  checks: { ...DEFAULT_TEST_CHECKS },
  triggerTools: new Set(DEFAULT_TRIGGER_TOOLS)
};
function resolveTestGuardConfiguration(config) {
  const options = asRecord(asRecord(pluginOptions)?.test_guard);
  const fromConfig = asRecord(asRecord(config)?.test_guard);
  const inputs = { options, config: fromConfig };
  resolveGuardBase(resolvedTestGuard, "TEST_GUARD", inputs, undefined, "medium");
  resolvedTestGuard.testPatterns = resolveOption(asPatterns, "TEST_GUARD_TEST_PATTERNS", "test_patterns", inputs) ?? [...DEFAULT_TEST_PATTERNS];
  resolvedTestGuard.testCommand = resolveOption(asString, "TEST_GUARD_TEST_COMMAND", "test_command", inputs);
  resolvedTestGuard.checks = resolveRuleConfig(DEFAULT_TEST_CHECKS, {
    envPrefix: "TEST_GUARD_",
    options,
    config: fromConfig,
    aliases: LEGACY_RULE_ALIASES
  });
}
async function createHooks(input, options) {
  pluginOptions = canonicalizeOptions(options);
  if (input && typeof input === "object" && "directory" in input && typeof input.directory === "string") {
    projectDirectory = input.directory;
  }
  resolveConfiguration();
  resolveTestGuardConfiguration();
  resolvedCommentConfig.directory = projectDirectory;
  resolvedTestGuard.directory = projectDirectory;
  if (resolvedCommentConfig.enabled)
    startBackgroundInit();
  if (resolvedTestGuard.enabled)
    startTestCheckerBackgroundInit();
  const memo = new CallMemo;
  const commentGuard = createCommentGuard(() => resolvedCommentConfig, { memo });
  const testGuard = createTestGuard(() => resolvedTestGuard, { memo });
  const auditTool = createGuardAuditTool({ directory: projectDirectory, getConfig: () => resolvedTestGuard });
  const cleanupTool = createGuardCleanupTool({ directory: projectDirectory, getConfig: () => resolvedTestGuard });
  return {
    tool: {
      guard_audit: auditTool,
      guard_cleanup: cleanupTool
    },
    "tool.execute.before": async (input, output) => {
      testGuard.before(input, output);
      await commentGuard.before(input, output);
    },
    "tool.execute.after": async (input, output) => {
      await commentGuard.after(input, output);
      await testGuard.after(input, output);
    }
  };
}
var CommentCheckerPlugin = Plugin.define({
  id: "opencode-guard-plugin",
  async setup(ctx) {
    const hooks = await createHooks({ directory: ctx.location.directory }, ctx.options);
    await ctx.tool.hook("execute.before", (event) => hooks["tool.execute.before"]?.({ tool: canonicalToolName(event.tool), sessionID: event.sessionID, callID: event.id }, { args: event.input ?? {} }));
    await ctx.tool.hook("execute.after", async (event) => {
      const input = { tool: canonicalToolName(event.tool), sessionID: event.sessionID, callID: event.id };
      if (event.status === "error") {
        const failure = `Error: ${event.error.message}`;
        const output = { title: "", output: failure, metadata: {} };
        await hooks["tool.execute.after"]?.(input, output);
        const delta = output.output.slice(failure.length);
        if (delta.length > 0) {
          try {
            event.error.message += delta;
          } catch {}
        }
        return;
      }
      const result = event.result;
      const before = resultText(result);
      const output = {
        title: "",
        output: before,
        metadata: canonicalPatchMetadata(result.metadata ?? {}, ctx.location.directory)
      };
      await hooks["tool.execute.after"]?.(input, output);
      if (output.output !== before) {
        event.result = { ...result, content: rewriteContent(result.content, before, output.output) };
      }
    });
    await ctx.tool.transform((editor) => {
      for (const [name, definition] of Object.entries(hooks.tool ?? {})) {
        editor.add({
          name,
          description: definition.description,
          input: tool3.schema.toJSONSchema(tool3.schema.object(definition.args)),
          execute: async (args) => ({ content: await definition.execute(args) })
        });
      }
    });
    const listed = await ctx.command.list();
    const commands = Array.isArray(listed) ? listed : listed.data ?? [];
    const taken = new Set(commands.map((command) => command?.name).filter((name) => typeof name === "string"));
    const definitions = [
      { name: "guard-audit", definition: GUARD_AUDIT_COMMAND },
      { name: "guard-cleanup", definition: GUARD_CLEANUP_COMMAND }
    ].filter((entry) => !taken.has(entry.name));
    if (definitions.length > 0) {
      await ctx.command.transform((editor) => {
        for (const { name, definition } of definitions) {
          editor.add({
            name,
            description: definition.description,
            execute: async ({ sessionID, prompt, delivery }) => {
              await ctx.session.prompt({ ...prompt, sessionID, text: definition.template, delivery });
            }
          });
        }
      });
    }
  }
});
var index_default = CommentCheckerPlugin;
export {
  CommentCheckerPlugin,
  createHooks,
  index_default as default
};
