// Zero-dependency validator for the plugin tuple options, used by
// `guard validate-config`.

import { asAutoFix, asCount, asFailureNotice, asLevel, asMinConfidence, asPatterns, asString, asStripPolicy, asTools } from "./config"

const SEVERITY = ["off", "warn"]

export interface ValidationResult {
  valid: boolean
  errors: string[]
}

export function validateTupleOptions(value: unknown): ValidationResult {
  const errors: string[] = []
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { valid: false, errors: ["options must be an object"] }
  }

  let options = value as Record<string, unknown>
  const guardKeys = ["comment_guard", "comment_checker", "test_guard"]
  const hasGuardKey = guardKeys.some(key => key in options)
  // A V2 plugin entry (`{ "package": ..., "options": {...} }`) validates its options object.
  if (!hasGuardKey && isRecord(options.options)) {
    if (options.package !== undefined && typeof options.package !== "string") errors.push("package must be a string")
    for (const key of Object.keys(options)) {
      if (key !== "package" && key !== "options") errors.push(`${key} is not a recognized option`)
    }
    options = options.options
  }

  const hasNestedComment = "comment_guard" in options || "comment_checker" in options
  const topLevelKeys = Object.keys(options).filter(key => !guardKeys.includes(key))
  if (!hasNestedComment && topLevelKeys.length > 0) {
    const flat: Record<string, unknown> = {}
    for (const key of topLevelKeys) flat[key] = options[key]
    validateCommentChecker(flat, "options", errors)
  } else {
    for (const key of topLevelKeys) errors.push(`${key} is not a recognized option`)
  }

  for (const key of ["comment_guard", "comment_checker"]) {
    const comment = options[key]
    if (comment !== undefined) {
      if (!isRecord(comment)) errors.push(`${key} must be an object`)
      else validateCommentChecker(comment, key, errors)
    }
  }

  const guard = options.test_guard
  if (guard !== undefined) {
    if (!isRecord(guard)) errors.push("test_guard must be an object")
    else validateTestGuard(guard, "test_guard", errors)
  }

  return { valid: errors.length === 0, errors }
}

interface OptionRule {
  invalid: (value: unknown) => boolean
  message: string
}

const OPTION_RULES: Record<string, OptionRule> = {
  enabled: { invalid: value => typeof value !== "boolean", message: "must be a boolean" },
  custom_prompt: { invalid: value => asString(value) === undefined, message: "must be a non-empty string" },
  append_prompt: { invalid: value => asString(value) === undefined, message: "must be a non-empty string" },
  max_warnings_per_file: { invalid: value => asCount(value, 0) === undefined, message: "must be an integer >= 0" },
  dedup_window_ms: { invalid: value => asCount(value, 0) === undefined, message: "must be an integer >= 0" },
  timeout_ms: { invalid: value => asCount(value, 1) === undefined, message: "must be an integer >= 1" },
  tools: {
    invalid: value => asTools(value) === undefined,
    message: "must be a string array or a comma separated string",
  },
  paths: {
    invalid: value => asPatterns(value) === undefined,
    message: "must be a string array or a comma separated string",
  },
  test_patterns: {
    invalid: value => asPatterns(value) === undefined,
    message: "must be a string array or a comma separated string",
  },
  test_command: {
    invalid: value => value !== null && asString(value) === undefined,
    message: "must be a string or null",
  },
  auto_fix: { invalid: value => asAutoFix(value) === undefined, message: "must be one of off, propose, apply" },
  strip_policy: {
    invalid: value => asStripPolicy(value) === undefined,
    message: "must be one of conservative, balanced, aggressive",
  },
  min_confidence: {
    invalid: value => asMinConfidence(value) === undefined,
    message: "must be one of low, medium, high",
  },
  failure_notice: {
    invalid: value => asFailureNotice(value) === undefined,
    message: "must be one of once, always, off",
  },
}

const PROMPT_KEYS = ["custom_prompt", "append_prompt"]
const COMMENT_KEYS = [
  "enabled",
  ...PROMPT_KEYS,
  "max_warnings_per_file",
  "dedup_window_ms",
  "timeout_ms",
  "tools",
  "paths",
  "auto_fix",
  "strip_policy",
  "min_confidence",
  "failure_notice",
]
const TEST_KEYS = [
  "enabled",
  "test_patterns",
  "test_command",
  "max_warnings_per_file",
  "dedup_window_ms",
  "tools",
  "timeout_ms",
  "auto_fix",
  "strip_policy",
  "min_confidence",
  "failure_notice",
]

function validateRules(record: Record<string, unknown>, path: string, errors: string[], keys: string[]): void {
  for (const key of keys) {
    if (record[key] === undefined) continue
    const rule = OPTION_RULES[key]!
    if (rule.invalid(record[key])) errors.push(`${path}.${key} ${rule.message}`)
  }
}

function validateCommentChecker(record: Record<string, unknown>, path: string, errors: string[]): void {
  validateRules(record, path, errors, COMMENT_KEYS)
  rejectUnknown(record, COMMENT_KEYS, path, errors)
}

function validateTestGuard(record: Record<string, unknown>, path: string, errors: string[]): void {
  validateRules(record, path, errors, TEST_KEYS)
  if (record.checks !== undefined) {
    if (!isRecord(record.checks)) errors.push(`${path}.checks must be an object`)
    else {
      for (const [rule, level] of Object.entries(record.checks)) {
        if (asLevel(level) === undefined) errors.push(`${path}.checks.${rule} must be one of ${SEVERITY.join(", ")}`)
      }
    }
  }
  validateRules(record, path, errors, PROMPT_KEYS)
  rejectUnknown(record, [...TEST_KEYS, "checks", ...PROMPT_KEYS], path, errors)
}

function rejectUnknown(record: Record<string, unknown>, known: string[], path: string, errors: string[]): void {
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) errors.push(`${path}.${key} is not a recognized option`)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}
