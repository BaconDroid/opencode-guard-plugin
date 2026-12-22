import { test, expect } from "bun:test"
import { AnalyzerRegistry, type Analyzer, type AnalyzerContext } from "./analyzer"

const ctx: AnalyzerContext = { tool: "write", sessionID: "s" }

function analyzer(id: string, options: Partial<Analyzer> = {}): Analyzer {
  return {
    id,
    trigger: "after",
    isEnabled: () => true,
    analyze: () => ({ raw: id }),
    ...options,
  }
}

test("returns registered analyzers for a trigger in registration order", () => {
  const registry = new AnalyzerRegistry()
  registry.register(analyzer("a"))
  registry.register(analyzer("b"))
  registry.register(analyzer("c"))

  expect(registry.forTrigger("after").map(item => item.id)).toEqual(["a", "b", "c"])
})

test("run collects results in registration order", async () => {
  const registry = new AnalyzerRegistry()
  registry.register(analyzer("a"))
  registry.register(analyzer("b"))

  const results = await registry.run("after", ctx)
  expect(results.map(result => result.raw)).toEqual(["a", "b"])
})

test("skips a disabled analyzer", async () => {
  const registry = new AnalyzerRegistry()
  registry.register(analyzer("off", { isEnabled: () => false }))
  registry.register(analyzer("on"))

  const results = await registry.run("after", ctx)
  expect(results.map(result => result.raw)).toEqual(["on"])
})

test("swallows an analyzer error and keeps running the rest (fail-open)", async () => {
  const registry = new AnalyzerRegistry()
  registry.register(analyzer("boom", { analyze: () => { throw new Error("boom") } }))
  registry.register(analyzer("ok"))

  await expect(registry.run("after", ctx)).resolves.toEqual([{ raw: "ok" }])
})

test("swallows an isEnabled error (fail-open)", async () => {
  const registry = new AnalyzerRegistry()
  registry.register(analyzer("boom", { isEnabled: () => { throw new Error("boom") } }))
  registry.register(analyzer("ok"))

  await expect(registry.run("after", ctx)).resolves.toEqual([{ raw: "ok" }])
})

test("never throws when every analyzer fails", async () => {
  const registry = new AnalyzerRegistry()
  registry.register(analyzer("a", { analyze: () => { throw new Error("a") } }))
  registry.register(analyzer("b", { analyze: () => Promise.reject(new Error("b")) }))

  await expect(registry.run("after", ctx)).resolves.toEqual([])
})
