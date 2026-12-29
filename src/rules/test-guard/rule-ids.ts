import type { Severity } from "../../core/config"
import binaryRuleIds from "./binary-rule-ids.json"

export interface BinaryRuleIdTable {
  source: string
  ref: string
  rules: string[]
}

export const BINARY_RULE_ID_TABLE = binaryRuleIds as BinaryRuleIdTable
export const BINARY_RULE_IDS: readonly string[] = BINARY_RULE_ID_TABLE.rules

export function buildRuleChecks(): Record<string, Severity> {
  const checks: Record<string, Severity> = {}
  for (const id of BINARY_RULE_IDS) checks[id] = "warn"
  return checks
}

export const LEGACY_RULE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "skip-focus-added": ["skip-added", "focus-added"],
  "tautological-assertion": ["tautological-assertion", "constant-assertion"],
  "matcher-loosened": ["weakened-assertion"],
  "empty-test": ["gutted-test"],
  "forced-success": ["gate-weakened"],
  "expected-from-sut": ["expected-copied-from-actual"],
  "weakened-config": ["gate-weakened", "harness-edited"],
}

export const DEFAULT_RULE_SEVERITY: Severity = "warn"

export interface RuleSeverityResolution {
  severity: Severity
  known: boolean
}

const KNOWN_RULE_IDS = new Set<string>([
  ...BINARY_RULE_IDS,
  ...Object.keys(LEGACY_RULE_ALIASES),
  ...Object.values(LEGACY_RULE_ALIASES).flat(),
])

export function resolveRuleSeverity(
  checks: Record<string, Severity>,
  ruleId: string,
): RuleSeverityResolution {
  const exact = checks[ruleId]
  if (exact !== undefined) return { severity: exact, known: true }

  for (const [legacy, targets] of Object.entries(LEGACY_RULE_ALIASES)) {
    if (!targets.includes(ruleId)) continue
    const aliased = checks[legacy]
    if (aliased !== undefined) return { severity: aliased, known: true }
  }

  return { severity: DEFAULT_RULE_SEVERITY, known: KNOWN_RULE_IDS.has(ruleId) }
}
