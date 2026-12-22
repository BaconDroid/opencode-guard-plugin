import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"

const CONFIG_FILE = ".comment-checker.json"

function gitRoot(filePath: string): string | undefined {
  let dir = dirname(filePath)
  for (;;) {
    if (existsSync(join(dir, ".git"))) return dir
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

function validRemoveEntry(entry: unknown): boolean {
  if (!entry || typeof entry !== "object") return false
  const record = entry as { glob?: unknown; reasons?: unknown; rules?: unknown; reason?: unknown }
  const reasons = record.reasons ?? record.rules
  return (
    typeof record.glob === "string" &&
    record.glob.trim() !== "" &&
    typeof record.reason === "string" &&
    record.reason.trim() !== "" &&
    Array.isArray(reasons) &&
    reasons.some(reason => typeof reason === "string" && reason.trim() !== "")
  )
}

// The comment-checker binary treats a repo without a `remove` list as approving
// every removal. The guard only delegates a removal pass once the repo has at
// least one valid approval entry; the binary then matches it per file and reason.
export function hasRemovalApproval(filePath: string): boolean {
  const root = gitRoot(filePath)
  if (!root) return false
  try {
    const parsed = JSON.parse(readFileSync(join(root, CONFIG_FILE), "utf8")) as { remove?: unknown }
    return Array.isArray(parsed.remove) && parsed.remove.some(validRemoveEntry)
  } catch {
    return false
  }
}
