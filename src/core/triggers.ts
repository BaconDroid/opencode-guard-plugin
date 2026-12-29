
import { DEFAULT_TRIGGER_TOOLS } from "../constants"

export function isTriggeredTool(
  triggerTools: Set<string> | undefined,
  toolLower: string,
  fallback: readonly string[] = DEFAULT_TRIGGER_TOOLS,
): boolean {
  return triggerTools ? triggerTools.has(toolLower) : fallback.includes(toolLower)
}
