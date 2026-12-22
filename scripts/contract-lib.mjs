import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")

export function tcRepo() {
  return resolve(process.env.TC_REPO ?? join(repoRoot, "..", "test-checker"))
}

export function gitHead(repo) {
  return execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim()
}

export function runContract({ check, outputPath, generated, compare, messages }) {
  if (!check) {
    writeFileSync(outputPath, generated)
    console.log(messages.wrote)
    return
  }
  const current = JSON.parse(readFileSync(outputPath, "utf8"))
  if (!compare(current)) {
    console.error(messages.stale)
    process.exit(1)
  }
  const note = messages.note?.(current)
  if (note) console.log(note)
  console.log(messages.upToDate)
}
