import { test, expect } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const binPath = join(process.cwd(), "src", "bin.ts")

function runCli(
  args: string[],
  cwd: string,
  env?: Record<string, string>,
): { stdout: string; stderr: string; exitCode: number } {
  const result = Bun.spawnSync(["bun", binPath, ...args], {
    cwd,
    env: env ? { ...process.env, ...env } : undefined,
    stdout: "pipe",
    stderr: "pipe",
  })
  return { stdout: result.stdout.toString(), stderr: result.stderr.toString(), exitCode: result.exitCode }
}

function writeCleanupStub(dir: string, body: string): string {
  const path = join(dir, "fake-cleanup-checker")
  writeFileSync(path, body)
  chmodSync(path, 0o755)
  return path
}

function writeTestCheckerCache(root: string, version = "0.1.0"): string {
  const xdg = join(root, "xdg")
  const cacheBase = join(xdg, "opencode-guard-plugin", "test-checker")
  const binaryDir = join(cacheBase, version)
  mkdirSync(binaryDir, { recursive: true })
  writeFileSync(join(cacheBase, "latest.json"), JSON.stringify({ version, checkedAt: Date.now() }))
  const binary = join(binaryDir, "test-checker")
  writeFileSync(
    binary,
    [
      "#!/bin/sh",
      `if [ "$1" = "--version" ]; then echo "test-checker ${version}"; exit 0; fi`,
      "cat > /dev/null",
      "printf '%s\\n' 'TEST QUALITY DETECTED' '<findings file=\"a.test.ts\"><finding line-number=\"1\" rule=\"focus-added\" message=\"Focused test added.\" confidence=\"high\"></finding></findings>' >&2",
      "exit 2",
      "",
    ].join("\n"),
  )
  chmodSync(binary, 0o755)
  return xdg
}

