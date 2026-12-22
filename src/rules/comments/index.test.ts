import { test, expect, beforeEach, afterEach } from "bun:test"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createCommentGuard, type ResolvedCommentConfig } from "./index"

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "comment-guard-"))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function config(overrides: Partial<ResolvedCommentConfig> = {}): ResolvedCommentConfig {
  return {
    enabled: true,
    maxWarningsPerFile: 0,
    dedupWindowMs: 0,
    triggerTools: new Set(["write"]),
    paths: [],
    timeoutMs: 200,
    ...overrides,
  }
}

function fakeBinary(code: number): string {
  const path = join(dir, `fake-comment-checker-${code}`)
  writeFileSync(path, `#!/bin/sh\ncat > /dev/null\nexit ${code}\n`)
  chmodSync(path, 0o755)
  return path
}

function hangingBinary(): string {
  const path = join(dir, "fake-comment-checker-hang")
  writeFileSync(path, "#!/bin/sh\nsleep 30\n")
  chmodSync(path, 0o755)
  return path
}

type Output = { title: string; output: string; metadata: unknown }

const BASE = "Wrote file successfully."

function makeGuard(cliPath: string) {
  return createCommentGuard(() => config(), { resolvePath: async () => cliPath })
}

async function writeWithComment(guard: ReturnType<typeof makeGuard>, sessionID: string, callID: string): Promise<Output> {
  await guard.before(
    { tool: "write", sessionID, callID },
    { args: { filePath: "/work/a.ts", content: "const a = 1\n// explain\n" } },
  )
  const output: Output = { title: "", output: BASE, metadata: {} }
  await guard.after({ tool: "write", sessionID, callID }, output)
  return output
}

const DID_NOT_RUN_CASES = [
  { label: "exit 1", path: () => fakeBinary(1), reason: "exited with code 1" },
  { label: "exit 127", path: () => fakeBinary(127), reason: "exited with code 127" },
  { label: "ENOENT", path: () => join(dir, "missing-comment-checker"), reason: "binary not found" },
  { label: "timeout", path: hangingBinary, reason: "timed out or could not be spawned" },
] as const

for (const scenario of DID_NOT_RUN_CASES) {
  test(`comment guard warns once per session and does not block when the checker did not run (${scenario.label})`, async () => {
    const guard = makeGuard(scenario.path())
    const session = `comment-did-not-run-${scenario.label}`

    const first = await writeWithComment(guard, session, `first-${scenario.label}`)
    expect(first.output).toContain("comment-checker did not run — nothing checked this write.")
    expect(first.output).toContain(scenario.reason)
    expect(first.output.startsWith(BASE)).toBe(true)

    const second = await writeWithComment(guard, session, `second-${scenario.label}`)
    expect(second.output).toBe(BASE)
    expect(second.output).not.toContain("did not run")
  }, 20_000)
}

test("does not treat the checker's own marker as a plugin bypass", async () => {
  const content = "// comment-checker: allow style -- the layout depends on this span\nconst a = 1\n"
  const scriptPath = join(dir, "fake-comment-checker-foreign-marker")
  writeFileSync(scriptPath, `#!/bin/sh\ncat > /dev/null\nprintf '%s' "COMMENT/DOCSTRING DETECTED" >&2\nexit 2\n`)
  chmodSync(scriptPath, 0o755)
  const guard = makeGuard(scriptPath)
  const output: Output = { title: "", output: BASE, metadata: {} }
  await guard.before({ tool: "write", sessionID: "marker-session", callID: "marker-call" }, { args: { filePath: "/work/a.ts", content } })
  await guard.after({ tool: "write", sessionID: "marker-session", callID: "marker-call" }, output)

  expect(output.output).toContain("COMMENT/DOCSTRING DETECTED")
  expect(output.output).not.toContain("Comment guard bypass recorded")
})

