import { test, expect } from "bun:test"
import type { TestCheckerRunner } from "../../core/analyzer"
import { extractChange } from "../../core/diff"
import type { HookInput } from "../../types"
import { createTestEngineAnalyzer, type TestEngineConfig } from "./analyzer"
import { isHarnessPath } from "./patterns"

const FOCUSED = "it.only('a', () => {\n  expect(1).toBe(1)\n})\n"
const FINDING: { file: string; line: number; rule: string; message: string; confidence: string } = {
  file: "/work/a.test.ts",
  line: 2,
  rule: "skip-focus-added",
  message: "Focused test added.",
  confidence: "high",
}

function change(content: string, filePath = "/work/a.test.ts") {
  return extractChange({ filePath, oldText: "", newText: content, isNew: true, isDelete: false })
}

function engineConfig(overrides: Partial<TestEngineConfig> = {}): TestEngineConfig {
  return {
    enabled: true,
    testPatterns: ["**/*.test.ts"],
    checks: { "skip-focus-added": "warn" },
    ...overrides,
  }
}

function analyzer(overrides: Partial<TestEngineConfig> = {}, run: TestCheckerRunner = async () => ({ kind: "findings", findings: [] })) {
  return createTestEngineAnalyzer(() => engineConfig(overrides), run)
}

const ctx = (c: ReturnType<typeof change>) => ({ tool: "write", sessionID: "s", change: c })

test("produces binary findings with their configured severity and source excerpt", async () => {
  const engine = analyzer({}, async () => ({ kind: "findings", findings: [FINDING] }))
  const result = await engine.analyze(ctx(change("// header\nit.only('a', () => {}) // focused\n")))

  expect(result.findings).toEqual([
    {
      rule: "skip-focus-added",
      filePath: "/work/a.test.ts",
      line: 2,
      message: "Focused test added.",
      severity: "warn",
      excerpt: "it.only('a', () => {})",
      confidence: "high",
    },
  ])
})

test("falls back to the binary message when the source line is unavailable", async () => {
  const engine = analyzer({}, async () => ({
    kind: "findings",
    findings: [{ ...FINDING, line: 99 }],
  }))
  const result = await engine.analyze(ctx(change(FOCUSED)))
  expect(result.findings?.[0]?.excerpt).toBe("Focused test added.")
})

test("reports the analyzer disabled when configured off", () => {
  expect(analyzer({ enabled: false }).isEnabled()).toBe(false)
})

test("returns an empty result when there is no change", async () => {
  expect(await analyzer().analyze({ tool: "write", sessionID: "s" })).toEqual({})
})

test("does not invoke the binary for a non-test change", async () => {
  let called = false
  const engine = analyzer({}, async () => {
    called = true
    return { kind: "findings", findings: [FINDING] }
  })

  expect(await engine.analyze(ctx(change("const a = 1\n", "/work/plain.ts")))).toEqual({})
  expect(called).toBe(false)
})

test("sends delete and empty-content changes to the binary", async () => {
  const payloads: HookInput[] = []
  const engine = analyzer({}, async input => {
    payloads.push(input)
    return { kind: "findings", findings: [] }
  })
  const deleted = extractChange({
    filePath: "/work/a.test.ts",
    oldText: FOCUSED,
    newText: "",
    isNew: false,
    isDelete: true,
  })
  await engine.analyze(ctx(deleted))
  await engine.analyze(ctx(extractChange({
    filePath: "/work/a.test.ts",
    oldText: FOCUSED,
    newText: "",
    isNew: false,
    isDelete: false,
  })))

  expect(payloads).toHaveLength(2)
  expect(payloads[0]?.tool_name).toBe("Edit")
  expect(payloads[0]?.tool_input.old_string).toBe(FOCUSED)
  expect(payloads[0]?.tool_input.new_string).toBe("")
})

test("honors the isTestFile override", async () => {
  let called = false
  const engine = analyzer({ isTestFile: false }, async () => {
    called = true
    return { kind: "findings", findings: [FINDING] }
  })
  expect(await engine.analyze(ctx(change(FOCUSED)))).toEqual({})
  expect(called).toBe(false)
})

test("forwards the harness and suppression config with is_test_file false", async () => {
  const payloads: HookInput[] = []
  const run: TestCheckerRunner = async input => {
    payloads.push(input)
    return { kind: "findings", findings: [] }
  }
  const engine = analyzer({}, run)

  await engine.analyze(ctx(change("run: bun test\n", "/work/.github/workflows/ci.yml")))
  await engine.analyze(ctx(change('{"ignore": []}\n', "/work/.test-checker.json")))
  await engine.analyze(ctx(change(FOCUSED)))

  expect(payloads[0]?.tool_name).toBe("Write")
  expect(payloads[0]?.is_test_file).toBe(false)
  expect(payloads[0]?.tool_input.file_path).toBe("/work/.github/workflows/ci.yml")
  expect(payloads[0]?.tool_input.content).toBe("run: bun test\n")
  expect(payloads[1]?.is_test_file).toBe(false)
  expect(payloads[1]?.tool_input.file_path).toBe("/work/.test-checker.json")
  expect(payloads[2]?.is_test_file).toBe(true)
})

