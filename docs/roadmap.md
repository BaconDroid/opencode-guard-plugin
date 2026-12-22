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
| A1 | One option contract: schema validation (`validateTupleOptions`) and `resolveGuardBase` read the same option table, and validation also covers the flat top-level comment-guard form and the `{ package, options }` wrapper shape (today both validate vacuously). | next |
| A2 | Canonicalise V2 tool aliases on the env path too (`COMMENT_GUARD_TOOLS=patch` maps to `apply_patch`); today only tuple options are canonicalised. | next |
| A3 | Surface silently swallowed analyzer errors and dedupe the unknown-rule-id notice (two module-level sets; analyzer exceptions are not logged at all in `AnalyzerRegistry.run`); an optional `failure_notice: "once" \| "always" \| "off"` is polish after that. | next |
| A4 | One `GUARD_DEBUG` replaces `COMMENT_CHECKER_DEBUG`, which today turns on both guards' debug logs; keep the old names as aliases. | next |
| A5 | A shared before/after factory is not worth it: lifecycle, memo, budget, bypass, diff, feedback and result-pipeline are already shared, and the remaining difference is each guard's deliberate policy (raw comment output vs structured finding + marker). Revisit only if a third guard appears or D5 forces it. | later |

## Block B - Analyzers

| # | Item | Status |
|:-:|:-----|:------|
| B1 | `test_command` is detected eagerly at setup; detect it lazily in audit only. | next |
| B2 | `test_guard.test_command` is reported but never executed; executing it would make the guard a runner, contrary to the advisory constraint. Keep reporting unless the stance changes. | later |

## Block C - Packaging and startup

| # | Item | Status |
|:-:|:-----|:------|
| C1 | Latest-release lookup is deadline-bound (`AbortSignal`) and consulted after the local cache: today the unbounded `fetch` is awaited before the cache check and can block a live `tool.execute.after` call. | next |
| C2 | Shared low-level helpers: XML entity decode (`cli.ts` and `audit.ts` copies differ on numeric entities), `escapeCell`/relative display (`audit.ts`, `cleanup.ts`), text read, line locator. | next |
| C3 | Unexport or remove the test-only/dead surface: `isSensitiveHarnessPath` is test-only, `downloadCommentChecker` has no caller, `downloadTestChecker`/`getTestCheckerVersion` only tests; `splitPatch`/`toPatchEntries` are used at runtime and only need to be unexported. | next |
| C4 | Start background binary init only when the guard is enabled (and the test guard's engine is binary), so a disabled or regex guard does no network work. | next |
| C5 | Docs: the running host reads V2 `plugins`. `{ package, options }` entries; README, examples and `validate-config` wording still describe the V1 tuple as the only channel (keep it documented as the V1 form). | next |

## Block D - Efficiency (live hook)

| # | Item | Status |
|:-:|:-----|:------|
| D1 | Move path/content prefilters ahead of the preimage reads in both `before` hooks (test guard reads the file before knowing it is a test/harness path). | next |
| D2 | Cache the post-change disk read and the marker flags once per call in `CallMemo`; today `fileHasBypass` and `fileHasDisableMarker` each read the file again. | next |
| D3 | Run the two guards' after-hooks concurrently is not worth it now: both append to the same `output.output` and read it for failure detection, and the memo is synchronous. Precondition: guards return messages for one ordered merge. | later |

## Block E - Auto-fix (opt-in)

| # | Item | Status |
|:-:|:-----|:------|
| E1 | Surface test-guard auto-fix results: test-checker appends its cleanup summary to the hook message (and reports a clean cleanup on exit 0), but `runTestChecker` only extracts `<findings>` XML and drops the summary, so `propose`/`apply` reports nothing for tests while the comment guard reports its raw message. Parse the summary into `TestCheckerResult` and render it. | next |
| E2 | Align the deletion scope: comment-checker `--strip` re-analyses the whole on-disk file while test-checker strips from the change's findings; with a broad `remove` entry a comment edit can delete unrelated approved comments elsewhere in the file. Decide one scope (binary change or a plugin gate) and document it in both READMEs; the plugin `propose` claim for tests follows E1. | next |
| E3 | Deletion-path tests: test-guard `auto_fix` flags and `strip_policy`, `REMOVAL_BLOCKING_MARKERS` for the test guard, direct `hasRemovalApproval` cases (malformed config, non-git path), `cleanup --propose` in `bin.test.ts`, and one `--strip`/`--propose` exercise in `real-binary.test.ts`. | next |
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
| F4 | Make comment-checker fail closed like test-checker: no config or no `remove` array approves nothing, then delete the plugin's `hasRemovalApproval` gate (`removal-approval.ts`). Today the plugin walks up from the file while the binary loads the config from the payload `cwd`, and the comment guard always sends `process.cwd()`, so the two roots can disagree. | next |
| F5 | Payload `cwd` must be the plugin's resolved project directory, not `process.cwd()`: both binaries load `.comment-checker.json` / `.test-checker.json` and resolve paths from the payload `cwd`, so a project directory that differs from the process cwd checks approval in one repo and analyses another. | next |
| F6 | `min_confidence` must gate test-checker strip candidates: the binary filters findings only when rendering while strip selects from all findings, and the plugin re-filters binary findings after passing the floor. Make the binary floor authoritative for findings and removals; keep a plugin floor only for the regex fallback. | next |
| F7 | Surface test-checker's exit-0 "Withheld: ... not a clean pass" notice (findings exist but the floor hid them); the plugin treats exit 0 as clean. Show it once per session or behind a config flag. | next |
| F8 | Comment judgment: a doc comment is spared only when its text carries contract markup (`@param`, `# Safety`, `Args:` ...); a plain Rust `///` or TS `/** */` doc with no markup still reads as `unnecessary-comment` (`is_public_api_doc`, `comment-checker/src/filters.rs:489-496`). Sparing exported docs without markup needs AST export visibility. | next |
| F9 | Comment judgment: consecutive line-comment lines are reported one `<comment>` each, which inflates the volume reason; block comments are already one node and `///` blocks are grouped. Group consecutive line comments. | later |
| F10 | Test judgment: `test-removed`/`assertion-removed` are demoted to Low by the >40% refactor threshold (`detector.rs:595-626`); visible at `min_confidence: low`, but a real deletion reads clean at the default `medium`. Reconsider the demotion. | next |
