#!/usr/bin/env node
// Regenerates src/rules/tests/path-predicates.json from the test-checker contract.
//
// The test-checker binary is the source of truth for the test/harness path
// predicates. Its committed `eval/path-predicates.json` is generated from the
// Rust tables in `src/language.rs`, so this script copies that contract and
// records the checkout it came from. Point TC_REPO at a current checkout when
// ../test-checker is stale/missing:
//
//   TC_REPO=/path/to/test-checker node scripts/generate-path-predicates.mjs
//   TC_REPO=/path/to/test-checker node scripts/generate-path-predicates.mjs --check
//
// `--check` compares the predicate body; the recorded `ref` is provenance
// only, so a sibling commit that leaves the tables intact is not drift.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { gitHead, repoRoot, runContract, tcRepo } from "./contract-lib.mjs"

const contractPath = join(tcRepo(), "eval", "path-predicates.json")
const outputPath = join(repoRoot, "src", "rules", "tests", "path-predicates.json")

const ARRAY_FIELDS = [
  "test_path_segments",
  "test_filename_prefixes",
  "test_filename_infixes",
  "extension_test_name_rules",
  "harness_path_substrings",
  "harness_basenames",
  "harness_filename_prefixes",
  "sensitive_harness_path_substrings",
  "sensitive_harness_basenames",
  "sensitive_harness_filename_prefixes",
]

export function parsePathPredicateContract(text) {
  const contract = JSON.parse(text)
  if (contract.generated_from !== "src/language.rs") {
    throw new Error(`unexpected contract origin: ${JSON.stringify(contract.generated_from)}`)
  }
  for (const field of ARRAY_FIELDS) {
    if (!Array.isArray(contract[field])) throw new Error(`contract field \`${field}\` is not an array`)
  }
  for (const [index, rule] of contract.extension_test_name_rules.entries()) {
    for (const field of ["extensions", "filename_prefixes", "filename_suffixes"]) {
      if (!Array.isArray(rule[field])) {
        throw new Error(`extension_test_name_rules[${index}].${field} is not an array`)
      }
    }
  }
  const languages = contract.extension_languages
  if (typeof languages !== "object" || languages === null || Array.isArray(languages)) {
    throw new Error("contract field `extension_languages` is not an object")
  }
  for (const [extension, language] of Object.entries(languages)) {
    if (!extension.startsWith(".") || typeof language !== "string" || language.length === 0) {
      throw new Error(
        `extension_languages[${JSON.stringify(extension)}] is not an extension to language pair`,
      )
    }
  }
  return contract
}

const contract = parsePathPredicateContract(readFileSync(contractPath, "utf8"))
const ref = gitHead(tcRepo())
const generated = `${JSON.stringify({ source: "BaconDroid/test-checker", ref, ...contract }, null, 2)}\n`

function contractBody(value) {
  const { source, ref, ...body } = value
  return body
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
  }
  return value
}

runContract({
  check: process.argv.includes("--check"),
  outputPath,
  generated,
  compare(current) {
    return (
      JSON.stringify(canonical(contractBody(current))) === JSON.stringify(canonical(contractBody(contract)))
    )
  },
  messages: {
    stale:
      `path-predicate contract is stale: ${outputPath} does not match ${contractPath} (${ref}). ` +
      "Run `npm run rules:path-predicates` and commit the result.",
    note: current =>
      current.ref !== ref
        ? `note: recorded ref ${current.ref}, sibling at ${ref}; content matches`
        : undefined,
    upToDate: `path-predicate contract is up to date (${ref})`,
    wrote: `wrote path predicates from ${contractPath} (${ref}) to ${outputPath}`,
  },
})
