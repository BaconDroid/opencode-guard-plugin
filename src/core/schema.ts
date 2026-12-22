// Zero-dependency validator for the plugin tuple options, used by
// `guard validate-config`.

import { asAutoFix, asCount, asEngine, asFailureNotice, asLevel, asMinConfidence, asPatterns, asString, asStripPolicy, asTools } from "./config"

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

function validateCommentChecker(record: Record<string, unknown>, path: string, errors: string[]): void {
  if (record.enabled !== undefined && typeof record.enabled !== "boolean") errors.push(`${path}.enabled must be a boolean`)
  for (const key of ["custom_prompt", "append_prompt"]) {
    if (record[key] !== undefined && asString(record[key]) === undefined) errors.push(`${path}.${key} must be a non-empty string`)
  }
  if (record.max_warnings_per_file !== undefined && asCount(record.max_warnings_per_file, 0) === undefined) {
    errors.push(`${path}.max_warnings_per_file must be an integer >= 0`)
  }
  if (record.dedup_window_ms !== undefined && asCount(record.dedup_window_ms, 0) === undefined) {
    errors.push(`${path}.dedup_window_ms must be an integer >= 0`)
  }
  if (record.timeout_ms !== undefined && asCount(record.timeout_ms, 1) === undefined) {
    errors.push(`${path}.timeout_ms must be an integer >= 1`)
  }
  if (record.tools !== undefined && asTools(record.tools) === undefined) {
    errors.push(`${path}.tools must be a string array or a comma separated string`)
  }
  if (record.paths !== undefined && asPatterns(record.paths) === undefined) {
    errors.push(`${path}.paths must be a string array or a comma separated string`)
  }
  if (record.auto_fix !== undefined && asAutoFix(record.auto_fix) === undefined) {
    errors.push(`${path}.auto_fix must be one of off, propose, apply`)
  }
  if (record.strip_policy !== undefined && asStripPolicy(record.strip_policy) === undefined) {
    errors.push(`${path}.strip_policy must be one of conservative, balanced, aggressive`)
  }
  if (record.min_confidence !== undefined && asMinConfidence(record.min_confidence) === undefined) {
    errors.push(`${path}.min_confidence must be one of low, medium, high`)
  }
  if (record.failure_notice !== undefined && asFailureNotice(record.failure_notice) === undefined) {
    errors.push(`${path}.failure_notice must be one of once, always, off`)
  }
  rejectUnknown(record, ["enabled", "custom_prompt", "append_prompt", "max_warnings_per_file", "dedup_window_ms", "timeout_ms", "tools", "paths", "auto_fix", "strip_policy", "min_confidence", "failure_notice"], path, errors)
}

