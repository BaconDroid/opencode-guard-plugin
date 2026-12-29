
import type { AnalyzerResult } from "./analyzer"
import type { Bypass } from "./bypass"
import { renderFeedback, type Finding } from "./feedback"

export interface RenderOptions {
  customPrompt?: string
  appendPrompt?: string
}

export function formatBypassNote(filePath: string, bypass: Bypass): string {
  return `${filePath}:${bypass.line} ${bypass.kind}${bypass.reason ? ` (${bypass.reason})` : ""}`
}

export function renderBypassFooter(title: string, entries: string[]): string {
  return `${title}:\n${entries.map(entry => `- ${entry}`).join("\n")}`
}

export function renderAnalyzerResults(results: AnalyzerResult[], options: RenderOptions = {}): string {
  try {
    const findings: Finding[] = []
    const raws: string[] = []
    for (const result of results) {
      if (result.findings) findings.push(...result.findings)
      if (result.raw) raws.push(result.raw)
    }
    if (findings.length > 0) return renderFeedback(findings, options)
    if (raws.length === 0) return ""
    const raw = raws.join("\n\n")
    return options.appendPrompt ? `${raw}\n\n${options.appendPrompt}` : raw
  } catch {
    return ""
  }
}
