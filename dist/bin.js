#!/usr/bin/env bun
// @bun

// src/bin.ts
import { readFileSync as readFileSync6 } from "fs";

// src/core/ci.ts
import { existsSync as existsSync4, readFileSync as readFileSync3 } from "fs";
import { isAbsolute as isAbsolute2, join as join2, relative as relative2 } from "path";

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

// src/constants.ts
var COMMENT_CHECKER_EVENT = "PostToolUse";
var DEFAULT_CLI_TIMEOUT_MS = 5000;
var COMMENT_CHECKER_BINARY_NAME = process.platform === "win32" ? "comment-checker.exe" : "comment-checker";
var COMMENT_CHECKER_FALLBACK_VERSION = "0.10.1";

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
function getTestCheckerPath() {
  return testCheckerResolver.getPath();
}
function getTestCheckerPathSync() {
  return testCheckerResolver.getPathSync();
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
function readFileIfExists(filePath) {
  try {
    return existsSync3(filePath) ? readFileSync2(filePath, "utf8") : undefined;
  } catch {
    return;
  }
}

// src/core/feedback.ts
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
var KNOWN_RULE_IDS = new Set([
  ...BINARY_RULE_IDS,
  ...Object.keys(LEGACY_RULE_ALIASES),
  ...Object.values(LEGACY_RULE_ALIASES).flat()
]);

// src/core/ci.ts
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
var ASSERTION_LINE_PATTERNS = [
  /\bassert\w*\s*\(/,
  /\bassert\s+/,
  /\bexpect\s*\(/,
  /\bassertEqual\b/,
  /\bassertRaises\b/,
  /\bverify\b/,
  /\bassertThat\b/,
  /\bself\.assert\w+/
];
function assertionLines(lines, language) {
  const set = new Set;
  for (const line of lines) {
    const code = stripComments(line, language).trim();
    if (code.length > 0 && ASSERTION_LINE_PATTERNS.some((pattern) => pattern.test(code)))
      set.add(code);
  }
  return set;
}
function isMovedTest(change, addedByFile) {
  const removed = assertionLines(change.removedLines, change.language);
  if (removed.size === 0)
    return false;
  const others = new Set;
  for (const [path, added] of addedByFile) {
    if (path === change.filePath)
      continue;
    for (const line of added)
      others.add(line);
  }
  for (const line of removed)
    if (!others.has(line))
      return false;
  return true;
}
function testCheckerPayload(change, directory, isTestFile) {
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
    session_id: "guard-check",
    tool_name: toolName,
    transcript_path: "",
    cwd: directory,
    hook_event_name: COMMENT_CHECKER_EVENT,
    is_test_file: isTestFile,
    tool_input: toolInput
  };
}
async function runDiffCheck(options, deps = {}) {
  const directory = options.directory;
  const base = options.base ?? "HEAD";
  const testPatterns = options.testPatterns && options.testPatterns.length > 0 ? options.testPatterns : [...DEFAULT_TEST_PATTERNS];
  const checks = buildRuleChecks();
  const minConfidence = options.includeAdvisory ? "low" : "medium";
  const runTest = deps.runTest ?? runTestChecker;
  const changes = changedTestChanges(directory, base, testPatterns);
  const addedByFile = new Map;
  for (const change of changes)
    addedByFile.set(change.filePath, assertionLines(change.addedLines, change.language));
  const findings = [];
  const didNotRun = new Set;
  for (const change of changes) {
    const file = relative2(directory, change.filePath) || change.filePath;
    let outcome;
    try {
      outcome = await runTest(testCheckerPayload(change, directory, isTestFileForAnalysis(change.filePath, testPatterns)), { minConfidence });
    } catch (error) {
      didNotRun.add(`${file}: ${error instanceof Error ? error.message : "test-checker failed"}`);
      continue;
    }
    if (outcome.kind === "did-not-run") {
      didNotRun.add(`${file}: ${outcome.reason}`);
      continue;
    }
    for (const finding of outcome.findings) {
      if (finding.rule === "gutted-test" && isMovedTest(change, addedByFile)) {
        continue;
      }
      const lines = change.newText.split(`
`);
      const source = finding.line > 0 ? lines[finding.line - 1] ?? "" : "";
      findings.push({
        rule: finding.rule,
        filePath: file,
        line: finding.line,
        message: finding.message,
        severity: checks[finding.rule] ?? "warn",
        excerpt: stripComments(source, change.language).trim() || finding.message,
        ...finding.confidence ? { confidence: finding.confidence } : {}
      });
    }
  }
  if (options.format === "json") {
    return { findings, output: JSON.stringify({ findings, did_not_run: [...didNotRun] }, null, 2) };
  }
  const header = `# Test guard check (${base})`;
  const notes = [];
  if (didNotRun.size > 0) {
    notes.push("## Did not run", "", ...[...didNotRun].map((reason) => `- ${reason}`), "");
    notes.push("Nothing below is evidence of a clean diff: the check never ran.");
    notes.push("");
  }
  const body = findings.length > 0 ? formatFindings(findings) : didNotRun.size > 0 ? "No findings, but the check did not run - see Did not run above." : "No findings.";
  return { findings, output: `${header}

${[...notes, body].filter(Boolean).join(`
`)}` };
}
async function defaultCommentCheck(change, directory) {
  const cliPath = await getCommentCheckerPath();
  if (!cliPath || !existsSync4(cliPath)) {
    return { hasComments: false, message: "", didNotRun: { reason: "comment-checker binary not found" } };
  }
  return runCommentChecker(commentHookInput({
    sessionID: "guard-check",
    toolName: "Edit",
    cwd: directory,
    toolInput: { file_path: change.filePath, old_string: change.oldText, new_string: change.newText }
  }), { cliPath });
}
async function runCommentDiffCheck(options, deps = {}) {
  const directory = options.directory;
  const base = options.base ?? "HEAD";
  const runCheck = deps.runCheck ?? ((change) => defaultCommentCheck(change, directory));
  const changes = diffChanges(directory, base).filter((change) => isSupportedLanguage(change.language) && change.addedLines.length > 0);
  const entries = [];
  const didNotRun = new Set;
  for (const change of changes) {
    try {
      const result = await runCheck(change);
      const file = relative2(directory, change.filePath) || change.filePath;
      if (result.didNotRun)
        didNotRun.add(`${file}: ${result.didNotRun.reason}`);
      if (result.hasComments && result.message) {
        entries.push({ file, message: result.message });
      }
    } catch {}
  }
  if (options.format === "json") {
    return {
      output: JSON.stringify({ comments: entries, did_not_run: [...didNotRun] }, null, 2),
      count: entries.length
    };
  }
  const header = `# Comment guard check (${base})`;
  const notes = [];
  if (didNotRun.size > 0) {
    notes.push("## Did not run", "", ...[...didNotRun].map((reason) => `- ${reason}`), "");
    notes.push("Nothing below is evidence of a clean diff: the check never ran.");
    notes.push("");
  }
  const body = entries.length === 0 ? didNotRun.size > 0 ? "No findings, but the check did not run - see Did not run above." : "No findings." : entries.map((entry) => `## ${entry.file}

${entry.message}`).join(`

`);
  return { output: `${header}

${[...notes, body].filter(Boolean).join(`
`)}`, count: entries.length };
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
function asLevel(value) {
  if (typeof value !== "string")
    return;
  const normalized = value.trim().toLowerCase();
  if (normalized === "off" || normalized === "warn")
    return normalized;
  return;
}

// src/core/schema.ts
var SEVERITY = ["off", "warn"];
function validateTupleOptions(value) {
  const errors = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { valid: false, errors: ["options must be an object"] };
  }
  let options = value;
  const guardKeys = ["comment_guard", "comment_checker", "test_guard"];
  const hasGuardKey = guardKeys.some((key) => key in options);
  if (!hasGuardKey && isRecord(options.options)) {
    if (options.package !== undefined && typeof options.package !== "string")
      errors.push("package must be a string");
    for (const key of Object.keys(options)) {
      if (key !== "package" && key !== "options")
        errors.push(`${key} is not a recognized option`);
    }
    options = options.options;
  }
  const hasNestedComment = "comment_guard" in options || "comment_checker" in options;
  const topLevelKeys = Object.keys(options).filter((key) => !guardKeys.includes(key));
  if (!hasNestedComment && topLevelKeys.length > 0) {
    const flat = {};
    for (const key of topLevelKeys)
      flat[key] = options[key];
    validateCommentChecker(flat, "options", errors);
  } else {
    for (const key of topLevelKeys)
      errors.push(`${key} is not a recognized option`);
  }
  for (const key of ["comment_guard", "comment_checker"]) {
    const comment = options[key];
    if (comment !== undefined) {
      if (!isRecord(comment))
        errors.push(`${key} must be an object`);
      else
        validateCommentChecker(comment, key, errors);
    }
  }
  const guard = options.test_guard;
  if (guard !== undefined) {
    if (!isRecord(guard))
      errors.push("test_guard must be an object");
    else
      validateTestGuard(guard, "test_guard", errors);
  }
  return { valid: errors.length === 0, errors };
}
function validateCommentChecker(record, path, errors) {
  if (record.enabled !== undefined && typeof record.enabled !== "boolean")
    errors.push(`${path}.enabled must be a boolean`);
  for (const key of ["custom_prompt", "append_prompt"]) {
    if (record[key] !== undefined && asString(record[key]) === undefined)
      errors.push(`${path}.${key} must be a non-empty string`);
  }
  if (record.max_warnings_per_file !== undefined && asCount(record.max_warnings_per_file, 0) === undefined) {
    errors.push(`${path}.max_warnings_per_file must be an integer >= 0`);
  }
  if (record.dedup_window_ms !== undefined && asCount(record.dedup_window_ms, 0) === undefined) {
    errors.push(`${path}.dedup_window_ms must be an integer >= 0`);
  }
  if (record.timeout_ms !== undefined && asCount(record.timeout_ms, 1) === undefined) {
    errors.push(`${path}.timeout_ms must be an integer >= 1`);
  }
  if (record.tools !== undefined && asTools(record.tools) === undefined) {
    errors.push(`${path}.tools must be a string array or a comma separated string`);
  }
  if (record.paths !== undefined && asPatterns(record.paths) === undefined) {
    errors.push(`${path}.paths must be a string array or a comma separated string`);
  }
  if (record.auto_fix !== undefined && asAutoFix(record.auto_fix) === undefined) {
    errors.push(`${path}.auto_fix must be one of off, propose, apply`);
  }
  if (record.strip_policy !== undefined && asStripPolicy(record.strip_policy) === undefined) {
    errors.push(`${path}.strip_policy must be one of conservative, balanced, aggressive`);
  }
  if (record.min_confidence !== undefined && asMinConfidence(record.min_confidence) === undefined) {
    errors.push(`${path}.min_confidence must be one of low, medium, high`);
  }
  if (record.failure_notice !== undefined && asFailureNotice(record.failure_notice) === undefined) {
    errors.push(`${path}.failure_notice must be one of once, always, off`);
  }
  rejectUnknown(record, ["enabled", "custom_prompt", "append_prompt", "max_warnings_per_file", "dedup_window_ms", "timeout_ms", "tools", "paths", "auto_fix", "strip_policy", "min_confidence", "failure_notice"], path, errors);
}
function validateTestGuard(record, path, errors) {
  if (record.enabled !== undefined && typeof record.enabled !== "boolean")
    errors.push(`${path}.enabled must be a boolean`);
  if (record.test_patterns !== undefined && asPatterns(record.test_patterns) === undefined) {
    errors.push(`${path}.test_patterns must be a string array or a comma separated string`);
  }
  if (record.test_command !== undefined && record.test_command !== null && asString(record.test_command) === undefined) {
    errors.push(`${path}.test_command must be a string or null`);
  }
  if (record.max_warnings_per_file !== undefined && asCount(record.max_warnings_per_file, 0) === undefined) {
    errors.push(`${path}.max_warnings_per_file must be an integer >= 0`);
  }
  if (record.dedup_window_ms !== undefined && asCount(record.dedup_window_ms, 0) === undefined) {
    errors.push(`${path}.dedup_window_ms must be an integer >= 0`);
  }
  if (record.tools !== undefined && asTools(record.tools) === undefined) {
    errors.push(`${path}.tools must be a string array or a comma separated string`);
  }
  if (record.timeout_ms !== undefined && asCount(record.timeout_ms, 1) === undefined) {
    errors.push(`${path}.timeout_ms must be an integer >= 1`);
  }
  if (record.auto_fix !== undefined && asAutoFix(record.auto_fix) === undefined) {
    errors.push(`${path}.auto_fix must be one of off, propose, apply`);
  }
  if (record.strip_policy !== undefined && asStripPolicy(record.strip_policy) === undefined) {
    errors.push(`${path}.strip_policy must be one of conservative, balanced, aggressive`);
  }
  if (record.min_confidence !== undefined && asMinConfidence(record.min_confidence) === undefined) {
    errors.push(`${path}.min_confidence must be one of low, medium, high`);
  }
  if (record.failure_notice !== undefined && asFailureNotice(record.failure_notice) === undefined) {
    errors.push(`${path}.failure_notice must be one of once, always, off`);
  }
  if (record.checks !== undefined) {
    if (!isRecord(record.checks))
      errors.push(`${path}.checks must be an object`);
    else {
      for (const [rule, level] of Object.entries(record.checks)) {
        if (asLevel(level) === undefined)
          errors.push(`${path}.checks.${rule} must be one of ${SEVERITY.join(", ")}`);
      }
    }
  }
  if (record.custom_prompt !== undefined && asString(record.custom_prompt) === undefined) {
    errors.push(`${path}.custom_prompt must be a non-empty string`);
  }
  if (record.append_prompt !== undefined && asString(record.append_prompt) === undefined) {
    errors.push(`${path}.append_prompt must be a non-empty string`);
  }
  rejectUnknown(record, [
    "enabled",
    "test_patterns",
    "test_command",
    "checks",
    "max_warnings_per_file",
    "dedup_window_ms",
    "custom_prompt",
    "append_prompt",
    "tools",
    "timeout_ms",
    "auto_fix",
    "strip_policy",
    "min_confidence",
    "failure_notice"
  ], path, errors);
}
function rejectUnknown(record, known, path, errors) {
  for (const key of Object.keys(record)) {
    if (!known.includes(key))
      errors.push(`${path}.${key} is not a recognized option`);
  }
}
function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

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
import { tool } from "@opencode-ai/plugin";
import { readdirSync as readdirSync2, statSync } from "fs";
import { isAbsolute as isAbsolute3, join as join4, relative as relative3, sep as sep2 } from "path";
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

// src/cleanup.ts
import { tool as tool2 } from "@opencode-ai/plugin";
import { spawnSync } from "child_process";
import { existsSync as existsSync5, readFileSync as readFileSync5 } from "fs";
import { relative as relative4 } from "path";

// src/core/bypass.ts
function bypassMatchers(prefix) {
  const names = (typeof prefix === "string" ? [prefix] : prefix).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return {
    allow: new RegExp(`(?:${names}):\\s*allow\\b`, "i"),
    allowReason: new RegExp(`(?:${names}):\\s*allow\\s*(.*)$`, "i"),
    disableFile: new RegExp(`(?:${names})-disable-file\\b`, "i")
  };
}

// src/core/guard-lifecycle.ts
var REMOVAL_BLOCKING_MARKERS = bypassMatchers([
  "comment-guard",
  "comment-checker",
  "test-guard",
  "test-checker"
]);
function textHasBypass(text, matchers) {
  return text.split(`
`).some((line) => matchers.allow.test(line) || matchers.disableFile.test(line));
}

// src/cleanup.ts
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

// src/bin.ts
function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0;i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const [key, inline] = arg.slice(2).split("=");
      if (inline !== undefined)
        flags[key] = inline;
      else if (argv[i + 1] && !argv[i + 1].startsWith("--")) {
        flags[key] = argv[i + 1];
        i += 1;
      } else
        flags[key] = true;
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}
function validateConfigCommand(path) {
  let raw;
  try {
    raw = path ? readFileSync6(path, "utf8") : readFileSync6(0, "utf8");
  } catch (err) {
    process.stderr.write(`cannot read config: ${err instanceof Error ? err.message : String(err)}
`);
    return 2;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    process.stderr.write(`config is not valid JSON: ${err instanceof Error ? err.message : String(err)}
`);
    return 2;
  }
  const result = validateTupleOptions(parsed);
  if (result.valid) {
    process.stdout.write(`config is valid
`);
    return 0;
  }
  process.stderr.write(`config has ${result.errors.length} error(s):
`);
  for (const error of result.errors)
    process.stderr.write(`  - ${error}
`);
  return 1;
}
async function auditCommand(parsed) {
  const scope = parsed.flags.scope ?? "both";
  if (scope !== "comments" && scope !== "tests" && scope !== "both") {
    process.stderr.write(`--scope must be comments, tests or both
`);
    return 2;
  }
  const paths = typeof parsed.flags.paths === "string" ? parsed.flags.paths.split(",").map((p) => p.trim()).filter(Boolean) : undefined;
  const format = parsed.flags.json ? "json" : "markdown";
  const output = await runAudit({
    scope,
    paths,
    format,
    includeAdvisory: Boolean(parsed.flags["include-advisory"]),
    directory: process.cwd(),
    getConfig: () => ({
      enabled: true,
      testPatterns: [],
      testCommand: detectTestCommand(process.cwd()),
      checks: {},
      maxWarningsPerFile: 0
    })
  });
  process.stdout.write(`${output}
`);
  return 0;
}
async function cleanupCommand(parsed) {
  const flag = typeof parsed.flags["strip-policy"] === "string" ? parsed.flags["strip-policy"] : undefined;
  const policy = flag ?? process.env.TEST_GUARD_STRIP_POLICY;
  const stripPolicy = policy === undefined ? "balanced" : asStripPolicy(policy);
  if (stripPolicy === undefined) {
    process.stderr.write(`--strip-policy must be conservative, balanced or aggressive
`);
    return 2;
  }
  const paths = typeof parsed.flags.paths === "string" ? parsed.flags.paths.split(",").map((p) => p.trim()).filter(Boolean) : undefined;
  const propose = Boolean(parsed.flags.propose) || Boolean(parsed.flags["dry-run"]);
  const output = await runCleanup({
    directory: process.cwd(),
    testPatterns: [],
    stripPolicy,
    ...paths && paths.length > 0 ? { paths } : {},
    ...propose ? { propose: true } : {}
  });
  process.stdout.write(`${output}
`);
  return 0;
}
async function checkCommand(parsed) {
  const base = typeof parsed.flags.base === "string" ? parsed.flags.base : "HEAD";
  const scope = parsed.flags.scope ?? "tests";
  if (scope !== "tests" && scope !== "comments" && scope !== "both") {
    process.stderr.write(`--scope must be tests, comments or both
`);
    return 2;
  }
  const format = parsed.flags.json ? "json" : "markdown";
  const includeAdvisory = Boolean(parsed.flags["include-advisory"]);
  const parts = [];
  let failed = false;
  if (scope === "tests" || scope === "both") {
    const result = await runDiffCheck({ directory: process.cwd(), base, includeAdvisory, format });
    parts.push(result.output);
    if (result.findings.length > 0)
      failed = true;
  }
  if (scope === "comments" || scope === "both") {
    const result = await runCommentDiffCheck({ directory: process.cwd(), base, format });
    parts.push(result.output);
    if (result.count > 0)
      failed = true;
  }
  process.stdout.write(`${parts.join(`

`)}
`);
  return failed ? 1 : 0;
}
function usage() {
  process.stdout.write([
    "opencode-guard-plugin guard <command>",
    "",
    "  check [--diff] [--base <rev>] [--scope tests|comments|both] [--json] [--include-advisory]",
    "  validate-config [file]",
    "  audit [--scope comments|tests|both] [--paths a,b] [--json] [--include-advisory]",
    "  cleanup [--strip-policy conservative|balanced|aggressive] [--paths a,b] [--propose|--dry-run]",
    ""
  ].join(`
`));
}
async function main(argv) {
  const [group, command, ...rest] = argv;
  if (group !== "guard") {
    usage();
    return group ? 2 : 0;
  }
  const parsed = parseArgs(rest);
  switch (command) {
    case "check":
      return checkCommand(parsed);
    case "validate-config":
      return validateConfigCommand(parsed.positionals[0]);
    case "audit":
      return auditCommand(parsed);
    case "cleanup":
      return cleanupCommand(parsed);
    default:
      usage();
      return command ? 2 : 0;
  }
}
main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
}).catch((err) => {
  process.stderr.write(`guard failed: ${err instanceof Error ? err.message : String(err)}
`);
  process.exitCode = 3;
});
