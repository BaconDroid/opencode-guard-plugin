import { test, expect, beforeEach, afterEach } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CallMemo } from "./call-memo"
import type { ExtractedChange } from "./diff"

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "call-memo-"))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

test("reads the preimage once per call and re-reads for another call", () => {
  const filePath = join(dir, "a.ts")
  writeFileSync(filePath, "one\n")
  const memo = new CallMemo()
  expect(memo.preimage("call-1", filePath)).toBe("one\n")
  writeFileSync(filePath, "two\n")
  expect(memo.preimage("call-1", filePath)).toBe("one\n")
  expect(memo.preimage("call-2", filePath)).toBe("two\n")
})

test("derives the changes once per call", () => {
  const memo = new CallMemo()
  let calls = 0
  const derive = (): ExtractedChange[] => {
    calls += 1
    return []
  }
  memo.changes("call-1", derive)
  memo.changes("call-1", derive)
  memo.changes("call-2", derive)
  expect(calls).toBe(2)
})

test("caches the post-change disk read per key and file", () => {
  const filePath = join(dir, "disk.ts")
  writeFileSync(filePath, "one\n")
  const memo = new CallMemo()
  expect(memo.read("k1", filePath)).toBe("one\n")
  writeFileSync(filePath, "two\n")
  expect(memo.read("k1", filePath)).toBe("one\n")
  expect(memo.read("k2", filePath)).toBe("two\n")
})

test("caches preimage and disk reads for each file within one call", () => {
  const first = join(dir, "first.ts")
  const second = join(dir, "second.ts")
  writeFileSync(first, "first-1\n")
  writeFileSync(second, "second-1\n")
  const memo = new CallMemo()
  expect(memo.preimage("k1", first)).toBe("first-1\n")
  expect(memo.preimage("k1", second)).toBe("second-1\n")
  writeFileSync(first, "first-2\n")
  writeFileSync(second, "second-2\n")
  expect(memo.preimage("k1", first)).toBe("first-1\n")
  expect(memo.preimage("k1", second)).toBe("second-1\n")
  expect(memo.read("k1", first)).toBe("first-2\n")
  expect(memo.read("k1", second)).toBe("second-2\n")
  writeFileSync(first, "first-3\n")
  expect(memo.read("k1", first)).toBe("first-2\n")
  expect(memo.read("k1", second)).toBe("second-2\n")
})
