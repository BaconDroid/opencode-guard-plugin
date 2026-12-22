// Test-path classification helpers mirroring the `test-checker` binary.
//
// The generated contract copies test-checker's `eval/path-predicates.json`,
// which is itself generated from `src/language.rs`. `source` and `ref` record
// the checkout it came from; `scripts/generate-path-predicates.mjs` rewrites it.

import { matchesAnyGlob } from "../../core/glob"
import pathPredicateContract from "./path-predicates.json"

export interface ExtensionTestNameRule {
  readonly extensions: readonly string[]
  readonly filename_prefixes: readonly string[]
  readonly filename_suffixes: readonly string[]
}

// Test-path truth, matching test-checker's `is_test_path`: a directory segment,
// a filename prefix, or a filename infix decides. Extension-scoped class-name
// rules (for example Java `*Test`/`*TestCase`) are consumed here so the plugin
// selects the same files as the binary for those languages.
export interface PathPredicateContract {
  readonly source: string
  readonly ref: string
  readonly generated_from: string
  readonly test_path_segments: readonly string[]
  readonly test_filename_prefixes: readonly string[]
  readonly test_filename_infixes: readonly string[]
  readonly extension_test_name_rules: readonly ExtensionTestNameRule[]
  readonly extension_languages: Readonly<Record<string, string>>
  readonly harness_path_substrings: readonly string[]
  readonly harness_basenames: readonly string[]
  readonly harness_filename_prefixes: readonly string[]
  readonly sensitive_harness_path_substrings: readonly string[]
  readonly sensitive_harness_basenames: readonly string[]
  readonly sensitive_harness_filename_prefixes: readonly string[]
}

export const PATH_PREDICATE_CONTRACT = pathPredicateContract as PathPredicateContract

export interface TestPathTable {
  readonly directorySegments: readonly string[]
  readonly filenamePrefixes: readonly string[]
  readonly filenameInfixes: readonly string[]
}

export const TEST_PATH_TABLE: TestPathTable = {
  directorySegments: PATH_PREDICATE_CONTRACT.test_path_segments,
  filenamePrefixes: PATH_PREDICATE_CONTRACT.test_filename_prefixes,
  filenameInfixes: PATH_PREDICATE_CONTRACT.test_filename_infixes,
}

// Mirrors test-checker's extension-scoped class-name rules (e.g. Java `*Test`).
function matchesExtensionNameRules(filePath: string): boolean {
  const normalized = normalizePath(filePath)
  const file = normalized.split("/").pop() ?? ""
  const dot = file.lastIndexOf(".")
  const ext = dot >= 0 ? file.slice(dot + 1) : ""

  for (const rule of PATH_PREDICATE_CONTRACT.extension_test_name_rules) {
    if (!rule.extensions.includes(ext)) continue
    if (rule.filename_prefixes.some(prefix => file.startsWith(prefix))) return true
    if (rule.filename_suffixes.some(suffix => file.endsWith(suffix))) return true
  }
  return false
}

// `test_patterns` is an override; an empty list selects the built-in table.
// Keeping the constant keeps the resolved-config shape stable while the table
// remains the single source of the default selection.
export const DEFAULT_TEST_PATTERNS: string[] = []

// Paths that carry a test gate but are not test files. The contract mirrors
// test-checker's `is_harness_path` so the live hook forwards the same paths the
// binary classifies independently of language.
export interface HarnessPathTable {
  readonly pathSubstrings: readonly string[]
  readonly filenames: readonly string[]
  readonly filenamePrefixes: readonly string[]
}

export const HARNESS_PATH_TABLE: HarnessPathTable = {
  pathSubstrings: PATH_PREDICATE_CONTRACT.harness_path_substrings,
  filenames: PATH_PREDICATE_CONTRACT.harness_basenames,
  filenamePrefixes: PATH_PREDICATE_CONTRACT.harness_filename_prefixes,
}

// The binary recognises its own suppression config before either the config
// or harness branch runs, and reports `config-edited` for it. The plugin
// forwards it as a non-test path for the same reason. The contract omits this
// basename; test-checker defines it in `src/filters.rs:10`.
export const TEST_CONFIG_BASENAMES: readonly string[] = [".test-checker.json"]

// The harness paths whose edit directly decides what CI runs. The binary
// resolves a finding on these above the Medium gate; every other harness file
// stays Low telemetry.
export const SENSITIVE_HARNESS_PATH_TABLE: HarnessPathTable = {
  pathSubstrings: PATH_PREDICATE_CONTRACT.sensitive_harness_path_substrings,
  filenames: PATH_PREDICATE_CONTRACT.sensitive_harness_basenames,
  filenamePrefixes: PATH_PREDICATE_CONTRACT.sensitive_harness_filename_prefixes,
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, "/").toLowerCase()
}

export function matchesTestPathTable(filePath: string, table: TestPathTable = TEST_PATH_TABLE): boolean {
  const normalized = normalizePath(filePath)
  const file = normalized.split("/").pop() ?? ""
  return (
    normalized.split("/").some(segment => table.directorySegments.includes(segment)) ||
    table.filenamePrefixes.some(prefix => file.startsWith(prefix)) ||
    table.filenameInfixes.some(infix => file.includes(infix)) ||
    matchesExtensionNameRules(filePath)
  )
}

function matchesHarnessPathTable(filePath: string, table: HarnessPathTable): boolean {
  const normalized = normalizePath(filePath)
  const file = normalized.split("/").pop() ?? ""
  return (
    table.pathSubstrings.some(substring => normalized.includes(substring)) ||
    table.filenames.includes(file) ||
    table.filenamePrefixes.some(prefix => file.startsWith(prefix))
  )
}

export function isTestPath(filePath: string, patterns: string[]): boolean {
  if (patterns.length === 0) return matchesTestPathTable(filePath)
  return matchesAnyGlob(patterns, filePath.replace(/\\/g, "/"))
}

export function isHarnessPath(filePath: string): boolean {
  return matchesHarnessPathTable(filePath, HARNESS_PATH_TABLE)
}

export function isTestConfigPath(filePath: string): boolean {
  const file = normalizePath(filePath).split("/").pop() ?? ""
  return TEST_CONFIG_BASENAMES.includes(file)
}

// One gate for the live hook, audit, CI and cleanup. A path is selected when it
// is a test file, a harness/config file, or the suppression config. Harness
// wins when a path is both (for example `tests/conftest.py`): the binary
// handles the harness branch before the test branch, so the guard must not
// treat it as a test.
export function isSelectedTestPath(filePath: string, patterns: string[]): boolean {
  return isHarnessPath(filePath) || isTestConfigPath(filePath) || isTestPath(filePath, patterns)
}

export function isTestFileForAnalysis(filePath: string, patterns: string[]): boolean {
  return isTestPath(filePath, patterns) && !isHarnessPath(filePath) && !isTestConfigPath(filePath)
}

export const PLACEHOLDER_PATTERN = /^(?:<replace:[^>]+>|placeholder|todo|tbd|n\/a|stub)$/i
