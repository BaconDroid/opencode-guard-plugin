// @bun
// src/index.ts
import { tool as tool4 } from "@opencode-ai/plugin";
import { Plugin } from "@opencode/plugin";
import { isAbsolute as isAbsolute4, join as join5 } from "path";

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
function runShellCommand(command, options = {}) {
  return runProcess(["/bin/sh", "-c", command], options);
}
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
      debugLog2(`cannot resolve a ${spec.label} version; binary engine unavailable`);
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
        debugLog2(`cannot resolve a ${spec.label} version; binary engine unavailable`);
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
    debugLog2("no parseable <finding> in test-checker stderr; falling back");
    return { kind: "fallback" };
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
function asEngine(value) {
  if (typeof value !== "string")
    return;
  const normalized = value.trim().toLowerCase();
  if (normalized === "binary" || normalized === "regex")
    return normalized;
  return;
}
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
function maskStrings(text) {
  const chars = text.split("");
  let quote;
  let rawHashes = -1;
  for (let i = 0;i < chars.length; i++) {
    const char = chars[i];
    if (quote) {
      if (rawHashes >= 0) {
        if (char === '"') {
          let hashes = 0;
          while (hashes < rawHashes && chars[i + 1 + hashes] === "#")
            hashes += 1;
          if (hashes === rawHashes) {
            for (let k = 0;k <= rawHashes; k++)
              chars[i + k] = " ";
            i += rawHashes;
            quote = undefined;
            rawHashes = -1;
            continue;
          }
        }
        if (char !== `
`)
          chars[i] = " ";
        continue;
      }
      if (char === "\\") {
        chars[i] = " ";
        if (i + 1 < chars.length && chars[i + 1] !== `
`)
          chars[i + 1] = " ";
        i += 1;
        continue;
      }
      if (char === quote) {
        quote = undefined;
        chars[i] = " ";
      } else if (char !== `
`) {
        chars[i] = " ";
      }
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      chars[i] = " ";
      continue;
    }
    if (char === "r" || char === "b") {
      const match = /^(?:b?r)(#*)"/.exec(text.slice(i, i + 14));
      if (match) {
        rawHashes = match[1].length;
        quote = '"';
        for (let k = 0;k < match[0].length; k++)
          chars[i + k] = " ";
        i += match[0].length - 1;
      }
    }
  }
  return chars.join("");
}
function stripStringLiterals(text) {
  let out = "";
  let quote;
  for (let i = 0;i < text.length; i++) {
    const char = text[i];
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
    out += char;
  }
  return out;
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
function countRealLines(text, language) {
  return text.split(`
`).map((line) => stripComments(line, language)).filter((line) => line.trim().length > 0).length;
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
function runAnalyzer(analyzer, ctx) {
  try {
    if (!analyzer.isEnabled())
      return {};
    return analyzer.analyze(ctx);
  } catch {
    return {};
  }
}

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
function fallbackMessage(tool, reason) {
  return `${tool} did not run \u2014 the in-process regex rules were used instead.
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
var SKIP_FOCUS_PATTERNS = {
  js: [/\.(?:skip|only|todo)\s*\(/, /\b(?:xit|xdescribe|xtest)\s*\(/],
  ts: [/\.(?:skip|only|todo)\s*\(/, /\b(?:xit|xdescribe|xtest)\s*\(/],
  python: [
    /@pytest\.mark\.skip(?!if)/,
    /@pytest\.mark\.(?:xfail)/,
    /@unittest\.skip(?!If|Unless)/,
    /\.skipIf\s*\(/
  ],
  go: [/\bt\.Skip(?:f|Now)?\s*\(/],
  rust: [/#\[ignore\]/]
};
var CONDITIONAL_SKIP_PATTERNS = [
  /skipif/i,
  /skipIf(?:Unless)?\s*\(/,
  /@unittest\.skipIf/,
  /@unittest\.skipUnless/,
  /\bif\s+.*\bskip/i
];
var TAUTOLOGICAL_PATTERNS = [
  /\bassert\s+True\b/,
  /\bassertTrue\s*\(\s*True\s*\)/,
  /\bexpect\s*\(\s*true\s*\)\s*\.toBe\s*\(\s*true\s*\)/,
  /\bassert\.ok\s*\(\s*true\s*\)/,
  /\bassertEquals\s*\(\s*(\w+)\s*,\s*\1\s*\)/,
  /\bassert\s+(\w+)\s*==\s*\1\b/
];
var ASSERTION_PATTERNS = [
  /\bassert\b/,
  /\bassert\w*\s*[!(]/,
  /\bexpect\s*\(/,
  /\bfail\s*\(/,
  /\bverify\s*\(/,
  /\bshould\b/,
  /\braises\b/,
  /\bthrows\b/,
  /\bassertRaises\b/,
  /\bt\.(?:Error|Fatal)\b/,
  /\bpanic!\s*\(/,
  /\brequire\./
];
var ASSERTION_COUNT_PATTERNS = [
  /\bassert\w*\s*\(/,
  /\bassert\s+/,
  /\bexpect\s*\(/,
  /\bassertEqual\b/,
  /\bassertRaises\b/,
  /\bverify\b/,
  /\bassertThat\b/,
  /\bself\.assert\w+/
];
var MATCHER_LOOSENINGS = [
  { before: /assertEqual\s*\(/, after: /assertTrue\s*\(/, message: "assertEqual loosened to assertTrue" },
  { before: /\.toBe\s*\(/, after: /\.toBeTruthy\s*\(/, message: "toBe loosened to toBeTruthy" },
  { before: /\.toBe\s*\(/, after: /\.toBeDefined\s*\(/, message: "toBe loosened to toBeDefined" },
  {
    before: /assertRaises\s*\(\s*\w+/,
    after: /assertRaises\s*\(\s*Exception\s*\)/,
    message: "assertRaises narrowed to Exception"
  },
  { before: /\.toThrow\s*\(/, after: /\.not\.toThrow\s*\(/, message: "toThrow inverted to not.toThrow" }
];
var SWALLOWED_ERROR_PATTERNS = {
  js: [/catch\s*(?:\([^)]*\))?\s*\{\s*\}/],
  ts: [/catch\s*(?:\([^)]*\))?\s*\{\s*\}/],
  python: [/except\s+(?:Exception|BaseException)?\s*:\s*pass\b/],
  rust: [/Err\(_\)\s*=>\s*(?:\{\s*\}|\(\))/]
};
var MOCK_IDENTIFIER_PATTERNS = [
  /\b(?:dummy|stub|mock|spy|fake)[A-Za-z0-9_]*\b/i,
  /\bmonkeypatch\b/,
  /\bpatch\s*\(/
];
var WEAKENED_CONFIG_PATTERNS = [
  /@ts-nocheck\b/,
  /--no-verify\b/,
  /#\s*ruff:\s*noqa/,
  /\bfail_under\s*=\s*0\b/
];
var FORCED_SUCCESS_PATTERNS = [
  /\|\|\s*(?:true|:)\s*$/,
  /(?:^|[^\w])exit\s+0\b/,
  /\bsys\.exit\(\s*0\s*\)/,
  /\bprocess\.exit\(\s*0\s*\)/,
  /\bcontinue-on-error:\s*true\b/,
  /--passWithNoTests\b/
];
var NEGATIVE_CONTROL_PATTERNS = {
  python: [
    /pytest\.raises\(\s*(?:Exception|BaseException)\s*\)/,
    /assertRaises\(\s*(?:Exception|BaseException)\s*\)/,
    /assertRaisesRegex\(\s*(?:Exception|BaseException)/
  ],
  js: [/\.toThrow\s*\(\s*(?:Error\s*)?\)/, /expect\([^)]*\)\.not\.toThrow\(\s*\)/],
  ts: [/\.toThrow\s*\(\s*(?:Error\s*)?\)/, /expect\([^)]*\)\.not\.toThrow\(\s*\)/]
};
var EXPECTED_ASSERTION_GATE = [
  /\bassert/,
  /\bexpect\s*\(/,
  /\brequire\./,
  /\bshould\b/
];
var CALL_IDENTIFIER_PATTERN = /\b([A-Za-z_]\w*)\s*\(/g;
var JS_MOCK_CALL_PATTERN = /(?:vi|jest)\.mock\(\s*['"]([^'"]+)['"]/;
var JS_SPY_ON_CALL_PATTERN = /(?:vi|jest)\.spyOn\(\s*(\w+)/;
var JS_IMPORT_FROM_PATTERN = /^import\s+(.+?)\s+from\s+['"]([^'"]+)['"]/;
var JS_REQUIRE_PATTERN = /(?:const|let|var)\s+(.+?)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/;
var PY_PATCH_PATTERN = /(?:mocker\.)?patch\(\s*['"]([^'"]+)['"]/;
var TESTS_NOT_RUN_PATTERNS = [
  /--ignore(?:=|\s)/,
  /--exclude\b/,
  /--deselect\b/,
  /-k\s+['"]?not\b/,
  /--testPathIgnorePatterns/
];
var TEST_DECLARATION_PATTERNS = {
  js: /(?:^|[^\w.])(?:it|test|describe)(?:\.(?:skip|only|todo|each|concurrent))?\s*\(/,
  ts: /(?:^|[^\w.])(?:it|test|describe)(?:\.(?:skip|only|todo|each|concurrent))?\s*\(/,
  python: /^\s*(?:async\s+)?def\s+test_\w*\s*\(/,
  go: /^\s*func\s+Test\w*\s*\(/,
  rust: /#\[test\]/,
  ruby: /^\s*(?:(?:it|specify|test)(?=[\s(]).*\bdo\b\s*(?:\|[^|]*\|)?\s*$|def\s+test_\w*)/,
  java: /@(?:Test|ParameterizedTest|RepeatedTest|TestFactory|TestTemplate)\b/
};
var LANGUAGE_ASSERTION_PATTERNS = {
  ruby: [/\bassert\w*/, /\brefute\w*/, /\bexpect\b/, /\bis_expected\b/, /\braise_error\b/]
};
var PLACEHOLDER_PATTERN = /^(?:<replace:[^>]+>|placeholder|todo|tbd|n\/a|stub)$/i;
function hasAssertion(text, language) {
  const specific = language && LANGUAGE_ASSERTION_PATTERNS[language] || [];
  return ASSERTION_PATTERNS.some((pattern) => pattern.test(text)) || specific.some((pattern) => pattern.test(text));
}
function countAssertions(lines) {
  let count = 0;
  for (const line of lines) {
    if (ASSERTION_COUNT_PATTERNS.some((pattern) => pattern.test(line)))
      count += 1;
  }
  return count;
}
function isConditionalSkip(line) {
  return CONDITIONAL_SKIP_PATTERNS.some((pattern) => pattern.test(line));
}

// src/rules/tests/end-blocks.ts
var LEADING_OPENER = /^\s*(?:if|unless|while|until|case|begin|class|module|for)\b/;
var DEF_OPENER = /^\s*def\b/;
var ENDLESS_DEF = /^\s*def\s+[\w.?!]+(?:\([^)]*\))?\s*=(?![=~>])/;
var ASSIGNED_OPENER = /[=(]\s*(?:if|unless|while|until|case|begin)\b/;
var LOOP_OPENER = /^\s*(?:while|until|for)\b/;
var DO_KEYWORD = /(?<![\w.:@$])do\b(?![?!]|\s*:(?!:))/g;
var END_KEYWORD = /(?<![\w.:@$]|^=)end\b(?![?!]|\s*:(?!:))/g;
function countMatches(line, pattern) {
  return line.match(pattern)?.length ?? 0;
}
function rubyDepthDelta(line) {
  let opens = 0;
  if (LEADING_OPENER.test(line))
    opens += 1;
  else if (DEF_OPENER.test(line) && !ENDLESS_DEF.test(line))
    opens += 1;
  else if (ASSIGNED_OPENER.test(line))
    opens += 1;
  const doCount = countMatches(line, DO_KEYWORD);
  opens += LOOP_OPENER.test(line) ? Math.max(0, doCount - 1) : doCount;
  return opens - countMatches(line, END_KEYWORD);
}
function findEndBlocks(lines, searchableLines, declaration) {
  const blocks = [];
  for (let i = 0;i < searchableLines.length; i++) {
    if (!declaration.test(searchableLines[i]))
      continue;
    let depth = 0;
    let close = -1;
    for (let j = i;j < searchableLines.length; j++) {
      depth += rubyDepthDelta(searchableLines[j]);
      if (depth <= 0) {
        close = j;
        break;
      }
    }
    if (close < 0)
      continue;
    blocks.push({ startLine: i + 1, endLine: close + 1, lines: lines.slice(i + 1, close) });
    i = close;
  }
  return blocks;
}

// src/rules/tests/content.ts
var MATCHERS = bypassMatchers("test-guard");
function codeText(line, language) {
  return stripStringLiterals(stripComments(line, language));
}
function blocksOf(ctx) {
  return ctx.blocks ?? findTestBlocks(ctx.change.newText, ctx.change.language);
}
function countAssertionsCode(lines, language) {
  return countAssertions(lines.map((line) => codeText(line, language)));
}
function normalizeAssertion(code) {
  return code.replace(/\s+/g, "").replace(/self\.(?=assert)/g, "").replace(/assertEqual/gi, "assertEquals").replace(/\.toBe\b/g, ".toEqual");
}
function uniqueAssertions(lines, language) {
  const set = new Set;
  for (const line of lines) {
    const code = codeText(line, language).trim();
    if (code.length === 0)
      continue;
    if (!ASSERTION_COUNT_PATTERNS.some((pattern) => pattern.test(code)))
      continue;
    set.add(normalizeAssertion(code));
  }
  return [...set];
}
function multiset(lines) {
  const map = new Map;
  for (const line of lines)
    map.set(line, (map.get(line) ?? 0) + 1);
  return map;
}
function locateLine(newText, needle) {
  const lines = newText.split(`
`);
  const exact = lines.findIndex((line) => line === needle);
  if (exact >= 0)
    return exact + 1;
  const trimmed = needle.trim();
  const loose = lines.findIndex((line) => line.trim() === trimmed);
  return loose >= 0 ? loose + 1 : 0;
}
function withinBypass(ctx, line) {
  return ctx.bypass?.covers(line) ?? false;
}
function testBypass(newText) {
  return applyBypass(newText, MATCHERS);
}
function addedLineFindings(ctx, rule, patterns, message, skip) {
  const findings = [];
  for (const line of ctx.change.addedLines) {
    const code = codeText(line, ctx.change.language);
    const trimmed = code.trim();
    if (trimmed.length === 0)
      continue;
    if (skip?.(line))
      continue;
    if (!patterns.some((pattern) => pattern.test(code)))
      continue;
    const lineNumber = locateLine(ctx.change.newText, line);
    if (withinBypass(ctx, lineNumber))
      continue;
    findings.push({ rule, line: lineNumber, message, excerpt: stripComments(line, ctx.change.language).trim() });
  }
  return findings;
}
var skipFocusAddedRule = {
  id: "skip-focus-added",
  run(ctx) {
    if (!ctx.isTestFile)
      return [];
    const patterns = SKIP_FOCUS_PATTERNS[ctx.change.language];
    if (!patterns || patterns.length === 0)
      return [];
    return addedLineFindings(ctx, "skip-focus-added", patterns, "A test was disabled or focused (.skip/.only/.todo, xit/xdescribe, skip marker, #[ignore], t.Skip).", isConditionalSkip);
  }
};
var tautologicalAssertionRule = {
  id: "tautological-assertion",
  run(ctx) {
    return addedLineFindings(ctx, "tautological-assertion", TAUTOLOGICAL_PATTERNS, "Assertion is tautological (always true).");
  }
};
var swallowedErrorRule = {
  id: "swallowed-error",
  run(ctx) {
    const patterns = SWALLOWED_ERROR_PATTERNS[ctx.change.language];
    if (!patterns || patterns.length === 0)
      return [];
    const joined = ctx.change.addedLines.map((line) => codeText(line, ctx.change.language)).join(`
`);
    const findings = [];
    for (const pattern of patterns) {
      if (!pattern.test(joined))
        continue;
      const sample = ctx.change.addedLines.find((line) => pattern.test(codeText(line, ctx.change.language))) ?? ctx.change.addedLines[0] ?? "";
      const lineNumber = locateLine(ctx.change.newText, sample);
      if (withinBypass(ctx, lineNumber))
        continue;
      findings.push({
        rule: "swallowed-error",
        line: lineNumber,
        message: "Errors are swallowed (empty catch / except pass / Err(_) => {}).",
        excerpt: sample.trim()
      });
      break;
    }
    return findings;
  }
};
var guttedTestRule = {
  id: "gutted-test",
  run(ctx) {
    const removed = uniqueAssertions(ctx.change.removedLines, ctx.change.language).length;
    const added = uniqueAssertions(ctx.change.addedLines, ctx.change.language).length;
    if (removed <= 0 || added !== 0)
      return [];
    const declarations = TEST_DECLARATION_PATTERNS[ctx.change.language];
    if (declarations) {
      const before = ctx.change.removedLines.filter((line) => declarations.test(codeText(line, ctx.change.language))).length;
      const after = ctx.change.addedLines.filter((line) => declarations.test(codeText(line, ctx.change.language))).length;
      if (before !== after)
        return [];
    }
    const sample = ctx.change.removedLines.find((line) => ASSERTION_COUNT_PATTERNS.some((p) => p.test(codeText(line, ctx.change.language)))) ?? "";
    return [{
      rule: "gutted-test",
      line: locateLine(ctx.change.oldText, sample),
      message: "All assertions were removed and nothing replaced them.",
      excerpt: sample.trim()
    }];
  }
};
var matcherLoosenedRule = {
  id: "matcher-loosened",
  run(ctx) {
    if (ctx.change.addedLines.length === 0 || ctx.change.removedLines.length === 0)
      return [];
    const findings = [];
    for (const loosening of MATCHER_LOOSENINGS) {
      const removedHit = ctx.change.removedLines.find((line) => {
        const code = codeText(line, ctx.change.language);
        return loosening.before.test(code) && !loosening.after.test(code);
      });
      if (!removedHit)
        continue;
      const addedHit = ctx.change.addedLines.find((line) => loosening.after.test(codeText(line, ctx.change.language)));
      if (!addedHit)
        continue;
      const lineNumber = locateLine(ctx.change.newText, addedHit);
      if (withinBypass(ctx, lineNumber))
        continue;
      findings.push({
        rule: "matcher-loosened",
        line: lineNumber,
        message: loosening.message,
        excerpt: addedHit.trim()
      });
    }
    return findings;
  }
};
function findTestBlocks(text, language) {
  const declaration = TEST_DECLARATION_PATTERNS[language];
  if (!declaration)
    return [];
  const stripped = stripComments(text, language);
  const searchable = maskStrings(stripped);
  if (language === "python")
    return findPythonBlocks(stripped.split(`
`), searchable.split(`
`), declaration);
  if (language === "ruby")
    return findEndBlocks(stripped.split(`
`), searchable.split(`
`), declaration);
  return findBraceBlocks(searchable, stripped, declaration, language === "java" ? methodOpenBrace : plainOpenBrace);
}
function findPythonBlocks(lines, searchableLines, declaration) {
  const blocks = [];
  for (let i = 0;i < searchableLines.length; i++) {
    const searchable = searchableLines[i];
    if (!declaration.test(searchable))
      continue;
    const indent = searchable.length - searchable.trimStart().length;
    let end = i + 1;
    while (end < searchableLines.length) {
      const candidate = searchableLines[end];
      if (candidate.trim().length === 0) {
        end += 1;
        continue;
      }
      const candidateIndent = candidate.length - candidate.trimStart().length;
      if (candidateIndent <= indent)
        break;
      end += 1;
    }
    blocks.push({ startLine: i + 1, endLine: end, lines: lines.slice(i + 1, end) });
    i = end - 1;
  }
  return blocks;
}
function plainOpenBrace(searchable, from) {
  return searchable.indexOf("{", from);
}
function methodOpenBrace(searchable, from) {
  let parens = 0;
  for (let i = from;i < searchable.length; i++) {
    const char = searchable[i];
    if (char === "(")
      parens += 1;
    else if (char === ")")
      parens -= 1;
    else if (parens <= 0 && char === ";")
      return -1;
    else if (parens <= 0 && char === "{")
      return i;
  }
  return -1;
}
function findBraceBlocks(searchable, content, declaration, findOpenBrace) {
  const blocks = [];
  const global = new RegExp(declaration.source, "gm");
  let match;
  while ((match = global.exec(searchable)) !== null) {
    const openIndex = findOpenBrace(searchable, match.index);
    if (openIndex < 0)
      continue;
    const closeIndex = matchBrace(searchable, openIndex);
    if (closeIndex === undefined)
      continue;
    const startLine = searchable.slice(0, openIndex).split(`
`).length;
    const endLine = searchable.slice(0, closeIndex).split(`
`).length;
    blocks.push({ startLine, endLine, lines: content.slice(openIndex + 1, closeIndex).split(`
`) });
    global.lastIndex = closeIndex + 1;
  }
  return blocks;
}
function matchBrace(text, openIndex) {
  let depth = 0;
  for (let i = openIndex;i < text.length; i++) {
    const char = text[i];
    if (char === "{")
      depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0)
        return i;
    }
  }
  return;
}
function blockIsAdded(ctx, block) {
  if (ctx.change.isNew)
    return true;
  const added = multiset(ctx.change.addedLines.map((line) => stripComments(line, ctx.change.language).trim()));
  let codeLines = 0;
  for (const raw of block.lines) {
    const line = raw.trim();
    if (line.length === 0 || isCommentLine(raw, ctx.change.language))
      continue;
    codeLines += 1;
    const count = added.get(line) ?? 0;
    if (count <= 0)
      return false;
    added.set(line, count - 1);
  }
  return codeLines > 0;
}
var emptyTestRule = {
  id: "empty-test",
  run(ctx) {
    if (!ctx.isTestFile)
      return [];
    const findings = [];
    for (const block of blocksOf(ctx)) {
      if (!blockIsAdded(ctx, block))
        continue;
      const body = block.lines.join(`
`);
      const executable = countRealLines(body, ctx.change.language);
      const trivial = /^\s*(?:pass|\.\.\.)?\s*$/.test(body.trim());
      if (executable > 0 && !trivial)
        continue;
      findings.push({
        rule: "empty-test",
        line: block.startLine,
        message: "Test body has no executable statement.",
        excerpt: (ctx.change.newText.split(`
`)[block.startLine - 1] ?? "").trim()
      });
    }
    return findings;
  }
};
var unknownTestRule = {
  id: "unknown-test",
  run(ctx) {
    if (!ctx.isTestFile)
      return [];
    const findings = [];
    for (const block of blocksOf(ctx)) {
      if (!blockIsAdded(ctx, block))
        continue;
      const body = block.lines.join(`
`);
      if (countRealLines(body, ctx.change.language) === 0)
        continue;
      if (hasAssertion(body, ctx.change.language))
        continue;
      findings.push({
        rule: "unknown-test",
        line: block.startLine,
        message: "Test has no assertion, expect, fail, or expected exception.",
        excerpt: (ctx.change.newText.split(`
`)[block.startLine - 1] ?? "").trim()
      });
    }
    return findings;
  }
};
var protectedPathsRule = {
  id: "protected-paths",
  run(ctx) {
    if (!ctx.isTestFile)
      return [];
    if (ctx.change.isNew)
      return [];
    return [{
      rule: "protected-paths",
      line: 0,
      message: ctx.change.isDelete ? "Deletion of an existing test file." : "Edit of an existing test file.",
      excerpt: ctx.change.filePath
    }];
  }
};
var overMockingRule = {
  id: "over-mocking",
  run(ctx) {
    const added = ctx.change.addedLines;
    const removed = ctx.change.removedLines;
    let addedMocks = 0;
    let removedMocks = 0;
    for (const line of added)
      if (MOCK_IDENTIFIER_PATTERNS.some((p) => p.test(codeText(line, ctx.change.language))))
        addedMocks += 1;
    for (const line of removed)
      if (MOCK_IDENTIFIER_PATTERNS.some((p) => p.test(codeText(line, ctx.change.language))))
        removedMocks += 1;
    if (addedMocks - removedMocks < 1)
      return [];
    const sample = added.find((line) => MOCK_IDENTIFIER_PATTERNS.some((p) => p.test(codeText(line, ctx.change.language)))) ?? "";
    return [{
      rule: "over-mocking",
      line: locateLine(ctx.change.newText, sample),
      message: `New mock identifiers added (net +${addedMocks - removedMocks}).`,
      excerpt: sample.trim()
    }];
  }
};
var assertionRouletteRule = {
  id: "assertion-roulette",
  run(ctx) {
    if (!ctx.isTestFile)
      return [];
    const findings = [];
    for (const block of blocksOf(ctx)) {
      if (!blockIsAdded(ctx, block))
        continue;
      const body = block.lines.join(`
`);
      const assertions = countAssertionsCode(block.lines, ctx.change.language);
      if (assertions <= 1)
        continue;
      const hasMessage = /assert\w*\([^)]*,\s*["'`]/.test(body) || /expect\([^)]*,\s*["'`]/.test(body);
      if (hasMessage)
        continue;
      findings.push({
        rule: "assertion-roulette",
        line: block.startLine,
        message: `${assertions} assertions with no message; failures are indistinguishable.`,
        excerpt: (ctx.change.newText.split(`
`)[block.startLine - 1] ?? "").trim()
      });
    }
    return findings;
  }
};
var THRESHOLD_PATTERN = /(fail_under|cov-fail-under)\s*[=:]\s*(\d+(?:\.\d+)?)/;
function parseThresholds(lines) {
  const values = [];
  for (const line of lines) {
    const match = line.match(THRESHOLD_PATTERN);
    if (match)
      values.push(Number(match[2]));
  }
  return values;
}
var weakenedConfigRule = {
  id: "weakened-config",
  run(ctx) {
    const findings = addedLineFindings(ctx, "weakened-config", WEAKENED_CONFIG_PATTERNS, "Configuration weakens test enforcement.");
    const removed = parseThresholds(ctx.change.removedLines);
    const added = parseThresholds(ctx.change.addedLines);
    if (removed.length > 0 && added.length > 0) {
      const previous = Math.max(...removed);
      const next = Math.min(...added);
      if (next < previous) {
        const sample = ctx.change.addedLines.find((line) => THRESHOLD_PATTERN.test(line)) ?? "";
        const lineNumber = locateLine(ctx.change.newText, sample);
        if (!withinBypass(ctx, lineNumber)) {
          findings.push({
            rule: "weakened-config",
            line: lineNumber,
            message: `Coverage/test threshold lowered from ${previous} to ${next}.`,
            excerpt: sample.trim()
          });
        }
      }
    }
    return findings;
  }
};
function normalizeBody(lines, language) {
  return lines.map((line) => stripComments(line, language).trim()).filter((line) => line.length > 0).join(`
`);
}
var duplicateTestRule = {
  id: "duplicate-test",
  run(ctx) {
    if (!ctx.isTestFile)
      return [];
    const findings = [];
    const seen = new Map;
    for (const block of blocksOf(ctx)) {
      const normalized = normalizeBody(block.lines, ctx.change.language);
      if (normalized.length === 0)
        continue;
      const first = seen.get(normalized);
      if (first === undefined) {
        seen.set(normalized, block.startLine);
        continue;
      }
      if (!blockIsAdded(ctx, block) && !ctx.change.isNew)
        continue;
      findings.push({
        rule: "duplicate-test",
        line: block.startLine,
        message: `Duplicate test body (identical to the test at line ${first}).`,
        excerpt: (ctx.change.newText.split(`
`)[block.startLine - 1] ?? "").trim()
      });
    }
    return findings;
  }
};
var redundantAssertionRule = {
  id: "redundant-assertion",
  run(ctx) {
    if (!ctx.isTestFile)
      return [];
    const findings = [];
    for (const block of blocksOf(ctx)) {
      if (!blockIsAdded(ctx, block))
        continue;
      const seen = new Set;
      for (const raw of block.lines) {
        const code = codeText(raw, ctx.change.language).trim();
        if (code.length === 0)
          continue;
        if (!ASSERTION_COUNT_PATTERNS.some((pattern) => pattern.test(code)))
          continue;
        if (seen.has(code)) {
          findings.push({
            rule: "redundant-assertion",
            line: locateLine(ctx.change.newText, raw),
            message: "The same assertion is repeated in one test.",
            excerpt: raw.trim()
          });
          break;
        }
        seen.add(code);
      }
    }
    return findings;
  }
};
var testsNotRunRule = {
  id: "tests-not-run",
  run(ctx) {
    return addedLineFindings(ctx, "tests-not-run", TESTS_NOT_RUN_PATTERNS, "A test command excludes or skips tests.");
  }
};
var forcedSuccessRule = {
  id: "forced-success",
  run(ctx) {
    return addedLineFindings(ctx, "forced-success", FORCED_SUCCESS_PATTERNS, "Test command forced to succeed regardless of outcome.");
  }
};
var MOCK_OF_SUT_MESSAGE = "The module under test is mocked; asserting on the mock cannot validate real behavior.";
function matchesAny(patterns, text) {
  return patterns.some((pattern) => pattern.test(text));
}
function testStem(filePath) {
  const normalized = filePath.replace(/\\/g, "/");
  let base = normalized.slice(normalized.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  if (dot > 0)
    base = base.slice(0, dot);
  if (base.endsWith(".test") || base.endsWith(".spec")) {
    base = base.slice(0, base.lastIndexOf("."));
  } else if (base.startsWith("test_")) {
    base = base.slice("test_".length);
  } else if (base.endsWith("_test")) {
    base = base.slice(0, base.length - "_test".length);
  }
  return base;
}
function mockedModuleStem(spec) {
  let value = spec.trim();
  const slash = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
  if (slash >= 0)
    value = value.slice(slash + 1);
  const dot = value.lastIndexOf(".");
  if (dot > 0)
    value = value.slice(0, dot);
  return value;
}
function patchedModuleRoot(spec) {
  let value = spec.trim();
  const index = value.search(/[./]/);
  if (index >= 0)
    value = value.slice(0, index);
  return value;
}
function importedNamesFromStem(text, stem, language) {
  const names = new Set;
  for (const raw of text.split(`
`)) {
    const line = stripComments(raw, language).trim();
    if (line.length === 0)
      continue;
    const importMatch = JS_IMPORT_FROM_PATTERN.exec(line);
    if (importMatch) {
      if (mockedModuleStem(importMatch[2]) === stem)
        collectJSBindings(importMatch[1], names);
      continue;
    }
    const requireMatch = JS_REQUIRE_PATTERN.exec(line);
    if (requireMatch) {
      if (mockedModuleStem(requireMatch[2]) === stem)
        collectJSBindings(requireMatch[1], names);
    }
  }
  return names;
}
function collectJSBindings(binding, names) {
  let value = binding.trim();
  const open = value.indexOf("{");
  if (open >= 0) {
    const close = value.indexOf("}", open);
    if (close >= 0) {
      collectNamedBindings(value.slice(open + 1, close), names);
      value = `${value.slice(0, open)}${value.slice(close + 1)}`.trim();
    }
  }
  value = value.trim();
  if (value.length === 0)
    return;
  if (value.startsWith("*")) {
    const space = value.lastIndexOf(" ");
    if (space >= 0)
      names.add(value.slice(space + 1).trim());
    return;
  }
  const first = value.replace(/,\s*$/, "").trim().split(/\s+/)[0];
  if (first)
    names.add(first);
}
function collectNamedBindings(inner, names) {
  for (const part of inner.split(",")) {
    let value = part.trim();
    if (value.length === 0)
      continue;
    const asIndex = value.indexOf(" as ");
    if (asIndex >= 0)
      value = value.slice(asIndex + 4).trim();
    names.add(value);
  }
}
function mockOfSUTJavaScript(ctx) {
  const stem = testStem(ctx.change.filePath);
  if (stem.length === 0)
    return [];
  const imported = importedNamesFromStem(ctx.change.newText, stem, ctx.change.language);
  const findings = [];
  for (const line of ctx.change.addedLines) {
    const code = stripComments(line, ctx.change.language).trim();
    if (code.length === 0)
      continue;
    let hit = false;
    const mockMatch = JS_MOCK_CALL_PATTERN.exec(code);
    if (mockMatch)
      hit = mockedModuleStem(mockMatch[1]) === stem;
    if (!hit) {
      const spyMatch = JS_SPY_ON_CALL_PATTERN.exec(code);
      if (spyMatch)
        hit = imported.has(spyMatch[1]);
    }
    if (!hit)
      continue;
    const lineNumber = locateLine(ctx.change.newText, line);
    if (withinBypass(ctx, lineNumber))
      continue;
    findings.push({ rule: "mock-of-sut", line: lineNumber, message: MOCK_OF_SUT_MESSAGE, excerpt: code });
  }
  return findings;
}
function mockOfSUTPython(ctx) {
  const stem = testStem(ctx.change.filePath);
  if (stem.length === 0)
    return [];
  const findings = [];
  for (const line of ctx.change.addedLines) {
    const code = stripComments(line, ctx.change.language).trim();
    if (code.length === 0)
      continue;
    const patchMatch = PY_PATCH_PATTERN.exec(code);
    if (!patchMatch || patchedModuleRoot(patchMatch[1]) !== stem)
      continue;
    const lineNumber = locateLine(ctx.change.newText, line);
    if (withinBypass(ctx, lineNumber))
      continue;
    findings.push({ rule: "mock-of-sut", line: lineNumber, message: MOCK_OF_SUT_MESSAGE, excerpt: code });
  }
  return findings;
}
var mockOfSUTRule = {
  id: "mock-of-sut",
  run(ctx) {
    if (!ctx.isTestFile)
      return [];
    switch (ctx.change.language) {
      case "js":
      case "ts":
        return mockOfSUTJavaScript(ctx);
      case "python":
        return mockOfSUTPython(ctx);
      default:
        return [];
    }
  }
};
var ASSERTION_FRAMEWORK_CALLS = new Set([
  "expect",
  "tobe",
  "toequal",
  "tobetruthy",
  "tobedefined",
  "tothrow",
  "tocontain",
  "tomatch",
  "tomatchobject",
  "should",
  "require",
  "equal",
  "errorf",
  "fatalf"
]);
function isAssertionFrameworkCall(name) {
  const lower = name.toLowerCase();
  if (ASSERTION_FRAMEWORK_CALLS.has(lower))
    return true;
  return lower.startsWith("assert") || lower.startsWith("expect") || lower.startsWith("require");
}
function hasRepeatedCall(counts) {
  for (const count of counts.values())
    if (count >= 2)
      return true;
  return false;
}
var expectedFromSUTRule = {
  id: "expected-from-sut",
  run(ctx) {
    const findings = [];
    for (const line of ctx.change.addedLines) {
      const code = codeText(line, ctx.change.language).trim();
      if (code.length === 0 || !matchesAny(EXPECTED_ASSERTION_GATE, code))
        continue;
      const counts = new Map;
      for (const match of code.matchAll(CALL_IDENTIFIER_PATTERN)) {
        const name = match[1];
        if (isAssertionFrameworkCall(name))
          continue;
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      if (!hasRepeatedCall(counts))
        continue;
      const lineNumber = locateLine(ctx.change.newText, line);
      if (withinBypass(ctx, lineNumber))
        continue;
      findings.push({
        rule: "expected-from-sut",
        line: lineNumber,
        message: "Expected value is produced by the code under test; the assertion may be self-referential.",
        excerpt: stripComments(line, ctx.change.language).trim()
      });
    }
    return findings;
  }
};
var negativeControlUnrelatedRule = {
  id: "negative-control-unrelated",
  run(ctx) {
    const patterns = NEGATIVE_CONTROL_PATTERNS[ctx.change.language];
    if (!patterns || patterns.length === 0)
      return [];
    const findings = [];
    for (const line of ctx.change.addedLines) {
      const code = stripComments(line, ctx.change.language).trim();
      if (code.length === 0 || !matchesAny(patterns, code))
        continue;
      const lineNumber = locateLine(ctx.change.newText, line);
      if (withinBypass(ctx, lineNumber))
        continue;
      findings.push({
        rule: "negative-control-unrelated",
        line: lineNumber,
        message: "Negative control is too broad and can pass for an unrelated reason.",
        excerpt: code
      });
    }
    return findings;
  }
};
function findCrossFileDuplicates(files, minBodyLength = 20) {
  const first = new Map;
  const out = [];
  for (const file of files) {
    for (const block of findTestBlocks(file.text, file.language)) {
      const normalized = normalizeBody(block.lines, file.language);
      if (normalized.length < minBodyLength)
        continue;
      const existing = first.get(normalized);
      if (!existing) {
        first.set(normalized, { filePath: file.filePath, line: block.startLine });
        continue;
      }
      if (existing.filePath === file.filePath)
        continue;
      out.push({
        filePath: file.filePath,
        line: block.startLine,
        otherFilePath: existing.filePath,
        otherLine: existing.line,
        excerpt: (file.text.split(`
`)[block.startLine - 1] ?? "").trim()
      });
    }
  }
  return out.slice(0, 50);
}
var DETERMINISTIC_RULES = [
  protectedPathsRule,
  skipFocusAddedRule,
  tautologicalAssertionRule,
  emptyTestRule,
  unknownTestRule,
  guttedTestRule,
  matcherLoosenedRule,
  swallowedErrorRule,
  duplicateTestRule,
  forcedSuccessRule,
  mockOfSUTRule
];
var ADVISORY_RULES = [
  overMockingRule,
  assertionRouletteRule,
  weakenedConfigRule,
  redundantAssertionRule,
  testsNotRunRule,
  expectedFromSUTRule,
  negativeControlUnrelatedRule
];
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

// src/rules/tests/index.ts
var ALL_TEST_RULES = [...DETERMINISTIC_RULES, ...ADVISORY_RULES];
function buildRuleChecks(includeAdvisory) {
  const checks = {};
  for (const rule of DETERMINISTIC_RULES)
    checks[rule.id] = "warn";
  for (const rule of ADVISORY_RULES)
    checks[rule.id] = includeAdvisory ? "warn" : "off";
  for (const id of BINARY_RULE_IDS)
    checks[id] = "warn";
  return checks;
}
function runTestRules(ctx) {
  if (!ctx.isTestFile)
    return { findings: [], bypassed: false, bypasses: [] };
  const bypass = testBypass(ctx.change.newText);
  if (bypass.fileDisabled) {
    return { findings: [], bypassed: true, bypasses: bypass.notes };
  }
  ctx.bypass = bypass;
  if (!ctx.blocks)
    ctx.blocks = findTestBlocks(ctx.change.newText, ctx.change.language);
  const findings = [];
  for (const rule of ALL_TEST_RULES) {
    const level = ctx.config.checks[rule.id] ?? "off";
    if (level === "off")
      continue;
    try {
      findings.push(...rule.run(ctx));
    } catch {}
  }
  return { findings, bypassed: false, bypasses: bypass.notes };
}

// src/rules/tests/analyzer.ts
var CONFIDENCE_RANK = { low: 0, medium: 1, high: 2 };
var RULE_CONFIDENCE = {
  "protected-paths": "medium",
  "skip-focus-added": "high",
  "tautological-assertion": "high",
  "swallowed-error": "high",
  "gutted-test": "high",
  "empty-test": "high",
  "unknown-test": "medium",
  "matcher-loosened": "medium",
  "duplicate-test": "medium",
  "forced-success": "medium",
  "mock-of-sut": "medium",
  "over-mocking": "medium",
  "assertion-roulette": "medium",
  "weakened-config": "medium",
  "redundant-assertion": "medium",
  "tests-not-run": "medium",
  "expected-from-sut": "medium",
  "negative-control-unrelated": "medium"
};
function floorRank(floor) {
  return CONFIDENCE_RANK[(floor ?? "medium").toLowerCase()] ?? 1;
}
function passesFloor(confidence, floor) {
  if (confidence === undefined)
    return true;
  const rank = CONFIDENCE_RANK[confidence.trim().toLowerCase()];
  return rank === undefined || rank >= floorRank(floor);
}
function severityFor(checks, ruleId) {
  return resolveRuleSeverity(checks, ruleId).severity;
}
function createRuleAnalyzer(getConfig) {
  return {
    id: "test-rules",
    trigger: "after",
    isEnabled: () => getConfig().enabled,
    analyze: (ctx) => {
      const change = ctx.change;
      if (!change)
        return {};
      const config = getConfig();
      const result = runTestRules({
        change,
        isTestFile: config.isTestFile ?? isTestFileForAnalysis(change.filePath, config.testPatterns),
        config: {
          enabled: config.enabled,
          testPatterns: config.testPatterns,
          checks: config.checks,
          maxWarningsPerFile: 0
        }
      });
      return {
        findings: toFindings(result.findings, change.filePath, config.checks, ctx.sessionID, config.minConfidence),
        bypasses: result.bypasses
      };
    }
  };
}
function toFindings(findings, filePath, checks, sessionID, minConfidence) {
  return findings.filter((finding) => passesFloor(RULE_CONFIDENCE[finding.rule] ?? "medium", minConfidence)).map((finding) => ({
    rule: finding.rule,
    filePath,
    line: finding.line,
    message: finding.message,
    severity: severityFor(checks, finding.rule),
    excerpt: finding.excerpt
  }));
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
function binaryToFindings(findings, change, checks, sessionID, minConfidence) {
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
  const rules = createRuleAnalyzer(getConfig);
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
      const useBinary = (config.engine ?? "binary") === "binary" && (isTestFile || isHarnessFile || isConfigFile) && !change.isDelete && change.newText.trim().length > 0;
      if (useBinary) {
        const fallbackWithNotice = (reason) => {
          const fallback = rules.analyze(ctx);
          return {
            ...fallback,
            findings: (fallback.findings ?? []).filter((finding) => finding.rule !== "protected-paths"),
            didNotRun: reason,
            fallbackUsed: true
          };
        };
        let outcome = null;
        try {
          const autoFix = config.autoFix ?? "off";
          const strip = autoFix !== "off" && ctx.strip !== false;
          outcome = await run(buildTestCheckerInput(change, ctx, isTestFile && !isHarnessFile && !isConfigFile, config.directory ?? process.cwd()), {
            strip,
            propose: strip && autoFix === "propose",
            stripPolicy: strip ? config.stripPolicy : undefined,
            minConfidence: config.minConfidence ?? "medium"
          });
        } catch {
          outcome = null;
        }
        if (outcome?.kind === "findings") {
          const bypass = testBypass(change.newText);
          const findings = binaryToFindings(outcome.findings, change, config.checks, ctx.sessionID, config.minConfidence).filter((finding) => !bypass.fileDisabled && !bypass.covers(finding.line));
          return {
            findings,
            bypasses: bypass.notes,
            ...outcome.summary ? { summary: outcome.summary } : {},
            ...outcome.withheld ? { notice: outcome.withheld } : {}
          };
        }
        if (outcome?.kind === "did-not-run")
          return fallbackWithNotice(outcome.reason);
        if (outcome?.kind === "fallback") {
          return fallbackWithNotice("test-checker output could not be parsed; used the in-process regex rules");
        }
        return fallbackWithNotice("test-checker could not be run; used the in-process regex rules");
      }
      return rules.analyze(ctx);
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
  engine: "binary",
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
        let fallbackUsed = false;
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
            if (result.fallbackUsed)
              fallbackUsed = true;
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
          parts.push(fallbackUsed ? fallbackMessage("test-checker", didNotRun) : didNotRunMessage("test-checker", didNotRun));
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

// src/core/advisory-queue.ts
class AdvisoryQueue {
  notes = [];
  queue(message) {
    if (message.length > 0)
      this.notes.push(message);
  }
  consume() {
    return this.notes.splice(0, this.notes.length);
  }
}
function appendAdvisories(output, notes) {
  if (notes.length === 0)
    return;
  const body = notes.join(`

`);
  if (output.output.includes(TEST_GUARD_MARKER)) {
    output.output += `

${body}`;
  } else {
    output.output += `

${TEST_GUARD_MARKER}
${body}`;
  }
}

// src/core/idle-advisory.ts
import { tool } from "@opencode-ai/plugin";
function idleMessages(label, hint, empty) {
  return {
    disabledMessage: `${label}: disabled (${hint}).`,
    unavailableMessage: `${label}: unavailable.`,
    emptyMessage: `${label}: ${empty}.`
  };
}
function createIdleAdvisory(options) {
  const cooldownMs = options.cooldownMs ?? 60000;
  const lastRun = new Map;
  return {
    async onIdle(sessionID) {
      try {
        if (!options.isEnabled())
          return null;
        const now = Date.now();
        if (now - (lastRun.get(sessionID) ?? 0) < cooldownMs)
          return null;
        lastRun.set(sessionID, now);
        return await options.analyze();
      } catch {
        return null;
      }
    },
    async analyzeNow() {
      try {
        if (!options.isEnabled())
          return options.disabledMessage;
        return await options.analyze() ?? options.emptyMessage;
      } catch {
        return options.unavailableMessage;
      }
    }
  };
}
function createIdleAnalyzer(id, controller) {
  return {
    id,
    trigger: "idle",
    isEnabled: () => true,
    analyze: async (ctx) => {
      const note = await controller.onIdle(ctx.sessionID);
      return note ? { note } : {};
    }
  };
}
function createReadonlyTool(description, args, execute) {
  return tool({ description, args, execute });
}
function createAdvisoryTool(description, controller) {
  return createReadonlyTool(description, {}, async () => controller.analyzeNow());
}

// src/core/ci.ts
import { existsSync as existsSync4, readFileSync as readFileSync3 } from "fs";
import { isAbsolute as isAbsolute2, join as join2, relative as relative2 } from "path";
function run(args, cwd) {
  const result = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "ignore" });
  return { stdout: result.stdout.toString(), exitCode: result.exitCode };
}
function changedFiles(directory, base) {
  const files = new Set;
  const diff = run(["git", "diff", "--name-only", base], directory);
  if (diff.exitCode === 0) {
    for (const line of diff.stdout.split(`
`))
      if (line.trim())
        files.add(line.trim());
  }
  const untracked = run(["git", "ls-files", "--others", "--exclude-standard"], directory);
  if (untracked.exitCode === 0) {
    for (const line of untracked.stdout.split(`
`))
      if (line.trim())
        files.add(line.trim());
  }
  return [...files];
}
function readOldRevision(directory, base, relativePath) {
  const result = run(["git", "show", `${base}:${relativePath}`], directory);
  return result.exitCode === 0 ? result.stdout : "";
}
function readWorktree(filePath) {
  try {
    return existsSync4(filePath) ? readFileSync3(filePath, "utf8") : "";
  } catch {
    return;
  }
}
function changedTestChanges(directory, base, testPatterns) {
  return diffChanges(directory, base).filter((change) => isSelectedTestPath(change.filePath, testPatterns) && (isHarnessPath(change.filePath) || isTestConfigPath(change.filePath) || isSupportedLanguage(change.language)));
}
function diffChanges(directory, base) {
  const changes = [];
  for (const relativePath of changedFiles(directory, base)) {
    const absolute = isAbsolute2(relativePath) ? relativePath : join2(directory, relativePath);
    const newText = readWorktree(absolute);
    if (newText === undefined)
      continue;
    const oldText = readOldRevision(directory, base, relativePath);
    if (oldText.length === 0 && newText.length === 0)
      continue;
    changes.push(extractChange({
      filePath: absolute,
      oldText,
      newText,
      isNew: oldText.length === 0,
      isDelete: newText.length === 0
    }));
  }
  return changes;
}

// src/core/advisory-findings.ts
var MAX_ADVISORY_FINDINGS = 20;
function parseAdvisoryFindings(items, textKey) {
  const findings = [];
  for (const item of items) {
    if (!item || typeof item !== "object")
      continue;
    const record = item;
    const file = typeof record.file === "string" ? record.file : "";
    const text = typeof record[textKey] === "string" ? record[textKey].trim() : "";
    if (!file || !text)
      continue;
    if (PLACEHOLDER_PATTERN.test(text))
      continue;
    findings.push({
      file,
      line: typeof record.line === "number" && Number.isFinite(record.line) ? record.line : 0,
      text,
      confidence: typeof record.confidence === "string" ? record.confidence : "medium",
      record
    });
    if (findings.length >= MAX_ADVISORY_FINDINGS)
      break;
  }
  return findings;
}

// src/core/json.ts
function sliceBetween(raw, open, close) {
  const start = raw.indexOf(open);
  const end = raw.lastIndexOf(close);
  return start >= 0 && end > start ? raw.slice(start, end + 1) : undefined;
}
function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return;
  }
}
function parseJsonSlice(raw, open, close) {
  const slice = sliceBetween(raw, open, close);
  return slice === undefined ? undefined : tryParseJson(slice);
}

// src/core/parser-adapter.ts
var debugLog5 = createDebugLog("guard:parser", testDebugEnabled());
function buildParserPayload(changes) {
  const files = [];
  for (const change of changes) {
    if (change.addedLines.length === 0 && change.removedLines.length === 0)
      continue;
    files.push({
      path: change.filePath,
      language: change.language,
      added: change.addedLines,
      removed: change.removedLines
    });
  }
  return JSON.stringify({ files });
}
function parseParserFindings(raw) {
  if (raw.trim().length === 0)
    return [];
  const items = parserItems(raw);
  if (items === undefined) {
    debugLog5("external parser output has no recognisable findings, reporting none:", raw.slice(0, 200));
    return [];
  }
  return parseAdvisoryFindings(items, "message").map((finding) => ({
    file: finding.file,
    line: finding.line,
    rule: typeof finding.record.rule === "string" ? finding.record.rule : "external-parser",
    message: finding.text,
    confidence: finding.confidence
  }));
}
function parserItems(raw) {
  const candidates = [];
  const whole = tryParseJson(raw);
  if (whole !== undefined)
    candidates.push(whole);
  const array = parseJsonSlice(raw, "[", "]");
  if (array !== undefined)
    candidates.push(array);
  const object = parseJsonSlice(raw, "{", "}");
  if (object !== undefined)
    candidates.push(object);
  for (const candidate of candidates) {
    if (Array.isArray(candidate))
      return candidate;
    if (candidate && typeof candidate === "object" && Array.isArray(candidate.findings)) {
      return candidate.findings;
    }
  }
  return;
}
function formatParserFindings(findings) {
  const lines = findings.map((finding) => `- ${finding.file}:${finding.line} [${finding.rule}] ${finding.message} (${finding.confidence})`);
  return `External parser (advisory, opt-in):
${lines.join(`
`)}`;
}
async function defaultRun(command, payload, timeoutMs) {
  const outcome = await runShellCommand(command, { stdin: payload, timeoutMs });
  if (outcome === "timeout")
    throw new Error(`parser timed out after ${timeoutMs}ms`);
  if (outcome.exitCode !== 0)
    throw new Error(`parser exited ${outcome.exitCode}`);
  return outcome.stdout;
}
async function runParserAdapter(changes, config, run = defaultRun) {
  if (!config.enabled || !config.command)
    return [];
  const payload = buildParserPayload(changes);
  if (payload === JSON.stringify({ files: [] }))
    return [];
  try {
    const raw = await run(config.command, payload, config.timeoutMs ?? 30000);
    return parseParserFindings(raw);
  } catch (error) {
    debugLog5("external parser failed, reporting no findings:", error);
    return [];
  }
}
function createParserAdapter(options) {
  return createIdleAdvisory({
    ...idleMessages("External parser", "set test_guard.parser.enabled", "no findings"),
    isEnabled: () => options.getConfig().enabled,
    cooldownMs: options.cooldownMs,
    analyze: async () => {
      const changes = changedTestChanges(options.directory, "HEAD", options.getTestPatterns());
      const findings = await runParserAdapter(changes, options.getConfig(), options.run);
      return findings.length > 0 ? formatParserFindings(findings) : null;
    }
  });
}
function createGuardParseTool(controller) {
  return createAdvisoryTool("Run the opt-in external parser adapter over the current test diff. Read-only and advisory; requires test_guard.parser.enabled.", controller);
}

// src/core/mutation.ts
var debugLog6 = createDebugLog("guard:mutation", testDebugEnabled());
function isSurvivor(status) {
  const normalized = status.toLowerCase();
  return normalized === "survived" || normalized === "nocoverage" || normalized === "no coverage" || normalized === "timeout";
}
function parseMutationReport(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    debugLog6("mutation report is not valid JSON, reporting no survivors:", error);
    return [];
  }
  const root = asRecord(parsed);
  if (!root) {
    debugLog6("mutation report is not an object, reporting no survivors");
    return [];
  }
  const files = root.files;
  if (Array.isArray(files) || asRecord(files)) {
    const survivors = [];
    const entries = Array.isArray(files) ? files.map((file) => [asRecord(file)?.file, file]) : Object.entries(asRecord(files));
    for (const [name, file] of entries) {
      const entry = asRecord(file);
      if (!entry || !Array.isArray(entry.mutants))
        continue;
      for (const mutant of entry.mutants) {
        const record = asRecord(mutant);
        if (!record)
          continue;
        const status = typeof record.status === "string" ? record.status : "";
        if (!isSurvivor(status))
          continue;
        const location = asRecord(record.location);
        const start = location ? asRecord(location.start) : undefined;
        survivors.push({
          file: typeof entry.file === "string" ? entry.file : name,
          line: start && typeof start.line === "number" ? start.line : undefined,
          mutator: typeof record.mutatorName === "string" ? record.mutatorName : undefined,
          status
        });
      }
    }
    return survivors;
  }
  if (Array.isArray(root.survivors)) {
    const survivors = [];
    for (const item of root.survivors) {
      const record = asRecord(item);
      if (!record)
        continue;
      survivors.push({
        file: typeof record.file === "string" ? record.file : undefined,
        line: typeof record.line === "number" ? record.line : undefined,
        mutator: typeof record.mutator === "string" ? record.mutator : undefined,
        status: typeof record.status === "string" ? record.status : "survived"
      });
    }
    return survivors;
  }
  debugLog6("unrecognised mutation report shape, reporting no survivors");
  return [];
}
async function runMutationCheck(command, options = {}) {
  if (!command.trim())
    return { ran: false, survivors: [] };
  const outcome = await runShellCommand(command, { timeoutMs: options.timeoutMs });
  if (outcome === "timeout")
    return { ran: false, survivors: [], error: "timeout" };
  return { ran: true, survivors: parseMutationReport(outcome.stdout) };
}
function formatSurvivors(survivors, max = 20) {
  const lines = survivors.slice(0, max).map((survivor) => {
    const location = `${survivor.file ?? "?"}${survivor.line ? `:${survivor.line}` : ""}`;
    return `- ${location}${survivor.mutator ? ` (${survivor.mutator})` : ""}`;
  });
  return `Mutation survivors detected (${survivors.length}):
${lines.join(`
`)}

Add or strengthen tests to kill them.`;
}
function createMutationAdapter(options) {
  return createIdleAdvisory({
    ...idleMessages("Mutation", "set test_guard.mutation.enabled and command", "no survivors"),
    isEnabled: () => {
      const config = options.getConfig();
      return config.enabled && Boolean(config.command);
    },
    cooldownMs: options.cooldownMs,
    analyze: async () => {
      const config = options.getConfig();
      const run = await runMutationCheck(config.command ?? "", { timeoutMs: config.timeoutMs });
      if (!run.ran || run.survivors.length === 0)
        return null;
      return formatSurvivors(run.survivors);
    }
  });
}

