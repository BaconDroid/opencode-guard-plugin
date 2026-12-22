import { test, expect } from "bun:test"
import { validateTupleOptions } from "./schema"

test("accepts a valid tuple", () => {
  const result = validateTupleOptions({
    comment_checker: { custom_prompt: "x", max_warnings_per_file: 2 },
    test_guard: { enabled: true, checks: { "skip-focus-added": "warn" }, tools: ["write", "edit"] },
  })
  expect(result).toEqual({ valid: true, errors: [] })
})

test("rejects a bad test_guard.tools value", () => {
  const result = validateTupleOptions({ test_guard: { tools: 3 } })
  expect(result.valid).toBe(false)
  expect(result.errors.join()).toContain("tools")
})

test("accepts dedup_window_ms on both guards and rejects a negative one", () => {
  expect(validateTupleOptions({ comment_checker: { dedup_window_ms: 0 } }).valid).toBe(true)
  expect(validateTupleOptions({ test_guard: { dedup_window_ms: 30_000 } }).valid).toBe(true)
  const result = validateTupleOptions({ test_guard: { dedup_window_ms: -1 } })
  expect(result.valid).toBe(false)
  expect(result.errors.join()).toContain("dedup_window_ms")
})

test("accepts comment_checker.enabled and rejects a non-boolean", () => {
  expect(validateTupleOptions({ comment_checker: { enabled: false } }).valid).toBe(true)
  expect(validateTupleOptions({ comment_checker: { enabled: "no" } }).valid).toBe(false)
})

test("accepts comment_checker.paths and rejects a bad value", () => {
  expect(validateTupleOptions({ comment_checker: { paths: ["**/*.ts"] } }).valid).toBe(true)
  expect(validateTupleOptions({ comment_checker: { paths: 3 } }).valid).toBe(false)
})

test("accepts the auto_fix values on both guards and rejects an unknown one", () => {
  for (const key of ["comment_guard", "comment_checker", "test_guard"]) {
    for (const value of ["off", "propose", "apply", "APPLY"]) {
      expect(validateTupleOptions({ [key]: { auto_fix: value } }).valid).toBe(true)
    }
    const result = validateTupleOptions({ [key]: { auto_fix: "always" } })
    expect(result.valid).toBe(false)
    expect(result.errors.join()).toContain("auto_fix")
  }
})

test("accepts strip_policy on both guards and timeout_ms on the test guard", () => {
  expect(validateTupleOptions({ comment_guard: { strip_policy: "aggressive" } }).valid).toBe(true)
  expect(validateTupleOptions({ test_guard: { strip_policy: "conservative" } }).valid).toBe(true)
  expect(validateTupleOptions({ test_guard: { timeout_ms: 2500 } }).valid).toBe(true)
  expect(validateTupleOptions({ test_guard: { timeout_ms: 0 } }).valid).toBe(false)
})

test("rejects the removed keyword_acquit option", () => {
  const result = validateTupleOptions({ comment_checker: { keyword_acquit: "always" } })
  expect(result.valid).toBe(false)
  expect(result.errors.join()).toContain("keyword_acquit")
})

test("rejects an unknown comment_checker judge key", () => {
  expect(validateTupleOptions({ comment_checker: { judge: { nope: 1 } } }).valid).toBe(false)
})

test("accepts a null test_command", () => {
  expect(validateTupleOptions({ test_guard: { test_command: null } }).valid).toBe(true)
})

test("rejects a bad severity", () => {
  const result = validateTupleOptions({ test_guard: { checks: { "skip-focus-added": "loud" } } })
  expect(result.valid).toBe(false)
  expect(result.errors[0]).toContain("skip-focus-added")
})

test("rejects an unknown test_guard key", () => {
  const result = validateTupleOptions({ test_guard: { nope: 1 } })
  expect(result.valid).toBe(false)
  expect(result.errors.join()).toContain("nope")
})

