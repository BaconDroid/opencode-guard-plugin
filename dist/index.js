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
var COMMENT_CHECKER_FALLBACK_VERSION = "0.10.1";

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
async function extractTarGz(archivePath, destDir) {
  debugLog("Extracting tar.gz:", archivePath, "to", destDir);
  const proc = spawn(["tar", "-xzf", archivePath, "-C", destDir], {
    stdout: "pipe",
    stderr: "pipe"
  });
  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text();
    throw new Error(`tar extraction failed (exit ${exitCode}): ${stderr}`);
  }
}
async function extractZip(archivePath, destDir) {
  debugLog("Extracting zip:", archivePath, "to", destDir);
  const proc = process.platform === "win32" ? spawn(["powershell", "-command", `Expand-Archive -Path '${archivePath}' -DestinationPath '${destDir}' -Force`], {
    stdout: "pipe",
    stderr: "pipe"
  }) : spawn(["unzip", "-o", archivePath, "-d", destDir], {
    stdout: "pipe",
    stderr: "pipe"
  });
  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text();
    throw new Error(`zip extraction failed (exit ${exitCode}): ${stderr}`);
  }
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
      stderr: "pipe",
      ...options.env ? { env: { ...process.env, ...options.env } } : {}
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
function safeCodePoint(codePoint) {
  return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 1114111 ? String.fromCodePoint(codePoint) : "\uFFFD";
}
function decodeXml(value) {
  return value.replace(/&#x([0-9a-fA-F]+);/g, (_match, hex) => safeCodePoint(Number.parseInt(hex, 16))).replace(/&#(\d+);/g, (_match, dec) => safeCodePoint(Number.parseInt(dec, 10))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
function escapeCell(value) {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, TRUNCATED_CELL);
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
async function runCommentChecker(input, options = {}) {
  const binaryPath = options.cliPath ?? getCommentCheckerPathSync();
  if (!binaryPath) {
    debugLog2("comment-checker binary not found");
    return didNotRunComment("binary not found");
  }
  if (!existsSync2(binaryPath)) {
    debugLog2("comment-checker binary does not exist:", binaryPath);
    return didNotRunComment(`binary not found at ${binaryPath}`);
  }
  const stale = await staleBinaryReason(binaryPath, "comment-checker", options.expectedVersion ?? getCommentCheckerVersionFromCachePath(binaryPath), options.timeoutMs);
  if (stale) {
    debugLog2(stale);
    return didNotRunComment(stale);
  }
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
    return { hasComments: false, message: "" };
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
  const index = stderr.indexOf(CLEANUP_SUMMARY_MARKER);
  if (index < 0)
    return;
  const summary = stderr.slice(index).trim();
  return summary.length > 0 ? summary : undefined;
}
function minConfidenceArgs(options) {
  return options.minConfidence ? ["--min-confidence", options.minConfidence] : [];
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
  const binaryPath = options.cliPath ?? getTestCheckerPathSync();
  if (!binaryPath) {
    debugLog2("test-checker binary not found");
    return { kind: "did-not-run", reason: "binary not found" };
  }
  if (!existsSync2(binaryPath)) {
    debugLog2("test-checker binary does not exist:", binaryPath);
    return { kind: "did-not-run", reason: `binary not found at ${binaryPath}` };
  }
  const stale = await staleBinaryReason(binaryPath, "test-checker", options.expectedVersion ?? getTestCheckerVersionFromCachePath(binaryPath), options.timeoutMs);
  if (stale) {
    debugLog2(stale);
    return { kind: "did-not-run", reason: stale };
  }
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
  if (exitCode === 0) {
    const summary = parseCleanupSummary(stderr);
    const withheld = parseWithheldNotice(stderr);
    return {
      kind: "findings",
      findings: [],
      ...summary ? { summary } : {},
      ...withheld ? { withheld } : {}
    };
  }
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
  const summary = parseCleanupSummary(stderr);
  const withheld = parseWithheldNotice(stderr);
  return {
    kind: "findings",
    findings,
    ...summary ? { summary } : {},
    ...withheld ? { withheld } : {}
  };
}

// src/core/config.ts
function asStripPolicy(value) {
  if (typeof value !== "string")
    return;
  const normalized = value.trim().toLowerCase();
  if (normalized === "conservative" || normalized === "balanced" || normalized === "aggressive")
    return normalized;
  return;
}
function asMinConfidence(value) {
  if (typeof value !== "string")
    return;
  const normalized = value.trim().toLowerCase();
  if (normalized === "low" || normalized === "medium" || normalized === "high")
    return normalized;
  return;
}
function asFailureNotice(value) {
  if (typeof value !== "string")
    return;
  const normalized = value.trim().toLowerCase();
  if (normalized === "once" || normalized === "always" || normalized === "off")
    return normalized;
  return;
}
function asAutoFix(value) {
  if (typeof value !== "string")
    return;
  const normalized = value.trim().toLowerCase();
  if (normalized === "off" || normalized === "propose" || normalized === "apply")
    return normalized;
  return;
}
function asString(value) {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
function asCount(value, minimum) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : Number.NaN;
  return Number.isFinite(parsed) && parsed >= minimum ? Math.floor(parsed) : undefined;
}
function asTools(value) {
  const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : undefined;
  if (!entries)
    return;
  const tools = entries.filter((entry) => typeof entry === "string").map((entry) => entry.trim().toLowerCase()).filter((entry) => entry.length > 0);
  return tools.length > 0 ? tools : undefined;
}
function asPatterns(value) {
  const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : undefined;
  if (!entries)
    return;
  const patterns = entries.filter((entry) => typeof entry === "string").map((entry) => entry.trim()).filter((entry) => entry.length > 0);
  return patterns.length > 0 ? patterns : undefined;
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
  if (typeof value !== "string")
    return;
  const normalized = value.trim().toLowerCase();
  if (normalized === "off" || normalized === "warn")
    return normalized;
  return;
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
// src/rules/tests/path-predicates.json
var path_predicates_default = {
  source: "BaconDroid/test-checker",
  ref: "39f921041f0fc058283ae5b8da57650892f17ca1",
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
    "codecov.yml"
  ],
  harness_filename_prefixes: [
    "jest.config",
    "vitest.config",
    "karma.conf",
    ".nycrc"
  ],
  harness_path_substrings: [
    ".github/workflows/",
    ".gitlab-ci"
  ],
  sensitive_harness_basenames: [
    "pytest.ini",
    "tox.ini",
    "conftest.py"
  ],
  sensitive_harness_filename_prefixes: [
    "jest.config",
    "vitest.config"
  ],
  sensitive_harness_path_substrings: [
    ".github/workflows/",
    ".gitlab-ci"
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
    if (entry.preimage?.filePath === filePath)
      return entry.preimage.content;
    const content = readFileIfExists(filePath);
    entry.preimage = { filePath, content };
    return content;
  }
  read(key, filePath) {
    const entry = this.entry(key);
    if (entry.disk?.filePath === filePath)
      return entry.disk.content;
    const content = readFileIfExists(filePath);
    entry.disk = { filePath, content };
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

class AnalyzerRegistry {
  analyzers = [];
  register(analyzer) {
    this.analyzers.push(analyzer);
  }
  forTrigger(trigger) {
    return this.analyzers.filter((analyzer) => analyzer.trigger === trigger);
  }
  async run(trigger, ctx) {
    const results = [];
    for (const analyzer of this.forTrigger(trigger)) {
      try {
        if (!analyzer.isEnabled())
          continue;
        results.push(await analyzer.analyze(ctx));
      } catch (err) {
        debugLog3(`analyzer ${analyzer.id} failed (fail-open):`, err);
      }
    }
    return results;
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
function collectBypasses(text, matchers) {
  const bypasses = [];
  const lines = text.split(`
`);
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const allow = line.match(matchers.allowReason);
    if (allow)
      bypasses.push({ kind: "allow", line: i + 1, reason: allow[1].trim() });
    if (matchers.disableFile.test(line))
      bypasses.push({ kind: "disable-file", line: i + 1, reason: "" });
  }
  return bypasses;
}
function isFileDisabled(text, matchers) {
  return matchers.disableFile.test(text);
}
function applyBypass(newText, matchers) {
  const notes = collectBypasses(newText, matchers);
  return {
    notes,
    fileDisabled: isFileDisabled(newText, matchers),
    covers: (line) => withinAllowWindow(newText, line, matchers)
  };
}
function withinAllowWindow(text, line, matchers, window = BYPASS_WINDOW) {
  if (line <= 0)
    return false;
  const lines = text.split(`
`);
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
function formatFindings(findings, maxExcerpt = 80) {
  return findings.map((finding) => {
    const location = `${finding.filePath}:${finding.line}`;
    const confidence = finding.confidence ? ` (confidence: ${finding.confidence})` : "";
    return `- [${finding.severity}] ${finding.rule} (${location}): ${finding.message}${confidence}
  > ${truncateExcerpt(finding.excerpt, maxExcerpt)}`;
  }).join(`
`);
}
function renderFeedback(findings, options = {}) {
  if (findings.length === 0)
    return "";
  const body = formatFindings(findings, options.maxExcerpt);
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
function resolveGuardConfig(getResolved, fallback) {
  try {
    return getResolved();
  } catch {
    return fallback;
  }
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
  return text.split(`
`).some((line) => matchers.allow.test(line) || matchers.disableFile.test(line));
}
function contentHasBypass(content, matchers) {
  return content !== undefined && textHasBypass(content, matchers);
}
function contentHasDisableMarker(content, matchers) {
  return content !== undefined && content.split(`
`).some((line) => matchers.disableFile.test(line));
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

// src/rules/tests/patterns.ts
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
  for (const rule of PATH_PREDICATE_CONTRACT.extension_test_name_rules) {
    if (!rule.extensions.includes(ext))
      continue;
    if (rule.filename_prefixes.some((prefix) => file.startsWith(prefix)))
      return true;
    if (rule.filename_suffixes.some((suffix) => file.endsWith(suffix)))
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
var SENSITIVE_HARNESS_PATH_TABLE = {
  pathSubstrings: PATH_PREDICATE_CONTRACT.sensitive_harness_path_substrings,
  filenames: PATH_PREDICATE_CONTRACT.sensitive_harness_basenames,
  filenamePrefixes: PATH_PREDICATE_CONTRACT.sensitive_harness_filename_prefixes
};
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
// src/rules/tests/binary-rule-ids.json
var binary_rule_ids_default = {
  source: "BaconDroid/test-checker",
  ref: "16acd2af3bac53150e68a8460a3f70e532c03caa",
  rules: [
    "skip-added",
    "focus-added",
    "assertion-removed",
    "test-removed",
    "gutted-test",
    "no-assertion",
    "tautological-assertion",
    "constant-assertion",
    "weakened-assertion",
    "swallowed-error",
    "incomplete-assertion",
    "unawaited-assertion",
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

// src/rules/tests/rule-ids.ts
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

// src/rules/tests/analyzer.ts
var BYPASS_MATCHERS = bypassMatchers("test-guard");
function severityFor(checks, ruleId) {
  return resolveRuleSeverity(checks, ruleId).severity;
}
function buildTestCheckerInput(change, ctx, isTestFile, cwd) {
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
  return {
    session_id: ctx.sessionID,
    tool_name: toolName,
    transcript_path: "",
    cwd,
    hook_event_name: COMMENT_CHECKER_EVENT,
    is_test_file: isTestFile,
    tool_input: toolInput
  };
}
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
    severity: severityFor(checks, finding.rule),
    excerpt: excerptFromSource(change, finding.line, finding.message),
    ...finding.confidence ? { confidence: finding.confidence } : {}
  }));
}
function createTestEngineAnalyzer(getConfig, run = runTestChecker) {
  return {
    id: "test-engine",
    trigger: "after",
    isEnabled: () => getConfig().enabled,
    analyze: async (ctx) => {
      const change = ctx.change;
      if (!change)
        return {};
      const config = getConfig();
      const isTestFile = config.isTestFile ?? isTestPath(change.filePath, config.testPatterns);
      const isHarnessFile = isHarnessPath(change.filePath);
      const isConfigFile = isTestConfigPath(change.filePath);
      const shouldCheck = (isTestFile || isHarnessFile || isConfigFile) && !change.isDelete && change.newText.trim().length > 0;
      if (!shouldCheck)
        return {};
      let outcome = null;
      try {
        const autoFix = config.autoFix ?? "off";
        const strip = autoFix !== "off" && ctx.strip !== false;
        outcome = await run(buildTestCheckerInput(change, ctx, isTestFile && !isHarnessFile && !isConfigFile, config.directory ?? process.cwd()), {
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
        const bypass = applyBypass(change.newText, BYPASS_MATCHERS);
        const findings = binaryToFindings(outcome.findings, change, config.checks).filter((finding) => !bypass.fileDisabled && !bypass.covers(finding.line));
        return {
          findings,
          bypasses: bypass.notes,
          ...outcome.summary ? { summary: outcome.summary } : {},
          ...outcome.withheld ? { notice: outcome.withheld } : {}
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
  const registry = new AnalyzerRegistry;
  registry.register(createTestEngineAnalyzer(getResolved, deps.runTestChecker));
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
      const relevantPath = filePath !== undefined && (isTestFileForAnalysis(filePath, resolved.testPatterns) || isHarnessPath(filePath) || isTestConfigPath(filePath));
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
          const diskText = toolLower === "write" ? change.newText : memo ? memo.read(memoKey, change.filePath) : readFileIfExists(change.filePath);
          const results = await registry.run("after", {
            tool: input.tool,
            sessionID: input.sessionID,
            change,
            strip: !textHasBypass(change.newText, REMOVAL_BLOCKING_MARKERS) && !contentHasBypass(diskText, REMOVAL_BLOCKING_MARKERS)
          });
          const changeFindings = [];
          const changeBypasses = [];
          const diskDisabled = toolLower !== "write" && contentHasDisableMarker(diskText, PLUGIN_MARKERS);
          for (const result of results) {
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
function bypassState(newText, oldText, language, diskDisabled = false) {
  const bypass = applyBypass(newText, MATCHERS);
  const { added } = diffLines(oldText, newText);
  const addedComments = added.filter((line) => isCommentLine(line, language));
  const lines = newText.split(`
`);
  const used = new Set;
  const lineNumbers = [];
  for (const comment of addedComments) {
    const index = lines.findIndex((line, i) => !used.has(i) && line === comment);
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
var COMMENT_OPENERS = ["//", "/*", "#", "--", "<!--", "{-", "(*", "=begin", '"""', "'''"];
var CHECKER_CONFIG_FILE = ".comment-checker.json";
function basename(filePath) {
  const index = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
  return index >= 0 ? filePath.slice(index + 1) : filePath;
}
function mayContainComment(change, fullText) {
  if (basename(change.filePath) === CHECKER_CONFIG_FILE)
    return true;
  if (change.language === "unknown" || fullText === undefined)
    return true;
  return COMMENT_OPENERS.some((token) => fullText.includes(token));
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
function isCheckedPath(filePath, paths) {
  return matchPathFilter(paths, filePath);
}
function createCommentBinaryAnalyzer(getConfig, run = runCommentChecker, resolvePath = getCommentCheckerPath) {
  return {
    id: "comment-binary",
    trigger: "after",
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
      return result.hasComments && result.message ? { raw: result.message } : {};
    }
  };
}
function createCommentGuard(getConfig, deps = {}) {
  const pendingCalls = new PendingCallStore;
  const budget = new GuardBudget;
  const registry = new AnalyzerRegistry;
  registry.register(createCommentBinaryAnalyzer(getConfig, deps.runCheck, deps.resolvePath));
  const didNotRunWarned = new SessionOnce;
  const memo = deps.memo;
  function warnDidNotRun(sessionID, output, reason) {
    const mode = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG).failureNotice ?? "once";
    if (!allowFailureNotice(mode, didNotRunWarned, sessionID))
      return;
    appendGuardMessage(output, didNotRunMessage("comment-checker", reason));
  }
  async function reportComments(sessionID, toolName, toolInput, output, change, diskText) {
    try {
      const { appendPrompt, maxWarningsPerFile, dedupWindowMs } = resolveGuardConfig(getConfig, DEFAULT_COMMENT_CONFIG);
      const filePath = toolInput.file_path ?? "";
      const diskDisabled = toolName.toLowerCase() !== "write" && contentHasDisableMarker(diskText, MATCHERS);
      const bypass = bypassState(change.newText, change.oldText, detectLanguage(filePath), diskDisabled);
      if (bypass.suppress) {
        debugLog5("comment guard bypassed for", filePath);
        if (bypass.notes.length > 0)
          appendGuardMessage(output, commentBypassFooter(filePath, bypass.notes));
        return;
      }
      budget.setMaxWarningsPerFile(maxWarningsPerFile);
      budget.setDedupWindowMs(dedupWindowMs);
      if (!budget.shouldEmit(sessionID, COMMENT_RULE, filePath)) {
        debugLog5("warning budget spent for", filePath);
        return;
      }
      const results = await registry.run("after", {
        tool: toolName,
        sessionID,
        args: toolInput,
        strip: bypass.notes.length === 0 && !contentHasBypass(diskText, REMOVAL_BLOCKING_MARKERS)
      });
      const didNotRun = results.find((result) => result.didNotRun !== undefined)?.didNotRun;
      if (didNotRun !== undefined)
        warnDidNotRun(sessionID, output, didNotRun);
      const message = renderAnalyzerResults(results, { appendPrompt });
      if (message.length > 0) {
        budget.record(sessionID, COMMENT_RULE, filePath);
        appendGuardMessage(output, message);
        if (bypass.notes.length > 0)
          appendGuardMessage(output, commentBypassFooter(filePath, bypass.notes));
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
      if (!isCheckedPath(filePath, resolved.paths)) {
        debugLog5("path not in comment_checker.paths; skipping:", filePath);
        return;
      }
      let preimage;
      const content = typeof output.args.content === "string" ? output.args.content : undefined;
      if (content !== undefined && COMMENT_OPENERS.some((token) => content.includes(token))) {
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
            if (!isCheckedPath(change.filePath, resolved.paths))
              continue;
            const diskText = memo ? memo.read(key, change.filePath) : readFileIfExists(change.filePath);
            if (!mayContainComment(change, diskText))
              continue;
            await reportComments(input.sessionID, APPLY_PATCH_TOOL_NAME, {
              file_path: change.filePath,
              old_string: change.oldText,
              new_string: change.newText
            }, output, { oldText: change.oldText, newText: change.newText }, diskText);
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
      if (!mayContainComment(change, diskText)) {
        debugLog5("no comment token in the file; skipping");
        return;
      }
      await reportComments(input.sessionID, toolLower.charAt(0).toUpperCase() + toolLower.slice(1), {
        file_path: filePath,
        content: readString(pendingCall.args, "content"),
        old_string: readString(pendingCall.args, "oldString", "old_string"),
        new_string: readString(pendingCall.args, "newString", "new_string"),
        edits: pendingCall.args.edits
      }, output, { oldText: change.oldText, newText: change.newText }, diskText);
    } catch (err) {
      debugLog5("after failed (fail-open):", err);
    }
  }
  return { before, after };
}

// src/audit.ts
import { tool } from "@opencode-ai/plugin";
import { readdirSync as readdirSync2, statSync } from "fs";
import { isAbsolute as isAbsolute2, join as join3, relative as relative2, sep as sep2 } from "path";

// src/core/test-command.ts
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
function walk(dir, out, limit) {
  if (out.length >= limit)
    return;
  let entries;
  try {
    entries = readdirSync2(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= limit)
      return;
    if (entry.startsWith(".") && entry !== ".env.example")
      continue;
    const full = join3(dir, entry);
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry))
        continue;
      walk(full, out, limit);
    } else if (stat.isFile()) {
      out.push(full);
    }
  }
}
function gitTrackedFiles(directory) {
  try {
    const result = Bun.spawnSync(["git", "ls-files"], { cwd: directory, stdout: "pipe", stderr: "ignore" });
    if (result.exitCode === 0) {
      return result.stdout.toString().split(`
`).filter((line) => line.trim().length > 0).map((line) => join3(directory, line));
    }
  } catch {}
  return;
}
function expandGlobEntry(directory, pattern) {
  const candidates = gitTrackedFiles(directory) ?? (() => {
    const files = [];
    walk(directory, files, MAX_FILES);
    return files;
  })();
  const prefix = directory.endsWith(sep2) ? directory : directory + sep2;
  const normalizedPattern = pattern.replace(/\\/g, "/");
  return candidates.filter((file) => {
    const relative = file.startsWith(prefix) ? file.slice(prefix.length) : file;
    return matchesGlob(normalizedPattern, relative.replace(/\\/g, "/"));
  });
}
function listRepositoryFiles(directory, paths) {
  const collected = [];
  if (paths && paths.length > 0) {
    for (const entry of paths) {
      if (/[*?]/.test(entry)) {
        collected.push(...expandGlobEntry(directory, entry));
        if (collected.length >= MAX_FILES)
          break;
        continue;
      }
      const abs = isAbsolute2(entry) ? entry : join3(directory, entry);
      const rel = relative2(directory, abs);
      if (rel === ".." || rel.startsWith(`..${sep2}`) || isAbsolute2(rel))
        continue;
      try {
        const stat = statSync(abs);
        if (stat.isDirectory())
          walk(abs, collected, MAX_FILES);
        else if (stat.isFile())
          collected.push(abs);
      } catch {}
    }
    return collected.slice(0, MAX_FILES);
  }
  const tracked = gitTrackedFiles(directory);
  if (tracked)
    return tracked.slice(0, MAX_FILES);
  walk(directory, collected, MAX_FILES);
  return collected;
}
var COMMENT_BLOCK = /<comment\s+([^>]*)>([\s\S]*?)<\/comment>/g;
function parseCommentAttributes(attrText) {
  const attributes = {};
  const regex = /([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g;
  let match;
  while ((match = regex.exec(attrText)) !== null) {
    attributes[match[1]] = decodeXml(match[2]);
  }
  return attributes;
}
function parseCommentsXml(xml) {
  const comments = [];
  const re = new RegExp(COMMENT_BLOCK.source, "g");
  let match;
  while ((match = re.exec(xml)) !== null) {
    const attributes = parseCommentAttributes(match[1]);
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
    return { findings: [] };
  const input = {
    session_id: "guard-audit",
    tool_name: "Write",
    transcript_path: "",
    cwd: deps.directory ?? process.cwd(),
    hook_event_name: COMMENT_CHECKER_EVENT,
    is_test_file: file.isTestFile ?? true,
    tool_input: { file_path: file.filePath, content }
  };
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
async function defaultRunCheck(filePath, content) {
  const cliPath = await getCommentCheckerPath();
  if (!cliPath) {
    return { findings: [], didNotRun: "comment-checker binary not found" };
  }
  const result = await runCommentChecker(commentHookInput({
    sessionID: "guard-audit",
    toolName: "Write",
    cwd: process.cwd(),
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
    return { findings: [] };
  const runCheck = deps.runCheck ?? defaultRunCheck;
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
function renderAudit(report, format = "markdown") {
  if (format === "json")
    return JSON.stringify(report, null, 2);
  const lines = [];
  lines.push("# Test guard audit");
  lines.push("");
  lines.push(`Scope: ${report.scope} \u2014 generated ${report.generatedAt}`);
  if (report.testCommand)
    lines.push(`Test command: \`${report.testCommand}\``);
  lines.push("");
  if (report.comments.length > 0) {
    lines.push(`## Comments (${report.comments.length})`);
    lines.push("");
    lines.push("| file:line | action | confidence | excerpt |");
    lines.push("|---|---|---|---|");
    for (const finding of report.comments) {
      lines.push(`| ${display(finding.filePath)}:${finding.line} | ${finding.action} | ${finding.confidence} | ${escapeCell(finding.text)} |`);
    }
    lines.push("");
  }
  if (report.tests.length > 0) {
    lines.push(`## Tests (${report.tests.length})`);
    lines.push("");
    lines.push("| file:line | rule | action | confidence | excerpt |");
    lines.push("|---|---|---|---|---|");
    for (const finding of report.tests) {
      lines.push(`| ${display(finding.filePath)}:${finding.line} | ${finding.rule} | ${finding.action} | ${finding.confidence} | ${escapeCell(finding.text)} |`);
    }
    lines.push("");
  }
  if (report.skipped.length > 0) {
    lines.push("## Skipped");
    lines.push("");
    for (const skipped of report.skipped)
      lines.push(`- ${skipped}`);
    lines.push("");
  }
  if (report.didNotRun.length > 0) {
    lines.push("## Did not run");
    lines.push("");
    for (const reason of report.didNotRun)
      lines.push(`- ${reason}`);
    lines.push("");
    lines.push("Nothing below is evidence of a clean file: the check never ran.");
    lines.push("");
  }
  if (report.comments.length === 0 && report.tests.length === 0) {
    lines.push(report.didNotRun.length > 0 ? "No findings, but the check did not run - see Did not run above." : "No findings. Nothing to clean up.");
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
function display(filePath) {
  return relative2(process.cwd(), filePath) || filePath;
}
async function runAudit(options, deps = {}) {
  const scope = options.scope ?? "both";
  const format = options.format ?? "markdown";
  const includeAdvisory = options.includeAdvisory ?? false;
  const config = (() => {
    try {
      return options.getConfig();
    } catch {
      return;
    }
  })();
  const testPatterns = config?.testPatterns ?? [];
  const skipped = [];
  const files = listRepositoryFiles(options.directory, options.paths);
  const audited = [];
  for (const filePath of files) {
    if (isSecretFile(filePath)) {
      skipped.push(`${display(filePath)} (secret file pattern)`);
      continue;
    }
    const language = detectLanguage(filePath);
    const nonTestGate = isHarnessPath(filePath) || isTestConfigPath(filePath);
    if (!isSupportedLanguage(language) && !(nonTestGate && scope !== "comments"))
      continue;
    if (scope !== "comments" && !isSelectedTestPath(filePath, testPatterns))
      continue;
    audited.push({ filePath, display: display(filePath), language, isTestFile: isTestFileForAnalysis(filePath, testPatterns) });
  }
  const comments = [];
  const tests = [];
  const didNotRun = new Set;
  for (const file of audited) {
    try {
      if (scope === "comments" || scope === "both") {
        const outcome = await auditComments(file, deps);
        comments.push(...outcome.findings);
        if (outcome.didNotRun)
          didNotRun.add(`${file.display}: ${outcome.didNotRun}`);
      }
      if (scope === "tests" || scope === "both") {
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
    testCommand: config?.testCommand ?? detectTestCommand(options.directory)
  }, format);
}
function createGuardAuditTool(options) {
  return tool({
    description: "Read-only audit of existing comments and tests. Produces a cleanup plan (markdown or json) that the agent applies afterwards. Never modifies files.",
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
  template: "Use the guard_audit tool to audit the current repository's existing comments and tests, then apply the cleanup plan it returns. Report what you changed.",
  description: "Audit existing comments and tests and produce a cleanup plan"
};

// src/cleanup.ts
import { tool as tool2 } from "@opencode-ai/plugin";
import { spawnSync } from "child_process";
import { existsSync as existsSync4, readFileSync as readFileSync4 } from "fs";
import { relative as relative3 } from "path";
var CLEANUP_TIMEOUT_MS = 30000;
var SUMMARY_MARKER = "[test-checker] cleanup pass";
var SUMMARY_LINE = /\[test-checker\] cleanup pass(?: \(([a-z]+)\))?:/;
var STRIP_CAPABLE_VERSION = [0, 4, 0];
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
  return {
    session_id: "guard-cleanup",
    tool_name: "Write",
    transcript_path: "",
    cwd,
    hook_event_name: COMMENT_CHECKER_EVENT,
    is_test_file: true,
    tool_input: { file_path: filePath, content }
  };
}
async function defaultRun(input, binaryPath, timeoutMs, policy, propose) {
  if (!existsSync4(binaryPath)) {
    return { kind: "did-not-run", reason: `binary not found at ${binaryPath}` };
  }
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
  return { kind: "output", stderr: outcome.stderr, exitCode: outcome.exitCode };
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
function readVersion(binaryPath) {
  const result = spawnSync(binaryPath, ["--version"], { encoding: "utf8", timeout: 5000 });
  if (result.error || typeof result.stdout !== "string")
    return;
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(result.stdout);
  return match ? match[0] : undefined;
}
function meetsVersion(version, floor) {
  const parts = version.split(".").map(Number);
  for (let index = 0;index < floor.length; index += 1) {
    const have = parts[index] ?? 0;
    const need = floor[index] ?? 0;
    if (have !== need)
      return have > need;
  }
  return true;
}
async function collectCleanup(options, deps = {}) {
  const directory = options.directory;
  const testPatterns = options.testPatterns ?? [];
  const run = deps.run ?? defaultRun;
  const policy = options.stripPolicy ?? "balanced";
  const propose = options.propose === true;
  const skipped = [];
  const testFiles = [];
  for (const filePath of listRepositoryFiles(directory, options.paths)) {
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
      stripPolicy: policy
    };
  }
  const files = [];
  for (const filePath of testFiles) {
    let content;
    try {
      content = readFileSync4(filePath, "utf8");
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
    const outcome = await run(cleanupPayload(filePath, directory, content), binaryPath, options.timeoutMs ?? CLEANUP_TIMEOUT_MS, policy, propose);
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
      after = readFileSync4(filePath, "utf8");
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
  const version = missingSummary ? readVersion(binaryPath) : undefined;
  return {
    directory,
    files,
    skipped,
    binaryAvailable: true,
    unsupported: missingSummary,
    version,
    generatedAt: new Date().toISOString(),
    stripPolicy: policy,
    ...reportedPolicy ? { reportedPolicy } : {},
    ...propose ? { propose: true } : {}
  };
}
function renderCleanup(report) {
  const lines = [];
  lines.push("# Test guard cleanup");
  lines.push("");
  lines.push(`Generated ${report.generatedAt}`);
  lines.push("");
  const removed = report.files.reduce((count, file) => count + file.removed.length, 0);
  const kept = report.files.reduce((count, file) => count + file.kept.length, 0);
  if (!report.binaryAvailable) {
    if (report.unsupported && report.version !== undefined) {
      const belowFloor = !meetsVersion(report.version, STRIP_CAPABLE_VERSION);
      lines.push(belowFloor ? `test-checker ${report.version} predates \`--strip\`; install test-checker ${STRIP_CAPABLE_VERSION.join(".")} or newer. Nothing was rewritten.` : `test-checker ${report.version} did not report a cleanup pass; nothing was rewritten.`);
      appendSkipped(lines, report.skipped);
      return lines.join(`
`);
    }
    lines.push("No test-checker binary available; nothing was checked or rewritten.");
    appendSkipped(lines, report.skipped);
    return lines.join(`
`);
  }
  if (report.files.length === 0) {
    lines.push("No test files found. Nothing to clean up.");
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
    lines.push(`## ${report.propose ? "Proposed removals" : "Removed"} (${removed})`);
    lines.push("");
    lines.push("| file | test | rule |");
    lines.push("|---|---|---|");
    for (const file of report.files) {
      for (const item of file.removed) {
        lines.push(`| ${escapeCell(file.display)} | ${escapeCell(item.name)} | ${item.rule} |`);
      }
    }
    lines.push("");
  }
  if (kept > 0) {
    lines.push(`## Kept awaiting approval (${kept})`);
    lines.push("");
    lines.push("| file | test | rule |");
    lines.push("|---|---|---|");
    for (const file of report.files) {
      for (const item of file.kept) {
        lines.push(`| ${escapeCell(file.display)} | ${escapeCell(item.name)} | ${item.rule} |`);
      }
    }
    lines.push("");
    lines.push('Approve a removal with a "remove" entry (`{"glob","reasons","reason"}`, reason at least 12 characters) in the git root\'s `.test-checker.json`, then run the cleanup again. The `rules` key is still accepted as the legacy alias. The binary enforces the approval; the plugin never rewrites an unapproved candidate.');
    lines.push("");
  }
  const notes = report.files.filter((file) => file.note);
  if (notes.length > 0) {
    lines.push("## Notes");
    lines.push("");
    for (const file of notes)
      lines.push(`- \`${file.display}\`: ${file.note}`);
    lines.push("");
  }
  const errors = report.files.filter((file) => file.error);
  if (errors.length > 0) {
    lines.push("## Files that could not be cleaned");
    lines.push("");
    for (const file of errors)
      lines.push(`- \`${file.display}\`: ${file.error}`);
    lines.push("");
  }
  const noSummary = report.files.filter((file) => !file.summary && !file.error);
  if (noSummary.length > 0) {
    lines.push("## No cleanup summary");
    lines.push("");
    lines.push("These files got no cleanup summary from the binary, which happens when it predates `--strip`. Nothing was rewritten.");
    for (const file of noSummary)
      lines.push(`- \`${file.display}\``);
    lines.push("");
  }
  const warnings = report.files.filter((file) => file.warning);
  if (warnings.length > 0) {
    lines.push("## Warnings");
    lines.push("");
    for (const file of warnings)
      lines.push(`- \`${file.display}\`: warning: ${file.warning}`);
    lines.push("");
  }
  if (removed === 0 && kept === 0 && errors.length === 0 && noSummary.length === 0) {
    lines.push("No cleanup candidates. Nothing to clean up.");
  }
  appendSkipped(lines, report.skipped);
  return lines.join(`
`);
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
      try {
        const config = (() => {
          try {
            return options.getConfig();
          } catch {
            return;
          }
        })();
        return await runCleanup({
          directory: options.directory,
          testPatterns: config?.testPatterns ?? [],
          stripPolicy: config?.stripPolicy,
          ...args?.paths ? { paths: args.paths } : {},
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
  enabled: true,
  maxWarningsPerFile: 0,
  dedupWindowMs: 0,
  triggerTools: new Set(DEFAULT_TRIGGER_TOOLS),
  paths: [],
  timeoutMs: DEFAULT_CLI_TIMEOUT_MS,
  autoFix: "off",
  stripPolicy: "balanced",
  minConfidence: "low"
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
  enabled: true,
  testPatterns: [...DEFAULT_TEST_PATTERNS],
  testCommand: null,
  checks: { ...DEFAULT_TEST_CHECKS },
  maxWarningsPerFile: 0,
  triggerTools: new Set(DEFAULT_TRIGGER_TOOLS),
  autoFix: "off",
  stripPolicy: "balanced",
  minConfidence: "medium"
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