test("skips the removal pass when a plugin marker is present and quotes it in a footer", async () => {
  const argsPath = join(dir, "strip-args.txt")
  const scriptPath = join(dir, "fake-comment-checker-strip")
  writeFileSync(scriptPath, `#!/bin/sh\nprintf '%s ' "$@" > '${argsPath}'\ncat > /dev/null\nprintf '%s' "COMMENT/DOCSTRING DETECTED" >&2\nexit 2\n`)
  chmodSync(scriptPath, 0o755)
  const content = "// comment-guard: allow style -- intentional\nconst a = 1\nconst b = 2\nconst c = 3\n// explain deep\n"
  const guard = createCommentGuard(() => config({ autoFix: "apply" }), {
    resolvePath: async () => scriptPath,
  })
  const output: Output = { title: "", output: BASE, metadata: {} }
  await guard.before({ tool: "write", sessionID: "marker-strip", callID: "marker-strip-call" }, { args: { filePath: "/work/a.ts", content } })
  await guard.after({ tool: "write", sessionID: "marker-strip", callID: "marker-strip-call" }, output)

  expect(output.output).toContain("Comment guard bypass recorded")
  expect(await Bun.file(argsPath).text()).not.toContain("--strip")
})

test("skips the removal pass when the on-disk file already carries a plugin marker", async () => {
  const argsPath = join(dir, "disk-marker-args.txt")
  const scriptPath = join(dir, "fake-comment-checker-disk-marker")
  writeFileSync(scriptPath, `#!/bin/sh\nprintf '%s ' "$@" > '${argsPath}'\ncat > /dev/null\nexit 0\n`)
  chmodSync(scriptPath, 0o755)
  const filePath = join(dir, "existing.ts")
  writeFileSync(filePath, "// comment-guard: allow style -- keep this\n// explain\nexport const a = 1\n")
  const guard = createCommentGuard(() => config({ autoFix: "apply", triggerTools: new Set(["write", "edit"]) }), { resolvePath: async () => scriptPath })
  const output: Output = { title: "", output: BASE, metadata: {} }
  await guard.before({ tool: "edit", sessionID: "disk-marker", callID: "disk-marker-call" }, {
    args: { filePath, oldString: "export const a = 1", newString: "// explain\nexport const a = 1" },
  })
  await guard.after({ tool: "edit", sessionID: "disk-marker", callID: "disk-marker-call" }, output)

  expect(await Bun.file(argsPath).text()).not.toContain("--strip")
})

test("still runs the removal pass when the warning budget is spent and auto_fix is on", async () => {
  const argsPath = join(dir, "budget-strip-args.txt")
  const scriptPath = join(dir, "fake-comment-checker-budget-strip")
  writeFileSync(scriptPath, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "comment-checker 0.11.0"; exit 0; fi\nprintf '%s\\n' "$*" >> '${argsPath}'\ncat > /dev/null\nprintf '%s' "COMMENT/DOCSTRING DETECTED" >&2\nexit 2\n`)
  chmodSync(scriptPath, 0o755)
  const guard = createCommentGuard(
    () => config({ autoFix: "apply", maxWarningsPerFile: 1, dedupWindowMs: 0 }),
    { resolvePath: async () => scriptPath },
  )

  const first = await writeWithComment(guard, "budget-strip", "budget-strip-1")
  expect(first.output).toContain("COMMENT/DOCSTRING DETECTED")
  const second = await writeWithComment(guard, "budget-strip", "budget-strip-2")
  expect(second.output).toBe(BASE)

  const calls = (await Bun.file(argsPath).text()).trim().split("\n")
  expect(calls).toHaveLength(2)
  expect(calls.every(line => line.includes("--strip"))).toBe(true)
})

test("appends only the strip summary when the warning budget is spent and auto_fix is on", async () => {
  const scriptPath = join(dir, "fake-comment-checker-budget-summary")
  writeFileSync(
    scriptPath,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "comment-checker 0.11.0"; exit 0; fi\ncat > /dev/null\nprintf '%s\\n' "COMMENT/DOCSTRING DETECTED" "[comment-checker] strip: 1 removed" >&2\nexit 2\n`,
  )
  chmodSync(scriptPath, 0o755)
  const guard = createCommentGuard(
    () => config({ autoFix: "apply", maxWarningsPerFile: 1, dedupWindowMs: 0 }),
    { resolvePath: async () => scriptPath },
  )

  await writeWithComment(guard, "budget-summary", "budget-summary-1")
  const second = await writeWithComment(guard, "budget-summary", "budget-summary-2")
  expect(second.output).not.toContain("COMMENT/DOCSTRING DETECTED")
  expect(second.output).toContain("[comment-checker] strip: 1 removed")
})