test("accepts the test_guard.engine values and rejects an unknown one", () => {
  expect(validateTupleOptions({ test_guard: { engine: "binary" } }).valid).toBe(true)
  expect(validateTupleOptions({ test_guard: { engine: "regex" } }).valid).toBe(true)
  expect(validateTupleOptions({ test_guard: { engine: "BINARY" } }).valid).toBe(true)
  expect(validateTupleOptions({ test_guard: { engine: "ast" } }).valid).toBe(false)
  expect(validateTupleOptions({ test_guard: { engine: 3 } }).valid).toBe(false)
})

test("accepts the strip_policy tiers and rejects an unknown one", () => {
  for (const policy of ["conservative", "balanced", "aggressive", "BALANCED"]) {
    expect(validateTupleOptions({ test_guard: { strip_policy: policy } }).valid).toBe(true)
  }
  expect(validateTupleOptions({ test_guard: { strip_policy: "total" } }).valid).toBe(false)
})

test("accepts a valid mutation block", () => {
  expect(
    validateTupleOptions({ test_guard: { mutation: { enabled: true, command: "npx stryker run", timeout_ms: 60000 } } }).valid,
  ).toBe(true)
})

test("rejects an unknown mutation key", () => {
  expect(validateTupleOptions({ test_guard: { mutation: { nope: 1 } } }).valid).toBe(false)
})

test("rejects the removed judge block", () => {
  expect(validateTupleOptions({ test_guard: { judge: { enabled: true } } }).valid).toBe(false)
})

test("accepts a valid parser block", () => {
  expect(
    validateTupleOptions({ test_guard: { parser: { enabled: true, command: "my-ast --json", timeout_ms: 30000 } } }).valid,
  ).toBe(true)
})

test("rejects an unknown parser key", () => {
  expect(validateTupleOptions({ test_guard: { parser: { nope: 1 } } }).valid).toBe(false)
})

test("rejects a non-object options value", () => {
  expect(validateTupleOptions([]).valid).toBe(false)
})

test("rejects a non-boolean enabled", () => {
  expect(validateTupleOptions({ test_guard: { enabled: "yes" } }).valid).toBe(false)
})

test("accepts min_confidence on both guards and rejects an unknown level", () => {
  for (const key of ["comment_guard", "test_guard"]) {
    for (const value of ["low", "medium", "high", "HIGH"]) {
      expect(validateTupleOptions({ [key]: { min_confidence: value } }).valid).toBe(true)
    }
    const bad = validateTupleOptions({ [key]: { min_confidence: "none" } })
    expect(bad.valid).toBe(false)
    expect(bad.errors.join()).toContain("min_confidence")
  }
})

test("validates a V2 plugin entry wrapper and the flat comment-guard form, rejecting unknown top-level keys", () => {
  expect(validateTupleOptions({ package: "opencode-guard-plugin", options: { test_guard: { auto_fix: "propose" } } }).valid).toBe(true)
  const badWrapper = validateTupleOptions({ package: 1, options: { test_guard: { auto_fix: "bogus" } } })
  expect(badWrapper.valid).toBe(false)
  expect(badWrapper.errors.join()).toContain("package")
  expect(badWrapper.errors.join()).toContain("auto_fix")
  expect(validateTupleOptions({ auto_fix: "propose" }).valid).toBe(true)
  const badFlat = validateTupleOptions({ auto_fix: "bogus" })
  expect(badFlat.valid).toBe(false)
  expect(badFlat.errors.join()).toContain("auto_fix")
  expect(validateTupleOptions({ comment_guard: { auto_fix: "off" }, mystery: true }).valid).toBe(false)
})

test("accepts failure_notice on both guards and rejects an unknown value", () => {
  for (const key of ["comment_guard", "test_guard"]) {
    for (const value of ["once", "always", "off", "ALWAYS"]) {
      expect(validateTupleOptions({ [key]: { failure_notice: value } }).valid).toBe(true)
    }
    const bad = validateTupleOptions({ [key]: { failure_notice: "never" } })
    expect(bad.valid).toBe(false)
    expect(bad.errors.join()).toContain("failure_notice")
  }
})
