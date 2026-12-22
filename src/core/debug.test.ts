import { test, expect } from "bun:test"
import { commentDebugEnabled, createDebugLog, guardDebugEnabled, testDebugEnabled } from "./debug"

test("a disabled logger is a no-op", () => {
  const log = createDebugLog("x", false)
  expect(() => log("a", { b: 1 })).not.toThrow()
})

test("an enabled logger writes the prefix and formatted args to stderr", () => {
  const original = process.stderr.write
  const written: string[] = []
  process.stderr.write = ((chunk: string | Uint8Array) => {
    written.push(String(chunk))
    return true
  }) as typeof process.stderr.write
  try {
    createDebugLog("test-prefix", true)("hello", { a: 1 })
  } finally {
    process.stderr.write = original
  }
  const output = written.join("")
  expect(output).toContain("[test-prefix] hello")
  expect(output).toContain('"a": 1')
})

test("GUARD_DEBUG enables both guards; the legacy per-guard flags still work", () => {
  const saved = { GUARD_DEBUG: process.env.GUARD_DEBUG, C: process.env.COMMENT_CHECKER_DEBUG, T: process.env.TEST_GUARD_DEBUG }
  delete process.env.GUARD_DEBUG
  delete process.env.COMMENT_CHECKER_DEBUG
  delete process.env.TEST_GUARD_DEBUG
  try {
    expect(guardDebugEnabled()).toBe(false)
    expect(commentDebugEnabled()).toBe(false)
    expect(testDebugEnabled()).toBe(false)
    process.env.GUARD_DEBUG = "1"
    expect(guardDebugEnabled()).toBe(true)
    expect(commentDebugEnabled()).toBe(true)
    expect(testDebugEnabled()).toBe(true)
    delete process.env.GUARD_DEBUG
    process.env.TEST_GUARD_DEBUG = "1"
    expect(commentDebugEnabled()).toBe(false)
    expect(testDebugEnabled()).toBe(true)
  } finally {
    for (const [key, value] of [
      ["GUARD_DEBUG", saved.GUARD_DEBUG],
      ["COMMENT_CHECKER_DEBUG", saved.C],
      ["TEST_GUARD_DEBUG", saved.T],
    ] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
