// Analyzer registry: one place that knows which detectors exist, when they run
// and how their results are produced. It only orchestrates; each detector keeps
// its own policy (budget, severity, rendering).
//
// Fail-open: an analyzer error is swallowed and never propagates.

import type { Bypass } from "./bypass"
import { createDebugLog, guardDebugEnabled } from "./debug"
import type { ExtractedChange } from "./diff"
import type { Finding } from "./feedback"
import type { RunTestOptions } from "../cli"
import type { HookInput, TestCheckerResult } from "../types"

const debugLog = createDebugLog("analyzer", guardDebugEnabled())

export type AnalyzerTrigger = "after" | "idle" | "on-demand"

export interface AnalyzerContext {
  tool: string
  sessionID: string
  change?: ExtractedChange
  args?: Record<string, unknown>
  // False when the call carries a plugin-only bypass marker the binary cannot see.
  strip?: boolean
}

export interface AnalyzerResult {
  // Structured findings, rendered by the shared test-guard renderer.
  findings?: Finding[]
  // Opaque message appended as-is (comment guard).
  raw?: string
  // Bypass markers to surface in a footer.
  bypasses?: Bypass[]
  // Set when the engine could not run. The guard surfaces it once per session
  // and otherwise leaves the edit alone.
  didNotRun?: string
  // True when the regex rules produced this result because the binary engine
  // could not be used, so the guard can say the fallback ran instead of
  // claiming nothing checked the change.
  fallbackUsed?: boolean
  // Message queued for the next tool call (idle analyzers).
  note?: string
  // Checker cleanup-pass summary (test-checker --strip), appended to the output.
  summary?: string
  // Exit-0 checker notice (for example a Withheld warning), shown once per session.
  notice?: string
}

export interface Analyzer {
  id: string
  trigger: AnalyzerTrigger
  isEnabled(): boolean
  analyze(ctx: AnalyzerContext): Promise<AnalyzerResult> | AnalyzerResult
}

// An analyzer whose `analyze` never returns a promise. SyncAnalyzer is
// assignable to Analyzer, so it can also be registered in an AnalyzerRegistry.
export interface SyncAnalyzer {
  id: string
  trigger: AnalyzerTrigger
  isEnabled(): boolean
  analyze(ctx: AnalyzerContext): AnalyzerResult
}

// Synchronous counterpart of AnalyzerRegistry.run, for contexts that cannot
// await (audit, CI). Fail-open: a disabled analyzer or a thrown error yields an
// empty result.
export function runAnalyzer(analyzer: SyncAnalyzer, ctx: AnalyzerContext): AnalyzerResult {
  try {
    if (!analyzer.isEnabled()) return {}
    return analyzer.analyze(ctx)
  } catch {
    return {}
  }
}

export class AnalyzerRegistry {
  private readonly analyzers: Analyzer[] = []

  register(analyzer: Analyzer): void {
    this.analyzers.push(analyzer)
  }

  forTrigger(trigger: AnalyzerTrigger): Analyzer[] {
    return this.analyzers.filter(analyzer => analyzer.trigger === trigger)
  }

  // Runs every enabled analyzer for the trigger, in registration order. A
  // disabled analyzer is skipped; an analyzer error is swallowed (fail-open)
  // and contributes no result.
  async run(trigger: AnalyzerTrigger, ctx: AnalyzerContext): Promise<AnalyzerResult[]> {
    const results: AnalyzerResult[] = []
    for (const analyzer of this.forTrigger(trigger)) {
      try {
        if (!analyzer.isEnabled()) continue
        results.push(await analyzer.analyze(ctx))
      } catch (err) {
        debugLog(`analyzer ${analyzer.id} failed (fail-open):`, err)
      }
    }
    return results
  }
}

// Seam for the test guard's binary engine: a plain runner that executes the
// downloaded `test-checker` binary over a hook payload and returns its
// normalized outcome, telling "ran" apart from "did not run" so the guard can
// warn about the latter. Injectable so tests can supply a stub.
export type TestCheckerRunner = (input: HookInput, options?: RunTestOptions) => Promise<TestCheckerResult>