test("gates an edit on the snippet when auto_fix is off and on the file when it is on", async () => {
  const filePath = join(dir, "existing.ts")
  writeFileSync(filePath, "// existing comment\nexport const a = 1\n")
  let calls = 0
  const run = async (autoFix: "off" | "apply") => {
    calls = 0
    const guard = createCommentGuard(
      () => config({ autoFix, triggerTools: new Set(["edit"]) }),
      {
        resolvePath: async () => fakeBinary(0),
        runCheck: async () => {
          calls += 1
          return { hasComments: false, message: "" }
        },
      },
    )
    const output: Output = { title: "", output: BASE, metadata: {} }
    const input = { tool: "edit", sessionID: `gate-${autoFix}`, callID: `gate-${autoFix}` }
    await guard.before(input, { args: { filePath, oldString: "export const a = 1", newString: "export const a = 2" } })
    await guard.after(input, output)
    return calls
  }

  expect(await run("off")).toBe(0)
  expect(await run("apply")).toBe(1)
})

test("shows an exit-0 parse-budget skip notice once per session", async () => {
  const scriptPath = join(dir, "fake-comment-checker-skip")
  writeFileSync(scriptPath, `#!/bin/sh\ncat > /dev/null\nprintf '%s\\n' '[check-comments] Skipping: Parse budget exceeded' >&2\nexit 0\n`)
  chmodSync(scriptPath, 0o755)
  const guard = makeGuard(scriptPath)

  const first = await writeWithComment(guard, "skip-notice", "skip-notice-1")
  expect(first.output).toContain("Parse budget exceeded")
  const second = await writeWithComment(guard, "skip-notice", "skip-notice-2")
  expect(second.output).toBe(BASE)
})

test("passes the resolved project directory as the hook payload cwd", async () => {
  const seen: string[] = []
  const guard = createCommentGuard(() => config({ directory: "/repo-root" }), {
    resolvePath: async () => fakeBinary(0),
    runCheck: async input => {
      seen.push(input.cwd)
      return { hasComments: false, message: "" }
    },
  })
  const output: Output = { title: "", output: BASE, metadata: {} }
  await guard.before({ tool: "write", sessionID: "cwd-session", callID: "cwd-call" }, {
    args: { filePath: "/repo-root/a.ts", content: "// explain\nconst a = 1\n" },
  })
  await guard.after({ tool: "write", sessionID: "cwd-session", callID: "cwd-call" }, output)

  expect(seen).toEqual(["/repo-root"])
})

for (const [mode, expected] of [["off", 0], ["once", 1], ["always", 2]] as const) {
  test(`failure_notice=${mode} controls the comment did-not-run warning`, async () => {
    const guard = createCommentGuard(() => config({ failureNotice: mode }), {
      resolvePath: async () => fakeBinary(1),
    })
    let shown = 0
    for (const index of [1, 2]) {
      const output = await writeWithComment(guard, `comment-failure-${mode}`, `failure-${mode}-${index}`)
      if (output.output.includes("comment-checker did not run")) shown += 1
    }
    expect(shown).toBe(expected)
  })
}
