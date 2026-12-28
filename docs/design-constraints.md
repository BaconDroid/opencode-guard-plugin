# Design constraints

The invariants behind the guards. A change that breaks one of these changes the
product, not just the implementation.

## Advisory, never blocking

- Severity is `off` or `warn`. There is no blocking severity, and
  `guard validate-config` rejects `"block"`.
- The guards never block a tool call. By default they only report and never
  rewrite the file; the agent decides what to do next.
- Deletion is opt-in (`auto_fix`, default off) and delegated: the guard runs the
  checker binary's `--strip` pass and never writes a file itself. Only items the
  repo's own checker config approves (`remove` entries in `.comment-checker.json`
  / `.test-checker.json`) may be deleted; the plugin tuple selects the mode and
  the policy tier, never the approvals. `auto_fix: "propose"` passes
  `--propose` and writes nothing; both guards render the checker's cleanup
  summary (comment-checker's `[comment-checker] strip:` block, test-checker's
  `[test-checker] cleanup pass` block with `removed:` / `proposed:` lines).
- Fail-open everywhere: an internal guard error is swallowed and logged, so a
  guard defect cannot prevent the agent's action. This is a quality guard, not a
  security guard.
- The LLM judges were removed: the guard is deterministic, and the current
  session's own model already reads the same hook message.
- No aggregate "test smell count" gate and no coverage gate: smell detectors are
  low precision, and coverage does not correlate with test effectiveness. No
  oracle/reference-based category, which needs a reference implementation to
  judge.

## Detection

- The comment guard delegates detection to the `comment-checker` binary; the
  test guard delegates detection to the `test-checker` binary, which is
  mandatory: a missing, stale or failing binary reports did-not-run and checks
  nothing. Each guard runs its own checker binary; the binaries stay distinct.
- Comment output is the binary's message appended raw, with no `Finding` model
  and no idempotent marker. Test findings are structured and carry the marker.
  This asymmetry is each guard's output contract.
- No bundled AST parser. AST precision comes from the downloaded binaries.
- Languages the binaries do not parse are ignored rather than matched with
  unvalidated rules.
- Content rules inspect added (`+`) lines only. Comments are stripped and blank
  lines ignored before counting, conditional skips do not count as skips, and the
  audit/CI pass cancels a moved test instead of counting it as deleted. A strip
  pass is whole-file: the binaries analyse the on-disk file, so approved
  pre-existing items in that file can be removed as well.
- Cross-file duplicate detection is the `test-checker` binary's job; the plugin
  stays per file.

## Configuration

- Precedence is environment > plugin tuple option; a config object is the lowest
  layer when a host supplies one. The exported entrypoint supplies none, so the
  observable precedence is environment > tuple. Env vars mirror tuple options
  per guard, prefixed `COMMENT_GUARD_` and `TEST_GUARD_` (`COMMENT_CHECKER_` is
  the legacy alias of the first and stays accepted).
- Options live in the plugin entry (V2 `plugins` entry's `options` object, or
  the V1 tuple) because OpenCode drops unknown top-level keys. The plugin never
  writes another plugin's config; a future config-hook contribution merges keys
  instead of overwriting the host's.
- Both guards are configured the same way: one option name per shared concept
  (`enabled`, `tools`, `timeout_ms`, `auto_fix`, `strip_policy`,
  `min_confidence`, `failure_notice`, `max_warnings_per_file`,
  `dedup_window_ms`, `custom_prompt`, `append_prompt`), resolved by one shared
  resolver instead of one per guard. `min_confidence` is the one differing
  default: `low` for comments and `medium` for tests. Where a concept only
  exists on one guard (the comment guard's `paths`, the test guard's
  `test_patterns`, `checks`, `test_command`), it stays under that guard's own key
  and is documented as an exception. Flat top-level options configure the
  comment guard only; the test guard reads its nested `test_guard` object.
- `auto_fix` is `off` by default on both guards and takes
  `off` | `propose` | `apply`; `strip_policy` selects the checker tier for the
  hook's removal pass when `auto_fix` is not `off` and for `guard cleanup`.
- Each guard owns its `enabled`, trigger tools and bypass markers; the test guard
  also owns per-rule severity. Neither reads another plugin's `disabled_hooks` or
  shares its per-session state.

## Host coexistence

- The plugin id and package name are unique. No `plugin` or `plugins` wrapper
  directory name is used, which would collide on a host scan.
- `tool.execute.after` never throws. It appends to `output.output` (marker for
  the test guard, raw for the comment guard) and never replaces existing output.
- Tool arguments are accepted in their normalized forms: `filePath` / `path` /
  `file_path` and `patchText` / `patch`.
- Every checker invocation is fail-open so one broken check cannot take down
  the plugin.
- The guards are written against the V1 hook contract (`createHooks`). The
  exported `Plugin.define` setup adapter translates V2 host events into that
  contract; it does not reimplement a guard.

## Reuse

- A mechanism one guard already uses may serve the other unless reuse changes
  observable output or breaks a constraint above.
- Shared: config resolution, diff and pre-image reads, budget, bypass markers,
  runner, glob, schema and
  `validate-config`, the `Finding` model, and the output append.
- Never shared: comment feedback through the `Finding` model or marker, a model
  call of any kind.

## Engineering

- Zero new runtime dependencies. Use the standard library and existing
  dependencies; detectors are the downloaded checker binaries.
- Ported rule motifs cite their origin and license in code: tamperguard (MIT),
  tampercheck (Apache-2.0), pr-test-guard (MIT), veredicto up to v0.3.3.
- The plugin never runs a destructive command. Test-command detection reports,
  it does not execute.
  The one deletion path is the checker binary's `--strip` pass (`cleanup` or
  opt-in `auto_fix`), which removes only what the repo config's `remove` entries
  approve; it is off in the live hook by default.
- Audit is read-only and bounded: git-tracked files where available,
  dependency/vendor and hidden paths excluded by default, a 500-file cap,
  secret-file patterns skipped, and no file content in logs. Explicit globs that
  target excluded or hidden paths report them as skipped. Debug logging records
  only tool name, file path and payload length.
- Each rule ships three tests: a positive, a negative that stays silent, and an
  anti-false-positive case.
