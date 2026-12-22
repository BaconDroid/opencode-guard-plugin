# Phase 1 re-analysis - guard plugin stack (2026-12-22)

Base: plugin `71a4b85`, comment-checker `165ea6d`, test-checker `10adcad` (clean trees).
Scope: `opencode-guard-plugin` (5 462 prod TS + 5 211 test TS lines, 115 tracked files),
`comment-checker` (~3 726 src + ~4 035 tests), `test-checker` (~9 846 src + ~6 002 tests).
Fresh read-only analysis from three explorer lanes; every line number is from the base
above. Deltas are honest estimates and must be re-checked per slice.

Goal unchanged: remove duplication/dead code, reduce line count, preserve behavior and the
public contracts (plugin options/env precedence, hook XML contract, parity-locked shared
files, AGENTS test gate). No feature or algorithmic changes in Phase 1.

## Status: pass 1 landed; remaining slices implemented in follow-up (2026-12-22)

Pass 1 landed:

- plugin `refactor(phase1)` commit (GP1-GP4, GP6-GP10, GD2-GD7, GD9-GD11, dist cleanup;
  GP5, GD1 and GD12 were listed in that commit but left unfinished)
- comment-checker `refactor(phase1)` (GC1-GC4)
- test-checker `refactor(phase1)` (GT1-GT5)
- paired parity wave: GP13 removed `parse_cached`/`parse_with_budget`/`PARSE_TIME_BUDGET`/
  `is_line_suppressed`/`is_file_suppressed` from both `engine.rs` copies (same branch name)

Implemented in this follow-up pass on the same base: GP5 (shared binary preamble and
findings-result builder in `cli.ts`), GD1 (dead cleanup version-floor branch and its
synthetic tests removed), GP11 (single-analyzer `AnalyzerRegistry` collapsed to
`runAnalyzer`), GD12 (one CI clone for both contract checks), plus sharing
`changeTestCheckerHookInput` between the analyzer and CI, per-file call-memo caching and
a shared `appendSection` helper, and README corrections (the language claim was corrected
separately). GD8 remains the only optional follow-up.

Net line delta: pass 1 plugin ~-470 source lines (34 files changed, +960/-1426 incl.
dist/tests and docs), comment-checker -155, test-checker -17; follow-up plugin 14
source/test files, +184/-277 (net -93) before dist and docs. Validation on the pass 1 merged head: plugin typecheck + 330
tests + build + rule-id/path-predicate contracts; both binaries fmt/clippy/tests;
`parity/check.py` OK.

## Landed since the previous analysis (do not re-propose)

Plugin: removed opt-in mutation/parser/idle-advisory/`guard_parse` stack; removed the
in-process regex test engine (test-checker binary mandatory, `engine` option gone); audit
reads checker `reason`/`severity`; `failure_notice`; `min_confidence`; fail-closed approvals
(plugin gate deleted); cleanup `--propose`/`--paths`; Withheld notice; test cleanup summary.

Binaries: no hardcoded prose word lists (comment-checker agent-memo/past-facing/contextual,
test-checker `agent-memo-test`); comment-checker fail-closed removal;
`COMMENT_CHECKER_MIN_CONFIDENCE`/`TEST_CHECKER_MIN_CONFIDENCE`; `min_confidence` gates strip
candidates; any guard/checker marker blocks `--strip` (`has_removal_blocking_marker` in
`engine.rs`).

## Plugin - hook path (GP)

