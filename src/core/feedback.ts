
import type { Severity } from "./config"

export const TEST_GUARD_MARKER = "<!-- opencode-test-guard -->"

export interface Finding {
  rule: string
  filePath: string
  line: number
  message: string
  severity: Severity
  excerpt: string
  confidence?: string
}

export interface FeedbackOptions {
  customPrompt?: string
  appendPrompt?: string
}

export const DEFAULT_CUSTOM_PROMPT =
  "TEST QUALITY DETECTED:\n{{findings}}\n\nFix the cause, do not weaken the test."

function truncateExcerpt(excerpt: string, max: number): string {
  const oneLine = excerpt.replace(/\s+/g, " ").trim()
  return oneLine.length > max ? `${oneLine.slice(0, Math.max(0, max - 1))}…` : oneLine
}

export function formatFindings(findings: Finding[]): string {
  return findings
    .map(finding => {
      const location = `${finding.filePath}:${finding.line}`
      const confidence = finding.confidence ? ` (confidence: ${finding.confidence})` : ""
      return `- [${finding.severity}] ${finding.rule} (${location}): ${finding.message}${confidence}\n  > ${truncateExcerpt(finding.excerpt, 80)}`
    })
    .join("\n")
}

export function renderFeedback(findings: Finding[], options: FeedbackOptions = {}): string {
  if (findings.length === 0) return ""
  const body = formatFindings(findings)
  const template = options.customPrompt?.includes("{{findings}}")
    ? options.customPrompt
    : DEFAULT_CUSTOM_PROMPT
  const rendered = template.replace(/\{\{findings\}\}/g, body)
  return options.appendPrompt ? `${rendered}\n\n${options.appendPrompt}` : rendered
}

export function appendGuardMessage(output: { output: string }, message: string, marker?: string): void {
  if (message.length === 0) return
  if (marker && output.output.includes(marker)) return
  output.output += marker ? `\n\n${marker}\n${message}` : `\n\n${message}`
}

export function didNotRunMessage(tool: string, reason: string): string {
  return `${tool} did not run — nothing checked this write.\n${reason}`
}

export function appendFeedback(output: { output: string }, message: string): void {
  appendGuardMessage(output, message, TEST_GUARD_MARKER)
}
