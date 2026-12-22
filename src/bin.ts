#!/usr/bin/env bun
// opencode-guard-plugin CLI: CI parity and config validation.
//
//   opencode-guard-plugin guard check [--diff (ignored)] [--base <rev>] [--scope tests|comments|both] [--json] [--include-advisory]
//   opencode-guard-plugin guard validate-config [file]
//   opencode-guard-plugin guard audit [--scope comments|tests|both] [--paths a,b] [--json]
//   opencode-guard-plugin guard cleanup [--strip-policy <tier>] [--paths a,b] [--propose|--dry-run]

import { readFileSync } from "node:fs"
import { runCommentDiffCheck, runDiffCheck } from "./core/ci"
import { asStripPolicy } from "./core/config"
import { validateTupleOptions } from "./core/schema"
import { runAudit } from "./audit"
import { runCleanup } from "./cleanup"

interface ParsedArgs {
  positionals: string[]
  flags: Record<string, string | boolean>
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = []
  const flags: Record<string, string | boolean> = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg.startsWith("--")) {
      const [key, inline] = arg.slice(2).split("=")
      if (inline !== undefined) flags[key!] = inline
      else if (argv[i + 1] && !argv[i + 1]!.startsWith("--")) {
        flags[key!] = argv[i + 1]!
        i += 1
      } else flags[key!] = true
    } else {
      positionals.push(arg)
    }
  }
  return { positionals, flags }
}

function validateConfigFile(parsed: unknown): ReturnType<typeof validateTupleOptions> {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return validateTupleOptions(parsed)
  const record = parsed as Record<string, unknown>
  if (Array.isArray(record.plugins)) {
    const errors: string[] = []
    for (const key of Object.keys(record)) {
      if (key !== "$schema" && key !== "plugins") errors.push(`${key} is not a recognized option`)
    }
    const entries = record.plugins.filter(
      (entry): entry is { package?: unknown; options?: unknown } =>
        Boolean(entry) && typeof entry === "object" && !Array.isArray(entry) &&
        String((entry as { package?: unknown }).package ?? "").includes("opencode-guard-plugin"),
    )
    if (entries.length === 0) errors.push("no plugins entry for opencode-guard-plugin")
    for (const entry of entries) {
      const result = validateTupleOptions({ package: entry.package, options: entry.options ?? {} })
      errors.push(...result.errors)
    }
    return { valid: errors.length === 0, errors }
  }
  return validateTupleOptions(parsed)
}

function parseScope(parsed: ParsedArgs, fallback: "tests" | "both"): "comments" | "tests" | "both" | undefined {
  const scope = (parsed.flags.scope as string | undefined) ?? fallback
  if (scope === "tests" || scope === "comments" || scope === "both") return scope
  process.stderr.write(
    fallback === "tests" ? "--scope must be tests, comments or both\n" : "--scope must be comments, tests or both\n",
  )
  return undefined
}

function validateConfigCommand(path: string | undefined): number {
  let raw: string
  try {
    raw = path ? readFileSync(path, "utf8") : readFileSync(0, "utf8")
  } catch (err) {
    process.stderr.write(`cannot read config: ${err instanceof Error ? err.message : String(err)}\n`)
    return 2
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    process.stderr.write(`config is not valid JSON: ${err instanceof Error ? err.message : String(err)}\n`)
    return 2
  }

  const result = validateConfigFile(parsed)
  if (result.valid) {
    process.stdout.write("config is valid\n")
    return 0
  }
  process.stderr.write(`config has ${result.errors.length} error(s):\n`)
  for (const error of result.errors) process.stderr.write(`  - ${error}\n`)
  return 1
}

async function auditCommand(parsed: ParsedArgs): Promise<number> {
  const scope = parseScope(parsed, "both")
  if (!scope) return 2
  const paths = typeof parsed.flags.paths === "string" ? parsed.flags.paths.split(",").map(p => p.trim()).filter(Boolean) : undefined
  const format = parsed.flags.json ? "json" : "markdown"
  const output = await runAudit({
    scope,
    paths,
    format,
    includeAdvisory: Boolean(parsed.flags["include-advisory"]),
    directory: process.cwd(),
    getConfig: () => ({
      enabled: true,
      testPatterns: [],
      checks: {},
      maxWarningsPerFile: 0,
    }),
  })
  process.stdout.write(`${output}\n`)
  return 0
}

async function cleanupCommand(parsed: ParsedArgs): Promise<number> {
  const flag = typeof parsed.flags["strip-policy"] === "string" ? parsed.flags["strip-policy"] : undefined
  const policy = flag ?? process.env.TEST_GUARD_STRIP_POLICY
  const stripPolicy = policy === undefined ? "balanced" : asStripPolicy(policy)
  if (stripPolicy === undefined) {
    process.stderr.write("--strip-policy must be conservative, balanced or aggressive\n")
    return 2
  }
  const paths =
    typeof parsed.flags.paths === "string"
      ? parsed.flags.paths.split(",").map(p => p.trim()).filter(Boolean)
      : undefined
  const propose = Boolean(parsed.flags.propose) || Boolean(parsed.flags["dry-run"])
  const output = await runCleanup({
    directory: process.cwd(),
    testPatterns: [],
    stripPolicy,
    ...(paths && paths.length > 0 ? { paths } : {}),
    ...(propose ? { propose: true } : {}),
  })
  process.stdout.write(`${output}\n`)
  return 0
}

async function checkCommand(parsed: ParsedArgs): Promise<number> {
  const base = typeof parsed.flags.base === "string" ? parsed.flags.base : "HEAD"
  const scope = parseScope(parsed, "tests")
  if (!scope) return 2
  const format = parsed.flags.json ? "json" : "markdown"
  const includeAdvisory = Boolean(parsed.flags["include-advisory"])

  const parts: string[] = []
  let failed = false

  if (scope === "tests" || scope === "both") {
    const result = await runDiffCheck({ directory: process.cwd(), base, includeAdvisory, format })
    parts.push(result.output)
    if (result.findings.length > 0) failed = true
  }

  if (scope === "comments" || scope === "both") {
    const result = await runCommentDiffCheck({ directory: process.cwd(), base, format })
    parts.push(result.output)
    if (result.count > 0) failed = true
  }

  process.stdout.write(`${parts.join("\n\n")}\n`)
  return failed ? 1 : 0
}

function usage(): void {
  process.stdout.write(
    [
      "opencode-guard-plugin guard <command>",
      "",
      "  check [--diff (ignored)] [--base <rev>] [--scope tests|comments|both] [--json] [--include-advisory]",
      "  validate-config [file]",
      "  audit [--scope comments|tests|both] [--paths a,b] [--json] [--include-advisory]",
      "  cleanup [--strip-policy conservative|balanced|aggressive] [--paths a,b] [--propose|--dry-run]",
      "",
    ].join("\n"),
  )
}

async function main(argv: string[]): Promise<number> {
  const [group, command, ...rest] = argv
  if (group !== "guard") {
    usage()
    return group ? 2 : 0
  }

  const parsed = parseArgs(rest)
  switch (command) {
    case "check":
      return checkCommand(parsed)
    case "validate-config":
      return validateConfigCommand(parsed.positionals[0])
    case "audit":
      return auditCommand(parsed)
    case "cleanup":
      return cleanupCommand(parsed)
    default:
      usage()
      return command ? 2 : 0
  }
}

main(process.argv.slice(2))
  .then(code => {
    process.exitCode = code
  })
  .catch(err => {
    process.stderr.write(`guard failed: ${err instanceof Error ? err.message : String(err)}\n`)
    process.exitCode = 3
  })
