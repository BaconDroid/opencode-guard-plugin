// Shared inline/file bypass markers for both guards. A prefix ("test-guard" or
// "comment-guard") selects the marker names; what a bypass suppresses stays in
// each guard's policy.

export const BYPASS_WINDOW = 2

export interface Bypass {
  kind: "allow" | "disable-file"
  line: number
  reason: string
}

export interface BypassMatchers {
  allow: RegExp
  allowReason: RegExp
  disableFile: RegExp
}

export function bypassMatchers(prefix: string | readonly string[]): BypassMatchers {
  const names = (typeof prefix === "string" ? [prefix] : prefix)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")
  return {
    allow: new RegExp(`(?:${names}):\\s*allow\\b`, "i"),
    allowReason: new RegExp(`(?:${names}):\\s*allow\\s*(.*)$`, "i"),
    disableFile: new RegExp(`(?:${names})-disable-file\\b`, "i"),
  }
}

export interface BypassScan {
  hasMarker: boolean
  fileDisabled: boolean
}

function collectBypassLines(lines: readonly string[], matchers: BypassMatchers): { notes: Bypass[]; fileDisabled: boolean } {
  const notes: Bypass[] = []
  let fileDisabled = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const allow = line.match(matchers.allowReason)
    if (allow) notes.push({ kind: "allow", line: i + 1, reason: allow[1]!.trim() })
    if (matchers.disableFile.test(line)) {
      notes.push({ kind: "disable-file", line: i + 1, reason: "" })
      fileDisabled = true
    }
  }
  return { notes, fileDisabled }
}

export function scanBypassLines(lines: readonly string[], matchers: BypassMatchers): BypassScan {
  let hasMarker = false
  let fileDisabled = false
  for (const line of lines) {
    if (matchers.allow.test(line) || matchers.disableFile.test(line)) hasMarker = true
    if (matchers.disableFile.test(line)) fileDisabled = true
  }
  return { hasMarker, fileDisabled }
}

export function scanBypass(text: string, matchers: BypassMatchers): BypassScan {
  return scanBypassLines(text.split("\n"), matchers)
}

// Lists every bypass marker in the text so it can be surfaced in a summary.
export function collectBypasses(text: string, matchers: BypassMatchers): Bypass[] {
  return collectBypassLines(text.split("\n"), matchers).notes
}

export function isFileDisabled(text: string, matchers: BypassMatchers): boolean {
  return matchers.disableFile.test(text)
}

// The two bypass tests both guards share: a file-level disable marker, and a
// per-line allow marker within its window. `notes` lists every marker. What a
// bypass suppresses (whole file vs per finding) stays in each guard's policy.
export interface BypassCheck {
  notes: Bypass[]
  fileDisabled: boolean
  covers(line: number): boolean
}

export function applyBypass(newText: string, matchers: BypassMatchers): BypassCheck {
  return applyBypassLines(newText.split("\n"), matchers)
}

export function applyBypassLines(lines: readonly string[], matchers: BypassMatchers): BypassCheck {
  const { notes, fileDisabled } = collectBypassLines(lines, matchers)
  return {
    notes,
    fileDisabled,
    covers: line => withinAllowWindowLines(lines, line, matchers),
  }
}

// True when an allow marker sits within +/-window lines of the given 1-based
// line.
export function withinAllowWindow(
  text: string,
  line: number,
  matchers: BypassMatchers,
  window = BYPASS_WINDOW,
): boolean {
  return withinAllowWindowLines(text.split("\n"), line, matchers, window)
}

function withinAllowWindowLines(
  lines: readonly string[],
  line: number,
  matchers: BypassMatchers,
  window = BYPASS_WINDOW,
): boolean {
  if (line <= 0) return false
  const from = Math.max(0, line - 1 - window)
  const to = Math.min(lines.length, line + window)
  for (let i = from; i < to; i++) if (matchers.allow.test(lines[i] ?? "")) return true
  return false
}
