import { test, expect, beforeEach, afterEach } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runCommentChecker, runTestChecker, parseTestCheckerFindings, parseSkippedNotice, resolveTestCheckerPath } from "./cli"
import { COMMENT_CHECKER_FALLBACK_VERSION } from "./constants"
import { ensureCommentCheckerBinary, getCachedBinaryPath } from "./downloader"
import type { HookInput } from "./types"

let dir: string
let scriptPath: string
let argsPath: string
let stdinPath: string

const previousXdg = process.env.XDG_CACHE_HOME

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "comment-checker-cli-"))
  scriptPath = join(dir, "fake-comment-checker")
  argsPath = join(dir, "args.txt")
  stdinPath = join(dir, "stdin.txt")
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  if (previousXdg === undefined) delete process.env.XDG_CACHE_HOME
  else process.env.XDG_CACHE_HOME = previousXdg
})

type FakeKind = "clean" | "comment" | "hang" | "exit1" | "exit127" | "skip-budget" | "skip-non-code"

function writeFakeBinary(kind: FakeKind): string {
  const exitCode = kind === "comment" ? 2 : kind === "exit1" ? 1 : kind === "exit127" ? 127 : 0
  const body = kind === "hang"
    ? "#!/bin/sh\nsleep 30\n"
    : [
        "#!/bin/sh",
        'if [ "$1" = "--version" ]; then echo "comment-checker 0.11.0"; exit 0; fi',
        `printf '%s\\n' "$@" > '${argsPath}'`,
        `cat > '${stdinPath}'`,
        ...(kind === "comment" ? ['echo "comments detected" >&2'] : []),
        ...(kind === "skip-budget" ? ["printf '%s\\n' '[check-comments] Skipping: Parse budget exceeded' >&2"] : []),
        ...(kind === "skip-non-code" ? ["printf '%s\\n' '[check-comments] Skipping: Non-code file' >&2"] : []),
        `exit ${exitCode}`,
        "",
      ].join("\n")
  writeFileSync(scriptPath, body)
  chmodSync(scriptPath, 0o755)
  return scriptPath
}

function hookInput(overrides: Partial<HookInput> = {}): HookInput {
  return {
    session_id: "session-1",
    tool_name: "Write",
    transcript_path: "",
    cwd: "/tmp",
    hook_event_name: "PostToolUse",
    tool_input: { file_path: "/tmp/a.ts", content: "const a = 1\n" },
    ...overrides,
  }
}

test("runCommentChecker surfaces a parse-budget skip notice on exit 0", async () => {
  const result = await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("skip-budget") })
  expect(result).toEqual({
    hasComments: false,
    message: "",
    notice: "[check-comments] Skipping: Parse budget exceeded",
  })
})

test("runCommentChecker ignores a routine non-code skip on exit 0", async () => {
  const result = await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("skip-non-code") })
  expect(result).toEqual({ hasComments: false, message: "" })
})

test("parseSkippedNotice ignores routine skips and surfaces parse-budget, oversize and malformed skips", () => {
  for (const routine of [
    "Non-code file",
    "Non-test file",
    "No content to check",
    "Unsupported tool",
    "No file path provided",
  ]) {
    expect(parseSkippedNotice(`[test-checker] Skipping: ${routine}`)).toBeUndefined()
  }
  expect(parseSkippedNotice("[test-checker] Skipping: File too large")).toContain("File too large")
  expect(parseSkippedNotice("[check-comments] Skipping: Invalid input format")).toContain("Invalid input format")
})

test("resolveTestCheckerPath falls back to the async resolver when the sync path is missing", async () => {
  let syncCalls = 0
  let asyncCalls = 0
  const resolved = await resolveTestCheckerPath(
    undefined,
    () => {
      syncCalls += 1
      return null
    },
    async () => {
      asyncCalls += 1
      await new Promise(resolve => setTimeout(resolve, 5))
      return "/delayed/test-checker"
    },
  )

  expect(resolved).toBe("/delayed/test-checker")
  expect(syncCalls).toBe(1)
  expect(asyncCalls).toBe(1)
  expect(await resolveTestCheckerPath(undefined, () => "/cached/test-checker", async () => {
    asyncCalls += 1
    return "/other"
  })).toBe("/cached/test-checker")
  expect(await resolveTestCheckerPath("/explicit/test-checker", () => null, async () => {
    asyncCalls += 1
    return "/other"
  })).toBe("/explicit/test-checker")
  expect(asyncCalls).toBe(1)
})

