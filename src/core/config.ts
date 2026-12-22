// Config resolution shared by the comment guard and the test guard.
//
// opencode validates its config against a fixed schema and drops unknown
// top-level keys, so `comment_checker` / `test_guard` never reach the plugin as
// config. Plugin options are therefore passed as the second element of the
// plugin tuple:
//   "plugin": [["opencode-guard-plugin", { "comment_checker": {...}, "test_guard": {...} }]]
//
// Precedence for every option: environment > tuple options > a config object
// when one is supplied.

export type Severity = "off" | "warn"

// Removal tier the checker takes on its own; mirrors `--strip-policy`, whose
// default is `balanced`.
function asEnum<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  if (typeof value !== "string") return undefined
  const normalized = value.trim().toLowerCase()
  return allowed.find(entry => entry === normalized)
}

export type StripPolicy = "conservative" | "balanced" | "aggressive"

export function asStripPolicy(value: unknown): StripPolicy | undefined {
  return asEnum<StripPolicy>(value, ["conservative", "balanced", "aggressive"])
}

export type MinConfidence = "low" | "medium" | "high"

export function asMinConfidence(value: unknown): MinConfidence | undefined {
  return asEnum<MinConfidence>(value, ["low", "medium", "high"])
}

export type FailureNotice = "once" | "always" | "off"

export function asFailureNotice(value: unknown): FailureNotice | undefined {
  return asEnum<FailureNotice>(value, ["once", "always", "off"])
}

export type AutoFix = "off" | "propose" | "apply"

export function asAutoFix(value: unknown): AutoFix | undefined {
  return asEnum<AutoFix>(value, ["off", "propose", "apply"])
}

// Options shared by both guards, resolved with the env > options > config
// precedence. Each guard extends it with its own fields.
export interface GuardBaseConfig {
  enabled: boolean
  customPrompt?: string
  appendPrompt?: string
  maxWarningsPerFile: number
  dedupWindowMs?: number
  triggerTools?: Set<string>
  timeoutMs?: number
  autoFix?: AutoFix
  stripPolicy?: StripPolicy
  minConfidence?: MinConfidence
  failureNotice?: FailureNotice
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined
}

export function asCount(value: unknown, minimum: number): number | undefined {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : Number.NaN
  return Number.isFinite(parsed) && parsed >= minimum ? Math.floor(parsed) : undefined
}

function asList(value: unknown, normalize: (entry: string) => string): string[] | undefined {
  const entries = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : undefined
  if (!entries) return undefined
  const list = entries
    .filter((entry): entry is string => typeof entry === "string")
    .map(normalize)
    .filter(entry => entry.length > 0)
  return list.length > 0 ? list : undefined
}

export function asTools(value: unknown): string[] | undefined {
  return asList(value, entry => entry.trim().toLowerCase())
}

export function asPatterns(value: unknown): string[] | undefined {
  return asList(value, entry => entry.trim())
}

export function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase()
    if (["1", "true", "yes", "on"].includes(normalized)) return true
    if (["0", "false", "no", "off"].includes(normalized)) return false
  }
  if (typeof value === "number") return value !== 0
  return fallback
}

export function asLevel(value: unknown): Severity | undefined {
  return asEnum<Severity>(value, ["off", "warn"])
}

export interface ResolveInputs {
  options?: Record<string, unknown>
  config?: Record<string, unknown>
}

// Resolves one option with the env > options > config precedence. `legacyEnvKeys`
// are consulted after the canonical env key and before the tuple options.
export function resolveOption<T>(
  coerce: (value: unknown) => T | undefined,
  envKey: string,
  key: string,
  inputs: ResolveInputs,
  legacyEnvKeys: readonly string[] = [],
): T | undefined {
  for (const candidate of [envKey, ...legacyEnvKeys]) {
    const resolved = coerce(process.env[candidate])
    if (resolved !== undefined) return resolved
  }
  return coerce(inputs.options?.[key]) ?? coerce(inputs.config?.[key])
}

export interface RuleConfigSources {
  envPrefix: string
  options?: Record<string, unknown>
  config?: Record<string, unknown>
  // Legacy rule id -> current rule ids. An explicit override on a legacy id
  // also applies to its current ids unless those were configured themselves.
  aliases?: Readonly<Record<string, readonly string[]>>
}

// Resolves a map of rule id -> severity. Defaults come from the schema; each
// rule can be overridden through TEST_GUARD_CHECK_<RULE> env, options.checks or
// config.checks.
export function resolveRuleConfig(
  schema: Record<string, Severity>,
  sources: RuleConfigSources,
): Record<string, Severity> {
  const optionsChecks = asRecord(sources.options?.checks)
  const configChecks = asRecord(sources.config?.checks)

  function explicitLevel(rule: string): Severity | undefined {
    const envKey = `${sources.envPrefix}CHECK_${rule.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`
    return (
      asLevel(process.env[envKey]) ??
      asLevel(optionsChecks?.[rule]) ??
      asLevel(configChecks?.[rule])
    )
  }

  const resolved: Record<string, Severity> = {}
  for (const [rule, fallback] of Object.entries(schema)) {
    resolved[rule] = explicitLevel(rule) ?? fallback
  }

  for (const [legacy, targets] of Object.entries(sources.aliases ?? {})) {
    const level = explicitLevel(legacy)
    if (level === undefined) continue
    for (const target of targets) {
      if (explicitLevel(target) === undefined) resolved[target] = level
    }
  }

  return resolved
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}
