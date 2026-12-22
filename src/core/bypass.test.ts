import { test, expect } from "bun:test"
import { applyBypass, bypassMatchers, collectBypasses, isFileDisabled, scanBypass, scanBypassLines, withinAllowWindow } from "./bypass"

const testGuard = bypassMatchers("test-guard")
const commentGuard = bypassMatchers("comment-guard")

test("collects allow and disable-file markers with their reason", () => {
  const text = "// test-guard: allow legacy\nconst a = 1\n// test-guard-disable-file\n"
  expect(collectBypasses(text, testGuard)).toEqual([
    { kind: "allow", line: 1, reason: "legacy" },
    { kind: "disable-file", line: 3, reason: "" },
  ])
})

test("scopes the markers by prefix", () => {
  const text = "// comment-guard: allow legacy\n"
  expect(collectBypasses(text, testGuard)).toEqual([])
  expect(collectBypasses(text, commentGuard)).toEqual([{ kind: "allow", line: 1, reason: "legacy" }])
})

test("detects a file-level disable marker", () => {
  expect(isFileDisabled("// comment-guard-disable-file\n", commentGuard)).toBe(true)
  expect(isFileDisabled("const a = 1\n", commentGuard)).toBe(false)
})

test("finds an allow marker within the window only", () => {
  const within = "// comment-guard: allow x\nconst a = 1\n// explain\n"
  expect(withinAllowWindow(within, 3, commentGuard)).toBe(true)

  const outside = "// explain\nconst a = 1\nconst b = 2\nconst c = 3\n// comment-guard: allow x\n"
  expect(withinAllowWindow(outside, 1, commentGuard)).toBe(false)
  expect(withinAllowWindow(outside, 0, commentGuard)).toBe(false)
})

test("accepts several prefixes on one matcher, so the checker's own marker counts", () => {
  const matchers = bypassMatchers(["comment-guard", "comment-checker"])
  const text = "// comment-checker: allow style -- reason long enough to pass\n"
  expect(collectBypasses(text, matchers)).toEqual([
    { kind: "allow", line: 1, reason: "style -- reason long enough to pass" },
  ])
  expect(withinAllowWindow(text, 1, matchers)).toBe(true)
})

test("scans marker presence and file-disable flags from pre-split lines", () => {
  const lines = ["const a = 1", "// comment-guard: allow legacy", "// comment-guard-disable-file", ""]
  expect(scanBypassLines(lines, commentGuard)).toEqual({ hasMarker: true, fileDisabled: true })
  expect(scanBypassLines(["const a = 1", ""], commentGuard)).toEqual({ hasMarker: false, fileDisabled: false })
  expect(scanBypass("// test-guard: allow legacy\n", testGuard)).toEqual({ hasMarker: true, fileDisabled: false })
})

test("applyBypass covers uses the +/-2 window across repeated calls", () => {
  const text = "// comment-guard: allow x\nconst a = 1\nconst b = 2\nconst c = 3\n"
  const bypass = applyBypass(text, commentGuard)
  expect(bypass.covers(3)).toBe(true)
  expect(bypass.covers(4)).toBe(false)
  expect(bypass.covers(3)).toBe(true)
  expect(bypass.fileDisabled).toBe(false)
  expect(bypass.notes).toEqual([{ kind: "allow", line: 1, reason: "x" }])
})