function validateTestGuard(record: Record<string, unknown>, path: string, errors: string[]): void {
  if (record.enabled !== undefined && typeof record.enabled !== "boolean") errors.push(`${path}.enabled must be a boolean`)
  if (record.test_patterns !== undefined && asPatterns(record.test_patterns) === undefined) {
    errors.push(`${path}.test_patterns must be a string array or a comma separated string`)
  }
  if (record.test_command !== undefined && record.test_command !== null && asString(record.test_command) === undefined) {
    errors.push(`${path}.test_command must be a string or null`)
  }
  if (record.max_warnings_per_file !== undefined && asCount(record.max_warnings_per_file, 0) === undefined) {
    errors.push(`${path}.max_warnings_per_file must be an integer >= 0`)
  }
  if (record.dedup_window_ms !== undefined && asCount(record.dedup_window_ms, 0) === undefined) {
    errors.push(`${path}.dedup_window_ms must be an integer >= 0`)
  }
  if (record.tools !== undefined && asTools(record.tools) === undefined) {
    errors.push(`${path}.tools must be a string array or a comma separated string`)
  }
  if (record.engine !== undefined && asEngine(record.engine) === undefined) {
    errors.push(`${path}.engine must be one of binary, regex`)
  }
  if (record.timeout_ms !== undefined && asCount(record.timeout_ms, 1) === undefined) {
    errors.push(`${path}.timeout_ms must be an integer >= 1`)
  }
  if (record.auto_fix !== undefined && asAutoFix(record.auto_fix) === undefined) {
    errors.push(`${path}.auto_fix must be one of off, propose, apply`)
  }
  if (record.strip_policy !== undefined && asStripPolicy(record.strip_policy) === undefined) {
    errors.push(`${path}.strip_policy must be one of conservative, balanced, aggressive`)
  }
  if (record.min_confidence !== undefined && asMinConfidence(record.min_confidence) === undefined) {
    errors.push(`${path}.min_confidence must be one of low, medium, high`)
  }
  if (record.failure_notice !== undefined && asFailureNotice(record.failure_notice) === undefined) {
    errors.push(`${path}.failure_notice must be one of once, always, off`)
  }
  if (record.checks !== undefined) {
    if (!isRecord(record.checks)) errors.push(`${path}.checks must be an object`)
    else {
      for (const [rule, level] of Object.entries(record.checks)) {
        if (asLevel(level) === undefined) errors.push(`${path}.checks.${rule} must be one of ${SEVERITY.join(", ")}`)
      }
    }
  }
  if (record.custom_prompt !== undefined && asString(record.custom_prompt) === undefined) {
    errors.push(`${path}.custom_prompt must be a non-empty string`)
  }
  if (record.append_prompt !== undefined && asString(record.append_prompt) === undefined) {
    errors.push(`${path}.append_prompt must be a non-empty string`)
  }
  if (record.mutation !== undefined) {
    if (!isRecord(record.mutation)) errors.push(`${path}.mutation must be an object`)
    else validateMutation(record.mutation, `${path}.mutation`, errors)
  }
  if (record.parser !== undefined) {
    if (!isRecord(record.parser)) errors.push(`${path}.parser must be an object`)
    else validateParser(record.parser, `${path}.parser`, errors)
  }
  rejectUnknown(
    record,
    [
      "enabled",
      "test_patterns",
      "test_command",
      "checks",
      "max_warnings_per_file",
      "dedup_window_ms",
      "custom_prompt",
      "append_prompt",
      "tools",
      "engine",
      "mutation",
      "parser",
      "timeout_ms",
      "auto_fix",
      "strip_policy",
      "min_confidence",
      "failure_notice",
    ],
    path,
    errors,
  )
}

function validateMutation(record: Record<string, unknown>, path: string, errors: string[]): void {
  if (record.enabled !== undefined && typeof record.enabled !== "boolean") errors.push(`${path}.enabled must be a boolean`)
  if (record.command !== undefined && asString(record.command) === undefined) errors.push(`${path}.command must be a non-empty string`)
  if (record.timeout_ms !== undefined && asCount(record.timeout_ms, 1) === undefined) {
    errors.push(`${path}.timeout_ms must be an integer >= 1`)
  }
  rejectUnknown(record, ["enabled", "command", "timeout_ms"], path, errors)
}

function validateParser(record: Record<string, unknown>, path: string, errors: string[]): void {
  if (record.enabled !== undefined && typeof record.enabled !== "boolean") errors.push(`${path}.enabled must be a boolean`)
  if (record.command !== undefined && asString(record.command) === undefined) errors.push(`${path}.command must be a non-empty string`)
  if (record.timeout_ms !== undefined && asCount(record.timeout_ms, 1) === undefined) {
    errors.push(`${path}.timeout_ms must be an integer >= 1`)
  }
  rejectUnknown(record, ["enabled", "command", "timeout_ms"], path, errors)
}

function rejectUnknown(record: Record<string, unknown>, known: string[], path: string, errors: string[]): void {
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) errors.push(`${path}.${key} is not a recognized option`)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}
