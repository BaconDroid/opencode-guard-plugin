import { test, expect, beforeEach, afterEach } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { changedTestChanges, runCommentDiffCheck, runDiffCheck } from "./ci"

let dir: string

function git(args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "ignore", stderr: "ignore" })
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "guard-ci-"))
  git(["init"])
  git(["config", "user.email", "test@example.com"])
  git(["config", "user.name", "test"])
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

test("flags a focused test introduced by the diff", async () => {
  writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
  git(["add", "."])
  git(["commit", "-m", "init"])
  writeFileSync(join(dir, "a.test.ts"), "test.only('a', () => {\n  expect(1).toBe(1)\n})\n")

  const result = await runDiffCheck(
    { directory: dir, base: "HEAD" },
    {
      runTest: async input => ({
        kind: "findings",
        findings: (input.tool_input.new_string ?? "").includes("test.only")
          ? [{ file: input.tool_input.file_path ?? "", line: 1, rule: "focus-added", message: "Focused test added.", confidence: "high" }]
          : [],
      }),
    },
  )
  expect(result.findings.map(f => f.rule)).toContain("focus-added")
})

test("sends Write for new files and Edit for existing files with the confidence gate", async () => {
  writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
  git(["add", "."])
  git(["commit", "-m", "init"])
  writeFileSync(join(dir, "a.test.ts"), "test.only('a', () => {\n  expect(1).toBe(1)\n})\n")
  writeFileSync(join(dir, "b.test.ts"), "test('b', () => {\n  expect(2).toBe(2)\n})\n")

  const payloads: Array<{ tool: string; file: string; isTestFile?: boolean; cwd: string; minConfidence?: string }> = []
  await runDiffCheck(
    { directory: dir, base: "HEAD" },
    {
      runTest: async (input, options) => {
        payloads.push({
          tool: input.tool_name,
          file: input.tool_input.file_path ?? "",
          isTestFile: input.is_test_file,
          cwd: input.cwd,
          minConfidence: options?.minConfidence,
        })
        return { kind: "findings", findings: [] }
      },
    },
  )

  expect(payloads).toContainEqual({
    tool: "Edit",
    file: join(dir, "a.test.ts"),
    isTestFile: true,
    cwd: dir,
    minConfidence: "medium",
  })
  expect(payloads).toContainEqual({
    tool: "Write",
    file: join(dir, "b.test.ts"),
    isTestFile: true,
    cwd: dir,
    minConfidence: "medium",
  })
})

test("is silent on an unrelated change", async () => {
  writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
  git(["add", "."])
  git(["commit", "-m", "init"])
  writeFileSync(join(dir, "b.test.ts"), "test('b', () => {\n  expect(2).toBe(2)\n})\n")

  const result = await runDiffCheck(
    { directory: dir, base: "HEAD" },
    { runTest: async () => ({ kind: "findings", findings: [] }) },
  )
  expect(result.findings).toHaveLength(0)
})

test("suppresses gutted-test when the assertions move to another file", async () => {
  writeFileSync(
    join(dir, "a.test.ts"),
    "test('a', () => {\n  expect(a).toBe(1)\n  expect(b).toBe(2)\n  expect(c).toBe(3)\n})\n",
  )
  writeFileSync(join(dir, "b.test.ts"), "test('b', () => {\n  expect(x).toBe(0)\n})\n")
  git(["add", "."])
  git(["commit", "-m", "init"])

  writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(a).toBe(1)\n})\n")
  writeFileSync(join(dir, "b.test.ts"), "test('b', () => {\n  expect(x).toBe(0)\n  expect(b).toBe(2)\n  expect(c).toBe(3)\n})\n")

  const result = await runDiffCheck(
    { directory: dir, base: "HEAD" },
    {
      runTest: async input => ({
        kind: "findings",
        findings: (input.tool_input.file_path ?? "").endsWith("a.test.ts")
          ? [{ file: input.tool_input.file_path ?? "", line: 1, rule: "gutted-test", message: "All assertions removed.", confidence: "high" }]
          : [],
      }),
    },
  )
  expect(result.findings.map(f => f.rule)).not.toContain("gutted-test")
})

test("selects Ruby, Java and harness paths the shared gate covers", () => {
  writeFileSync(join(dir, "base.txt"), "")
  git(["add", "."])
  git(["commit", "-m", "init"])

  mkdirSync(join(dir, "pkg"))
  writeFileSync(join(dir, "pkg/foo_spec.rb"), "it 'sums' do\nend\n")
  mkdirSync(join(dir, "src/test/java"), { recursive: true })
  writeFileSync(join(dir, "src/test/java/AppTest.java"), "class AppTest {}\n")
  writeFileSync(join(dir, "pytest.ini"), "[pytest]\n")
  writeFileSync(join(dir, "app.py"), "print(1)\n")

  const paths = changedTestChanges(dir, "HEAD", []).map(change => change.filePath)
  expect(paths.some(path => path.endsWith("foo_spec.rb"))).toBe(true)
  expect(paths.some(path => path.endsWith("AppTest.java"))).toBe(true)
  expect(paths.some(path => path.endsWith("pytest.ini"))).toBe(true)
  expect(paths.some(path => path.endsWith("app.py"))).toBe(false)
})

