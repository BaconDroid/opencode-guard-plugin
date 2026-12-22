# Roadmap

Planned work, in blocks. Each block is independently shippable; entries inside a
block are ordered. Status is `now`, `next` or `later`. Finished work leaves this
file.

The Rust guard binaries own their own roadmaps (`comment-checker/docs/roadmap.md`,
`test-checker/docs/roadmap.md`). This file covers the plugin only.

## Block A - Guard surface

| # | Item | Status |
|:-:|:-----|:------|
| A3 | One shared before/after factory in `src/core/`: the guard-specific after policies still live per guard, only the lifecycle helpers (`guard-lifecycle.ts`) and the per-call memo (`call-memo.ts`) are shared. | later |
| A4 | Drive schema validation and `validate-config` from the same option list `resolveGuardBase` uses, so a shared option cannot exist on one guard and be missing on the other. | next |
| A6 | Add `min_confidence` to both guards: passed to the binary as `--min-confidence`, applied to the in-process rules as a confidence floor; the plugin stops hard-dropping Low findings (`rules/tests/analyzer.ts:146-148`) and the default gate becomes a documented option. | now |
| A7 | Add `failure_notice: "once" \| "always" \| "off"` for the did-not-run, unknown-rule-id and analyzer-failure notices that are debug-only or once-per-session today. | next |
| A8 | One `GUARD_DEBUG` replaces `COMMENT_CHECKER_DEBUG`, which today turns on both guards' debug logs. | next |
| A9 | Canonicalise V2 tool aliases on the env path too (`COMMENT_GUARD_TOOLS=patch` maps to `apply_patch`). | next |

## Block B - Analyzers

| # | Item | Status |
|:-:|:-----|:------|
| B1 | `test_command` is detected eagerly at setup; detect it lazily in audit only. | next |
| B2 | `test_guard.test_command` is detected and reported but never executed; executing it turns the guard into a runner, which conflicts with the advisory-only constraint. Keep reporting unless the product stance changes. | later |

## Block C - Packaging

| # | Item | Status |
|:-:|:-----|:------|
| C2 | Latest-release lookup is deadline-bound and consulted after the local cache, so a stale cache never blocks the first write on two network calls. | next |
| C3 | Shared low-level helpers: XML entity decode (`cli.ts` and `audit.ts` copies), `escapeCell`/relative display (`audit.ts` and `cleanup.ts`), text read, line locator. | next |
| C4 | Test-only exports (`isSensitiveHarnessPath`, `splitPatch`, `toPatchEntries`, ...) unexported or wired to their runtime caller; no test-only production seam. | next |

## Block D - Efficiency (live hook)

| # | Item | Status |
|:-:|:-----|:------|
| D3 | Skip the comment checker spawn when the added lines of an `edit` or `apply_patch` contain no comment token (the `write` path already has this prefilter). | next |
| D4 | Check the test guard's spendable budget before spawning the binary, as the comment guard already does. | next |
| D5 | Run the two guards' after-hooks concurrently and assemble their appended output in a fixed order. | later |

## Block E - Auto-fix (opt-in)

| # | Item | Status |
|:-:|:-----|:------|
| E2 | Register a `guard-strip` subcommand of `dist/bin.js` so the host `formatter` slot can run the checker's `--strip` with `$FILE`; today `auto_fix` delegates inside the hook, and this gives a host-owned write path for setups that prefer an external formatter. | next |
| E3 | Rewrite the tool arguments in `tool.execute.before` once the binaries ship `--strip-content` (stdin payload to stripped stdout), so the host writes the clean file and its snapshot stays coherent. | later |

## Block F - Cross-repo prerequisites (binary roadmaps)

The plugin cannot do these alone; they land in `comment-checker` and
`test-checker` first, in the same parity wave.

| # | Item | Status |
|:-:|:-----|:------|
| F1 | `--strip-content`: read the hook payload, write the stripped content to stdout, so a pre-write strip needs no file on disk. | next |
| F2 | `min_confidence` env fallback and README fix in comment-checker (`--min-confidence` works today, the README says it is ignored). | next |
| F3 | Marker vocabulary shared with the plugin: the plugin already keeps any marked file out of `--strip`; the remaining gap is the binaries themselves honouring `comment-guard` / `test-guard` markers during a direct CLI strip. | next |
| F4 | Comment judgment: a doc comment is spared only when its text carries contract markup (`@param`, `# Safety`, `Args:` ...); a plain Rust `///` or TS `/** */` doc with no markup still reads as `unnecessary-comment` (`is_public_api_doc`, `filters.rs:523-531`). Rust `///` blocks are now classified as docstrings and grouped. | now |
| F5 | Comment judgment: `contextualize` runs only for a whole-file `Write` (`api.rs:277-284`); an `Edit`/`MultiEdit` fragment never gets `restates-code:*` or `narrates-control-flow`, so a comment restating code and a contract statement land in the same bucket. Run it against the on-disk file when there is one. | next |
| F7 | Comment judgment: a multi-line comment block is reported as one `<comment>` per line, so a two-line contract note counts as two findings and inflates the volume reason. Group the block. | later |
| F8 | Test judgment: `test-removed`/`assertion-removed` are demoted to Low by the >40% refactor threshold (`detector.rs:598-606`), and every Low rule is invisible at the default `medium` gate, so a real deletion reads as clean unless `min_confidence` is lowered. Make the gate visible once A6 lands. | next |