| ID | Title | Files:lines | Change | Est. | Risk | Validation |
|----|-------|-------------|--------|------|------|------------|
| GP1 | Dead regex-engine helpers in diff | `src/core/diff.ts:252-309,311-333,345-351`; `diff.test.ts:5,24-30` | Remove `maskStrings`, `stripStringLiterals`, `countRealLines` (only caller was the removed rule engine; only the own test uses `maskStrings`). | -90..95 | low | `bun test src/core/diff.test.ts`; typecheck |
| GP2 | Dead `core/json.ts` + `runShellCommand` | `src/core/json.ts` (delete); `src/core/runner.ts:14,17-20,30` | Delete unused JSON slice helpers and the never-called shell runner; drop `RunnerOptions.env`. | -29 | low | typecheck; `bun test src/cli.test.ts src/cleanup-preflight.test.ts` |
| GP3 | Share schema option validators | `src/core/schema.ts:58-91,93-160` | One validator table + loop for the comment/test guards; keep per-guard extras and exact error strings. | -45..55 | low | `bun test src/core/schema.test.ts` |
| GP4 | Collapse enum/list coercers | `src/core/config.ts:18-50,77-95,108-113` | One `asEnum(value, allowed)` and one `asList(value, normalize)`. | -22..26 | low | schema + index tests |
| GP5 | Share binary preamble + findings result in cli | `src/cli.ts:265-287,397-419,434-462` | One path/exists/stale helper and one findings-result builder; same reasons/debug lines. | -30..35 | low | `bun test src/cli.test.ts src/core/dispatch.test.ts src/audit.test.ts` |
| GP6 | Unify test-checker HookInput builders | `rules/tests/analyzer.ts:41-64`; `core/ci.ts:136-156`; `cleanup.ts:151-161`; `audit.ts:214-222` | One `testCheckerHookInput(...)` in `cli.ts`; keep exact payload fields/session ids. | -20..25 | low | analyzer/ci/audit/cleanup/bin tests |
| GP7 | Share XML attribute parser | `src/cli.ts:345-353`; `src/audit.ts:162-170` | Move the identical `parseXmlAttributes` into `src/core/text.ts`. | -8..10 | low | cli + audit tests |
| GP8 | Share archive extraction helper | `src/downloader.ts:244-257,259-277` | One spawn/exit/stderr helper for tar/zip; labels and PowerShell argv unchanged. | -10..12 | low | downloader + cli tests |
| GP9 | Share fail-open config read | `src/audit.ts:393-399`; `src/cleanup.ts:507-513`; `core/guard-lifecycle.ts:14-20` | One `tryResolveConfig(getter)` reused by audit, cleanup tool and `resolveGuardConfig`. | -10..12 | low | audit/cleanup/bin tests |
| GP10 | Share markdown check-report scaffold | `src/core/ci.ts:211-224,288-301` | One helper for the `## Did not run` notes + header/body join; JSON branches untouched. | -10..12 | low | `bun test src/core/ci.test.ts` |
| GP11 | Collapse single-analyzer `AnalyzerRegistry` | `core/analyzer.ts:16,43-76`; callers | No guard registers more than one analyzer after the idle-pass removal: one fail-open `runAnalyzer` helper; adapt analyzer tests. | -45..55 | med | analyzer/dispatch/comments/index tests |
| GP12 | Table-drive cleanup flag-alias tests | `src/bin.test.ts:220-275` | Loop `--propose`/`--dry-run` over one fixture. | -20..25 | low | `bun test src/bin.test.ts` |

## Plugin - tools, CLI, docs (GD)

