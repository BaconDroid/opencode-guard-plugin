// One preimage read and one change extraction per tool call. Both guards used
// to read the same file and diff the same edit separately; they share this memo
// instead, keyed by the call id the host gives the tool invocation.

import { readFileIfExists, type ExtractedChange } from "./diff"
import { PendingCallStore } from "./pending"

interface MemoEntry {
  preimage?: { filePath: string; content: string | undefined }
  changes?: ExtractedChange[]
  disk?: { filePath: string; content: string | undefined }
}

export function callMemoKey(sessionID: string, callID: string, tool: string): string {
  return `${sessionID}\u0000${callID}\u0000${tool.toLowerCase()}`
}

export class CallMemo {
  private readonly store = new PendingCallStore<MemoEntry>()

  preimage(callID: string, filePath: string): string | undefined {
    const entry = this.entry(callID)
    if (entry.preimage?.filePath === filePath) return entry.preimage.content
    const content = readFileIfExists(filePath)
    entry.preimage = { filePath, content }
    return content
  }

  read(key: string, filePath: string): string | undefined {
    const entry = this.entry(key)
    if (entry.disk?.filePath === filePath) return entry.disk.content
    const content = readFileIfExists(filePath)
    entry.disk = { filePath, content }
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