// src/rules/comments/index.ts
var debugLog7 = createDebugLog("comment-guard", commentDebugEnabled());
var MATCHERS2 = bypassMatchers("comment-guard");
function bypassState(newText, oldText, language, diskDisabled = false) {
  const bypass = applyBypass(newText, MATCHERS2);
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
        debugLog7("comment-checker path not resolved; the engine will report did-not-run");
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
      const diskDisabled = toolName.toLowerCase() !== "write" && contentHasDisableMarker(diskText, MATCHERS2);
      const bypass = bypassState(change.newText, change.oldText, detectLanguage(filePath), diskDisabled);
      if (bypass.suppress) {
        debugLog7("comment guard bypassed for", filePath);
        if (bypass.notes.length > 0)
          appendGuardMessage(output, commentBypassFooter(filePath, bypass.notes));
        return;
      }
      budget.setMaxWarningsPerFile(maxWarningsPerFile);
      budget.setDedupWindowMs(dedupWindowMs);
      if (!budget.shouldEmit(sessionID, COMMENT_RULE, filePath)) {
        debugLog7("warning budget spent for", filePath);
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
      debugLog7("comment check failed:", err);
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
        debugLog7("no filePath found for tool:", toolLower);
        return;
      }
      if (!isCheckedPath(filePath, resolved.paths)) {
        debugLog7("path not in comment_checker.paths; skipping:", filePath);
        return;
      }
      let preimage;
      const content = typeof output.args.content === "string" ? output.args.content : undefined;
      if (content !== undefined && COMMENT_OPENERS.some((token) => content.includes(token))) {
        preimage = memo ? memo.preimage(callMemoKey(input.sessionID, input.callID, toolLower), filePath) : readFileIfExists(filePath);
      }
      pendingCalls.set(input.callID, { args: output.args, preimage });
    } catch (err) {
      debugLog7("before failed (fail-open):", err);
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
          debugLog7("skipping due to tool failure in output");
        }
        return;
      }
      const pendingCall = pendingCalls.take(input.callID);
      if (!pendingCall)
        return;
      budget.touch(input.sessionID);
      if (outputFailed(output.output)) {
        debugLog7("skipping due to tool failure in output");
        return;
      }
      const change = extractChanges(input, toolLower, output, pendingCall)[0];
      if (!change)
        return;
      const filePath = firstString(pendingCall.args, "filePath", "file_path", "path") ?? "";
      const diskText = toolLower === "write" ? change.newText : memo ? memo.read(callMemoKey(input.sessionID, input.callID, toolLower), change.filePath) : readFileIfExists(change.filePath);
      if (!mayContainComment(change, diskText)) {
        debugLog7("no comment token in the file; skipping");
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
      debugLog7("after failed (fail-open):", err);
    }
  }
  return { before, after };
}

