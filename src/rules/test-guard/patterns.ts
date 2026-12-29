
import { matchesAnyGlob } from "../../core/glob"
import pathPredicateContract from "./path-predicates.json"

export interface ExtensionTestNameRule {
  readonly extensions: readonly string[]
  readonly filename_prefixes: readonly string[]
  readonly filename_suffixes: readonly string[]
}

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

function matchesExtensionNameRules(filePath: string): boolean {
  const normalized = normalizePath(filePath)
  const file = normalized.split("/").pop() ?? ""
  const dot = file.lastIndexOf(".")
  const ext = dot >= 0 ? file.slice(dot + 1) : ""
  const stem = dot >= 0 ? file.slice(0, dot) : file

  for (const rule of PATH_PREDICATE_CONTRACT.extension_test_name_rules) {
    if (!rule.extensions.includes(ext)) continue
    if (rule.filename_prefixes.some(prefix => stem.startsWith(prefix))) return true
    if (rule.filename_suffixes.some(suffix => stem.endsWith(suffix))) return true
  }
  return false
}

export const DEFAULT_TEST_PATTERNS: string[] = []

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

export const TEST_CONFIG_BASENAMES: readonly string[] = [".test-checker.json"]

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

export function isSelectedTestPath(filePath: string, patterns: string[]): boolean {
  return isHarnessPath(filePath) || isTestConfigPath(filePath) || isTestPath(filePath, patterns)
}

export function isTestFileForAnalysis(filePath: string, patterns: string[]): boolean {
  return isTestPath(filePath, patterns) && !isHarnessPath(filePath) && !isTestConfigPath(filePath)
}

export const PLACEHOLDER_PATTERN = /^(?:<replace:[^>]+>|placeholder|todo|tbd|n\/a|stub)$/i
