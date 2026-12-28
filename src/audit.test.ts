import { test, expect, afterEach, afterAll, spyOn } from "bun:test"
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import {
  auditComments,
  auditTestFile,
  classifyComment,
  createGuardAuditTool,
  enumerateRepositoryFiles,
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

function git(cwd: string, args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "ignore", stderr: "ignore" })
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`)
}

function initRepo(directory: string): void {
  git(directory, ["init"])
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

test("listRepositoryFiles expands explicit and glob paths and rejects outside ones", () => {
  expect(listRepositoryFiles(dir, ["a.test.ts"])).toEqual([join(dir, "a.test.ts")])
  expect(listRepositoryFiles(dir, ["*.test.ts"]).some(file => file.endsWith("a.test.ts"))).toBe(true)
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
        return { kind: "output", stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval." }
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
          stderr: "[test-checker] cleanup pass (balanced): 1 removed, 0 kept awaiting approval.\n  removed: a [no-assertion]",
        }
      },
    },
  )
  const output = renderCleanup(report)
  expect(output).toContain("the binary rewrote the file during a propose run")
  expect(output).not.toContain("Nothing was rewritten")
})

test("auditTestFile maps findings and sends a whole-file Write payload", async () => {
  const filePath = join(dir, "a.test.ts")
  const seen: Array<{ input: HookInput; minConfidence?: string }> = []
  const outcome = await auditTestFile(
    { filePath, display: "a.test.ts", language: "ts" },
    true,
    {
      directory: dir,
      runTest: async (input, options) => {
        seen.push({ input, minConfidence: options?.minConfidence })
        return {
          kind: "findings",
          findings: [
            { file: filePath, line: 1, rule: "gutted-test", message: "The test was stripped of all assertions.", confidence: "high" },
            { file: filePath, line: 4, rule: "tautological-assertion", message: "Assertion is tautological." },
          ],
        }
      },
    },
  )
  expect(outcome.findings).toEqual([
    { filePath, line: 1, rule: "gutted-test", action: "remove", confidence: "high", text: "The test was stripped of all assertions." },
    { filePath, line: 4, rule: "tautological-assertion", action: "adjust", confidence: "medium", text: "Assertion is tautological." },
  ])
  expect(outcome.didNotRun).toBeUndefined()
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

test("parseCommentsXml reads line-number and number attributes", () => {
  expect(
    parseCommentsXml(
      '<comments file="a.ts"><comment line-number="3" reason="commented-out-code" severity="high">// changed this</comment></comments>',
    ),
  ).toEqual([{ line: 3, text: "// changed this", reason: "commented-out-code", severity: "high" }])
  expect(parseCommentsXml('<comments file="a.py"><comment number="7"># note</comment></comments>')).toEqual([
    { line: 7, text: "# note" },
  ])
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

test("runAudit emits markdown and json reports", async () => {
  const filePath = join(dir, "a.test.ts")
  const deps = {
    runTest: async () => ({
      kind: "findings" as const,
      findings: [{ file: filePath, line: 1, rule: "no-assertion", message: "Test has no assertion.", confidence: "high" }],
    }),
  }
  const markdown = await runAudit(
    { scope: "tests", paths: [dir], directory: dir, getConfig: config, includeAdvisory: false },
    deps,
  )
  expect(markdown).toContain("# Test guard audit")
  expect(markdown).toContain("no-assertion")
  const parsed = JSON.parse(
    await runAudit({ scope: "tests", paths: [dir], directory: dir, getConfig: config, format: "json" }, deps),
  ) as AuditReport
  expect(Array.isArray(parsed.tests)).toBe(true)
  expect(parsed.tests.length).toBeGreaterThan(0)
})

test("runAudit markdown paths are relative to the project directory, not cwd", async () => {
  const repo = tempDir("guard-audit-relative-display-")
  mkdirSync(join(repo, "src"))
  const filePath = join(repo, "src", "a.test.ts")
  writeFileSync(filePath, "test('x', () => { expect(1).toBe(2) })\n")
  const out = await runAudit(
    { scope: "comments", paths: [repo], directory: repo, getConfig: config },
    { runCheck: async () => ({ findings: [{ line: 1, text: "// x" }] }) },
  )
  expect(out).toContain("| src/a.test.ts:1 |")
  expect(out).not.toContain("guard-audit-relative-display-")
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

test("renderAudit covers empty, truncated, and advisory-only reports", () => {
  const empty: AuditReport = {
    scope: "both",
    comments: [],
    tests: [],
    skipped: [],
    didNotRun: [],
    generatedAt: "now",
  }
  expect(renderAudit(empty)).toContain("No findings")

  const truncated = renderAudit({
    ...empty,
    comments: [{ filePath: "a.ts", line: 1, action: "remove", confidence: "high", text: "// x" }],
    truncated: true,
  })
  expect(truncated).toContain("// x")
  expect(truncated).toContain("truncated")
  expect(truncated).toContain("incomplete")

  const advisory: AuditReport = {
    ...empty,
    scope: "comments",
    comments: [{ filePath: "a.ts", line: 1, action: "remove", confidence: "low", text: "// x" }],
  }
  expect(renderAudit(advisory)).toContain("No high-confidence cleanup")
  const confident: AuditReport = {
    ...advisory,
    comments: [{ ...advisory.comments[0]!, confidence: "high" }],
  }
  expect(renderAudit(confident)).not.toContain("No high-confidence cleanup")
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

test("audit reports did-not-run instead of a clean file", async () => {
  const commentOut = await runAudit(
    { scope: "comments", paths: [dir], directory: dir, getConfig: config },
    { runCheck: async () => ({ findings: [], didNotRun: "comment-checker binary not found" }) },
  )
  const testOut = await runAudit(
    { scope: "tests", paths: [dir], directory: dir, getConfig: config },
    { runTest: async () => ({ kind: "did-not-run", reason: "test-checker binary not found" }) },
  )
  for (const [out, reason] of [
    [commentOut, "comment-checker binary not found"],
    [testOut, "test-checker binary not found"],
  ] as const) {
    expect(out).toContain("## Did not run")
    expect(out).toContain(reason)
    expect(out).toContain("the check never ran")
    expect(out).not.toContain("Nothing to clean up.")
  }
  const cleanOut = await runAudit(
    { scope: "comments", paths: [dir], directory: dir, getConfig: config },
    { runCheck: async () => ({ findings: [] }) },
  )
  expect(cleanOut).toContain("No findings. Nothing to clean up.")
  expect(cleanOut).not.toContain("## Did not run")
})

test("parseCleanupSummary reads removed, kept, proposed, note lines and summary shapes", () => {
  const summary = parseCleanupSummary(
    [
      "[test-checker] cleanup pass: 1 removed, 1 kept awaiting approval.",
      "  removed: same block [duplicate-test]",
      "  kept awaiting approval: taut assertion [tautological-assertion]",
      "  note: the target file is not on disk; nothing was rewritten",
      '  approve a removal with a "remove" entry ({"glob","reasons","reason"}) in .test-checker.json',
    ].join("\n"),
  )
  expect(summary).toMatchObject({
    summary: true,
    removed: [{ name: "same block", rule: "duplicate-test" }],
    kept: [{ name: "taut assertion", rule: "tautological-assertion" }],
  })
  expect(summary.note).toContain("not on disk")

  const withPolicy = parseCleanupSummary(
    "[test-checker] cleanup pass (aggressive): 1 removed, 0 kept awaiting approval.\n  removed: same [duplicate-test]",
  )
  expect(withPolicy.summary).toBe(true)
  expect(withPolicy.policy).toBe("aggressive")
  expect(withPolicy.removed).toEqual([{ name: "same", rule: "duplicate-test" }])

  const proposed = parseCleanupSummary(
    "[test-checker] cleanup pass: 1 removed, 0 kept awaiting approval.\n  proposed: same block [duplicate-test]",
  )
  expect(proposed.removed).toEqual([{ name: "same block", rule: "duplicate-test" }])
  expect(parseCleanupSummary('TEST QUALITY DETECTED\n<findings file="a.test.ts"></findings>').summary).toBe(false)
})

test("cleanup forwards selected test files and skips non-tests and harness files", async () => {
  const d = tempDir("guard-cleanup-select-")
  writeFileSync(join(d, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
  writeFileSync(join(d, "b.ts"), "export const b = 1\n")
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
          stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval.",
        }
      },
    },
  )
  const selected = ["a.test.ts", "pkg/foo_spec.rb", "src/test/java/AppTest.java"]
  expect(calls.map(path => path.slice(d.length + 1)).sort()).toEqual(selected)
  expect(report.files.map(file => file.display).sort()).toEqual(selected)
  expect(report.skipped.some(entry => entry.includes("conftest.py"))).toBe(true)
})

test("cleanup defaults to balanced and forwards the resolved strip policy", async () => {
  const policies: string[] = []
  const deps = {
    run: async (_input: unknown, _binary: string, _timeout: number, policy: string) => {
      policies.push(policy)
      return { kind: "output" as const, stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval." }
    },
  }
  await collectCleanup(
    { directory: dir, paths: [dir], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    deps,
  )
  await withTCBinary("/fake/test-checker", async () => {
    const guardTool = createGuardCleanupTool({
      directory: dir,
      getConfig: () => ({ ...config(), stripPolicy: "aggressive" }),
      deps,
    })
    await guardTool.execute({}, {} as never)
  })
  expect(policies).toEqual(["balanced", "aggressive"])
})

test("cleanup renders removed and kept items and never rewrites unapproved files", async () => {
  const testFile = join(dir, "a.test.ts")
  const before = await Bun.file(testFile).text()
  const report = await collectCleanup(
    { directory: dir, paths: [dir], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => ({
        kind: "output",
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
  expect(report.files[0]!.kept).toHaveLength(1)
  expect(await Bun.file(testFile).text()).toBe(before)
})

test("cleanup reports a pre-strip binary without failing", async () => {
  const report = await collectCleanup(
    { directory: dir, paths: [dir], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    { run: async () => ({ kind: "output", stderr: "TEST QUALITY DETECTED: no weakened tests.\n" }) },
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

test("cleanup warns on unchanged reported removals and clears the warning when content changes", async () => {
  const unchanged = tempDir("guard-cleanup-unchanged-")
  const unchangedFile = join(unchanged, "a.test.ts")
  writeFileSync(unchangedFile, "test('same', () => {\n  expect(1).toBe(1)\n})\n")
  const unchangedReport = await collectCleanup(
    { directory: unchanged, paths: [unchanged], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => ({
        kind: "output",
        stderr: [
          "[test-checker] cleanup pass: 1 removed, 0 kept awaiting approval.",
          "  removed: same [duplicate-test]",
        ].join("\n"),
      }),
    },
  )
  expect(unchangedReport.files[0]!.contentChanged).toBe(false)
  expect(unchangedReport.files[0]!.warning).toContain("unchanged")
  const unchangedOut = renderCleanup(unchangedReport)
  expect(unchangedOut).toContain("## Warnings")
  expect(unchangedOut).toContain("warning:")
  expect(unchangedOut).toContain("unchanged")

  const changed = tempDir("guard-cleanup-changed-")
  const changedFile = join(changed, "a.test.ts")
  writeFileSync(changedFile, "test('same', () => {\n  expect(1).toBe(1)\n})\n")
  const changedReport = await collectCleanup(
    { directory: changed, paths: [changed], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => {
        writeFileSync(changedFile, "// cleaned\n")
        return {
          kind: "output",
          stderr: [
            "[test-checker] cleanup pass: 1 removed, 0 kept awaiting approval.",
            "  removed: same [duplicate-test]",
          ].join("\n"),
        }
      },
    },
  )
  expect(changedReport.files[0]!.contentChanged).toBe(true)
  expect(changedReport.files[0]!.warning).toBeUndefined()
  expect(renderCleanup(changedReport)).not.toContain("## Warnings")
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
          return { kind: "output", stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval." }
        },
      },
    })
    await guardTool.execute({ paths: ["a.test.ts"], propose: true }, {} as never)
  })
  expect(calls).toEqual([{ file: testFile, propose: true }])
})

test("audit and cleanup reject empty paths before scanning", async () => {
  const d = tempDir("guard-empty-paths-")
  writeFileSync(join(d, "a.test.ts"), "test('a', () => {\n  expect(1).toBe(1)\n})\n")
  let ran = false
  const deps = {
    runCheck: async () => {
      ran = true
      return { findings: [] }
    },
    runTest: async () => {
      ran = true
      return { kind: "findings" as const, findings: [] }
    },
    run: async () => {
      ran = true
      return { kind: "output" as const, stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval." }
    },
  }
  const auditTool = createGuardAuditTool({ directory: d, getConfig: config, deps })
  const cleanupTool = createGuardCleanupTool({ directory: d, getConfig: config, deps })
  for (const paths of [[], [""], ["  "]]) {
    await expect(auditTool.execute({ scope: "both", paths }, {} as never)).rejects.toThrow(
      "--paths requires at least one non-empty path",
    )
    await expect(cleanupTool.execute({ paths }, {} as never)).rejects.toThrow(
      "--paths requires at least one non-empty path",
    )
    expect(() => enumerateRepositoryFiles(d, paths)).toThrow("--paths requires at least one non-empty path")
    await expect(runAudit({ scope: "both", paths, directory: d, getConfig: config }, deps)).rejects.toThrow(
      "--paths requires at least one non-empty path",
    )
    await expect(collectCleanup({ directory: d, paths, testPatterns: ["**/*.test.ts"] }, deps)).rejects.toThrow(
      "--paths requires at least one non-empty path",
    )
  }
  expect(ran).toBe(false)
})

test("directory walk skips excluded, hidden, and symlinked paths", () => {
  const walkDir = tempDir("guard-audit-walk-")
  const outside = tempDir("guard-audit-walk-outside-")
  mkdirSync(join(walkDir, "node_modules"))
  writeFileSync(join(walkDir, "node_modules", "x.test.ts"), "test('x', () => {})\n")
  mkdirSync(join(walkDir, ".git"))
  writeFileSync(join(walkDir, ".git", "config"), "")
  writeFileSync(join(walkDir, "real.test.ts"), "test('x', () => {})\n")
  writeFileSync(join(outside, "linked.test.ts"), "test('y', () => {})\n")
  symlinkSync(outside, join(walkDir, "linked-dir"), "dir")
  symlinkSync(join(outside, "linked.test.ts"), join(walkDir, "linked-file.test.ts"))
  expect(listRepositoryFiles(walkDir, ["."])).toEqual([join(walkDir, "real.test.ts")])
})

test("git enumeration is tracked-only and rejects symlink paths", () => {
  const repo = tempDir("guard-audit-symlink-repo-")
  const outside = tempDir("guard-audit-symlink-outside-")
  writeFileSync(join(outside, "linked.test.ts"), "test('y', () => {})\n")
  writeFileSync(join(repo, "real.test.ts"), "test('x', () => {})\n")
  writeFileSync(join(repo, "untracked.test.ts"), "test('z', () => {})\n")
  symlinkSync(join(outside, "linked.test.ts"), join(repo, "tracked-link.test.ts"))
  symlinkSync(outside, join(repo, "linked-dir"), "dir")
  initRepo(repo)
  git(repo, ["add", "real.test.ts", "tracked-link.test.ts", "linked-dir"])

  const files = listRepositoryFiles(repo, undefined)
  expect(files).toEqual([join(repo, "real.test.ts")])
  expect(listRepositoryFiles(repo, ["tracked-link.test.ts"])).toEqual([])
  expect(listRepositoryFiles(repo, ["linked-dir/linked.test.ts"])).toEqual([])
})

test("explicit symlink plus parent traversal cannot escape the repository", async () => {
  const repo = tempDir("guard-audit-traversal-repo-")
  const outside = tempDir("guard-audit-traversal-outside-")
  mkdirSync(join(outside, "dir"))
  writeFileSync(join(outside, "victim.test.ts"), "OUTSIDE\n")
  writeFileSync(join(repo, "victim.test.ts"), "test('inside', () => {})\n")
  symlinkSync(join(outside, "dir"), join(repo, "link"), "dir")
  const exploit = `${join(repo, "link")}/../victim.test.ts`
  const expected = join(repo, "victim.test.ts")

  expect(listRepositoryFiles(repo, [exploit])).toEqual([expected])
  const contents: string[] = []
  await runAudit(
    { scope: "tests", paths: [exploit], directory: repo, format: "json", getConfig: config },
    {
      runTest: async input => {
        contents.push(input.tool_input.content ?? "")
        return { kind: "findings", findings: [] }
      },
    },
  )
  expect(contents).toEqual(["test('inside', () => {})\n"])
  expect(contents.join()).not.toContain("OUTSIDE")
})

test("audit and cleanup report an incomplete scope when the file cap truncates the run", async () => {
  const repo = tempDir("guard-audit-truncated-")
  for (let index = 0; index <= 500; index++) {
    writeFileSync(join(repo, `f${index}.test.ts`), "test('x', () => {})\n")
  }

  const out = await runAudit(
    { scope: "tests", paths: [repo], directory: repo, format: "json", getConfig: config },
    { runTest: emptyTestRun },
  )
  const report = JSON.parse(out) as AuditReport
  expect(report.truncated).toBe(true)
  const markdown = renderAudit(report)
  expect(markdown).toContain("truncated")
  expect(markdown).toContain("incomplete")
  expect(markdown).not.toContain("No findings. Nothing to clean up.")

  const cleanupReport = await collectCleanup(
    { directory: repo, paths: [repo], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => ({
        kind: "output",
        stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval.",
      }),
    },
  )
  expect(cleanupReport.truncated).toBe(true)
  const output = renderCleanup(cleanupReport)
  expect(output).toContain("truncated")
  expect(output).toContain("incomplete")
  expect(output).not.toContain("No cleanup candidates. Nothing to clean up.")
})

test("non-git glob fallback keeps truncation when matches occur beyond the raw cap", async () => {
  const repo = tempDir("guard-audit-glob-cap-")
  writeFileSync(join(repo, "a-match.test.ts"), "test('x', () => {})\n")
  for (let index = 0; index < 500; index++) {
    writeFileSync(join(repo, `b${String(index).padStart(4, "0")}.txt`), "x\n")
  }
  writeFileSync(join(repo, "z-late.test.ts"), "test('z', () => {})\n")

  const result = enumerateRepositoryFiles(repo, ["*.test.ts"])
  expect(result.truncated).toBe(true)
  expect(result.files.some(file => file.endsWith("a-match.test.ts"))).toBe(true)
  expect(result.files.some(file => file.endsWith("z-late.test.ts"))).toBe(false)

  const out = await runAudit(
    { scope: "tests", paths: ["*.test.ts"], directory: repo, format: "json", getConfig: config },
    { runTest: emptyTestRun },
  )
  const report = JSON.parse(out) as AuditReport
  expect(report.truncated).toBe(true)
  expect(renderAudit(report)).toContain("incomplete")
})

test("audit and cleanup report rejected explicit paths as skipped instead of clean", async () => {
  const repo = tempDir("guard-audit-skipped-repo-")
  const outside = tempDir("guard-audit-skipped-outside-")
  writeFileSync(join(outside, "linked.test.ts"), "test('y', () => {})\n")
  writeFileSync(join(repo, "plain.txt"), "x\n")
  symlinkSync(join(outside, "linked.test.ts"), join(repo, "linked.test.ts"))

  const auditOut = await runAudit(
    { scope: "tests", paths: ["linked.test.ts"], directory: repo, getConfig: config },
    { runTest: emptyTestRun },
  )
  expect(auditOut).toContain("linked.test.ts (symlink; skipped)")
  expect(auditOut).not.toContain("No findings. Nothing to clean up.")

  const failedOut = await runAudit(
    { scope: "tests", paths: ["plain.txt/child.test.ts"], directory: repo, getConfig: config },
    { runTest: emptyTestRun },
  )
  expect(failedOut).toContain("plain.txt/child.test.ts (path ancestor is not a directory; skipped)")
  expect(failedOut).not.toContain("No findings. Nothing to clean up.")

  const cleanupReport = await collectCleanup(
    { directory: repo, paths: ["linked.test.ts"], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => {
        throw new Error("cleanup should not run for a rejected symlink")
      },
    },
  )
  expect(cleanupReport.skipped.join()).toContain("linked.test.ts (symlink; skipped)")
  const cleanupOut = renderCleanup(cleanupReport)
  expect(cleanupOut).toContain("## Skipped")
  expect(cleanupOut).toContain("see Skipped above")
  expect(cleanupOut).not.toContain("Nothing to clean up.")
})

test("glob-scoped skipped notes include in-scope symlinks and exclude unrelated ones", async () => {
  const repo = tempDir("guard-audit-glob-skip-")
  const outside = tempDir("guard-audit-glob-skip-outside-")
  mkdirSync(join(repo, "src"))
  mkdirSync(join(repo, "src", "other"))
  mkdirSync(join(repo, "src-main"))
  mkdirSync(join(repo, "docs"))
  writeFileSync(join(outside, "target.txt"), "x\n")
  writeFileSync(join(repo, "src", "a.test.ts"), "test('a', () => {})\n")
  symlinkSync(outside, join(repo, "docs", "link"), "dir")
  symlinkSync(outside, join(repo, "src", "scoped-link"), "dir")
  symlinkSync(outside, join(repo, "src", "foo"), "dir")
  symlinkSync(outside, join(repo, "src-main", "link"), "dir")
  symlinkSync(join(outside, "target.txt"), join(repo, "src", "other", "notes.txt"))
  symlinkSync(join(outside, "target.txt"), join(repo, "root-link.test.ts"))

  const skippedFor = (pattern: string): string => enumerateRepositoryFiles(repo, [pattern]).skipped.join()
  expect(skippedFor("src/**/*.ts")).toContain("src/scoped-link (symlink; skipped)")
  expect(skippedFor("src/**/*.ts")).not.toContain("docs/link")
  const root = skippedFor("*.test.ts")
  expect(root).toContain("root-link.test.ts (symlink; skipped)")
  expect(root).not.toContain("docs/link")
  expect(root).not.toContain("src/scoped-link")
  expect(skippedFor("src*/**/*.ts")).toContain("src-main/link (symlink; skipped)")
  expect(skippedFor("src*/**/*.ts")).not.toContain("docs/link")
  expect(skippedFor("src/**/fixtures/*.ts")).toContain("src/scoped-link (symlink; skipped)")
  expect(skippedFor("src/**/fixtures/*.ts")).not.toContain("src/other/notes.txt")
  expect(skippedFor("src/**.ts")).toContain("src/foo (symlink; skipped)")
  expect(skippedFor("src/**.ts")).not.toContain("docs/link")

  const auditReport = JSON.parse(
    await runAudit(
      { scope: "tests", paths: ["src/**.ts"], directory: repo, format: "json", getConfig: config },
      { runTest: emptyTestRun },
    ),
  ) as AuditReport
  expect(auditReport.skipped.join()).toContain("src/foo (symlink; skipped)")
  expect(renderAudit(auditReport)).not.toContain("No findings. Nothing to clean up.")

  const cleanupReport = await collectCleanup(
    { directory: repo, paths: ["src/**/*.ts"], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => ({
        kind: "output",
        stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval.",
      }),
    },
  )
  expect(cleanupReport.skipped.join()).toContain("src/scoped-link (symlink; skipped)")
  expect(cleanupReport.skipped.join()).not.toContain("docs/link")
})

test("missing glob roots and literal prefixes are reported as skipped", async () => {
  const parent = tempDir("guard-audit-missing-root-")
  const missingRoot = join(parent, "missing")
  const missingResult = enumerateRepositoryFiles(missingRoot, ["*.ts"])
  expect(missingResult.files).toEqual([])
  expect(missingResult.truncated).toBe(false)
  expect(missingResult.skipped.join()).toContain("unreadable directory")

  const auditOut = await runAudit(
    { scope: "both", paths: ["*.ts"], directory: missingRoot, getConfig: config },
    { runCheck: async () => ({ findings: [] }), runTest: emptyTestRun },
  )
  expect(auditOut).toContain("## Skipped")
  expect(auditOut).not.toContain("No findings. Nothing to clean up.")

  const cleanupReport = await collectCleanup(
    { directory: missingRoot, paths: ["*.ts"], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => {
        throw new Error("cleanup should not run for a missing root")
      },
    },
  )
  expect(cleanupReport.skipped.join()).toContain("unreadable directory")
  const cleanupOut = renderCleanup(cleanupReport)
  expect(cleanupOut).toContain("## Skipped")
  expect(cleanupOut).not.toContain("Nothing to clean up.")

  const trackedRepo = tempDir("guard-audit-missing-prefix-")
  initRepo(trackedRepo)
  writeFileSync(join(trackedRepo, "keep.test.ts"), "test('keep', () => {})\n")
  git(trackedRepo, ["add", "keep.test.ts"])
  const tracked = enumerateRepositoryFiles(trackedRepo, ["missing/**/*.ts"])
  expect(tracked.files).toEqual([])
  expect(tracked.skipped.join()).toContain("missing (missing; skipped)")
  const out = await runAudit(
    { scope: "tests", paths: ["missing/**/*.ts"], directory: trackedRepo, format: "json", getConfig: config },
    { runTest: emptyTestRun },
  )
  const report = JSON.parse(out) as AuditReport
  expect(report.skipped.join()).toContain("missing (missing; skipped)")
  expect(renderAudit(report)).not.toContain("No findings. Nothing to clean up.")

  const walkRepo = tempDir("guard-audit-missing-prefix-walk-")
  writeFileSync(join(walkRepo, "keep.test.ts"), "test('keep', () => {})\n")
  const walked = enumerateRepositoryFiles(walkRepo, ["missing/*.ts"])
  expect(walked.files).toEqual([])
  expect(walked.skipped.join()).toContain("missing (missing; skipped)")
})

test("tracked enumeration keeps 500/501 eligibility and truncation", () => {
  const repo = tempDir("guard-audit-tracked-cap-")
  initRepo(repo)
  mkdirSync(join(repo, "dist"))
  for (let index = 0; index < 500; index++) {
    writeFileSync(join(repo, `f${String(index).padStart(3, "0")}.test.ts`), "test('x', () => {})\n")
  }
  for (let index = 0; index < 50; index++) {
    writeFileSync(join(repo, "dist", `ignored${index}.test.ts`), "test('x', () => {})\n")
  }
  git(repo, ["add", "-A"])
  const atCap = enumerateRepositoryFiles(repo, ["*.test.ts"])
  expect(atCap.files).toHaveLength(500)
  expect(atCap.truncated).toBe(false)
  const repeated = enumerateRepositoryFiles(repo, ["f*.test.ts", "f*.test.ts"])
  expect(repeated.files).toHaveLength(500)
  expect(repeated.truncated).toBe(false)
  writeFileSync(join(repo, "z-last.test.ts"), "test('z', () => {})\n")
  git(repo, ["add", "z-last.test.ts"])
  const overCap = enumerateRepositoryFiles(repo, ["*.test.ts"])
  expect(overCap.files).toHaveLength(500)
  expect(overCap.truncated).toBe(true)
  const single = enumerateRepositoryFiles(repo, ["z-*.test.ts"])
  expect(single.files).toHaveLength(1)
  expect(single.truncated).toBe(false)
  const defaultScan = enumerateRepositoryFiles(repo, undefined)
  expect(defaultScan.files).toHaveLength(500)
  expect(defaultScan.truncated).toBe(true)
})

test("explicit, directory, glob, and relative paths deduplicate at the 500-file cap", () => {
  for (const tracked of [false, true]) {
    const repo = tempDir(tracked ? "guard-audit-dedupe-tracked-" : "guard-audit-dedupe-walk-")
    if (tracked) initRepo(repo)
    mkdirSync(join(repo, "src"))
    for (let index = 0; index < 500; index++) {
      writeFileSync(join(repo, "src", `f${String(index).padStart(3, "0")}.test.ts`), "test('x', () => {})\n")
    }
    if (tracked) git(repo, ["add", "-A"])
    const relativeRepo = relative(process.cwd(), repo)

    const result = enumerateRepositoryFiles(relativeRepo, ["src", "src/*.test.ts", "src/f000.test.ts"])
    expect(result.files).toHaveLength(500)
    expect(new Set(result.files).size).toBe(500)
    expect(result.truncated).toBe(false)

    const reversed = enumerateRepositoryFiles(relativeRepo, ["src/f000.test.ts", "src"])
    expect(reversed.files).toHaveLength(500)
    expect(new Set(reversed.files).size).toBe(500)
    expect(reversed.truncated).toBe(false)
  }
})

test("mixed explicit files and globs stop once collected files reach the 501-file cap", () => {
  const repo = tempDir("guard-audit-mixed-cap-")
  mkdirSync(join(repo, "src"))
  const explicit: string[] = []
  for (let index = 0; index < 501; index++) {
    const name = `src/f${String(index).padStart(3, "0")}.test.ts`
    writeFileSync(join(repo, name), "test('x', () => {})\n")
    explicit.push(name)
  }
  writeFileSync(join(repo, "src", "z.test.ts"), "test('z', () => {})\n")
  explicit.push("src/z.test.ts")

  const result = enumerateRepositoryFiles(repo, [
    ...explicit,
    "missing/*.ts",
    "missing.test.ts",
    "src/z*.test.ts",
  ])
  expect(result.files).toHaveLength(500)
  expect(new Set(result.files).size).toBe(500)
  expect(result.truncated).toBe(true)
  expect(result.skipped).toEqual([])
})

test("tracked enumeration excludes hidden and excluded paths by default and reports in-scope globs", () => {
  const repo = tempDir("guard-audit-tracked-hidden-")
  const outside = tempDir("guard-audit-tracked-hidden-outside-")
  initRepo(repo)
  writeFileSync(join(outside, "target.test.ts"), "test('outside', () => {})\n")
  mkdirSync(join(repo, "node_modules"))
  mkdirSync(join(repo, ".hidden"))
  mkdirSync(join(repo, "dist"))
  mkdirSync(join(repo, "src"))
  writeFileSync(join(repo, "node_modules", "x.ts"), "export const x = 1\n")
  writeFileSync(join(repo, "dist", "a.test.ts"), "test('a', () => {})\n")
  symlinkSync(join(outside, "target.test.ts"), join(repo, "dist", "link.test.ts"))
  symlinkSync(join(outside, "target.test.ts"), join(repo, ".hidden", "link.test.ts"))
  writeFileSync(join(repo, ".hidden.ts"), "export const h = 1\n")
  writeFileSync(join(repo, "src", ".nested.ts"), "export const n = 1\n")
  writeFileSync(join(repo, ".env.example"), "KEY=value\n")
  writeFileSync(join(repo, "src", "keep.ts"), "export const k = 1\n")
  git(repo, ["add", "-f", "."])

  const defaultScan = enumerateRepositoryFiles(repo, undefined)
  expect(defaultScan.files.map(file => file.slice(repo.length + 1)).sort()).toEqual([".env.example", "src/keep.ts"])
  expect(defaultScan.skipped).toEqual([])
  expect(listRepositoryFiles(repo, ["**/*.ts"]).map(file => file.slice(repo.length + 1))).toEqual(["src/keep.ts"])

  const scoped = enumerateRepositoryFiles(repo, ["dist/**/*.ts"])
  expect(scoped.files).toEqual([])
  expect(scoped.skipped.join()).toContain("dist (excluded or hidden path; skipped)")
  expect(scoped.skipped.join()).toContain("dist/a.test.ts (excluded or hidden path; skipped)")
  expect(scoped.skipped.join()).toContain("dist/link.test.ts (excluded or hidden path; skipped)")
  expect(scoped.skipped.join()).not.toContain(".hidden")

  const hiddenScoped = enumerateRepositoryFiles(repo, [".hidden/*.ts"])
  expect(hiddenScoped.files).toEqual([])
  expect(hiddenScoped.skipped.join()).toContain(".hidden (excluded or hidden path; skipped)")
  expect(hiddenScoped.skipped.join()).toContain(".hidden/link.test.ts (excluded or hidden path; skipped)")
})

test("non-git glob fallback reports excluded and hidden matches as skipped", () => {
  const repo = tempDir("guard-audit-glob-excluded-walk-")
  mkdirSync(join(repo, "dist"))
  writeFileSync(join(repo, "dist", "a.test.ts"), "test('a', () => {})\n")
  writeFileSync(join(repo, ".hidden.ts"), "export const x = 1\n")
  writeFileSync(join(repo, "keep.ts"), "export const k = 1\n")
  const excluded = enumerateRepositoryFiles(repo, ["dist/**/*.ts"])
  expect(excluded.files).toEqual([])
  expect(excluded.skipped.join()).toContain("dist (excluded or hidden path; skipped)")
  const hidden = enumerateRepositoryFiles(repo, ["*.ts"])
  expect(hidden.files.map(file => file.slice(repo.length + 1))).toEqual(["keep.ts"])
  expect(hidden.skipped.join()).toContain(".hidden.ts (excluded or hidden path; skipped)")
})

test.skipIf(process.platform !== "linux")("invalid UTF-8 filenames are skipped and reported only in scope", () => {
  for (const tracked of [false, true]) {
    const repo = tempDir(tracked ? "guard-audit-raw-path-tracked-" : "guard-audit-raw-path-walk-")
    if (tracked) initRepo(repo)
    const invalidPath = Buffer.concat([Buffer.from(`${repo}/bad-`), Buffer.from([0xff]), Buffer.from(".test.ts")])
    writeFileSync(invalidPath, "test('invalid', () => {})\n")
    writeFileSync(join(repo, "bad-\uFFFD.test.ts"), "test('collision', () => {})\n")
    mkdirSync(join(repo, "docs"))
    writeFileSync(
      Buffer.concat([Buffer.from(`${repo}/docs/bad-`), Buffer.from([0xff]), Buffer.from(".ts")]),
      "export const d = 1\n",
    )
    if (tracked) git(repo, ["add", "-A"])

    const result = enumerateRepositoryFiles(repo, tracked ? ["*.test.ts"] : undefined)
    expect(result.files.map(file => file.slice(repo.length + 1))).toEqual(["bad-\uFFFD.test.ts"])
    expect(result.skipped.join()).toContain("<invalid UTF-8 path> (invalid UTF-8 filename; skipped)")
    const scoped = enumerateRepositoryFiles(repo, ["src/**/*.ts"])
    expect(scoped.files).toEqual([])
    expect(scoped.skipped.join()).toContain("src (missing; skipped)")
  }

  const distRepo = tempDir("guard-audit-raw-dist-")
  initRepo(distRepo)
  mkdirSync(join(distRepo, "dist"))
  writeFileSync(
    Buffer.concat([Buffer.from(`${distRepo}/dist/bad-`), Buffer.from([0xff]), Buffer.from(".ts")]),
    "export const d = 1\n",
  )
  git(distRepo, ["add", "-A"])
  const defaultScan = enumerateRepositoryFiles(distRepo, undefined)
  expect(defaultScan.files).toEqual([])
  expect(defaultScan.skipped).toEqual([])
  const scoped = enumerateRepositoryFiles(distRepo, ["dist/**/*.ts"])
  expect(scoped.files).toEqual([])
  expect(scoped.skipped.join()).toContain("<invalid UTF-8 path> (invalid UTF-8 filename; skipped)")
})

test("glob entries normalize to repository-relative patterns and reject escaped ones", () => {
  if (process.platform === "win32") return
  const repo = tempDir("guard-audit-glob-normalize-")
  const outside = tempDir("guard-audit-glob-normalize-outside-")
  initRepo(repo)
  mkdirSync(join(repo, "src"))
  writeFileSync(join(repo, "src", "a.test.ts"), "test('a', () => {})\n")
  writeFileSync(join(repo, "root.test.ts"), "test('root', () => {})\n")
  writeFileSync(join(outside, "b.test.ts"), "test('b', () => {})\n")
  git(repo, ["add", "src/a.test.ts", "root.test.ts"])
  const expected = [join(repo, "src", "a.test.ts")]
  expect(listRepositoryFiles(repo, ["./src/*.test.ts"])).toEqual(expected)
  expect(listRepositoryFiles(repo, [join(repo, "src", "*.test.ts")])).toEqual(expected)
  expect(listRepositoryFiles(repo, ["../*.test.ts"])).toEqual([])
  expect(listRepositoryFiles(repo, [join(outside, "*.test.ts")])).toEqual([])
  const traversal = enumerateRepositoryFiles(repo, ["src/../*.test.ts"])
  expect(traversal.files).toEqual([])
  expect(traversal.skipped.join()).toContain("outside repository; skipped")
  const escaped = enumerateRepositoryFiles(repo, [join(outside, "*.test.ts")])
  expect(escaped.files).toEqual([])
  expect(escaped.skipped.join()).toContain("outside repository; skipped")
})

test("runAudit sends the resolved directory as the comment checker cwd", async () => {
  const repo = tempDir("guard-audit-cwd-")
  writeFileSync(join(repo, "a.ts"), "// note\nexport const a = 1\n")
  const payloads: HookInput[] = []
  const cli = await import("./cli")
  const spy = spyOn(cli, "runCommentChecker").mockImplementation(async input => {
    payloads.push(input)
    return { hasComments: false, message: "" }
  })
  const pathSpy = spyOn(cli, "getCommentCheckerPath").mockImplementation(async () => "/fake/comment-checker")
  try {
    await runAudit(
      { scope: "comments", paths: ["a.ts"], directory: repo, format: "json", getConfig: config },
      {},
    )
  } finally {
    spy.mockRestore()
    pathSpy.mockRestore()
  }
  expect(payloads).toHaveLength(1)
  expect(payloads[0]!.cwd).toBe(repo)
  expect(payloads[0]!.tool_input.file_path).toBe(join(repo, "a.ts"))
})

test("audit reports a missing file instead of a clean result", async () => {
  const repo = tempDir("guard-audit-missing-")
  const missing = join(repo, "missing.test.ts")
  const comments = await auditComments(
    { filePath: missing, display: "missing.test.ts", language: "ts" },
    { runCheck: async () => ({ findings: [] }) },
  )
  expect(comments.didNotRun).toBeTruthy()
  const tests = await auditTestFile(
    { filePath: missing, display: "missing.test.ts", language: "ts" },
    false,
    { directory: repo, runTest: emptyTestRun },
  )
  expect(tests.didNotRun).toBeTruthy()

  const out = await runAudit(
    { scope: "tests", paths: ["missing.test.ts"], directory: repo, getConfig: config },
    { runTest: emptyTestRun },
  )
  expect(out).toContain("## Skipped")
  expect(out).toContain("missing.test.ts (missing; skipped)")
  expect(out).not.toContain("No findings. Nothing to clean up.")

  const missingDirOut = await runAudit(
    { scope: "both", paths: ["src/"], directory: repo, getConfig: config },
    { runCheck: async () => ({ findings: [] }), runTest: emptyTestRun },
  )
  expect(missingDirOut).toContain("src (missing; skipped)")
  expect(missingDirOut).not.toContain("No findings. Nothing to clean up.")
})

test("cleanup reports missing selected paths as skipped instead of a clean result", async () => {
  const repo = tempDir("guard-cleanup-mixed-skip-")
  writeFileSync(join(repo, "a.test.ts"), "test('a', () => { expect(1).toBe(1) })\n")
  const report = await collectCleanup(
    { directory: repo, paths: ["a.test.ts", "missing.test.ts"], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => ({
        kind: "output",
        stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval.",
      }),
    },
  )
  expect(report.files).toHaveLength(1)
  expect(report.skipped.join()).toContain("missing.test.ts (missing; skipped)")
  const output = renderCleanup(report)
  expect(output).toContain("No cleanup candidates in the files checked; see Skipped above.")
  expect(output).not.toContain("Nothing to clean up.")

  let ran = false
  const missingReport = await collectCleanup(
    { directory: repo, paths: ["missing.test.ts"], testPatterns: ["**/*.test.ts"], cliPath: "/fake/test-checker" },
    {
      run: async () => {
        ran = true
        return { kind: "output", stderr: "[test-checker] cleanup pass: 0 removed, 0 kept awaiting approval." }
      },
    },
  )
  expect(ran).toBe(false)
  expect(missingReport.skipped.join()).toContain("missing.test.ts (missing; skipped)")
})

test("scope both audits comments in non-test supported files and still gates tests", async () => {
  const repo = tempDir("guard-audit-both-")
  mkdirSync(join(repo, "src"))
  writeFileSync(join(repo, "src/plain.ts"), "// note\nexport const a = 1\n")
  writeFileSync(join(repo, "src/plain.test.ts"), "test('x', () => { expect(1).toBe(1) })\n")
  const checked: string[] = []
  const tested: string[] = []
  const out = await runAudit(
    { scope: "both", paths: [repo], directory: repo, format: "json", getConfig: config },
    {
      runCheck: async filePath => {
        checked.push(filePath)
        return { findings: [] }
      },
      runTest: async input => {
        tested.push(input.tool_input.file_path ?? "")
        return { kind: "findings", findings: [] }
      },
    },
  )
  const report = JSON.parse(out) as AuditReport
  expect(report.didNotRun).toEqual([])
  expect(checked.map(path => path.slice(repo.length + 1)).sort()).toEqual(["src/plain.test.ts", "src/plain.ts"])
  expect(tested.length).toBe(1)
  expect(tested[0]!.endsWith("src/plain.test.ts")).toBe(true)
})
