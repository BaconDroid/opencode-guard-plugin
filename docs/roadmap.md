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
| A3 | Optional `failure_notice: "once" \| "always" \| "off"` for did-not-run and analyzer-failure notices (the silent analyzer catch now logs, the unknown-rule notice is deduped). | later |
| A5 | A shared before/after factory is not worth it: lifecycle, memo, budget, bypass, diff, feedback and result-pipeline are already shared, and the remaining difference is each guard's deliberate policy (raw comment output vs structured finding + marker). Revisit only if a third guard appears or D5 forces it. | later |

## Block B - Analyzers

| # | Item | Status |
|:-:|:-----|:------|
| B2 | `test_guard.test_command` is reported but never executed; executing it would make the guard a runner, contrary to the advisory constraint. Keep reporting unless the stance changes. | later |

## Block C - Packaging and startup

| # | Item | Status |
|:-:|:-----|:------|
| C2 | Shared low-level helpers: XML entity decode (`cli.ts` and `audit.ts` copies differ on numeric entities), `escapeCell`/relative display (`audit.ts`, `cleanup.ts`), text read, line locator. | next |
| C3 | Unexport or remove the test-only/dead surface: `isSensitiveHarnessPath` is test-only, `downloadCommentChecker` has no caller, `downloadTestChecker`/`getTestCheckerVersion` only tests; `splitPatch`/`toPatchEntries` are used at runtime and only need to be unexported. | next |

## Block D - Efficiency (live hook)

| # | Item | Status |
|:-:|:-----|:------|
| D2 | Cache the post-change disk read and the marker flags once per call in `CallMemo`; today `fileHasBypass` and `fileHasDisableMarker` each read the file again. | next |
| D3 | Run the two guards' after-hooks concurrently is not worth it now: both append to the same `output.output` and read it for failure detection, and the memo is synchronous. Precondition: guards return messages for one ordered merge. | later |

## Block E - Auto-fix (opt-in)

| # | Item | Status |
|:-:|:-----|:------|
| E2 | Align the deletion scope: comment-checker `--strip` re-analyses the whole on-disk file while test-checker strips from the change's findings; with a broad `remove` entry a comment edit can delete unrelated approved comments elsewhere in the file. Decide one scope (binary change or a plugin gate) and document it in both READMEs; the plugin `propose` claim for tests follows E1. | next |
| E4 | A `guard-strip` subcommand for the host `formatter` slot is parked: a formatter runs without the hook's change context, marker gate or tuple opt-in, and comment-checker's strip reads the whole file. Preconditions: fail-closed approvals (F4), F3 markers, an opt-in readable by the CLI, and defined ordering against other formatters. | later |
| E5 | Pre-write arg rewriting (`--strip-content`) is parked: it reverses the advisory contract, needs per-tool transforms (`write`/`edit`/`apply_patch`, not just whole-file stdin), and depends on F1 with a capability probe. | later |

## Block F - Cross-repo prerequisites (binary roadmaps)

The plugin cannot do these alone; they land in `comment-checker` and
`test-checker` first, in the same parity wave.

| # | Item | Status |
|:-:|:-----|:------|
| F1 | `--strip-content`: read the hook payload, write the stripped content to stdout. Only needed if E5 is chosen; the edit/patch contract needs defining first. | later |
| F2 | `COMMENT_CHECKER_MIN_CONFIDENCE` env fallback in comment-checker (the flag works and is documented). | next |
| F3 | Marker vocabulary shared through the parity-locked `engine.rs`: one "any guard/checker marker blocks strip" predicate honouring `comment-guard`, `comment-checker`, `test-guard`, `test-checker` on the strip path only; do not widen each checker's own allow-marker parser. The plugin already blocks such files. | next |
| F7 | Surface test-checker's exit-0 "Withheld: ... not a clean pass" notice (findings exist but the floor hid them); the plugin treats exit 0 as clean. Show it once per session or behind a config flag. | next |
| F8 | Comment judgment: a doc comment is spared only when its text carries contract markup (`@param`, `# Safety`, `Args:` ...); a plain Rust `///` or TS `/** */` doc with no markup still reads as `unnecessary-comment` (`is_public_api_doc`, `comment-checker/src/filters.rs:489-496`). Sparing exported docs without markup needs AST export visibility. | next |
| F9 | Comment judgment: consecutive line-comment lines are reported one `<comment>` each, which inflates the volume reason; block comments are already one node and `///` blocks are grouped. Group consecutive line comments. | later |
| F10 | Test judgment: `test-removed`/`assertion-removed` are demoted to Low by the >40% refactor threshold (`detector.rs:595-626`); visible at `min_confidence: low`, but a real deletion reads clean at the default `medium`. Reconsider the demotion. | next |