test("harness wins for a path that is both test and harness", async () => {
  const payloads: HookInput[] = []
  const engine = analyzer({ testPatterns: [] }, async input => {
    payloads.push(input)
    return { kind: "findings", findings: [] }
  })

  await engine.analyze(ctx(change("exit 0\n", "/work/tests/conftest.py")))
  await engine.analyze(ctx(change("exit 0\n", "/work/tests/app_test.py")))

  expect(payloads[0]?.is_test_file).toBe(false)
  expect(payloads[1]?.is_test_file).toBe(true)
})

test("reports did-not-run without findings when the binary did not run", async () => {
  const engine = analyzer({ checks: { "protected-paths": "warn" } }, async () => ({
    kind: "did-not-run",
    reason: "binary not found",
  }))
  const result = await engine.analyze(ctx(change(FOCUSED)))
  expect(result).toEqual({ didNotRun: "binary not found" })
})

test("reports did-not-run when the runner throws", async () => {
  const engine = analyzer({}, async () => {
    throw new Error("spawn failed")
  })
  const result = await engine.analyze(ctx(change(FOCUSED)))
  expect(result).toEqual({ didNotRun: "test-checker could not be run" })
})

test("surfaces bypass markers and filters findings they cover", async () => {
  const engine = analyzer({}, async () => ({ kind: "findings", findings: [FINDING] }))

  const allow = await engine.analyze(
    ctx(change("// test-guard: allow intentional\nit.only('a', () => {})\n")),
  )
  expect(allow.findings).toEqual([])
  expect(allow.bypasses?.some(bypass => bypass.kind === "allow")).toBe(true)

  const disabled = await engine.analyze(
    ctx(change("// test-guard-disable-file\nit.only('a', () => {})\n")),
  )
  expect(disabled.findings).toEqual([])
  expect(disabled.bypasses?.some(bypass => bypass.kind === "disable-file")).toBe(true)
})

test("passes strip options and timeout from the test guard options to the runner", async () => {
  const seen: Array<{ strip?: boolean; propose?: boolean; stripPolicy?: string; timeoutMs?: number }> = []
  const engine = analyzer(
    { autoFix: "apply", stripPolicy: "aggressive", timeoutMs: 2500 },
    async (_input, options) => {
      seen.push({
        strip: options?.strip,
        propose: options?.propose,
        stripPolicy: options?.stripPolicy,
        timeoutMs: options?.timeoutMs,
      })
      return { kind: "findings", findings: [] }
    },
  )
  await engine.analyze(ctx(change(FOCUSED)))
  expect(seen).toEqual([{ strip: true, propose: false, stripPolicy: "aggressive", timeoutMs: 2500 }])
})

test("trusts the binary for its confidence floor on binary findings", async () => {
  const lowFinding = { file: "/work/a.test.ts", line: 2, rule: "echo-test", message: "echo test", confidence: "low" }
  for (const minConfidence of ["low", "medium"] as const) {
    const engine = analyzer({ minConfidence }, async () => ({ kind: "findings", findings: [lowFinding] }))
    const result = await engine.analyze(ctx(change(FOCUSED)))
    expect(result.findings?.length ?? 0).toBe(1)
  }
})

test("surfaces the cleanup summary and withheld notice from the binary outcome", async () => {
  const engine = analyzer({}, async () => ({
    kind: "findings",
    findings: [],
    summary: "[test-checker] cleanup pass (balanced): 0 proposed, 1 kept awaiting approval.",
    withheld: "[test-checker] Withheld: 1 finding(s) withheld",
  }))
  const result = await engine.analyze(ctx(change(FOCUSED)))
  expect(result.summary).toContain("cleanup pass")
  expect(result.notice).toContain("Withheld")
})

test("maps a non-routine skip into the notice field", async () => {
  const engine = analyzer({}, async () => ({
    kind: "findings",
    findings: [],
    skipped: "[test-checker] Skipping: Parse budget exceeded",
  }))
  const result = await engine.analyze(ctx(change(FOCUSED)))
  expect(result.notice).toContain("Parse budget exceeded")
})

test("passes the resolved project directory as the test-checker payload cwd", async () => {
  const seen: string[] = []
  const engine = analyzer({ directory: "/repo-root" }, async input => {
    seen.push(input.cwd)
    return { kind: "findings", findings: [] }
  })
  await engine.analyze(ctx(change(FOCUSED)))
  expect(seen).toEqual(["/repo-root"])
})

test("isHarnessPath matches the binary's harness paths", () => {
  for (const path of [
    "pytest.ini",
    "conftest.py",
    ".github/workflows/ci.yml",
    "jest.config.js",
    "vitest.config.ts",
    "package.json",
    "Makefile",
  ]) {
    expect(isHarnessPath(path)).toBe(true)
  }
  expect(isHarnessPath("src/app.py")).toBe(false)
  expect(isHarnessPath("src/app.test.ts")).toBe(false)
})