function git(cwd: string, args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "ignore", stderr: "ignore" })
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`)
}

test("validate-config accepts a valid file", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-"))
  try {
    const file = join(dir, "config.json")
    writeFileSync(file, JSON.stringify({ test_guard: { checks: { "skip-focus-added": "warn" } } }))
    const result = runCli(["guard", "validate-config", file], dir)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("config is valid")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("validate-config rejects an invalid severity", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-"))
  try {
    const file = join(dir, "config.json")
    writeFileSync(file, JSON.stringify({ test_guard: { checks: { "skip-focus-added": "loud" } } }))
    const result = runCli(["guard", "validate-config", file], dir)
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain("skip-focus-added")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("guard check rejects an unknown scope", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-scope-"))
  try {
    const result = runCli(["guard", "check", "--scope", "nope"], dir)
    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain("--scope")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("guard check --diff exits non-zero when the diff weakens a test", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-git-"))
  try {
    git(dir, ["init"])
    git(dir, ["config", "user.email", "test@example.com"])
    git(dir, ["config", "user.name", "test"])
    writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
    git(dir, ["add", "."])
    git(dir, ["commit", "-m", "init"])
    writeFileSync(join(dir, "a.test.ts"), "test.only('a', () => {\n  expect(1).toBe(1)\n})\n")

    const xdg = writeTestCheckerCache(dir)
    const result = runCli(["guard", "check", "--diff"], dir, { XDG_CACHE_HOME: xdg })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain("focus-added")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("guard check --diff reports did-not-run when test-checker is unavailable", () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-git-missing-"))
  try {
    git(dir, ["init"])
    git(dir, ["config", "user.email", "test@example.com"])
    git(dir, ["config", "user.name", "test"])
    writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
    git(dir, ["add", "."])
    git(dir, ["commit", "-m", "init"])
    writeFileSync(join(dir, "a.test.ts"), "test.only('a', () => {\n  expect(1).toBe(1)\n})\n")

    const result = runCli(["guard", "check", "--diff"], dir, {
      XDG_CACHE_HOME: join(dir, "empty-xdg"),
      TEST_CHECKER_VERSION: "",
    })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("## Did not run")
    expect(result.stdout).toContain("binary not found")
    expect(result.stdout).not.toContain("No findings.")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("guard cleanup forwards only test files to --strip and renders removed and kept items", async () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-cleanup-"))
  try {
    const testFile = join(dir, "a.test.ts")
    const sourceFile = join(dir, "b.ts")
    const testContent = "test('same', () => {\n  expect(1).toBe(1)\n})\n"
    writeFileSync(testFile, testContent)
    writeFileSync(sourceFile, "export const b = 1\n")

    const argsPath = join(dir, "args.txt")
    const stdinPath = join(dir, "stdin.txt")
    const callsPath = join(dir, "calls.txt")
    const binary = writeCleanupStub(
      dir,
      [
        "#!/bin/sh",
        `printf '%s\\n' "$@" > '${argsPath}'`,
        `printf 'run\\n' >> '${callsPath}'`,
        `cat > '${stdinPath}'`,
        "printf '%s\\n' 'TEST QUALITY DETECTED' '[test-checker] cleanup pass: 1 removed, 1 kept awaiting approval.' '  removed: same [duplicate-test]' '  kept awaiting approval: taut [tautological-assertion]' '  approve a removal with a \"remove\" entry ({\"glob\",\"rules\",\"reason\"}) in .test-checker.json' >&2",
        "exit 2",
        "",
      ].join("\n"),
    )

    const result = runCli(["guard", "cleanup"], dir, { TC_BINARY: binary })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("# Test guard cleanup")
    expect(result.stdout).toContain("same")
    expect(result.stdout).toContain("duplicate-test")
    expect(result.stdout).toContain("taut")
    expect(result.stdout).toContain("tautological-assertion")
    expect(result.stdout).toContain(".test-checker.json")
    expect(await Bun.file(argsPath).text()).toBe(
      "--strip\n--strip-policy\nbalanced\n",
    )
    expect(await Bun.file(argsPath).text()).not.toContain("--min-confidence")
    expect((await Bun.file(callsPath).text()).trim().split("\n")).toHaveLength(1)

    const payload = JSON.parse(await Bun.file(stdinPath).text())
    expect(payload).toMatchObject({
      tool_name: "Write",
      is_test_file: true,
      cwd: dir,
      tool_input: { file_path: testFile, content: testContent },
    })
    expect(await Bun.file(testFile).text()).toBe(testContent)
    expect(await Bun.file(sourceFile).text()).toBe("export const b = 1\n")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("guard cleanup forwards --strip-policy to the binary", async () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-cleanup-policy-"))
  try {
    writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
    const argsPath = join(dir, "args.txt")
    const binary = writeCleanupStub(
      dir,
      [
        "#!/bin/sh",
        `printf '%s\\n' "$@" > '${argsPath}'`,
        "cat > /dev/null",
        "printf '%s\\n' '[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval.' >&2",
        "exit 0",
        "",
      ].join("\n"),
    )

    const ok = runCli(["guard", "cleanup", "--strip-policy", "aggressive"], dir, { TC_BINARY: binary })
    expect(ok.exitCode).toBe(0)
    expect(await Bun.file(argsPath).text()).toContain("--strip-policy\naggressive")

    const bad = runCli(["guard", "cleanup", "--strip-policy", "total"], dir, { TC_BINARY: binary })
    expect(bad.exitCode).toBe(2)
    expect(bad.stderr).toContain("--strip-policy must be")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("guard cleanup --propose forwards --propose and leaves the file unchanged", async () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-cleanup-propose-"))
  try {
    const testFile = join(dir, "a.test.ts")
    const before = "test('same', () => {\n  expect(1).toBe(1)\n})\n"
    writeFileSync(testFile, before)
    const argsPath = join(dir, "args.txt")
    const binary = writeCleanupStub(
      dir,
      [
        "#!/bin/sh",
        `printf '%s\\n' "$@" > '${argsPath}'`,
        "cat > /dev/null",
        "printf '%s\\n' '[test-checker] cleanup pass: 1 removed, 0 kept awaiting approval.' '  proposed: same [duplicate-test]' >&2",
        "exit 2",
        "",
      ].join("\n"),
    )

    const result = runCli(["guard", "cleanup", "--propose"], dir, { TC_BINARY: binary })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("Proposed removing 1 test block(s)")
    expect(result.stdout).toContain("same")
    expect(await Bun.file(argsPath).text()).toBe("--strip\n--strip-policy\nbalanced\n--propose\n")
    expect(await Bun.file(testFile).text()).toBe(before)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("guard cleanup --dry-run is an alias for --propose", async () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-cleanup-dryrun-"))
  try {
    writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
    const argsPath = join(dir, "args.txt")
    const binary = writeCleanupStub(
      dir,
      [
        "#!/bin/sh",
        `printf '%s\\n' "$@" > '${argsPath}'`,
        "cat > /dev/null",
        "printf '%s\\n' '[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval.' >&2",
        "exit 2",
        "",
      ].join("\n"),
    )

    const result = runCli(["guard", "cleanup", "--dry-run"], dir, { TC_BINARY: binary })

    expect(result.exitCode).toBe(0)
    expect(await Bun.file(argsPath).text()).toContain("--propose")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("guard cleanup forwards --paths to the selected files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-cleanup-paths-"))
  try {
    writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
    writeFileSync(join(dir, "b.test.ts"), "test('b', () => {\n  expect(2).toBe(2)\n})\n")
    const callsPath = join(dir, "calls.txt")
    const binary = writeCleanupStub(
      dir,
      [
        "#!/bin/sh",
        `cat >> '${callsPath}'`,
        `printf '\\n' >> '${callsPath}'`,
        "printf '%s\\n' '[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval.' >&2",
        "exit 2",
        "",
      ].join("\n"),
    )

    const result = runCli(["guard", "cleanup", "--paths", "a.test.ts"], dir, { TC_BINARY: binary })

    expect(result.exitCode).toBe(0)
    const payloads = (await Bun.file(callsPath).text())
      .trim()
      .split("\n")
      .map(line => JSON.parse(line) as { tool_input: { file_path: string } })
    expect(payloads.map(payload => payload.tool_input.file_path)).toEqual([join(dir, "a.test.ts")])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("guard cleanup reports a pre-strip binary as nothing to do and exits 0", async () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-bin-cleanup-old-"))
  try {
    writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
    const binary = writeCleanupStub(dir, "#!/bin/sh\ncat > /dev/null\nexit 0\n")

    const result = runCli(["guard", "cleanup"], dir, { TC_BINARY: binary })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("predate `--strip`")
    expect(result.stdout).toContain("nothing was rewritten")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