test("runs the CLI without --prompt when none is configured and reports nothing on exit 0", async () => {
  const result = await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("clean") })

  expect(result).toEqual({ hasComments: false, message: "" })
  expect((await Bun.file(argsPath).text()).trim()).toBe("")
  expect(JSON.parse(await Bun.file(stdinPath).text())).toMatchObject({
    session_id: "session-1",
    tool_name: "Write",
    hook_event_name: "PostToolUse",
    tool_input: { file_path: "/tmp/a.ts", content: "const a = 1\n" },
  })
})

test("turns exit 2 plus a stderr message into a comment warning", async () => {
  const result = await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("comment") })

  expect(result.hasComments).toBe(true)
  expect(result.message).toContain("comments detected")
})

test("forwards the custom prompt to the CLI", async () => {
  const result = await runCommentChecker(hookInput(), {
    cliPath: writeFakeBinary("clean"),
    prompt: "DETECTED:\n{{comments}}\nFix it.",
  })

  expect(result.hasComments).toBe(false)
  expect(await Bun.file(argsPath).text()).toBe("--prompt\nDETECTED:\n{{comments}}\nFix it.\n")
})

test("ignores an empty prompt instead of passing a bare --prompt flag", async () => {
  await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("clean"), prompt: "   " })

  expect((await Bun.file(argsPath).text()).trim()).toBe("")
})

test("does not hand the CLI a keyword-acquit environment", async () => {
  const envPath = join(dir, "env.txt")
  writeFileSync(scriptPath, `#!/bin/sh\nprintf '%s' "\${COMMENT_CHECKER_KEYWORD_ACQUIT:-unset}" > '${envPath}'\nexit 0\n`)
  chmodSync(scriptPath, 0o755)

  await runCommentChecker(hookInput(), { cliPath: scriptPath })

  expect(await Bun.file(envPath).text()).toBe("unset")
})

test("ignores a CLI that never answers instead of hanging the tool call", async () => {
  const result = await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("hang") })

  expect(result.hasComments).toBe(false)
  expect(result.message).toBe("")
  expect(result.didNotRun?.reason).toContain("timed out")
}, 20_000)

test("honours the timeout option so a hung CLI cannot block the tool call", async () => {
  const started = Date.now()
  const result = await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("hang"), timeoutMs: 200 })

  expect(result.hasComments).toBe(false)
  expect(result.message).toBe("")
  expect(result.didNotRun?.reason).toContain("timed out")
  expect(Date.now() - started).toBeLessThan(5_000)
}, 20_000)

test("reports exit 1 as did not run instead of a clean result", async () => {
  const result = await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("exit1") })

  expect(result).toEqual({ hasComments: false, message: "", didNotRun: { reason: "exited with code 1" } })
})

test("reports exit 127 as did not run", async () => {
  const result = await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("exit127") })

  expect(result.didNotRun?.reason).toBe("exited with code 127")
})

test("reports ENOENT as did not run when the binary path is missing", async () => {
  const missing = join(dir, "missing-comment-checker")
  const result = await runCommentChecker(hookInput(), { cliPath: missing })

  expect(result.hasComments).toBe(false)
  expect(result.didNotRun?.reason).toBe(`binary not found at ${missing}`)
})

test("reports a non-executable binary as did not run", async () => {
  const path = join(dir, "not-executable")
  writeFileSync(path, "#!/bin/sh\nexit 0\n")

  const result = await runCommentChecker(hookInput(), { cliPath: path })

  expect(result.hasComments).toBe(false)
  expect(result.didNotRun?.reason).toContain("could not be spawned")
})

