# Phase 2 analysis - guard plugin stack (2026-12-22)

Phase 1 (simplification, dead code, shared helpers, test tables, binary release 0.11.0 /
0.6.0, F8 exported docs, F9 comment blocks, F10 narrower demotion, GD8 contract lib,
F11 release alignment) is closed. Phase 2 goals: per-call efficiency, aggressiveness,
auto-delete robustness, standardisation/reuse.

## Implemented (batch 1 + test-checker)

| ID | Change | Value |
|----|--------|-------|
| P2-2 | Comment guard runs the checker even when the warning budget is spent while `auto_fix` is on (only the warning append / budget record is suppressed; a strip summary is still shown). | safety: repeated/capped calls still strip |
| P2-3 | `runTestChecker` awaits the binary resolver when the sync lookup misses, matching the comment guard (no false did-not-run during background init). | reliability |
| P2-4 | Comment opener gate follows the analyzed text: added snippet when `auto_fix` is off, whole file when it is on. | perf: skips the spawn for comment-free edits on comment-heavy files |
| P2-5 | Test guard no longer excludes delete / empty-content changes; test-checker handles them. | aggression |
| P2-6 | Exit-0 `Skipping:` lines parsed: routine skips ignored, parse-budget / oversize / malformed surface as a notice. | aggression: large files no longer look checked |
| P2-7 | test-checker: `DetectResult` carries `Detection { findings, comment_ranges, test_spans }`; comment ranges and strip spans reuse the detection tree (one full parse removed per hook check, one per strip with candidates). | perf |
| P2-10 | Audit walk uses `lstatSync` and skips symlinks; cleanup hoists the missing-binary check out of the per-file loop. | safety |
| P2-11 | Windows zip extraction escapes single quotes and uses `-NoProfile -NonInteractive`. | safety |
| P2-12 | test-checker appends the Withheld line to exit-2 findings when the floor/config hid some findings. | aggression |

## Implemented (batch 2)

| ID | Change | Value |
|----|--------|-------|
| P2-1 | Minimum binary version before any removal pass (`REMOVAL_MIN_VERSIONS`: comment-checker >= 0.11.0, test-checker >= 0.5.0); older or unknown versions get findings only, never `--strip`/`--propose`, with a clear reason; version probed once per binary path and only when a removal pass is requested. | safety |
| P2-8 | Comment guard reuses `ExtractedChange.addedLines` instead of recomputing `diffLines`; `applyBypass` splits once and `covers` reuses the line array (no per-comment split). | perf |
| P2-9 | Shared `scanBypass`/`scanBypassLines` helper; text split once per use across guards/analyzers, precomputed plugin bypass passed through `AnalyzerContext.bypass`. | perf + reuse |

All Phase 2 candidates are now implemented. Rejected: warm daemon, threshold loosening without labelled
precision, plugin-side writes, removing compat options, cross-repo crate sharing.
