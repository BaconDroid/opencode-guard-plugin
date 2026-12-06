# Related projects

Other hooks and rule sources worth tracking. Review each by hand and port only
convention-following, non-superseded ideas; cite origin and license in code.

| Project | Relationship | Notes |
|---|---|---|
| [`ajoslin/opencode-comments-plugin`](https://github.com/ajoslin/opencode-comments-plugin) | Upstream of this repo (fork parent) | The plugin this repo derives from: the comment guard only - upstream ships `cli.ts`/`constants.ts`/`downloader.ts`/`index.ts`/`types.ts` and has no test guard, audit, cleanup or analyzers. Diverged since; review by hand with the disposable `upstream` remote in the README `## Origin`. |
| [`code-yeongyu/oh-my-opencode`](https://github.com/code-yeongyu/oh-my-opencode) | Source of the comment-guard hook | Where the `comment-checker` hook integration comes from. `src/core/budget.ts` mirrors its `withCommentCheckerLock`. |
| [`BaconDroid/comment-checker`](https://github.com/BaconDroid/comment-checker) | Sibling binary (wrapped) | The comment guard shells out to this CLI; the plugin never re-implements comment detection. |
| [`BaconDroid/test-checker`](https://github.com/BaconDroid/test-checker) | Sibling binary (wrapped, default engine) | The test guard's default engine; `src/rules/tests/binary-rule-ids.json` and `src/rules/tests/path-predicates.json` are generated contracts against it. Regex rules are the fallback when the binary is missing. |
| [`systemfsoftware/comment-checker`](https://github.com/systemfsoftware/comment-checker) | Independent Rust implementation (Apache-2.0) | Evaluated in [`BaconDroid/test-checker`'s `docs/related-projects.md`](https://github.com/BaconDroid/test-checker/blob/main/docs/related-projects.md); **no code copied** (different architecture and license). |

## Rule sources (ported motifs, cited in `src/rules/tests/patterns.ts`)

| Source | Licence | What was taken |
|---|---|---|
| `tamperguard` | MIT | Delta rules, real-line assertion census. |
| `tampercheck` | Apache-2.0 | Per-language regex table, inline allow marker. |
| `pr-test-guard` | MIT | PTG001-010 test-tampering patterns. |
| `veredicto` (tag `v0.3.3` only) | MIT | `deleted-tests`, `gutted-tests`, `weakened-assertions`, `circular-mocks`. `main` is source-available and must not be used. |
| Linter rule ids | n/a | Reused ids only: `jest/no-disabled-tests`, `jest/expect-expect`, `ruff`/`flake8-pytest-style` PT015/PT018/B011, `SonarJS` S1607, `SonarQube` S2699. |

## Not adopted

| Idea | Why |
|:-----|:----|
| LLM judges | Removed in `feat!: remove the opt-in LLM judges`. The guard is deterministic and the current session's own model already reads the same hook message; a second model is a cost, not a signal. See `docs/design-constraints.md`. |
| Blocking severity | The guards report, they never block or rewrite: severity is `off` or `warn`, and `guard validate-config` rejects `"block"`. |
| Aggregate smell count / coverage gate | Smell detectors are low precision and coverage does not correlate with test effectiveness. |
| Oracle / reference-based category | Needs a reference implementation to judge against; none is trusted. |
| Bundled AST parser | AST precision comes from the downloaded binary or the user-provided parser adapter; bundling a parser is a dependency and a runtime cost the advisory guard does not earn. |
| Model call of any kind | Listed under "Never shared" in `docs/design-constraints.md`: the guard must not call out to a model. |
| Java support | Unsupported; other unsupported languages are ignored rather than matched with unvalidated rules. |