| ID | Title | Files:lines | Change | Est. | Risk | Validation |
|----|-------|-------------|--------|------|------|------------|
| GD1 | Dead cleanup version-floor branch | `src/cleanup.ts:11,35-36,79,206-222,324-326,334,352-362`; `cleanup-preflight.test.ts:6-17,62-74` | `collectCleanup` never emits `binaryAvailable:false && unsupported:true`: delete `readVersion`, `meetsVersion`, `STRIP_CAPABLE_VERSION`, `CleanupReport.version`, the branch and its artificial tests; keep generic unavailable and live `unsupported` branches. | -48 | low-med | cleanup-preflight + audit tests; grep version |
| GD2 | Reuse `commentHookInput` for audit/cleanup/ci payloads | `cli.ts:27-41`; `audit.ts:10-11,214-222`; `cleanup.ts:15-16,149-161`; `core/ci.ts:6-7,136-156` | Replace hand-built payloads (except test-guard's `is_test_file` case, see GP6). | -15 | low | audit/cli/ci/bin tests |
| GD3 | Temp-dir setup helper in `bin.test.ts` | `src/bin.test.ts:57-322` | `afterEach` registry (`tempDir`, `initRepo`) replacing 11 `try/finally` blocks. | -35 | low | `bun test src/bin.test.ts` |
| GD4 | Temp-dir + `TC_BINARY` helper in `audit.test.ts` | `src/audit.test.ts:21..640` | Same registry + `withEnv` helper. | -20..25 | low | `bun test src/audit.test.ts` |
| GD5 | Factor `renderCleanup` sections | `src/cleanup.ts:408-436,438-471,481-487` | `appendItemTable` + `appendSection`, exact blank lines/headings kept. | -18..20 | low-med | audit + cleanup-preflight tests |
| GD6 | Factor CI markdown wrapper | `src/core/ci.ts:211-224,288-301` | Same as GP10; merge if both picked. | -10..12 | low | ci tests |
| GD7 | Share XML attribute parser | same as GP7; merge. | | | | |
| GD8 | Shared contract-script boilerplate | `scripts/generate-rule-ids.mjs:12-20,38,41-60`; `scripts/generate-path-predicates.mjs:15-21,68,84-102` | One `scripts/contract-runner.mjs`; keep exact script paths (tests spawn them). | -12..18 | med | binary-rule-ids + path-predicates tests |
| GD9 | Trim README env table + repeated rule-id prose | `README.md:105-123,256-263,295-297,445-460` | Prose rule for env names (canonical `COMMENT_GUARD_<OPTION>`/`TEST_GUARD_<OPTION>`, comma lists for tools/paths, legacy fallback), point to Development table. | -20..24 | low | readback + grep names |
| GD10 | Stale docs/comments after removals | `README.md:14-15,84,369,381-382`; `docs/roadmap.md:15,39`; `src/bin.ts:4,152` | Drop "test guard summary not rendered yet" (false now), "opt-in analyzers" divergence, F3/F4 refs; explain `--include-advisory` as lowering the floor to `low`; `--diff` accepted-but-ignored cleanup in usage/comment. | ~0 | low | grep + bin tests |
| GD11 | CLI scope parse + drop redundant `detectTestCommand` injection | `src/bin.ts:13,69-74,84-88,102-105,120-124` | `parseScope(parsed, fallback)`; `runAudit` already detects when `testCommand` is unset. | -6..8 | low | `bun test src/bin.test.ts` |
| GD12 | One CI clone for both contract steps | `.github/workflows/ci.yml:44-53` | Clone test-checker once, run both check scripts. | -3 | low | workflow readback |

## Checkers (GC = comment-checker, GT = test-checker, GPn = paired parity wave)

| ID | Title | Files:lines | Change | Est. | Risk | Validation | Wave |
|----|-------|-------------|--------|------|------|------------|------|
| GP13 (was GP1) | Dead shared-engine parse cache, wall-clock parse budget, `is_line_suppressed`/`is_file_suppressed` | `engine.rs:4,8,11-16,63-104,328-336` both repos | Delete `PARSE_TIME_BUDGET`, `PARSERS`, `parse_cached`, `parse_with_budget`, `is_line_suppressed`, `is_file_suppressed` (zero callers; not in parity SHAPE or `tests/parity.rs`; drop now-unused imports). | -55/repo | low | fmt/clippy/test + `parity/check.py` both | **paired, same branch name** |
| GC3 | Collapse 15 one-case filter tests into 3 tables | cc `tests/filters.rs:53-246` | BDD/directive/shebang table loops, same inputs/assertions (pattern already in tc `tests/filters.rs:17-39,116-124`). | -140 | low | cc filters + full | alone |
| GT3 | Shared `allow-added` finding + change-tail helper | tc `api.rs:351-363,554-566,607-619` | `allow_added_finding(file_path)` + `finalize_change_findings(...)`. | -16 | low | tc full suite | alone |
| GT2 | `..Self::default()` config early returns | tc `filters.rs:449-471` | Three repeated 6-line return structs > `Self { cwd: Some(root), ..Self::default() }`. | -15 | low | tc filters tests | alone |
| GC1 | Dead contract-lead branch + duplicate `normalized` | cc `filters.rs:280-281,326-333,376-378,393-402` | `is_public_api_doc` already requires `Docstring` after matching, so the `Line \| Block => leads_with_contract_markup` arm is unreachable; delete `CONTRACT_LEAD_*`, `leads_with_contract_markup`; replace private `normalized()` with `CommentInfo::normalized_text()`. | -18 | low | cc filters + full suite | alone |
| GC4 | Stale AgentMemo-wording output test | cc `tests/output.rs:176-192` | Delete (generic default banner already owned by `:68-81`); or keep a single removed-label absence assertion. | -17 | low | cc output tests | alone |
| GT5 | Stale removed-classifier docs + language count | tc `CONCEPTS.md:50-67`; `AGENTS.md:56` | Drop `## Evidence`/`## Unreliable context` sections citing removed `restates-code`/`narrates-control-flow`; `31-language` > `35-language` (21+14 cases). | -18 | low | rg + readback | alone |
| GT4 | Dedup git-root ancestor walk | tc `filters.rs:538-549` vs `api.rs:988-1000` | `pub(crate) fn git_root` reused by `write_baseline`; delete `has_git_ancestor`. | -11 | low | tc full suite | alone |
| GT1 | Share harness path-table matcher + identical substring const | tc `language.rs:169-190,221-255` | `matches_harness_tables(...)`; `SENSITIVE_HARNESS_PATH_SUBSTRINGS = HARNESS_PATH_SUBSTRINGS` (keep exports for the path-predicates contract). | -8 | low | tc language test | alone |
| GC2 | Dedup `FragmentCheck` introduced-line loop | cc `api.rs:330-340,358-368` | `retain_introduced(...)` used by write/edit fragments. | -7 | low | cc full suite | alone |

## Paired-wave candidate (both repos, same branch name for the parity CI)

GP13 above is the only paired slice: `engine.rs` is byte-identical in both repos and the
parity job clones the sibling at the PR's `head_ref`.

## Rejected / not proposed (with reason)

- **Move `write_atomic` / filters path-glob helpers into `engine.rs`** (42 / ~67 duplicate
  lines): net 0 lines per repo (engine grows by the same lines) and forces a parity wave;
  drift-only change, rejected for a line-reduction pass.
- **Delete `eval/` harness scripts** (`lean_metrics.py`, `test_build_secondary_corpus.py`,
  etc.): manual-only but they encode security/product contract checks; sizes reported
  (cc 156 K, tc 284 K), no deletion proposed.
- **`SuppressionFilter::is_file_suppressed`** in test-checker: required by parity `SHAPE`.
- **Unify `is_config_path`** between repos: behavior differs (basename vs git-root walk) -
  owner decision, not simplification.
- **Drop prose-word-list regression rows** in comment-checker tests: still armor against
  re-introducing keyword acquittals.
- **Legacy `comment_checker` / `COMMENT_CHECKER_*` aliases, `append_prompt`, `test_command`,
  `downloadTestChecker`**: wired, documented, no stack consumer but intentional compat /
  public entry; not dead (owner decision if breaking changes are wanted).
- **Shared `removalArgs` between cleanup and cli**: argument order differs and both are
  asserted exactly in tests.
- **One table driving both resolver and schema**: resolver differs by guard; GP3+GP4 cover
  most of the gain with less risk.
- **Tracking `dist/*.d.ts` for deleted modules** (`dist/core/blocking.d.ts`,
  `removal-approval.d.ts`, `dist/rules/tests/{content,end-blocks,index,types}.d.ts`,
  ~100 lines, zero references): generated artifacts; clean them in the build step rather
  than count as source reduction.

## Suggested order (smallest risk first)

1. Dead code / artifacts: GP1, GP2, GD1, GC4, stale `dist/*.d.ts` cleanup, GP7/GD7, GD10.
2. Test de-dup: GC3, GD3, GD4, GP12, GP8.
3. Shared helpers: GP3/GP4 (schema/config), GP5/GP6 (cli payload/preamble), GP9, GD2, GD5, GD11, GD6/GP10.
4. Paired parity wave: GP13 in both checkers on the same branch name, then parity check.
5. Docs trim: GD9, GT5, GD12.
6. Optional med-risk: GP11 (single-analyzer registry), GD8 (contract scripts).

Explicitly not run for this analysis: test suites, typecheck, cargo, parity (read-only
lanes). Each slice runs its own validation command above; paired slices also run
`PARITY_SIBLING=... python3 parity/check.py` from both repos.