test("caches the binary per comment-checker version and drops the stale versions", async () => {
  process.env.XDG_CACHE_HOME = dir
  const version = COMMENT_CHECKER_FALLBACK_VERSION

  const binaryName = process.platform === "win32" ? "comment-checker.exe" : "comment-checker"
  const cacheRoot = join(dir, "opencode-guard-plugin", "bin")
  const versioned = join(cacheRoot, version!, binaryName)
  mkdirSync(join(cacheRoot, version!), { recursive: true })
  writeFileSync(versioned, "binary")
  writeFileSync(join(cacheRoot, "latest.json"), JSON.stringify({ version, checkedAt: Date.now() }))
  mkdirSync(join(cacheRoot, "0.0.0-stale"), { recursive: true })
  writeFileSync(join(cacheRoot, "0.0.0-stale", binaryName), "stale")

  expect(getCachedBinaryPath(version)).toBe(versioned)
  expect(getCachedBinaryPath("9.9.9-not-installed")).toBe(null)

  expect(await ensureCommentCheckerBinary()).toBe(versioned)
  expect(existsSync(join(cacheRoot, "0.0.0-stale"))).toBe(false)
  expect(existsSync(join(cacheRoot, "latest.json"))).toBe(true)
})

// --- test-checker (stderr `<findings>` XML contract) ---

type FakeTestKind = "findings" | "no-xml" | "clean" | "exit1" | "exit127" | "hang" | "skip-budget" | "skip-non-code"

function writeFakeTestChecker(kind: FakeTestKind): string {
  const scriptPath = join(dir, "fake-test-checker")
  const checkBody =
    kind === "clean"
      ? "cat > /dev/null\nprintf '%s\\n' 'TEST QUALITY DETECTED: no weakened tests.' >&2\nexit 0"
      : kind === "no-xml"
        ? "cat > /dev/null\nprintf '%s\\n' 'TEST QUALITY DETECTED (but no xml)' >&2\nexit 2"
        : kind === "skip-budget"
          ? "cat > /dev/null\nprintf '%s\\n' '[test-checker] Skipping: Parse budget exceeded' >&2\nexit 0"
          : kind === "skip-non-code"
            ? "cat > /dev/null\nprintf '%s\\n' '[test-checker] Skipping: Non-code file' >&2\nexit 0"
            : kind === "exit1" || kind === "exit127"
              ? `cat > /dev/null\nexit ${kind === "exit1" ? 1 : 127}`
              : "cat > /dev/null\nprintf '%s\\n' 'TEST QUALITY DETECTED' '<findings file=\"/work/a.test.ts\"><finding line-number=\"2\" rule=\"skip-focus-added\" confidence=\"high\">Focused test added.</finding></findings>' '<findings file=\"/work/b.test.ts\"><finding line-number=\"5\" rule=\"empty-test\" confidence=\"medium\">Test body has no executable statement.</finding></findings>' >&2\nexit 2"
  const body = kind === "hang"
    ? "#!/bin/sh\nsleep 30\n"
    : ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "test-checker 0.6.0"; exit 0; fi', checkBody, ""].join("\n")
  writeFileSync(scriptPath, body)
  chmodSync(scriptPath, 0o755)
  return scriptPath
}

function testHookInput(): HookInput {
  return {
    session_id: "session-1",
    tool_name: "Write",
    transcript_path: "",
    cwd: "/tmp",
    hook_event_name: "PostToolUse",
    tool_input: { file_path: "/work/a.test.ts", content: "it.only('a', () => {})\n" },
  }
}

test("runTestChecker parses the exit-2 stderr findings XML for every file", async () => {
  const result = await runTestChecker(testHookInput(), { cliPath: writeFakeTestChecker("findings") })

  expect(result).toEqual({
    kind: "findings",
    findings: [
      { file: "/work/a.test.ts", line: 2, rule: "skip-focus-added", message: "Focused test added.", confidence: "high" },
      { file: "/work/b.test.ts", line: 5, rule: "empty-test", message: "Test body has no executable statement.", confidence: "medium" },
    ],
  })
})

