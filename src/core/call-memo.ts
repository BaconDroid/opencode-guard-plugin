
import { readFileIfExists, type ExtractedChange } from "./diff"
import { PendingCallStore } from "./pending"

interface MemoEntry {
  preimages?: Map<string, string | undefined>
  changes?: ExtractedChange[]
  disks?: Map<string, string | undefined>
}

export function callMemoKey(sessionID: string, callID: string, tool: string): string {
  return `${sessionID}\u0000${callID}\u0000${tool.toLowerCase()}`
}

export class CallMemo {
  private readonly store = new PendingCallStore<MemoEntry>()

  preimage(callID: string, filePath: string): string | undefined {
    const entry = this.entry(callID)
    entry.preimages ??= new Map()
    if (entry.preimages.has(filePath)) return entry.preimages.get(filePath)
    const content = readFileIfExists(filePath)
    entry.preimages.set(filePath, content)
    return content
  }

  read(key: string, filePath: string): string | undefined {
    const entry = this.entry(key)
    entry.disks ??= new Map()
    if (entry.disks.has(filePath)) return entry.disks.get(filePath)
    const content = readFileIfExists(filePath)
    entry.disks.set(filePath, content)
    return content
  }

  changes(callID: string, derive: () => ExtractedChange[]): ExtractedChange[] {
    const entry = this.entry(callID)
    entry.changes ??= derive()
    return entry.changes
  }

  private entry(callID: string): MemoEntry {
    this.store.prune()
    const existing = this.store.get(callID)
    if (existing) return existing
    const created: MemoEntry = {}
    this.store.set(callID, created)
    return created
  }
}
