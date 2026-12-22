// Scaffolding both guards share: fail-open config resolution, the
// failed-tool check, once-per-session notices and per-call change extraction.

import { APPLY_PATCH_TOOL_NAME } from "../constants"
import { bypassMatchers, type BypassMatchers } from "./bypass"
import type { FailureNotice } from "./config"
import { extractPatchChanges, extractToolChange, type ExtractedChange } from "./diff"
import type { PendingToolCall } from "./pending"

export function outputFailed(text: string): boolean {
  return text.slice(0, 5).toLowerCase() === "error"
}

export function tryResolveConfig<T>(getter: () => T): T | undefined {
  try {
    return getter()
  } catch {
    return undefined
  }
}

export function resolveGuardConfig<T>(getResolved: () => T, fallback: T): T {
  return tryResolveConfig(getResolved) ?? fallback
}

// A notice keyed by session (or session + rule) is emitted once per process.
export class SessionOnce {
  private readonly seen = new Set<string>()

  claim(key: string): boolean {
    if (this.seen.has(key)) return false
    this.seen.add(key)
    return true
  }
}

export function extractAfterChanges(
  toolLower: string,
  metadata: unknown,
  pendingCall: PendingToolCall | undefined,
): ExtractedChange[] {
  if (toolLower === APPLY_PATCH_TOOL_NAME) return extractPatchChanges(metadata)
  if (!pendingCall) return []
  const change = extractToolChange(toolLower, pendingCall.args, pendingCall.preimage)
  return change ? [change] : []
}

// Every prefix either guard or checker can recognize. Neither binary knows the
// other side's prefix, so a marker of any kind must keep the file out of `--strip`.
export const REMOVAL_BLOCKING_MARKERS = bypassMatchers([
  "comment-guard",
  "comment-checker",
  "test-guard",
  "test-checker",
])

export function allowFailureNotice(mode: FailureNotice | undefined, claimed: SessionOnce, key: string): boolean {
  if (mode === "off") return false
  if (mode === "always") return true
  return claimed.claim(key)
}

export function textHasBypass(text: string, matchers: BypassMatchers): boolean {
  return text.split("\n").some(line => matchers.allow.test(line) || matchers.disableFile.test(line))
}

export function contentHasBypass(content: string | undefined, matchers: BypassMatchers): boolean {
  return content !== undefined && textHasBypass(content, matchers)
}

export function contentHasDisableMarker(content: string | undefined, matchers: BypassMatchers): boolean {
  return content !== undefined && content.split("\n").some(line => matchers.disableFile.test(line))
}
