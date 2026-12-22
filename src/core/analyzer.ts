// Fail-open: an analyzer error is swallowed and never propagates.

import type { Bypass, BypassCheck } from "./bypass"
import { createDebugLog, guardDebugEnabled } from "./debug"
import type { ExtractedChange } from "./diff"
import type { Finding } from "./feedback"
import type { RunTestOptions } from "../cli"
import type { HookInput, TestCheckerResult } from "../types"

const debugLog = createDebugLog("analyzer", guardDebugEnabled())

export interface AnalyzerContext {
  tool: string
  sessionID: string
  change?: ExtractedChange
  args?: Record<string, unknown>
  // False when the call carries a plugin-only bypass marker the binary cannot see.
  strip?: boolean
  bypass?: BypassCheck
}

export interface AnalyzerResult {
  // Structured findings, rendered by the shared test-guard renderer.
  findings?: Finding[]
  // Opaque message appended as-is (comment guard).
  raw?: string
  // Bypass markers to surface in a footer.
  bypasses?: Bypass[]
  // Set when the binary could not run. The guard surfaces it once per session
  // and otherwise leaves the edit alone.
  didNotRun?: string
  // Checker cleanup-pass summary (test-checker --strip), appended to the output.
  summary?: string
  // Exit-0 checker notice (for example a Withheld warning), shown once per session.
  notice?: string
}

export interface Analyzer {
  isEnabled(): boolean
  analyze(ctx: AnalyzerContext): Promise<AnalyzerResult> | AnalyzerResult
}

export async function runAnalyzer(analyzer: Analyzer, ctx: AnalyzerContext): Promise<AnalyzerResult | null> {
  try {
    if (!analyzer.isEnabled()) return null
    return await analyzer.analyze(ctx)
  } catch (err) {
    debugLog("analyzer failed (fail-open):", err)
    return null
  }
}

// Seam for the test guard's binary: a plain runner that executes the
// downloaded `test-checker` binary over a hook payload and returns its
// normalized outcome, telling "ran" apart from "did not run" so the guard can
// warn about the latter. Injectable so tests can supply a stub.
export type TestCheckerRunner = (input: HookInput, options?: RunTestOptions) => Promise<TestCheckerResult>