test("runTestChecker reports did not run when exit 2 carries no parseable finding", async () => {
  expect(await runTestChecker(testHookInput(), { cliPath: writeFakeTestChecker("no-xml") })).toEqual({
    kind: "did-not-run",
    reason: "exited with code 2 but output could not be parsed",
  })
})

test("runTestChecker returns no findings on exit 0 regardless of the stderr message", async () => {
  expect(await runTestChecker(testHookInput(), { cliPath: writeFakeTestChecker("clean") })).toEqual({
    kind: "findings",
    findings: [],
  })
})

test("runTestChecker surfaces a parse-budget skip notice on exit 0", async () => {
  expect(await runTestChecker(testHookInput(), { cliPath: writeFakeTestChecker("skip-budget") })).toEqual({
    kind: "findings",
    findings: [],
    skipped: "[test-checker] Skipping: Parse budget exceeded",
  })
})

test("runTestChecker ignores a routine non-code skip on exit 0", async () => {
  expect(await runTestChecker(testHookInput(), { cliPath: writeFakeTestChecker("skip-non-code") })).toEqual({
    kind: "findings",
    findings: [],
  })
})

test("runTestChecker reports exit 1 as did not run", async () => {
  expect(await runTestChecker(testHookInput(), { cliPath: writeFakeTestChecker("exit1") })).toEqual({
    kind: "did-not-run",
    reason: "exited with code 1",
  })
})

test("runTestChecker reports exit 127 as did not run", async () => {
  expect(await runTestChecker(testHookInput(), { cliPath: writeFakeTestChecker("exit127") })).toEqual({
    kind: "did-not-run",
    reason: "exited with code 127",
  })
})

test("runTestChecker reports ENOENT as did not run when the binary path is missing", async () => {
  const missing = join(dir, "missing-test-checker")
  expect(await runTestChecker(testHookInput(), { cliPath: missing })).toEqual({
    kind: "did-not-run",
    reason: `binary not found at ${missing}`,
  })
})

test("runTestChecker reports a timeout as did not run", async () => {
  expect(await runTestChecker(testHookInput(), { cliPath: writeFakeTestChecker("hang"), timeoutMs: 200 })).toEqual({
    kind: "did-not-run",
    reason: "timed out or could not be spawned",
  })
}, 20_000)

test("parseTestCheckerFindings decodes XML entities and supports self-closing findings", () => {
  const xml =
    '<findings file="a &amp; b.ts"><finding line-number="3" rule="tautological-assertion" confidence="high">assert &lt;x&gt; &amp; true</finding><finding line-number="7" rule="empty-test"/></findings>'
  expect(parseTestCheckerFindings(xml)).toEqual([
    { file: "a & b.ts", line: 3, rule: "tautological-assertion", message: "assert <x> & true", confidence: "high" },
    { file: "a & b.ts", line: 7, rule: "empty-test", message: "" },
  ])
})

test("parseTestCheckerFindings falls back to the payload file and returns null without XML", () => {
  expect(parseTestCheckerFindings("just a message")).toBe(null)
  expect(parseTestCheckerFindings('<findings><finding line-number="1" rule="x">m</finding></findings>', "/fallback.ts")).toEqual([
    { file: "/fallback.ts", line: 1, rule: "x", message: "m" },
  ])
})

test("parseTestCheckerFindings survives out-of-range numeric entities without dropping findings", () => {
  const xml =
    '<findings file="a.ts"><finding line-number="1" rule="r1">bad &#x1114112; hex</finding><finding line-number="2" rule="r2">bad &#99999999999; dec</finding><finding line-number="3" rule="r3">ok</finding></findings>'

  const findings = parseTestCheckerFindings(xml)
  expect(findings).toEqual([
    { file: "a.ts", line: 1, rule: "r1", message: "bad \u{FFFD} hex" },
    { file: "a.ts", line: 2, rule: "r2", message: "bad \u{FFFD} dec" },
    { file: "a.ts", line: 3, rule: "r3", message: "ok" },
  ])
})

