export const COMMENT_CHECKER_EVENT = "PostToolUse"

export const APPLY_PATCH_TOOL_NAME = "apply_patch"

export const DEFAULT_TRIGGER_TOOLS = ["write", "edit", "apply_patch"]

export const DEFAULT_CLI_TIMEOUT_MS = 5_000

// Shared dedup window for both guards: a repeat warning about the same
// file/rule within this window is suppressed.
export const DEFAULT_DEDUP_WINDOW_MS = 30_000

export const COMMENT_CHECKER_BINARY_NAME = process.platform === "win32" ? "comment-checker.exe" : "comment-checker"

export const COMMENT_CHECKER_FALLBACK_VERSION = "0.11.0"

// Older comment-checker strips unconditionally and older test-checker predates --strip-policy/--propose.
export const REMOVAL_MIN_VERSIONS = {
  "comment-checker": "0.11.0",
  "test-checker": "0.5.0",
} as const
