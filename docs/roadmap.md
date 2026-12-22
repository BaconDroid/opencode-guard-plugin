# Roadmap

Planned work, in blocks. Each block is independently shippable; entries inside a
block are ordered. Status is `now`, `next` or `later`. Finished work leaves this
file.

The Rust guard binaries own their own roadmaps (`comment-checker/docs/roadmap.md`,
`test-checker/docs/roadmap.md`). This file covers the plugin only plus the
cross-repo entries in Block F.

## Block A - Guard surface

| # | Item | Status |
|:-:|:-----|:------|
| A5 | A shared before/after factory is not worth it: lifecycle, memo, budget, bypass, diff, feedback and result-pipeline are already shared, and the remaining difference is each guard's deliberate policy (raw comment output vs structured finding + marker). Revisit only if a third guard appears. | later |

## Block B - Analyzers

| # | Item | Status |
|:-:|:-----|:------|
| B2 | `test_guard.test_command` is reported but never executed; executing it would make the guard a runner, contrary to the advisory constraint. Keep reporting unless the stance changes. | later |

## Block C - Packaging and startup

| # | Item | Status |
|:-:|:-----|:------|
| C3 | `downloadTestChecker` is only called by tests (the dead `downloadCommentChecker`, test-only `isSensitiveHarnessPath`/`getTestCheckerVersion` are gone; `splitPatch`/`toPatchEntries` are unexported). Keep it as the public downloader entry. | later |

## Block D - Efficiency (live hook)

| # | Item | Status |
|:-:|:-----|:------|
| D3 | Run the two guards' after-hooks concurrently is not worth it now: both append to the same `output.output` and read it for failure detection, and the memo is synchronous. Precondition: guards return messages for one ordered merge. | later |

## Block E - Auto-fix (opt-in)

| # | Item | Status |
|:-:|:-----|:------|
| E4 | A `guard-strip` subcommand for the host `formatter` slot is parked: a formatter runs without the hook's change context, marker gate or tuple opt-in, and comment-checker's strip reads the whole file. Preconditions: an opt-in readable by the CLI and defined ordering against other formatters. | later |
| E5 | Pre-write arg rewriting (`--strip-content`) is parked: it reverses the advisory contract, needs per-tool transforms (`write`/`edit`/`apply_patch`, not just whole-file stdin), and depends on F1 with a capability probe. | later |

## Block F - Cross-repo prerequisites (binary roadmaps)

The plugin cannot do these alone; they land in `comment-checker` and
`test-checker` first, in the same parity wave.

| # | Item | Status |
|:-:|:-----|:------|
| F1 | `--strip-content`: read the hook payload, write the stripped content to stdout. Only needed if E5 is chosen; the edit/patch contract needs defining first. | later |
| F8 | Comment judgment: a doc comment is spared only when its text carries contract markup (`@param`, `# Safety`, `Args:` ...); a plain Rust `///` or TS `/** */` doc with no markup still reads as `unnecessary-comment` (`is_public_api_doc`, `comment-checker/src/filters.rs:489-496`). Sparing exported docs without markup needs AST export visibility. | next |
| F9 | Comment judgment: consecutive line-comment lines are reported one `<comment>` each, which inflates the volume reason; block comments are already one node and `///` blocks are grouped. Group consecutive line comments. | later |
| F11 | Release alignment: keep the plugin fallback version and README release notes in step with the latest binary release. Done for 0.11.0 / 0.6.0; the next binary release carries a version check in `scripts/generate-*.mjs` (fail when `COMMENT_CHECKER_FALLBACK_VERSION` < latest tag) if it is automated later. | done |
