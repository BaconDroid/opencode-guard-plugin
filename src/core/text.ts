const TRUNCATED_CELL = 120

export function appendSection(lines: string[], heading: string, bullets: string[], intro?: string): void {
  if (bullets.length === 0) return
  lines.push(`## ${heading}`, "")
  if (intro) lines.push(intro)
  lines.push(...bullets, "")
}

export function appendTable(
  lines: string[],
  heading: string,
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): void {
  lines.push(`## ${heading} (${rows.length})`, "")
  lines.push(`| ${headers.join(" | ")} |`)
  lines.push(`|${headers.map(() => "---").join("|")}|`)
  for (const row of rows) lines.push(`| ${row.map(escapeCell).join(" | ")} |`)
  lines.push("")
}

export function summaryFrom(text: string, marker: string): string | undefined {
  const index = text.indexOf(marker)
  if (index < 0) return undefined
  const summary = text.slice(index).trim()
  return summary.length > 0 ? summary : undefined
}

function safeCodePoint(codePoint: number): string {
  return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : "\u{FFFD}"
}

export function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => safeCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec: string) => safeCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
}

export function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, TRUNCATED_CELL)
}

export function parseXmlAttributes(attrText: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  const regex = /([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(attrText)) !== null) {
    attributes[match[1]!] = decodeXml(match[2]!)
  }
  return attributes
}
