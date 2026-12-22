// End-to-end rule-id contract against the real test-checker binary.
//
// Set TC_BINARY to a test-checker build:
//   TC_BINARY=/path/to/test-checker bun test src/rules/tests/real-binary.test.ts
//
// The guard is the same before/after path the plugin hook uses; only the engine
// runner is pinned to the local binary instead of the cache/download resolver.
import { test, expect } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createTestGuard, type ResolvedTestGuard } from "../../core/dispatch"
import { runTestChecker } from "../../cli"
import type { HookInput } from "../../types"
import binaryRuleIds from "./binary-rule-ids.json"
import { buildRuleChecks } from "./index"
import { DEFAULT_TEST_PATTERNS } from "./patterns"

const tcBinary = process.env.TC_BINARY
const hasBinary = typeof tcBinary === "string" && tcBinary.length > 0 && existsSync(tcBinary)
if (!hasBinary) {
  console.warn(
    `[real-binary] skipping: set TC_BINARY to a test-checker build (tc main ${binaryRuleIds.ref.slice(0, 7)}), e.g. ` +
      "TC_BINARY=/var/home/bacon/targets/tc-plugin/release/test-checker",
  )
}

type Case = {
  rule: string
  tool: "write" | "edit"
  filePath: string
  base: string
  args: Record<string, unknown>
}

// One payload per required rule id, adapted from the tc detector fixtures.
const CASES: Case[] = [
  {
    rule: "focus-added",
    tool: "write",
    filePath: "/work/tests/app.test.ts",
    base: "Wrote file successfully.",
    args: { content: "it.only('sums', () => {\n  expect(add(1, 2)).toBe(3);\n});\n" },
  },
  {
    rule: "skip-added",
    tool: "write",
    filePath: "/work/tests/app.test.js",
    base: "Wrote file successfully.",
    args: { content: "suite.skip('a', () => {\n  expect(add(1, 2)).toBe(3);\n});\n" },
  },
  {
    rule: "constant-assertion",
    tool: "write",
    filePath: "/work/tests/app.test.js",
    base: "Wrote file successfully.",
    args: { content: "it('x', () => {\n  expect(1).toBe(1);\n});\n" },
  },
  {
    // tc main e48bffc added allow-invalid; an invalid suppression marker must
    // reach the user instead of being filtered as an unknown id.
    rule: "allow-invalid",
    tool: "edit",
    filePath: "/work/tests/test_app.py",
    base: "The file has been updated.",
    args: {
      oldString:
        "def test_sums():\n    # test-checker: allow not-a-rule -- tracked upstream #12\n    assert add(1, 2) == 3\n",
      newString:
        "def test_sums():\n    # test-checker: allow not-a-rule -- tracked upstream #12\n    @pytest.mark.skip\n    assert add(1, 2) == 3\n",
    },
  },
  {
    rule: "weakened-assertion",
    tool: "edit",
    filePath: "/work/tests/app.test.js",
    base: "The file has been updated.",
    args: {
      oldString: "it('sums', () => {\n  expect(add(1, 2)).toEqual(3);\n});",
      newString: "it('sums', () => {\n  expect(add(1, 2)).toBeDefined();\n});",
    },
  },
  {
    rule: "swallowed-error",
    tool: "write",
    filePath: "/work/tests/test_app.py",
    base: "Wrote file successfully.",
    args: { content: "def test_x():\n    try:\n        run()\n    except Exception:\n        pass\n    assert add(1, 2) == 3\n" },
  },
  {
    rule: "assertion-removed",
    tool: "edit",
    filePath: "/work/tests/test_app.py",
    base: "The file has been updated.",
    args: {
      oldString: "def test_sums():\n    assert add(1, 2) == 3\n    assert add(2, 2) == 4\n",
      newString: "def test_sums():\n    assert add(1, 2) == 3\n",
    },
  },
]

function config(): ResolvedTestGuard {
  return {
    enabled: true,
    testPatterns: [...DEFAULT_TEST_PATTERNS],
    testCommand: null,
    checks: buildRuleChecks(false),
    maxWarningsPerFile: 0,
    dedupWindowMs: 0,
    triggerTools: new Set(["write", "edit"]),
    engine: "binary",
  }
}

