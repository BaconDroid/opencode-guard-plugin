# Phase 1 re-analysis - guard plugin stack (2026-12-22)

Base: plugin `71a4b85` -> `f508a4f`, comment-checker `165ea6d` -> `b1eddf5` (v0.11.0),
test-checker `10adcad` -> `046ad3f` (v0.6.0). Every candidate below was implemented and
merged unless marked remaining; the tables are kept as the record of what was checked.

## Status

Pass 1 (PR #133 plugin, #91 comment-checker, #128 test-checker) landed GP1-GP10,
GD1-GD7, GD9-GD12, GC1-GC4, GT1-GT5 and the paired parity wave GP13 (dead
`parse_cached`/`parse_with_budget`/`PARSE_TIME_BUDGET`/`is_line_suppressed`/`is_file_suppressed`
in both `engine.rs`).

Follow-up (PR #136 plugin, #134 fallback 0.11.0, #135 validate full config) finished
GP5/GD1/GD12 that pass 1 missed, plus GP11 (`AnalyzerRegistry` -> `runAnalyzer`),
GP20-GP26, and the README corrections.

Round 2 (PR #94 comment-checker, #131 test-checker) landed GC21-GC24 and GT22/GT23/GT26.

Remaining optional: GD8 (contract scripts, low value) and the "remove-if-breaking"
options listed below (owner decision).

## Implemented

| Area | Items |
|------|-------|
| Plugin hook path | dead regex-engine diff helpers, dead `core/json.ts` + shell runner, schema validator table, `asEnum`/`asList`, shared binary preamble + findings result, `testCheckerHookInput`/`changeTestCheckerHookInput`, XML attribute parser in `core/text.ts`, `tryResolveConfig`, tar/zip extraction helper, CI report scaffold, `parseScope`, single `Analyzer` + fail-open `runAnalyzer`, `appendSection` renderer, per-file `CallMemo` maps |
| Plugin tools/docs | cleanup dead version-floor branch removed, renderCleanup tables/sections, `--diff` labelled ignored, temp-dir helpers in bin/audit tests, README env rule + stale wording, validate-config accepts a full opencode config with a `plugins` entry, fallback version 0.11.0 |
| comment-checker | filter tests collapsed to tables, dead contract-lead branch + duplicate `normalized()` removed, `retain_introduced` loop, inline private `detect_edit_checked`, shared `check_target` preamble, table-driven api/integration tests, aggressive-strip test helper, paired engine.rs trim |
| test-checker | `allow_added_finding` + `finalize_change_findings`, `..Self::default()` config returns, shared `git_root` walk, `matches_harness_tables`, added-marker tracking moved into `SuppressionIndex` (one parse removed), single `evaluate_strip` selection branch, docs related-projects refresh, paired engine.rs trim |

Net source line delta from the pass-1 base: plugin 5 462 -> 5 242 prod lines, comment-checker
3 726 -> 3 639, test-checker 9 846 -> 9 731. Validation on the merged heads: plugin typecheck,
330 tests, build, rule-id and path-predicate contracts; both binaries fmt/clippy/tests;
`parity/check.py` OK.

## Still open (optional)

| ID | Item | Status |
|----|------|--------|
| GD8 | Share the provenance/--check boilerplate between `scripts/generate-rule-ids.mjs` and `scripts/generate-path-predicates.mjs` (~10-14 lines; tests spawn exact script paths). | later |

### Remove-if-breaking options (owner decision, all wired/tested/documented, no stack consumer)

| Rank | Surface | Est. net lines | Compat risk |
|------|---------|----------------|-------------|
| 1 | `test_command` + `core/test-command.ts` | ~-105 | medium (audit JSON loses `testCommand`) |
| 2 | Legacy `comment_checker` key + `COMMENT_CHECKER_*` env aliases | ~-36 | high (breaks old configs) |
| 3 | `append_prompt` | ~-45 | medium |
| 4 | Comment-guard `paths` option | ~-45 | medium |
| 5 | `failure_notice` | ~-45 | low-med |
| 6 | `max_warnings_per_file` + `dedup_window_ms` | ~-35 to ~-140 | medium-high |

## Rejected (with reason)

- Moving `write_atomic` / path-glob helpers / `StripPolicy` into `engine.rs`: net 0 lines per
  repo and forces a parity wave.
- Template or shared crate across the two checkers: adds tooling or a published dependency for
  no net line reduction.
- Deleting `eval/` harnesses: manual-only but they encode security/product contract checks.
- `SuppressionFilter::is_file_suppressed` in test-checker: required by parity `SHAPE`.
- Unifying `is_config_path` across repos: behavior differs (basename vs git-root walk).
- Dropping the prose-word-list regression rows in comment-checker tests: still armor.
- `rules` alias key in `remove` entries: legacy config compatibility.
- F8/F9/F10 in the plugin roadmap remain binary product choices.

## Round 3 (post-Phase-2 base, 2026-12-22)

Re-analysis after the Phase 2 batch, PRs #143 (plugin), #96 (comment-checker), #134
(test-checker). Findings: no dead code left after F8/F9/F10/P2-7/P2-12; candidates were
small test-fixture dedup, docs accuracy and a few unused tables/fields.

- plugin: dropped the unused `SENSITIVE_HARNESS_PATH_TABLE` local table (the generated
  `path-predicates.json` and the contract are untouched), shared `appendTable` and
  `summaryFrom` in `core/text.ts`, seeded resolved configs from defaults, inlined the
  comment-guard warn helpers and one-use wrappers, dropped unused `CleanupRun.exitCode`,
  `maxExcerpt` and `tool_response`; README/design-constraints/roadmap accuracy.
- comment-checker: `run_checker_with_env` shared by the test runners, `approve_removals`
  reused, metrics doc corrected.
- test-checker: `prepare_strip_case`, `by_rule`, `detect_json`, `run_low_case` test helpers;
  single-pass config build in `filters.rs`; Withheld/perf-profile/CONCEPTS docs refreshed.

Line counts after round 3: plugin 5 280 prod TS + 5 366 test TS; comment-checker 3 881 src +
3 839 tests; test-checker 9 826 src + 6 044 tests. Validation: plugin typecheck, 344 tests
(348 incl. skips), build, rule-id and path-predicate contracts; both binaries fmt/clippy/
tests; `parity/check.py` OK.

Nothing else surfaced on this base: rejected micro inlines (<8 lines), net-zero module
merges, test-only exports that are kept intentionally, and cross-repo helper moves (net 0
lines, parity wave).
