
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
  strip?: boolean
  bypass?: BypassCheck
}

export interface AnalyzerResult {
  findings?: Finding[]
  raw?: string
  bypasses?: Bypass[]
  didNotRun?: string
  summary?: string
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

export type TestCheckerRunner = (input: HookInput, options?: RunTestOptions) => Promise<TestCheckerResult>
