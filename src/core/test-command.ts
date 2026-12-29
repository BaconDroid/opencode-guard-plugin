
import { join } from "node:path"
import { readFileIfExists } from "./diff"

const CANDIDATES: Array<{ file: string; contains?: string; command: string }> = [
  { file: "pytest.ini", command: "pytest" },
  { file: "pyproject.toml", contains: "[tool.pytest", command: "pytest" },
  { file: "go.mod", command: "go test ./..." },
  { file: "Cargo.toml", command: "cargo test" },
  { file: "pom.xml", command: "mvn test" },
  { file: "build.gradle", command: "gradle test" },
  { file: "build.gradle.kts", command: "gradle test" },
]

export function detectTestCommand(directory: string): string | null {
  const packageJson = readFileIfExists(join(directory, "package.json"))
  if (packageJson) {
    try {
      const parsed = JSON.parse(packageJson) as { scripts?: Record<string, unknown> }
      const test = parsed.scripts?.test
      if (typeof test === "string" && test.trim().length > 0) {
        return test.trim()
      }
    } catch {
    }
  }

  for (const candidate of CANDIDATES) {
    const content = readFileIfExists(join(directory, candidate.file))
    if (content === undefined) continue
    if (candidate.contains && !content.includes(candidate.contains)) continue
    return candidate.command
  }

  return null
}