// --- cached binary version check ---

function writeVersionedBinary(path: string, name: string, version: string, checkBody: string): string {
  writeFileSync(
    path,
    [
      "#!/bin/sh",
      `if [ "$1" = "--version" ]; then echo "${name} ${version}"; exit 0; fi`,
      checkBody,
      "",
    ].join("\n"),
  )
  chmodSync(path, 0o755)
  return path
}

const FINDINGS_BODY =
  `cat > /dev/null\nprintf '%s\\n' '<findings file="/work/a.test.ts"><finding line-number="2" rule="focus-added" confidence="high">Focused.</finding></findings>' >&2\nexit 2`

test("runTestChecker warns when the cached test-checker version is stale", async () => {
  process.env.XDG_CACHE_HOME = dir
  const binaryName = process.platform === "win32" ? "test-checker.exe" : "test-checker"
  const binaryPath = join(dir, "opencode-guard-plugin", "test-checker", "8.8.1", binaryName)
  mkdirSync(join(dir, "opencode-guard-plugin", "test-checker", "8.8.1"), { recursive: true })
  writeVersionedBinary(binaryPath, "test-checker", "8.8.0", FINDINGS_BODY)

  const result = await runTestChecker(testHookInput(), { cliPath: binaryPath })

  expect(result).toEqual({
    kind: "did-not-run",
    reason: "cached test-checker binary is 8.8.0 but the plugin expects 8.8.1",
  })
})

test("runTestChecker does not warn when the cached test-checker version is fresh", async () => {
  process.env.XDG_CACHE_HOME = dir
  const binaryName = process.platform === "win32" ? "test-checker.exe" : "test-checker"
  const binaryPath = join(dir, "opencode-guard-plugin", "test-checker", "8.8.2", binaryName)
  mkdirSync(join(dir, "opencode-guard-plugin", "test-checker", "8.8.2"), { recursive: true })
  writeVersionedBinary(binaryPath, "test-checker", "8.8.2", FINDINGS_BODY)

  const result = await runTestChecker(testHookInput(), { cliPath: binaryPath })
  const findings = result.kind === "findings" ? result.findings : []

  expect(result.kind).toBe("findings")
  expect(findings[0]?.rule).toBe("focus-added")
})

test("runCommentChecker warns when the cached comment-checker version is stale", async () => {
  process.env.XDG_CACHE_HOME = dir
  const binaryName = process.platform === "win32" ? "comment-checker.exe" : "comment-checker"
  const binaryPath = join(dir, "opencode-guard-plugin", "bin", "8.8.3", binaryName)
  mkdirSync(join(dir, "opencode-guard-plugin", "bin", "8.8.3"), { recursive: true })
  writeVersionedBinary(binaryPath, "comment-checker", "8.8.2", "cat > /dev/null\nexit 0")

  const result = await runCommentChecker(hookInput(), { cliPath: binaryPath })

  expect(result).toEqual({
    hasComments: false,
    message: "",
    didNotRun: { reason: "cached comment-checker binary is 8.8.2 but the plugin expects 8.8.3" },
  })
})

test("passes --strip to the comment-checker only when stripping is enabled", async () => {
  await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("clean"), strip: true })

  expect(await Bun.file(argsPath).text()).toBe("--strip\n")
})

test("drops --strip-policy unless the strip pass is enabled", async () => {
  await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("clean"), stripPolicy: "aggressive" })

  expect((await Bun.file(argsPath).text()).trim()).toBe("")

  await runCommentChecker(hookInput(), { cliPath: writeFakeBinary("clean"), stripPolicy: "aggressive", strip: true })

  expect(await Bun.file(argsPath).text()).toBe("--strip\n--strip-policy\naggressive\n")
})

test("passes --propose alongside the strip flags", async () => {
  const result = await runCommentChecker(hookInput(), {
    cliPath: writeFakeBinary("clean"),
    strip: true,
    propose: true,
  })

  expect(result.hasComments).toBe(false)
  expect(await Bun.file(argsPath).text()).toBe("--strip\n--propose\n")
})

