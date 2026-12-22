import { test, expect } from "bun:test"
import { runAnalyzer, type Analyzer, type AnalyzerContext } from "./analyzer"

const ctx: AnalyzerContext = { tool: "write", sessionID: "s" }

function analyzer(options: Partial<Analyzer> = {}): Analyzer {
  return {
    isEnabled: () => true,
    analyze: () => ({ raw: "ok" }),
    ...options,
  }
}

test("returns the analyzer result", async () => {
  await expect(runAnalyzer(analyzer(), ctx)).resolves.toEqual({ raw: "ok" })
})

test("skips a disabled analyzer", async () => {
  await expect(runAnalyzer(analyzer({ isEnabled: () => false }), ctx)).resolves.toBeNull()
})

test("swallows an analyzer error (fail-open)", async () => {
  await expect(
    runAnalyzer(analyzer({ analyze: () => { throw new Error("boom") } }), ctx),
  ).resolves.toBeNull()
})

test("swallows an isEnabled error (fail-open)", async () => {
  await expect(
    runAnalyzer(analyzer({ isEnabled: () => { throw new Error("boom") } }), ctx),
  ).resolves.toBeNull()
})

test("never throws when the analyzer rejects", async () => {
  await expect(
    runAnalyzer(analyzer({ analyze: () => Promise.reject(new Error("boom")) }), ctx),
  ).resolves.toBeNull()
})