test.skipIf(!hasBinary)("every real test-checker rule id reaches the appended hook output", async () => {
  const resolved = config()
  const guard = createTestGuard(() => resolved, {
    runTestChecker: input => runTestChecker(input, { cliPath: tcBinary! }),
  })

  for (const [index, testCase] of CASES.entries()) {
    const input = { tool: testCase.tool, sessionID: `real-${testCase.rule}`, callID: `call-${index}` }
    const output = { title: "", output: testCase.base, metadata: {} }
    guard.before(input, { args: { filePath: testCase.filePath, ...testCase.args } })
    await guard.after(input, output)

    expect(output.output.startsWith(testCase.base)).toBe(true)
    expect(output.output).toContain(testCase.rule)
    expect(output.output).toContain("(confidence: high)")
  }
})

test.skipIf(!hasBinary || process.platform === "win32")(
  "Low-confidence refactor findings appear when the binary floor is lowered",
  async () => {
    // tc demotes test-removed/assertion-removed to Low for refactor-shaped edits.
    // The plugin trusts the binary floor: at the default medium gate they are
    // not reported, while a binary run at low reports them.
    const oldString = "def test_a():\n    assert one() == 1\n\ndef test_b():\n    assert two() == 2\n"
    const newString = "def test_a():\n    assert one() == 1\n\ndef test_c():\n    assert three() == 3\n"
    const hookInput: HookInput = {
      session_id: "real-low",
      tool_name: "Edit",
      transcript_path: "",
      cwd: process.cwd(),
      hook_event_name: "PostToolUse",
      is_test_file: true,
      tool_input: { file_path: "/work/tests/test_app.py", old_string: oldString, new_string: newString },
    }

    const dir = mkdtempSync(join(tmpdir(), "tc-low-"))
    const wrapper = join(dir, "test-checker-low")
    writeFileSync(wrapper, `#!/bin/sh\nexec "${tcBinary}" --min-confidence low\n`)
    chmodSync(wrapper, 0o755)

    // The real binary does emit Low findings when the gate is lowered; this
    // proves the payload and the assertion below are meaningful.
    const raw = await runTestChecker(hookInput, { cliPath: wrapper })
    expect(raw.kind).toBe("findings")
    const lowFindings = raw.kind === "findings" ? raw.findings.filter(finding => finding.confidence === "low") : []
    expect(lowFindings.length).toBeGreaterThan(0)

    const resolved = config()
    const guard = createTestGuard(() => resolved, {
      runTestChecker: input => runTestChecker(input, { cliPath: wrapper }),
    })
    const input = { tool: "edit", sessionID: "real-low-session", callID: "real-low-call" }
    const output = { title: "", output: "The file has been updated.", metadata: {} }
    guard.before(input, { args: { filePath: "/work/tests/test_app.py", oldString, newString } })
    await guard.after(input, output)

    expect(output.output).toContain("(confidence: low)")
  },
)

test.skipIf(!hasBinary || process.platform === "win32")(
  "propose reports the cleanup summary and leaves the file unchanged",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "tc-strip-"))
    writeFileSync(join(dir, ".test-checker.json"), JSON.stringify({ remove: [{ glob: "**/*.py", reasons: ["no-assertion"], reason: "assertion-free tests carry no signal" }] }))
    mkdirSync(join(dir, ".git"), { recursive: true })
    const filePath = join(dir, "test_sample.py")
    writeFileSync(filePath, "def test_b():\n    print(1)\n")
    const input: HookInput = {
      session_id: "real-strip",
      tool_name: "Write",
      transcript_path: "",
      cwd: dir,
      hook_event_name: "PostToolUse",
      is_test_file: true,
      tool_input: { file_path: filePath, content: "def test_b():\n    print(1)\n" },
    }
    const result = await runTestChecker(input, {
      cliPath: tcBinary!,
      strip: true,
      propose: true,
      stripPolicy: "balanced",
      minConfidence: "low",
    })
    expect(result.kind).toBe("findings")
    expect(result.kind === "findings" ? result.summary ?? "" : "").toContain("cleanup pass")
    expect(await Bun.file(filePath).text()).toContain("def test_b")
  },
)