test("json output is parseable", async () => {
  writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
  git(["add", "."])
  git(["commit", "-m", "init"])
  writeFileSync(join(dir, "a.test.ts"), "test.skip('a', () => {\n  expect(1).toBe(1)\n})\n")

  const result = await runDiffCheck(
    { directory: dir, base: "HEAD", format: "json" },
    {
      runTest: async input => ({
        kind: "findings",
        findings: [{ file: input.tool_input.file_path ?? "", line: 1, rule: "skip-added", message: "Skipped test added.", confidence: "high" }],
      }),
    },
  )
  const parsed = JSON.parse(result.output) as { findings: unknown[]; did_not_run: string[] }
  expect(parsed.findings.length).toBeGreaterThan(0)
  expect(parsed.did_not_run).toEqual([])
})

test("runDiffCheck reports a checker that did not run instead of a clean diff", async () => {
  writeFileSync(join(dir, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
  git(["add", "."])
  git(["commit", "-m", "init"])
  writeFileSync(join(dir, "a.test.ts"), "test.only('a', () => {\n  expect(1).toBe(1)\n})\n")

  const result = await runDiffCheck(
    { directory: dir, base: "HEAD" },
    { runTest: async () => ({ kind: "did-not-run", reason: "binary not found" }) },
  )
  expect(result.findings).toHaveLength(0)
  expect(result.output).toContain("## Did not run")
  expect(result.output).toContain("binary not found")
  expect(result.output).toContain("the check never ran")
  expect(result.output).not.toContain("No findings.")

  const json = await runDiffCheck(
    { directory: dir, base: "HEAD", format: "json" },
    { runTest: async () => ({ kind: "did-not-run", reason: "binary not found" }) },
  )
  const parsed = JSON.parse(json.output) as { findings: unknown[]; did_not_run: string[] }
  expect(parsed.findings).toHaveLength(0)
  expect(parsed.did_not_run.join()).toContain("binary not found")
})

test("runCommentDiffCheck reports the comments the checker returns", async () => {
  writeFileSync(join(dir, "a.ts"), "const a = 1\n")
  git(["add", "."])
  git(["commit", "-m", "init"])
  writeFileSync(join(dir, "a.ts"), "const a = 1\n// explain\n")

  const result = await runCommentDiffCheck(
    { directory: dir, base: "HEAD" },
    {
      runCheck: async change =>
        change.addedLines.some(line => line.includes("//"))
          ? { hasComments: true, message: "COMMENT DETECTED" }
          : { hasComments: false, message: "" },
    },
  )
  expect(result.count).toBe(1)
  expect(result.output).toContain("COMMENT DETECTED")
})

test("runCommentDiffCheck is silent when the checker reports nothing", async () => {
  writeFileSync(join(dir, "a.ts"), "const a = 1\n")
  git(["add", "."])
  git(["commit", "-m", "init"])
  writeFileSync(join(dir, "a.ts"), "const a = 1\n// explain\n")

  const result = await runCommentDiffCheck({ directory: dir, base: "HEAD" }, {
    runCheck: async () => ({ hasComments: false, message: "" }),
  })
  expect(result.count).toBe(0)
  expect(result.output).toContain("No findings.")
})

test("runCommentDiffCheck reports a checker that did not run instead of a clean diff", async () => {
  writeFileSync(join(dir, "a.ts"), "const a = 1\n")
  git(["add", "."])
  git(["commit", "-m", "init"])
  writeFileSync(join(dir, "a.ts"), "const a = 1\n// explain\n")

  const result = await runCommentDiffCheck({ directory: dir, base: "HEAD" }, {
    runCheck: async () => ({ hasComments: false, message: "", didNotRun: { reason: "binary not found" } }),
  })
  expect(result.count).toBe(0)
  expect(result.output).toContain("## Did not run")
  expect(result.output).toContain("binary not found")
  expect(result.output).toContain("the check never ran")
  expect(result.output).not.toContain("No findings.")
})

test("runCommentDiffCheck reports did_not_run in json", async () => {
  writeFileSync(join(dir, "a.ts"), "const a = 1\n")
  git(["add", "."])
  git(["commit", "-m", "init"])
  writeFileSync(join(dir, "a.ts"), "const a = 1\n// explain\n")

  const result = await runCommentDiffCheck({ directory: dir, base: "HEAD", format: "json" }, {
    runCheck: async () => ({ hasComments: false, message: "", didNotRun: { reason: "binary not found" } }),
  })
  const parsed = JSON.parse(result.output) as { comments: unknown[]; did_not_run: string[] }
  expect(parsed.comments).toHaveLength(0)
  expect(parsed.did_not_run.join()).toContain("binary not found")
})
