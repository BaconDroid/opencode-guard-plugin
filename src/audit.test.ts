import { test, expect, afterEach, afterAll } from "bun:test"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  auditComments,
  auditTestFile,
  classifyComment,
  listRepositoryFiles,
  parseCommentsXml,
  renderAudit,
  runAudit,
  type AuditReport,
} from "./audit"
import type { ResolvedTestGuard } from "./core/dispatch"
import type { HookInput } from "./types"
import { collectCleanup, createGuardCleanupTool, parseCleanupSummary, renderCleanup } from "./cleanup"

const emptyTestRun = async () => ({ kind: "findings" as const, findings: [] })

const tempDirs: string[] = []

afterEach(() => {
  for (const created of tempDirs.splice(0)) rmSync(created, { recursive: true, force: true })
})

function tempDir(prefix: string): string {
  const created = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(created)
  return created
}

async function withEnv(name: string, value: string, run: () => Promise<void>): Promise<void> {
  const previous = process.env[name]
  process.env[name] = value
  try {
    await run()
  } finally {
    if (previous === undefined) delete process.env[name]
    else process.env[name] = previous
  }
}

function withTCBinary(binary: string, run: () => Promise<void>): Promise<void> {
  return withEnv("TC_BINARY", binary, run)
}

const dir = mkdtempSync(join(tmpdir(), "guard-audit-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
writeFileSync(join(dir, "a.test.ts"), 'test("empty", () => {\n})\n\ntest("taut", () => {\n  expect(true).toBe(true)\n})\n')
writeFileSync(join(dir, "b.ts"), "export const b = 1\n")

function config(): ResolvedTestGuard {
  return {
    enabled: true,
    testPatterns: ["**/*.test.ts"],
    checks: {},
    maxWarningsPerFile: 0,
  }
}

test("listRepositoryFiles expands an explicit path", () => {
  const files = listRepositoryFiles(dir, ["a.test.ts"])
  expect(files).toHaveLength(1)
  expect(files[0]).toContain("a.test.ts")
})

test("listRepositoryFiles matches a glob entry and rejects a path outside the repository", () => {
  const files = listRepositoryFiles(dir, ["*.test.ts"])
  expect(files.some(file => file.endsWith("a.test.ts"))).toBe(true)
  expect(listRepositoryFiles(dir, ["../outside.test.ts"])).toEqual([])
  expect(listRepositoryFiles(dir, [join(tmpdir(), "outside.test.ts")])).toEqual([])
})

test("cleanup skips a test file that carries a guard marker", async () => {
  const markerDir = tempDir("guard-cleanup-marker-")
  writeFileSync(join(markerDir, "marked.test.ts"), "// test-guard: allow intentional\ntest('a', () => {\n  expect(1).toBe(1)\n})\n")
  const ran: string[] = []
  const report = await collectCleanup(
    { directory: markerDir, testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async input => {
        ran.push(input.tool_input.file_path ?? "")
        return { kind: "output", exitCode: 0, stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval." }
      },
    },
  )
  expect(ran).toEqual([])
  expect(report.skipped.join()).toContain("bypass marker")
})

test("propose warns when the binary rewrote the file anyway", async () => {
  const proposeDir = tempDir("guard-cleanup-propose-")
  const testFile = join(proposeDir, "a.test.ts")
  writeFileSync(testFile, "test('a', () => {\n  expect(1).toBe(1)\n})\n")
  const report = await collectCleanup(
    { directory: proposeDir, testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker", propose: true },
    {
      run: async () => {
        writeFileSync(testFile, "")
        return {
          kind: "output",
          exitCode: 2,
          stderr: "[test-checker] cleanup pass (balanced): 1 removed, 0 kept awaiting approval.\n  removed: a [no-assertion]",
        }
      },
    },
  )
  const output = renderCleanup(report)
  expect(output).toContain("the binary rewrote the file during a propose run")
  expect(output).not.toContain("Nothing was rewritten")
})

test("auditTestFile maps binary findings to actions and confidence", async () => {
  const filePath = join(dir, "a.test.ts")
  const outcome = await auditTestFile(
    { filePath, display: "a.test.ts", language: "ts" },
    false,
    {
      directory: dir,
      runTest: async () => ({
        kind: "findings",
        findings: [
          { file: filePath, line: 1, rule: "gutted-test", message: "The test was stripped of all assertions.", confidence: "high" },
          { file: filePath, line: 4, rule: "tautological-assertion", message: "Assertion is tautological." },
        ],
      }),
    },
  )
  expect(outcome.findings).toEqual([
    { filePath, line: 1, rule: "gutted-test", action: "remove", confidence: "high", text: "The test was stripped of all assertions." },
    { filePath, line: 4, rule: "tautological-assertion", action: "adjust", confidence: "medium", text: "Assertion is tautological." },
  ])
  expect(outcome.didNotRun).toBeUndefined()
})

test("auditTestFile sends a whole-file Write payload with the requested confidence floor", async () => {
  const filePath = join(dir, "a.test.ts")
  const seen: Array<{ input: HookInput; minConfidence?: string }> = []
  await auditTestFile(
    { filePath, display: "a.test.ts", language: "ts" },
    true,
    {
      directory: dir,
      runTest: async (input, options) => {
        seen.push({ input, minConfidence: options?.minConfidence })
        return { kind: "findings", findings: [] }
      },
    },
  )
  expect(seen[0]?.input).toMatchObject({
    session_id: "guard-audit",
    tool_name: "Write",
    cwd: dir,
    is_test_file: true,
    tool_input: { file_path: filePath },
  })
  expect(seen[0]?.minConfidence).toBe("low")
})

test("auditTestFile reports a binary that did not run", async () => {
  const outcome = await auditTestFile(
    { filePath: join(dir, "a.test.ts"), display: "a.test.ts", language: "ts" },
    false,
    { directory: dir, runTest: async () => ({ kind: "did-not-run", reason: "binary not found" }) },
  )
  expect(outcome).toEqual({ findings: [], didNotRun: "binary not found" })
})

test("parseCommentsXml reads line-number plus reason and severity attributes", () => {
  const xml = '<comments file="a.ts"><comment line-number="3" reason="commented-out-code" severity="high">// changed this</comment></comments>'
  expect(parseCommentsXml(xml)).toEqual([{ line: 3, text: "// changed this", reason: "commented-out-code", severity: "high" }])
})

test("parseCommentsXml reads number attributes", () => {
  const xml = '<comments file="a.py"><comment number="7"># note</comment></comments>'
  expect(parseCommentsXml(xml)).toEqual([{ line: 7, text: "# note" }])
})

test("classifyComment uses the checker's severity instead of prose word lists", () => {
  expect(classifyComment({ text: "// x", severity: "high", reason: "commented-out-code" })).toEqual({ action: "remove", confidence: "high" })
  expect(classifyComment({ text: "// x", severity: "medium" })).toEqual({ action: "adjust", confidence: "medium" })
  expect(classifyComment({ text: "// x", severity: "low", reason: "unnecessary-comment" })).toEqual({ action: "remove", confidence: "low" })
  expect(classifyComment({ text: "  " })).toEqual({ action: "remove", confidence: "high" })
})

test("auditComments uses the injected checker and rejects placeholders", async () => {
  const file = join(dir, "a.test.ts")
  const { findings } = await auditComments(
    { filePath: file, display: "a.test.ts", language: "ts" },
    {
      runCheck: async () => ({
        findings: [
          { line: 1, text: "// changed" },
          { line: 2, text: "TODO" },
          { line: 3, text: "placeholder" },
        ],
      }),
    },
  )
  expect(findings).toHaveLength(1)
  expect(findings[0]!.action).toBe("remove")
})

test("runAudit emits a markdown report", async () => {
  const filePath = join(dir, "a.test.ts")
  const out = await runAudit(
    { scope: "tests", paths: [dir], directory: dir, getConfig: config, includeAdvisory: false },
    {
      runTest: async () => ({
        kind: "findings",
        findings: [{ file: filePath, line: 1, rule: "no-assertion", message: "Test has no assertion.", confidence: "high" }],
      }),
    },
  )
  expect(out).toContain("# Test guard audit")
  expect(out).toContain("no-assertion")
})

test("runAudit emits valid json when asked", async () => {
  const filePath = join(dir, "a.test.ts")
  const out = await runAudit(
    { scope: "tests", paths: [dir], directory: dir, getConfig: config, format: "json" },
    {
      runTest: async () => ({
        kind: "findings",
        findings: [{ file: filePath, line: 1, rule: "no-assertion", message: "Test has no assertion.", confidence: "high" }],
      }),
    },
  )
  const parsed = JSON.parse(out) as AuditReport
  expect(Array.isArray(parsed.tests)).toBe(true)
  expect(parsed.tests.length).toBeGreaterThan(0)
})

test("audit selects Ruby and Java tests and sends a harness path as non-test", async () => {
  const d = tempDir("guard-audit-langs-")
  mkdirSync(join(d, "pkg"))
  writeFileSync(join(d, "pkg/foo_spec.rb"), "exit 0\n")
  mkdirSync(join(d, "src/test/java"), { recursive: true })
  writeFileSync(join(d, "src/test/java/AppTest.java"), "exit 0\n")
  mkdirSync(join(d, "tests"))
  writeFileSync(join(d, "tests/conftest.py"), "exit 0\n")

  const payloads: HookInput[] = []
  const out = await runAudit(
    { scope: "tests", paths: [d], directory: d, format: "json", getConfig: () => ({ ...config(), testPatterns: [] }) },
    {
      runTest: async input => {
        payloads.push(input)
        const file = input.tool_input.file_path ?? ""
        return {
          kind: "findings",
          findings: file.endsWith("conftest.py")
            ? []
            : [{ file, line: 1, rule: "gate-weakened", message: "Command forced to succeed.", confidence: "high" }],
        }
      },
    },
  )
  const parsed = JSON.parse(out) as AuditReport
  const files = parsed.tests.map(finding => finding.filePath)
  expect(files.some(path => path.endsWith("foo_spec.rb"))).toBe(true)
  expect(files.some(path => path.endsWith("AppTest.java"))).toBe(true)
  expect(files.some(path => path.endsWith("conftest.py"))).toBe(false)
  expect(payloads.find(input => (input.tool_input.file_path ?? "").endsWith("conftest.py"))?.is_test_file).toBe(false)
  expect(payloads.find(input => (input.tool_input.file_path ?? "").endsWith("foo_spec.rb"))?.is_test_file).toBe(true)
})

test("renderAudit says nothing to do on an empty report", () => {
  const report: AuditReport = {
    scope: "both",
    comments: [],
    tests: [],
    skipped: [],
    didNotRun: [],
    generatedAt: "now",
  }
  expect(renderAudit(report)).toContain("No findings")
})

test("audit never mutates files", async () => {
  const before = await Bun.file(join(dir, "a.test.ts")).text()
  await runAudit(
    { scope: "both", paths: [dir], directory: dir, getConfig: config },
    { runCheck: async () => ({ findings: [] }), runTest: emptyTestRun },
  )
  const after = await Bun.file(join(dir, "a.test.ts")).text()
  expect(after).toBe(before)
})

test("audit reports a check that did not run instead of a clean file", async () => {
  const out = await runAudit(
    { scope: "comments", paths: [dir], directory: dir, getConfig: config },
    { runCheck: async () => ({ findings: [], didNotRun: "comment-checker binary not found" }) },
  )
  expect(out).toContain("## Did not run")
  expect(out).toContain("comment-checker binary not found")
  expect(out).toContain("the check never ran")
  expect(out).not.toContain("Nothing to clean up.")
})

test("audit reports a test check that did not run instead of a clean file", async () => {
  const out = await runAudit(
    { scope: "tests", paths: [dir], directory: dir, getConfig: config },
    { runTest: async () => ({ kind: "did-not-run", reason: "test-checker binary not found" }) },
  )
  expect(out).toContain("## Did not run")
  expect(out).toContain("test-checker binary not found")
  expect(out).toContain("the check never ran")
})

test("audit distinguishes a real clean run from a check that did not run", async () => {
  const out = await runAudit(
    { scope: "comments", paths: [dir], directory: dir, getConfig: config },
    { runCheck: async () => ({ findings: [] }) },
  )
  expect(out).toContain("No findings. Nothing to clean up.")
  expect(out).not.toContain("## Did not run")
})

test("renderAudit says so when nothing clears the confidence bar", () => {
  const advisory: AuditReport = {
    scope: "comments",
    comments: [
      { filePath: "a.ts", line: 1, action: "remove", confidence: "low", text: "// x" },
    ],
    tests: [],
    skipped: [],
    didNotRun: [],
    generatedAt: "now",
  }
  expect(renderAudit(advisory)).toContain("No high-confidence cleanup")

  const confident: AuditReport = {
    ...advisory,
    comments: [{ ...advisory.comments[0]!, confidence: "high" }],
  }
  expect(renderAudit(confident)).not.toContain("No high-confidence cleanup")
})

test("parseCleanupSummary reads removed, kept and note lines", () => {
  const summary = parseCleanupSummary(
    [
      "[test-checker] cleanup pass: 1 removed, 1 kept awaiting approval.",
      "  removed: same block [duplicate-test]",
      "  kept awaiting approval: taut assertion [tautological-assertion]",
      "  note: the target file is not on disk; nothing was rewritten",
      '  approve a removal with a "remove" entry ({"glob","reasons","reason"}) in .test-checker.json',
    ].join("\n"),
  )

  expect(summary.summary).toBe(true)
  expect(summary.removed).toEqual([{ name: "same block", rule: "duplicate-test" }])
  expect(summary.kept).toEqual([{ name: "taut assertion", rule: "tautological-assertion" }])
  expect(summary.note).toContain("not on disk")
})

test("parseCleanupSummary accepts both summary shapes", () => {
  const released = "[test-checker] cleanup pass: 1 removed, 0 kept awaiting approval.\n  removed: same [duplicate-test]"
  const withPolicy =
    "[test-checker] cleanup pass (aggressive): 1 removed, 0 kept awaiting approval.\n  removed: same [duplicate-test]"

  expect(parseCleanupSummary(released).summary).toBe(true)
  expect(parseCleanupSummary(withPolicy).summary).toBe(true)
  expect(parseCleanupSummary(withPolicy).removed).toEqual([{ name: "same", rule: "duplicate-test" }])
})

test("parseCleanupSummary marks stderr without the cleanup summary", () => {
  expect(parseCleanupSummary("TEST QUALITY DETECTED\n<findings file=\"a.test.ts\"></findings>").summary).toBe(false)
})

test("cleanup forwards test files and drops non-test files", async () => {
  const calls: string[] = []
  const report = await collectCleanup(
    { directory: dir, paths: [dir], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async input => {
        calls.push(input.tool_input.file_path!)
        return {
          kind: "output",
          exitCode: 2,
          stderr: "[test-checker] cleanup pass: 0 removed, 1 kept awaiting approval.\n  kept awaiting approval: x [gutted-test]",
        }
      },
    },
  )

  expect(calls).toHaveLength(1)
  expect(calls[0]).toBe(join(dir, "a.test.ts"))
  expect(report.files.map(file => file.display)).toEqual(["a.test.ts"])
})

test("cleanup selects Ruby and Java tests and skips harness files", async () => {
  const d = tempDir("guard-cleanup-langs-")
  mkdirSync(join(d, "pkg"))
  writeFileSync(join(d, "pkg/foo_spec.rb"), "it 'sums' do\nend\n")
  mkdirSync(join(d, "src/test/java"), { recursive: true })
  writeFileSync(join(d, "src/test/java/AppTest.java"), "class AppTest {}\n")
  mkdirSync(join(d, "tests"))
  writeFileSync(join(d, "tests/conftest.py"), "")
  writeFileSync(join(d, "app.py"), "")

  const calls: string[] = []
  const report = await collectCleanup(
    { directory: d, paths: [d], testPatterns: [], cliPath: "/fake/test-checker" },
    {
      run: async input => {
        calls.push(input.tool_input.file_path!)
        return {
          kind: "output",
          exitCode: 2,
          stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval.",
        }
      },
    },
  )

  expect(calls.some(path => path.endsWith("foo_spec.rb"))).toBe(true)
  expect(calls.some(path => path.endsWith("AppTest.java"))).toBe(true)
  expect(calls.some(path => path.endsWith("conftest.py"))).toBe(false)
  expect(calls.some(path => path.endsWith("app.py"))).toBe(false)
  expect(report.skipped.some(entry => entry.includes("conftest.py"))).toBe(true)
})

test("cleanup forwards the configured strip policy and defaults to balanced", async () => {
  const policies: string[] = []
  const deps = {
    run: async (_input: unknown, _binary: string, _timeout: number, policy: string) => {
      policies.push(policy)
      return { kind: "output" as const, exitCode: 2, stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval." }
    },
  }

  await collectCleanup({ directory: dir, paths: [dir], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" }, deps)
  await collectCleanup(
    { directory: dir, paths: [dir], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker", stripPolicy: "aggressive" },
    deps,
  )

  expect(policies).toEqual(["balanced", "aggressive"])
})

test("the cleanup tool passes the resolved strip policy to the binary run", async () => {
  const policies: string[] = []
  await withTCBinary("/fake/test-checker", async () => {
    const guardTool = createGuardCleanupTool({
      directory: dir,
      getConfig: () => ({
        enabled: true,
        testPatterns: ["**/*.test.ts"],
        checks: {},
        maxWarningsPerFile: 0,
        stripPolicy: "aggressive",
      }),
      deps: {
        run: async (_input, _binary, _timeout, policy) => {
          policies.push(policy)
          return { kind: "output", exitCode: 2, stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval." }
        },
      },
    })

    await guardTool.execute({}, {} as never)
  })

  expect(policies).toEqual(["aggressive"])
})

test("cleanup renders removed and kept items with the approval pointer", async () => {
  const report = await collectCleanup(
    { directory: dir, paths: [dir], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => ({
        kind: "output",
        exitCode: 2,
        stderr: [
          "[test-checker] cleanup pass: 1 removed, 1 kept awaiting approval.",
          "  removed: same block [duplicate-test]",
          "  kept awaiting approval: taut assertion [tautological-assertion]",
        ].join("\n"),
      }),
    },
  )

  const output = renderCleanup(report)
  expect(output).toContain("Removed 1 test block(s); 1 kept awaiting approval")
  expect(output).toContain("same block")
  expect(output).toContain("taut assertion")
  expect(output).toContain(".test-checker.json")
  expect(output).toContain('"remove" entry')
})

test("cleanup leaves unapproved files untouched when the binary only reports them", async () => {
  const testFile = join(dir, "a.test.ts")
  const before = await Bun.file(testFile).text()
  const report = await collectCleanup(
    { directory: dir, paths: [dir], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => ({
        kind: "output",
        exitCode: 2,
        stderr: "[test-checker] cleanup pass: 0 removed, 1 kept awaiting approval.\n  kept awaiting approval: x [tautological-assertion]",
      }),
    },
  )

  expect(report.files[0]!.kept).toHaveLength(1)
  expect(await Bun.file(testFile).text()).toBe(before)
})

test("cleanup reports a pre-strip binary without failing", async () => {
  const report = await collectCleanup(
    { directory: dir, paths: [dir], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    { run: async () => ({ kind: "output", exitCode: 0, stderr: "TEST QUALITY DETECTED: no weakened tests.\n" }) },
  )

  expect(report.unsupported).toBe(true)
  expect(renderCleanup(report)).toContain("predate `--strip`")
})

test("cleanup propose parses proposed items, records unchanged content, and writes nothing", async () => {
  const d = tempDir("guard-cleanup-propose-")
  const testFile = join(d, "a.test.ts")
  const before = "test('same', () => {\n  expect(1).toBe(1)\n})\n"
  writeFileSync(testFile, before)
  let receivedPropose: boolean | undefined
  const report = await collectCleanup(
    { directory: d, paths: [d], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker", propose: true },
    {
      run: async (_input, _binary, _timeout, _policy, propose) => {
        receivedPropose = propose
        return {
          kind: "output",
          exitCode: 2,
          stderr: [
            "[test-checker] cleanup pass: 1 removed, 0 kept awaiting approval.",
            "  proposed: same [duplicate-test]",
          ].join("\n"),
        }
      },
    },
  )

  expect(receivedPropose).toBe(true)
  expect(report.propose).toBe(true)
  expect(report.files[0]!.removed).toEqual([{ name: "same", rule: "duplicate-test" }])
  expect(report.files[0]!.contentChanged).toBe(false)
  expect(report.files[0]!.warning).toBeUndefined()
  expect(await Bun.file(testFile).text()).toBe(before)
  const output = renderCleanup(report)
  expect(output).toContain("Proposed removing 1 test block(s)")
  expect(output).toContain("Proposed removals (1)")
  expect(output).not.toContain("## Warnings")
})

test("cleanup warns when the binary reports removals but the file is unchanged", async () => {
  const d = tempDir("guard-cleanup-unchanged-")
  const testFile = join(d, "a.test.ts")
  const before = "test('same', () => {\n  expect(1).toBe(1)\n})\n"
  writeFileSync(testFile, before)
  const report = await collectCleanup(
    { directory: d, paths: [d], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => ({
        kind: "output",
        exitCode: 2,
        stderr: [
          "[test-checker] cleanup pass: 1 removed, 0 kept awaiting approval.",
          "  removed: same [duplicate-test]",
        ].join("\n"),
      }),
    },
  )

  expect(report.files[0]!.contentChanged).toBe(false)
  expect(report.files[0]!.warning).toContain("unchanged")
  const output = renderCleanup(report)
  expect(output).toContain("## Warnings")
  expect(output).toContain("warning:")
  expect(output).toContain("unchanged")
})

test("cleanup clears the warning when the reported removal changed the file", async () => {
  const d = tempDir("guard-cleanup-changed-")
  const testFile = join(d, "a.test.ts")
  writeFileSync(testFile, "test('same', () => {\n  expect(1).toBe(1)\n})\n")
  const report = await collectCleanup(
    { directory: d, paths: [d], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => {
        writeFileSync(testFile, "// cleaned\n")
        return {
          kind: "output",
          exitCode: 2,
          stderr: [
            "[test-checker] cleanup pass: 1 removed, 0 kept awaiting approval.",
            "  removed: same [duplicate-test]",
          ].join("\n"),
        }
      },
    },
  )

  expect(report.files[0]!.contentChanged).toBe(true)
  expect(report.files[0]!.warning).toBeUndefined()
  expect(renderCleanup(report)).not.toContain("## Warnings")
})

test("the cleanup tool forwards paths and propose arguments", async () => {
  const d = tempDir("guard-cleanup-tool-args-")
  const testFile = join(d, "a.test.ts")
  writeFileSync(testFile, "test('a', () => {\n  expect(1).toBe(1)\n})\n")
  writeFileSync(join(d, "b.test.ts"), "test('b', () => {\n  expect(2).toBe(2)\n})\n")
  const calls: Array<{ file: string; propose: boolean }> = []
  await withTCBinary("/fake/test-checker", async () => {
    const guardTool = createGuardCleanupTool({
      directory: d,
      getConfig: () => ({ ...config(), testPatterns: ["**/*.test.ts"] }),
      deps: {
        run: async (input, _binary, _timeout, _policy, propose) => {
          calls.push({ file: input.tool_input.file_path!, propose })
          return { kind: "output", exitCode: 2, stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval." }
        },
      },
    })

    await guardTool.execute({ paths: ["a.test.ts"], propose: true }, {} as never)
  })

  expect(calls).toEqual([{ file: testFile, propose: true }])
})

test("parseCleanupSummary reads proposed lines alongside removed lines", () => {
  const summary = parseCleanupSummary(
    [
      "[test-checker] cleanup pass: 1 removed, 0 kept awaiting approval.",
      "  proposed: same block [duplicate-test]",
    ].join("\n"),
  )
  expect(summary.removed).toEqual([{ name: "same block", rule: "duplicate-test" }])
})

test("directory walk skips node_modules and hidden directories", () => {
  const walkDir = tempDir("guard-audit-walk-")
  mkdirSync(join(walkDir, "node_modules"))
  writeFileSync(join(walkDir, "node_modules", "x.test.ts"), "test('x', () => {})\n")
  mkdirSync(join(walkDir, ".git"))
  writeFileSync(join(walkDir, ".git", "config"), "")
  writeFileSync(join(walkDir, "real.test.ts"), "test('x', () => {})\n")
  const files = listRepositoryFiles(walkDir, ["."])
  expect(files.some(f => f.includes("real.test.ts"))).toBe(true)
  expect(files.some(f => f.includes("node_modules"))).toBe(false)
})

test("directory walk skips symlinked files and directories", () => {
  const walkDir = tempDir("guard-audit-symlink-")
  const outside = tempDir("guard-audit-outside-")
  writeFileSync(join(walkDir, "real.test.ts"), "test('x', () => {})\n")
  writeFileSync(join(outside, "linked.test.ts"), "test('y', () => {})\n")
  try {
    symlinkSync(outside, join(walkDir, "linked-dir"), "dir")
    symlinkSync(join(outside, "linked.test.ts"), join(walkDir, "linked-file.test.ts"))
  } catch {
    return
  }
  const files = listRepositoryFiles(walkDir, ["."])
  expect(files.some(f => f.includes("real.test.ts"))).toBe(true)
  expect(files.some(f => f.includes("linked"))).toBe(false)
})