test("runTestChecker passes the removal-pass flags and none by default", async () => {
  const binary = join(dir, "args-test-checker")
  writeFileSync(
    binary,
    [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "test-checker 0.6.0"; exit 0; fi',
      `printf '%s\\n' "$@" > '${argsPath}'`,
      "cat > /dev/null",
      "exit 0",
      "",
    ].join("\n"),
  )
  chmodSync(binary, 0o755)

  expect(await runTestChecker(testHookInput(), { cliPath: binary })).toEqual({ kind: "findings", findings: [] })
  expect((await Bun.file(argsPath).text()).trim()).toBe("")

  await runTestChecker(testHookInput(), {
    cliPath: binary,
    strip: true,
    propose: true,
    stripPolicy: "conservative",
  })
  expect(await Bun.file(argsPath).text()).toBe("--strip\n--propose\n--strip-policy\nconservative\n")
})

test("refuses a removal pass on comment-checker older than 0.11.0 but keeps ordinary checks working", async () => {
  const binary = join(dir, "old-comment-checker")
  writeFileSync(
    binary,
    [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "comment-checker 0.10.1"; exit 0; fi',
      `printf '%s\\n' "$@" > '${argsPath}'`,
      "cat > /dev/null",
      'printf \'%s\' "comment detected" >&2',
      "exit 2",
      "",
    ].join("\n"),
  )
  chmodSync(binary, 0o755)

  const stripped = await runCommentChecker(hookInput(), { cliPath: binary, strip: true, propose: true })
  expect(stripped.didNotRun?.reason).toBe("removal pass needs comment-checker >= 0.11.0 (found 0.10.1)")
  expect(existsSync(argsPath)).toBe(false)

  const ordinary = await runCommentChecker(hookInput(), { cliPath: binary })
  expect(ordinary.hasComments).toBe(true)
  expect(await Bun.file(argsPath).text()).not.toContain("--strip")
  expect(await Bun.file(argsPath).text()).not.toContain("--propose")
})

test("refuses a removal pass on test-checker older than 0.5.0 but keeps ordinary checks working", async () => {
  const binary = join(dir, "old-test-checker")
  writeFileSync(
    binary,
    [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "test-checker 0.4.0"; exit 0; fi',
      `printf '%s\\n' "$@" > '${argsPath}'`,
      "cat > /dev/null",
      `printf '%s\\n' '<findings file="/work/a.test.ts"><finding line-number="2" rule="focus-added" confidence="high">Focused.</finding></findings>' >&2`,
      "exit 2",
      "",
    ].join("\n"),
  )
  chmodSync(binary, 0o755)

  const stripped = await runTestChecker(testHookInput(), { cliPath: binary, strip: true, propose: true })
  expect(stripped).toEqual({ kind: "did-not-run", reason: "removal pass needs test-checker >= 0.5.0 (found 0.4.0)" })
  expect(existsSync(argsPath)).toBe(false)

  const ordinary = await runTestChecker(testHookInput(), { cliPath: binary })
  expect(ordinary.kind).toBe("findings")
  expect(await Bun.file(argsPath).text()).not.toContain("--strip")
  expect(await Bun.file(argsPath).text()).not.toContain("--propose")
})

test("refuses a removal pass when the binary version cannot be read", async () => {
  const binary = join(dir, "versionless-comment-checker")
  writeFileSync(
    binary,
    [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then exit 0; fi',
      `printf '%s\\n' "$@" > '${argsPath}'`,
      "cat > /dev/null",
      "exit 0",
      "",
    ].join("\n"),
  )
  chmodSync(binary, 0o755)

  const result = await runCommentChecker(hookInput(), { cliPath: binary, strip: true })
  expect(result.didNotRun?.reason).toBe("removal pass needs comment-checker >= 0.11.0 (found unknown)")
  expect(existsSync(argsPath)).toBe(false)
})