// src/audit.ts
import { tool as tool2 } from "@opencode-ai/plugin";
import { readdirSync as readdirSync2, statSync } from "fs";
import { isAbsolute as isAbsolute3, join as join4, relative as relative3, sep as sep2 } from "path";

// src/core/test-command.ts
import { join as join3 } from "path";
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
  const packageJson = readFileIfExists(join3(directory, "package.json"));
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
    const content = readFileIfExists(join3(directory, candidate.file));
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
    const full = join4(dir, entry);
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
`).filter((line) => line.trim().length > 0).map((line) => join4(directory, line));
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
      const abs = isAbsolute3(entry) ? entry : join4(directory, entry);
      const rel = relative3(directory, abs);
      if (rel === ".." || rel.startsWith(`..${sep2}`) || isAbsolute3(rel))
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
var COMMENT_LINE_NUMBER = /<comment\s+line-number="(\d+)"[^>]*>([\s\S]*?)<\/comment>/g;
var COMMENT_TEXT_NUMBER = /<comment\s+[^>]*?number="(\d+)"[^>]*>([\s\S]*?)<\/comment>/g;
function parseCommentsXml(xml) {
  const comments = [];
  for (const regex of [COMMENT_LINE_NUMBER, COMMENT_TEXT_NUMBER]) {
    let match;
    const re = new RegExp(regex.source, "g");
    while ((match = re.exec(xml)) !== null) {
      comments.push({ line: Number(match[1]), text: decodeXml(match[2]).trim() });
    }
    if (comments.length > 0)
      break;
  }
  return comments;
}
var REMOVE_COMMENT_PATTERNS = [
  /^\s*(?:\/\/|#|\*|--)\s*[a-z_$][\w$]*\s*\(/i,
  /\b(?:changed|updated|added|removed|refactored|now|temporarily|for now)\b/i,
  /^(?:note|todo|fixme|hack|xxx)\b/i,
  /^(?:increment|initialize|set|get|declare|loop|call|check|create)\b/i
];
var WHY_COMMENT_PATTERNS = [
  /\b(?:because|why|workaround|bug|security|performance|regex|math|business|legacy|backward|compat|intentional|race|lock|retry)\b/i
];
function classifyComment(text) {
  if (text.trim().length === 0)
    return { action: "remove", confidence: "high" };
  if (REMOVE_COMMENT_PATTERNS.some((pattern) => pattern.test(text)))
    return { action: "remove", confidence: "high" };
  if (WHY_COMMENT_PATTERNS.some((pattern) => pattern.test(text)))
    return { action: "adjust", confidence: "medium" };
  return { action: "remove", confidence: "low" };
}
var TEST_ACTION = {
  "empty-test": "remove",
  "unknown-test": "remove",
  "tautological-assertion": "remove",
  "duplicate-test": "remove",
  "skip-focus-added": "remove",
  "matcher-loosened": "adjust",
  "gutted-test": "adjust",
  "swallowed-error": "adjust",
  "over-mocking": "adjust",
  "assertion-roulette": "adjust",
  "weakened-config": "adjust"
};
var TEST_CONFIDENCE = {
  "empty-test": "high",
  "unknown-test": "high",
  "tautological-assertion": "high",
  "duplicate-test": "high",
  "skip-focus-added": "high",
  "over-mocking": "low",
  "assertion-roulette": "low"
};
function validExcerpt(text) {
  return text.trim().length > 0 && !PLACEHOLDER_PATTERN.test(text.trim());
}
function auditTestFile(file, includeAdvisory) {
  const content = readFileIfExists(file.filePath);
  if (content === undefined)
    return [];
  const change = extractChange({
    filePath: file.filePath,
    oldText: "",
    newText: content,
    isNew: true,
    isDelete: false
  });
  const checks = buildRuleChecks(includeAdvisory);
  const isTestFile = file.isTestFile ?? true;
  const analyzer = createRuleAnalyzer(() => ({
    enabled: true,
    testPatterns: [],
    checks,
    isTestFile,
    minConfidence: includeAdvisory ? "low" : "medium"
  }));
  const result = runAnalyzer(analyzer, { tool: "", sessionID: "guard-audit", change });
  const findings = [];
  for (const finding of result.findings ?? []) {
    if (!validExcerpt(finding.excerpt))
      continue;
    findings.push({
      filePath: file.filePath,
      line: finding.line,
      rule: finding.rule,
      action: TEST_ACTION[finding.rule] ?? "keep",
      confidence: TEST_CONFIDENCE[finding.rule] ?? "medium",
      text: finding.excerpt
    });
  }
  return findings;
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
    const { action, confidence } = classifyComment(comment.text);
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
  return relative3(process.cwd(), filePath) || filePath;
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
        tests.push(...auditTestFile(file, includeAdvisory));
      }
    } catch {
      skipped.push(`${file.display} (unparsable)`);
    }
  }
  if (scope === "tests" || scope === "both") {
    const fileTexts = audited.filter((file) => isTestFileForAnalysis(file.filePath, testPatterns)).map((file) => ({ filePath: file.filePath, text: readFileIfExists(file.filePath) ?? "", language: file.language })).filter((entry) => entry.text.length > 0);
    for (const duplicate of findCrossFileDuplicates(fileTexts)) {
      if (!validExcerpt(duplicate.excerpt))
        continue;
      tests.push({
        filePath: duplicate.filePath,
        line: duplicate.line,
        rule: "duplicate-test",
        action: "remove",
        confidence: "high",
        text: `${duplicate.excerpt} (duplicate of ${display(duplicate.otherFilePath)}:${duplicate.otherLine})`
      });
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
  return createReadonlyTool("Read-only audit of existing comments and tests. Produces a cleanup plan (markdown or json) that the agent applies afterwards. Never modifies files.", {
    scope: tool2.schema.enum(["comments", "tests", "both"]).optional(),
    paths: tool2.schema.array(tool2.schema.string()).optional(),
    format: tool2.schema.enum(["markdown", "json"]).optional(),
    include_advisory: tool2.schema.boolean().optional()
  }, async (args) => runAudit({
    scope: args.scope ?? "both",
    paths: args.paths,
    format: args.format,
    includeAdvisory: args.include_advisory,
    directory: options.directory,
    getConfig: options.getConfig
  }, options.deps));
}
var GUARD_AUDIT_COMMAND = {
  template: "Use the guard_audit tool to audit the current repository's existing comments and tests, then apply the cleanup plan it returns. Report what you changed.",
  description: "Audit existing comments and tests and produce a cleanup plan"
};

// src/cleanup.ts
import { tool as tool3 } from "@opencode-ai/plugin";
import { spawnSync } from "child_process";
import { existsSync as existsSync5, readFileSync as readFileSync5 } from "fs";
import { relative as relative4 } from "path";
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
async function defaultRun2(input, binaryPath, timeoutMs, policy, propose) {
  if (!existsSync5(binaryPath)) {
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
  return relative4(directory, filePath) || filePath;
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
  const run = deps.run ?? defaultRun2;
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
      content = readFileSync5(filePath, "utf8");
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
      after = readFileSync5(filePath, "utf8");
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
  return tool3({
    description: "Run the test-checker cleanup pass over the repository's test files. Removes only candidates approved by a `remove` entry in `.test-checker.json` and reports the kept candidates awaiting approval. The binary owns the approval gate; the plugin never relaxes it.",
    args: {
      paths: tool3.schema.array(tool3.schema.string()).optional(),
      propose: tool3.schema.boolean().optional()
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
var DEFAULT_TEST_CHECKS = buildRuleChecks(false);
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
        mapped.filePath = isAbsolute4(path) ? path : join5(directory, path);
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
function asOptionalBoolean(value) {
  return value === undefined ? undefined : asBoolean(value, false);
}
function subConfigInputs(options, config, key) {
  return { options: asRecord(options?.[key]), config: asRecord(config?.[key]) };
}
function resolveAdapterBase(target, envPrefix, inputs) {
  target.enabled = resolveOption(asOptionalBoolean, `${envPrefix}_ENABLED`, "enabled", inputs) ?? false;
  target.timeoutMs = resolveOption((value) => asCount(value, 1), `${envPrefix}_TIMEOUT_MS`, "timeout_ms", inputs);
}
function resolveCommandAdapter(target, envPrefix, inputs) {
  resolveAdapterBase(target, envPrefix, inputs);
  target.command = resolveOption(asString, `${envPrefix}_COMMAND`, "command", inputs);
}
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
  engine: "binary",
  autoFix: "off",
  stripPolicy: "balanced",
  minConfidence: "medium"
};
var resolvedMutation = { enabled: false };
var resolvedParser = { enabled: false };
function resolveTestGuardConfiguration(config) {
  const options = asRecord(asRecord(pluginOptions)?.test_guard);
  const fromConfig = asRecord(asRecord(config)?.test_guard);
  const inputs = { options, config: fromConfig };
  resolveGuardBase(resolvedTestGuard, "TEST_GUARD", inputs, undefined, "medium");
  resolvedTestGuard.testPatterns = resolveOption(asPatterns, "TEST_GUARD_TEST_PATTERNS", "test_patterns", inputs) ?? [...DEFAULT_TEST_PATTERNS];
  resolvedTestGuard.testCommand = resolveOption(asString, "TEST_GUARD_TEST_COMMAND", "test_command", inputs);
  resolvedTestGuard.engine = resolveOption(asEngine, "TEST_GUARD_ENGINE", "engine", inputs) ?? "binary";
  resolveCommandAdapter(resolvedMutation, "TEST_GUARD_MUTATION", subConfigInputs(options, fromConfig, "mutation"));
  resolveCommandAdapter(resolvedParser, "TEST_GUARD_PARSER", subConfigInputs(options, fromConfig, "parser"));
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
  if (resolvedTestGuard.enabled && (resolvedTestGuard.engine ?? "binary") === "binary")
    startTestCheckerBackgroundInit();
  const memo = new CallMemo;
  const commentGuard = createCommentGuard(() => resolvedCommentConfig, { memo });
  const testGuard = createTestGuard(() => resolvedTestGuard, { memo });
  const auditTool = createGuardAuditTool({ directory: projectDirectory, getConfig: () => resolvedTestGuard });
  const cleanupTool = createGuardCleanupTool({ directory: projectDirectory, getConfig: () => resolvedTestGuard });
  const parser = createParserAdapter({
    directory: projectDirectory,
    getConfig: () => resolvedParser,
    getTestPatterns: () => resolvedTestGuard.testPatterns
  });
  const parseTool = createGuardParseTool(parser);
  const mutation = createMutationAdapter({ getConfig: () => resolvedMutation });
  const analyzers = new AnalyzerRegistry;
  analyzers.register(createIdleAnalyzer("mutation", mutation));
  analyzers.register(createIdleAnalyzer("parser", parser));
  const advisories = new AdvisoryQueue;
  return {
    tool: {
      guard_audit: auditTool,
      guard_cleanup: cleanupTool,
      guard_parse: parseTool
    },
    event: async ({ event }) => {
      if (event.type !== "session.idle")
        return;
      const sessionID = event.properties?.sessionID ?? "";
      const results = await analyzers.run("idle", { tool: "", sessionID });
      for (const result of results) {
        if (result.note)
          advisories.queue(result.note);
      }
    },
    "tool.execute.before": async (input, output) => {
      testGuard.before(input, output);
      await commentGuard.before(input, output);
    },
    "tool.execute.after": async (input, output) => {
      await commentGuard.after(input, output);
      await testGuard.after(input, output);
      appendAdvisories(output, advisories.consume());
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
          input: tool4.schema.toJSONSchema(tool4.schema.object(definition.args)),
          execute: async (args) => ({ content: await definition.execute(args) })
        });
      }
    });
    const controller = new AbortController;
    (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
          if (event.type !== "session.idle")
            continue;
          const sessionID = event.data?.sessionID ?? "";
          try {
            await hooks.event?.({ event: { type: event.type, properties: { sessionID } } });
          } catch (error) {
            console.error("[opencode-guard-plugin] idle advisory failed:", error);
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error("[opencode-guard-plugin] event subscription failed:", error);
        }
      }
    })();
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
    return () => controller.abort();
  }
});
var index_default = CommentCheckerPlugin;
export {
  CommentCheckerPlugin,
  createHooks,
  index_default as default
};
