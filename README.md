# opencode-guard-plugin

Stop the comment slop.

OpenCode plugin that guards comments and tests: it warns when new comments or
docstrings are added (wrapping the `comment-checker` CLI from
`BaconDroid/comment-checker`) and ships a deterministic test guard that
discourages weakened tests. Both surface their findings in tool output.

## Origin

This is an independent repository that shares history with upstream
[`ajoslin/opencode-comments-plugin`](https://github.com/ajoslin/opencode-comments-plugin);
the two have diverged (the upstream has no test guard and no audit tooling, and
the comment guard here derives from the `comment-checker` hook in
[oh-my-opencode](https://github.com/code-yeongyu/oh-my-opencode)). Review
upstream by hand and port only convention-following, non-superseded changes:

```bash
git remote add upstream https://github.com/ajoslin/opencode-comments-plugin.git
git fetch upstream && git log --oneline master..upstream/master
```

Related hooks and the ported rule sources are listed in
[`docs/related-projects.md`](docs/related-projects.md).

## Install

### From Git

There is no npm package. Install the plugin straight from its repository:

```bash
bun add github:BaconDroid/opencode-guard-plugin
```

Or clone it and build locally:

```bash
git clone https://github.com/BaconDroid/opencode-guard-plugin
cd opencode-guard-plugin
bun install
bun run build
```

Then point your OpenCode config at the installed package, or at the built
`dist/index.js` from a local checkout:

```json
{
  "plugin": ["opencode-guard-plugin"]
}
```

## Configuration

On the OpenCode V2 host the plugin is an entry of the `plugins` array and its options sit in the entry's `options` object; the plugin reads them from its setup context (`ctx.options`):

```json
{
  "plugins": [
    {
      "package": "opencode-guard-plugin",
      "options": { "comment_guard": { "custom_prompt": "DETECTED:\n{{comments}}\nFix it." } }
    }
  ]
}
```

The V1 form is still accepted: `"plugin": [["opencode-guard-plugin", { "comment_guard": { ... } }]]`. The two guards use the same shape: `comment_guard` and `test_guard`. `comment_checker` is the legacy name of the first key and is still accepted. Options cannot go as unknown top-level config keys: opencode validates its config against a fixed schema and drops them before plugins see them.

A full `custom_prompt` example (the plugin's warning rewritten in simple English) is in [`examples/custom-prompt.json`](examples/custom-prompt.json), with the prompt itself explained in [`docs/comment-guidelines.md`](docs/comment-guidelines.md).

Available options (all under `comment_guard`):

| Option | Type | Default | Meaning |
|---|---|---|---|
| `enabled` | boolean | `true` | Disable the comment guard entirely. |
| `custom_prompt` | string | CLI default | Replaces the warning message. `{{comments}}` is replaced by the detected comments. |
| `max_warnings_per_file` | number | `0` | Stop warning after N warnings about the same file in one session. `0` = unlimited. |
| `dedup_window_ms` | number | `30000` | Suppress a repeat warning about the same file within this window. `0` = no dedup. |
| `tools` | string[] or CSV string | `["write","edit","apply_patch"]` | Which tools trigger the check. |
| `paths` | string[] or CSV string | unset | Only check files matching these globs. Unset = every file. |
| `auto_fix` | `"off"`, `"propose"` or `"apply"` | `"off"` | Off only reports. `propose` runs the checker's removal pass with `--propose` and writes nothing. `apply` lets the checker delete what the repo config approves. See [Auto-fix](#auto-fix). |
| `strip_policy` | `"conservative"`, `"balanced"` or `"aggressive"` | `"balanced"` | Removal tier passed to the checker as `--strip-policy`; no effect while `auto_fix` is `off`. |
| `min_confidence` | `"low"`, `"medium"` or `"high"` | `"low"` | Confidence floor passed to `comment-checker` as `--min-confidence`: `medium` drops `unnecessary-comment` and other low-tier reasons, `high` keeps only the proven smells. |
| `failure_notice` | `"once"`, `"always"` or `"off"` | `"once"` | How often a checker failure or skip notice (did-not-run, stale binary, withheld (test guard only), parse-budget skip, unparsed/oversize file skip) is shown per session. |
| `timeout_ms` | number | `5000` | How long to wait for the CLI before ignoring it. |
| `append_prompt` | string | unset | Opt-in text appended after the warning, keeping the default (or `custom_prompt`) message intact. |

Keep the default CLI warning and add your own line to it, for example:

```json
{
  "plugin": [
    ["opencode-guard-plugin", { "comment_guard": { "append_prompt": "Be concise, specific, and direct by default." } }]
  ]
}
```

`append_prompt` is not passed to the CLI; the plugin appends it to the warning it already injects.

The options may also be given flat, without the `comment_guard` wrapper (`["opencode-guard-plugin", { "tools": ["write"] }]`); both forms are equivalent.

Every option can also be set (and overridden) through the environment, which
always wins. Each shared option accepts `COMMENT_GUARD_<OPTION>` or
`TEST_GUARD_<OPTION>` in upper snake case (`COMMENT_GUARD_MIN_CONFIDENCE`,
`TEST_GUARD_TIMEOUT_MS`); `tools`, `paths` and `test_patterns` are
comma-separated. The comment guard's paths option is `COMMENT_GUARD_PATHS`;
the test guard also reads `TEST_GUARD_TEST_PATTERNS`, `TEST_GUARD_TEST_COMMAND`
and `TEST_GUARD_CHECK_<RULE>`. The legacy `COMMENT_CHECKER_*` prefix remains
accepted for the comment guard when the `COMMENT_GUARD_*` variable is unset.

## Behavior

- Runs on the tools in `tools` (`write`, `edit`, and `apply_patch` by default).
- If the CLI detects comments, it appends the warning message to the tool output, so the model that called the tool reads it on its next turn. Nothing is blocked. The file is rewritten only when `auto_fix` is set, and then by the checker binary, not the plugin.
- Bypass matching works on the change diff: for `edit` and `apply_patch` the plugin passes the old and the new snippet, and for `write` it reads the previous on-disk content into the preimage, so an allow marker only covers comment lines the change added. The checker is gated on the text it will analyze (`mayContainComment`): the whole post-change file when `auto_fix` is on (the strip pass reads the whole file), the added snippet or new content when it is off; when the language is known, the text is readable and contains no comment opener token (`//`, `/*`, `#`, `--`, `<!--`, `{-`, `(*`, `=begin`, `"""`, `'''`), it is not spawned (`.comment-checker.json` is always checked); an unread file or unknown language fails open and spawns it. When it runs, the new content or edit snippets are passed to the checker.
- Live warnings inspect the change only. A `--strip` pass (`auto_fix` or `guard cleanup`) is different: both binaries analyse the whole on-disk file, so with a matching `remove` entry in the repository config, already-existing approved comments or tests in that file can be removed too.
- The `comment-checker` version is resolved from the latest GitHub release (checked at most once a day); offline it uses a cached release tag or the built-in version. The binary for that version is downloaded on demand into `~/.cache/opencode-guard-plugin/bin/<version>/` when the cache does not already have it - the exact order is listed under [Detection](#detection). A cached binary that reports a different `--version` than the resolved cache version is rejected with a warning shown once per session, instead of running comment checks through the wrong binary.
- Inline bypass: `// comment-guard: allow <reason>` within +/-2 lines of the added comments suppresses the file's warning; file-level `// comment-guard-disable-file` suppresses it outright, including when the marker sits outside the edited snippet. The checker binary honours its own `// comment-checker: allow <class> -- <reason>` marker when it runs; the plugin does not interpret that marker. Either marker anywhere in the file or the change also blocks the removal pass (see [Auto-fix](#auto-fix)). A suppressed or warned file with markers reports them under a "Comment guard bypass recorded" footer.

### Auto-fix

`auto_fix` is `off` by default on both guards. It never makes the plugin write a
file: it passes `--strip` (and `--propose` for `propose`) to the checker binary,
which removes only what the repository's own checker config approves
(`remove` entries in `.comment-checker.json` / `.test-checker.json`).

Two gates must both pass before anything is removed. First, an approval: both
checker binaries fail closed, so without a matching `remove` entry in the git
root's `.comment-checker.json` / `.test-checker.json` they remove nothing and
keep every flagged item awaiting approval. Second, a bypass: a change that
carries a `comment-guard:` / `comment-checker:` / `test-guard:` /
`test-checker:` marker, or whose on-disk file carries one outside the edited
snippet, never reaches the removal pass. Both guards render the checker's
cleanup summary when one is produced: comment-checker prints its
`[comment-checker] strip:` summary, and test-checker prints
`[test-checker] cleanup pass` (`removed:` / `proposed:` lines).

Removal passes are also gated on minimum binary versions: `comment-checker`
>= 0.11.0 and `test-checker` >= 0.5.0 (both `auto_fix` and `guard cleanup`).
Earlier `comment-checker` builds strip unconditionally, and earlier
`test-checker` builds predate `--strip-policy` / `--propose`. A binary older
than its minimum, or whose `--version` output cannot be parsed, never receives
`--strip` / `--propose`: the run reports that the removal pass needs the
minimum version instead. Ordinary checks are not gated, so an older binary with
`auto_fix: "off"` still reports findings; it only ever gets reported findings,
never a removal pass.

## Detection

Detection is local and deterministic (tree-sitter parsing in the `comment-checker` binary); no LLM is involved. The rules, with examples:

| Input | Result |
|---|---|
| `// adds a and b` (new) | flagged |
| `def f():\n    """Return one."""` | flagged (docstrings are comments too) |
| `const s = "// not a comment"` | ignored (inside a string, not a comment) |
| `// eslint-disable-next-line`, `// prettier-ignore`, `// @ts-expect-error`, `// noqa` | ignored (directives) |
| `#!/usr/bin/env node` | ignored (shebang) |
| `// TODO: fix this` | flagged |
| `// given a\n// when b\n// then c` | flagged |
| `// Note: we do X here` | flagged with a distinct "agent memo" alert |
| an `edit` that keeps an existing comment unchanged | not flagged |

Directive and shebang handling is heuristic: `biome-ignore`, for example, is currently flagged.

## Test guard

The plugin also ships a deterministic **test guard** that discourages weakening
tests. It reuses the same tuple, under a sibling `test_guard` key:

```json
{
  "plugin": [
    ["opencode-guard-plugin", {
      "comment_guard": { "custom_prompt": "DETECTED:\n{{comments}}\nFix it." },
      "test_guard": {
        "enabled": true,
        "auto_fix": "off",
        "strip_policy": "balanced",
        "timeout_ms": 5000,
        "checks": { "skip-added": "warn", "gate-weakened": "warn" }
      }
    }]
  ]
}
```

Every `test-checker` binary rule id defaults to `warn` because the binary
already applies its own confidence gate. `off` disables a rule. The test guard
never blocks; it rewrites a file only through `auto_fix` (default `off`) and
then via the test-checker binary (see [Auto-fix](#auto-fix)). All internal guard
errors are swallowed (fail-open), so the guard can never prevent the agent's
action.
It shares the comment guard's option names and defaults: `enabled`, `tools`,
`timeout_ms`, `auto_fix`, `strip_policy`, `min_confidence`,
`max_warnings_per_file`, `dedup_window_ms`, `custom_prompt`,
`append_prompt`, `failure_notice`. Its `min_confidence` default is `medium` (the
binary's own default gate), unlike the comment guard's `low`: `medium` hides
low-tier findings such as `echo-test`, `source-grep-test`, `test-volume` and a
demoted `test-removed`; set `min_confidence: "low"` to see them, `"high"` for
only the proven ones.

### Detection

The test guard detects only through the downloaded `test-checker` binary,
mirroring how the comment guard uses the `comment-checker` binary. The binary is
resolved from the latest GitHub release of `BaconDroid/test-checker` (checked at
most once a day), cached under
`~/.cache/opencode-guard-plugin/test-checker/<version>/`, and downloaded on
demand. It is AST-grade (tree-sitter) for every language the bundled `test-checker` build parses (35, see [Languages](https://github.com/BaconDroid/test-checker#languages)); a language without a test-body query reports no body-based findings.

If the binary is unavailable (offline, unsupported platform, timeout or a
download failure), the guard reports a did-not-run notice (`failure_notice`
controls how often) and checks nothing; there is no in-process rule set.
`TEST_CHECKER_VERSION` pins the binary version (plain `x.y.z` only) and outranks
a cached release tag; offline the plugin uses a cached release tag, with no
built-in version for this binary.

Before using a cached binary, the plugin probes its `--version` and compares it
with the version it resolved for the cache directory. On a mismatch it reports
did-not-run once per session, names both versions, and checks nothing for that
run instead of silently trusting the wrong binary. The same check applies to
`comment-checker`.

`test_patterns` overrides the built-in test-path table; leave it unset to use
the table. The table matches the binary's `is_test_path`: a directory segment
`tests`, `test`, `__tests__`, `spec`, or `specs`; a filename prefix `test_` or
`test-`; or a filename infix `_test.`, `.test.`, `.spec.`, or `_spec.`.

Harness/config paths (CI workflows, `.test-checker.json`,
`jest`/`vitest`/`karma` config, `pytest.ini`, `tox.ini`, `conftest.py`,
`package.json`, ...) are classified independently, mirroring the binary's
`is_harness_path`, and are always forwarded to the binary so
`config-edited`/`harness-edited`/`gate-weakened` fire even when they do not match
`test_patterns`. The live hook, audit, CI check and cleanup share this gate, and
a path that is both a test path and a harness path (for example
`tests/conftest.py`) is handled as harness.

The plugin never spawns a binary by name from `PATH`; each binary is resolved to an absolute path in this order:

- comment guard: the cache at
  `$XDG_CACHE_HOME/opencode-guard-plugin/bin/<version>/comment-checker`
  (with `XDG_CACHE_HOME` unset, `~/.cache/...`), downloading on demand
- test guard: the cache only, at
  `$XDG_CACHE_HOME/opencode-guard-plugin/test-checker/<version>/test-checker`
  (the binary has no npm package), downloading on demand

This is deliberately different from the test-checker's own documented Claude
Code/OpenCode hook command, which invokes `test-checker` by name and therefore
resolves it from `PATH`; if that command is not on `PATH` the edit goes
unchecked and the wrapper stays silent. The plugin never shells out by name, so
a stale `PATH` cannot change which binary it uses.

Rule ids are a generated contract with the `test-checker` binary; its refresh
and drift commands are in the [Development](#development) table. Every binary id
is enabled at `warn` because the binary has already applied its own confidence
gate, and each rule's signal is described in the `test-checker` README.

Legacy config ids from the removed in-process rules keep working through these
aliases. An explicit legacy override applies to every listed binary id unless
that id is configured itself:

| legacy config id | binary id(s) | why |
|---|---|---|
| `skip-focus-added` | `skip-added`, `focus-added` | the old rule flagged `.skip` and `.only` together; the binary splits them |
| `tautological-assertion` | `tautological-assertion`, `constant-assertion` | the old always-true check also covered literal-vs-literal comparisons |
| `matcher-loosened` | `weakened-assertion` | a weaker matcher for the same assertion subject is the binary's diff-aware weakening rule |
| `empty-test` | `gutted-test` | the old rule only flagged an empty/trivial body, which the binary reports as an emptied test; it did not flag executable bodies that merely lack an assertion |
| `forced-success` | `gate-weakened` | forcing a command to pass weakens the test gate itself |
| `expected-from-sut` | `expected-copied-from-actual` | an expectation produced by the code under test copies the actual value |
| `weakened-config` | `gate-weakened`, `harness-edited` | the old rule flagged gate bypasses (`@ts-nocheck`, `--no-verify`, `ruff: noqa`), coverage gates (`fail_under=0`/lowered), and config files; it had no retry or numeric-tolerance pattern |

Findings are also gated by the configured confidence floor (`min_confidence`,
default `medium` for this guard): the binary receives `--min-confidence` and
applies it to both its findings and its removal candidates, so only
`medium`/`high` findings reach the tool output by default (each is shown with
its `(confidence: ...)`). Set `min_confidence: "low"` to surface the low-tier
findings too. Binary findings are trusted as reported.

The rule-id check is **advisory, not a required check**. CI runs it with
`continue-on-error: true` after cloning tc main, so a stale checkout of the
test-checker repo cannot block an unrelated PR.

The real-binary contract test is opt-in: set `TC_BINARY` to the absolute path
of a local test-checker build you trust (it also overrides the binary used by
`guard cleanup`), e.g.
`TC_BINARY=/path/to/test-checker bun test src/rules/tests/real-binary.test.ts`.

Inline bypass: `// test-guard: allow <reason>` (within +/-2 lines of a finding)
or file-level `// test-guard-disable-file`; markers are surfaced in a "Test
guard bypass recorded" footer.

`tools` restricts which tools the guard reacts to (default
`["write","edit","apply_patch"]`), mirroring `comment_guard.tools`.

Env vars mirror the comment guard: `TEST_GUARD_ENABLED`,
`TEST_GUARD_STRIP_POLICY`, `TEST_GUARD_AUTO_FIX`, `TEST_GUARD_MIN_CONFIDENCE`, `TEST_GUARD_FAILURE_NOTICE`, `TEST_GUARD_TIMEOUT_MS`,
`TEST_GUARD_TEST_PATTERNS`, `TEST_GUARD_TEST_COMMAND`, `TEST_GUARD_TOOLS`,
`TEST_GUARD_MAX_WARNINGS_PER_FILE`, `TEST_GUARD_DEDUP_WINDOW_MS`,
`TEST_GUARD_CUSTOM_PROMPT`,
`TEST_GUARD_APPEND_PROMPT`, and `TEST_GUARD_CHECK_<RULE>` (env > tuple options).
`TEST_CHECKER_VERSION` pins the installed `test-checker` binary version.

### Audit

A read-only custom tool `guard_audit` (plus the `/guard-audit` command)
reviews EXISTING comments and tests and returns a cleanup plan the agent
applies afterwards:

```jsonc
{ "scope": "both", "paths": ["src/", "tests/"], "format": "markdown", "include_advisory": false }
```

### Cleanup

`guard_cleanup` (plus `/guard-cleanup`) runs test-checker's `--strip` cleanup
pass over the repository's test files. It accepts optional `paths` (an array of
paths or globs to restrict the walk) and `propose` (boolean dry run); both
default to the full walk and a real run.

The binary analyzes each file on disk as a whole and removes only test blocks
covered by a human-approved `remove` entry in the git root's
`.test-checker.json`. The plugin never rewrites an unapproved candidate and
never relaxes the approval gate. The report lists what was removed and what was
kept awaiting approval.

The intended workflow is report first, approve narrowly, then clean up:

1. Run `guard_audit` or `opencode-guard-plugin guard audit --scope tests` to
   see the cleanup candidates.
2. A human adds a `remove` entry to `<git root>/.test-checker.json`:

```jsonc
{
  "remove": [
    {
      "glob": "tests/report.test.ts",
      "rules": ["duplicate-test"],
      "reason": "covered by report-format.test.ts since the table rewrite"
    }
  ]
}
```

   `reason` must be at least 12 characters. Keep both the glob and the rule list
   as narrow as the case allows.
3. Run `guard_cleanup`, `/guard-cleanup` or
   `opencode-guard-plugin guard cleanup`. Only approved candidates are
   removed; the rest are reported again.

### CLI (CI parity)

The same test guard is exposed as a CLI for pre-merge use. `test_command` is
auto-detected from `package.json`, `pytest.ini`/`pyproject.toml`, `go.mod`,
`Cargo.toml`, `pom.xml` or `build.gradle`, and can be overridden via the
`test_command` option or `TEST_GUARD_TEST_COMMAND`.

```bash
opencode-guard-plugin guard check [--base <rev>] [--scope tests|comments|both] [--json] [--include-advisory]
opencode-guard-plugin guard validate-config [config.json]
opencode-guard-plugin guard audit [--scope comments|tests|both] [--paths a,b] [--json] [--include-advisory]
opencode-guard-plugin guard cleanup [--propose | --dry-run] [--paths a,b] [--strip-policy <level>]
```

`guard validate-config` reads the guard options object (`{ "comment_guard": {...},
"test_guard": {...} }`; the legacy `comment_checker` key is accepted), the flat
comment-guard form (`{ "auto_fix": "propose" }`), a V2 plugin entry
(`{ "package": "...", "options": { ... } }`), or a full opencode config
(`{ "$schema": "...", "plugins": [{ "package": "...opencode-guard-plugin", "options": {...} }] }`,
which validates the guard's own entry). Unknown top-level keys are rejected.

`--include-advisory` lowers the test guard's confidence floor from `medium` to
`low` in `check` and `audit` output, surfacing low-confidence findings.

`guard check` exits non-zero when the diff trips a rule, so it can gate a PR.
It always inspects the diff against `--base` (default `HEAD`); the older `--diff`
flag is still accepted for compatibility and has no effect. `--scope` defaults to
`tests`; `comments` runs the comment-checker binary over the added lines of the
changed files, and `both` runs both.

`guard cleanup` walks the repository's test files, runs the test-checker
`--strip --strip-policy <level>` pass on each, and prints the removed and
kept-awaiting-approval items. `--propose` (alias `--dry-run`) passes `--propose`
and writes nothing; `--paths` restricts the walk to the comma-separated globs.
The binary's own confidence gate applies: cleanup no longer widens it with
`--min-confidence low`. Each file is re-read after the run, and a reported
removal that left the content unchanged is surfaced as a warning. The `guard_cleanup`
tool uses `test_guard.strip_policy`; the CLI flag uses `--strip-policy` and
falls back to `TEST_GUARD_STRIP_POLICY`, otherwise `balanced`: `conservative`
takes only the proven tier, `balanced` adds the audited heuristics, and
`aggressive` also takes the low-confidence telemetry such as `echo-test` and
`mirror-implementation-test`.

The flag needs a `test-checker` build that implements `--strip-policy`; 0.5.0 is
the first release that does (the current release is 0.6.0, and comment-checker is
0.11.0). A build without it drops the unknown argument and
removes every approved candidate, which is `aggressive` but not a narrower tier;
the cleanup report names that case instead of letting it pass as the configured
level. The binary echoes the level it applied, so a missing or different level
produces a warning line above the results.
Harness/config files are selected by the shared gate and listed as skipped
because `--strip` runs on test bodies. It exits 0 on success, including when
nothing was approved or removed. A missing binary is reported and treated as a
no-op rather than a failure.

### Language matrix and limits

The `test-checker` binary is AST-grade (tree-sitter) and owns all test rules
(rule motifs ported from tamperguard MIT, tampercheck Apache-2.0, pr-test-guard
MIT and veredicto up to v0.3.3). Language detection covers every extension the
bundled `test-checker` builds parse - 35 languages including Ruby, Java, C#,
PHP, Kotlin, Swift, Scala, Elixir, Lua, C, C++, Groovy, OCaml, Elm and Bats - so
audit, CI and cleanup select those test files too.

### Known limits

The `test-checker` binary is mandatory. When it is missing, stale, unparseable
or failing, the guard reports did-not-run and checks nothing.

`guard cleanup` requires a test-checker release that includes `--strip`.
Builds older than 0.5.0 are refused before any removal pass runs (see
[Auto-fix](#auto-fix)). The stale-binary warning covers an older cached binary
on the hook path. A binary that reports 0.5.0 or newer but predates `--strip`
ignores the flag and prints no cleanup summary, so the cleanup reports that the
binary predates `--strip` and rewrites nothing (fail-open). Upgrade the
test-checker release and run the cleanup again.

## Debug

Set `GUARD_DEBUG=1` to log what both guards, the analyzers and the CLI do to stderr. `COMMENT_CHECKER_DEBUG=1` and `TEST_GUARD_DEBUG=1` remain accepted as per-guard aliases (test-guard modules also accept `COMMENT_CHECKER_DEBUG`, for compatibility). Any other value (including `0`) logs nothing.

## Development

```bash
bun install
bun run build
bun test
bun run typecheck
```

Two JSON files are generated contracts with the `test-checker` binary; do not
edit them by hand. Set `TC_REPO` to a current checkout when the default
`../test-checker` is stale or absent.

| file                                   | source                                                                            | refresh                         | drift check                     |
| -------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------- | ------------------------------- |
| `src/rules/tests/binary-rule-ids.json` | test-checker README `## Rules` paragraph                                          | `npm run rules:generate`        | `npm run check:rule-ids`        |
| `src/rules/tests/path-predicates.json` | test-checker `eval/path-predicates.json`, itself generated from `src/language.rs` | `npm run rules:path-predicates` | `npm run check:path-predicates` |

Each `check:` command compares the contract content: `check:rule-ids` compares
the id set, and `check:path-predicates` compares the predicate body. The recorded
`ref` is provenance only, so a sibling commit that leaves the content unchanged
does not fail the check. The path-predicate artifact records the `source`
repository and `ref` it came from; `src/rules/tests/patterns.ts` reads its
tables, so the test and harness path predicates track the binary instead of a
hand transcription.

The invariants a change must preserve are in
[`docs/design-constraints.md`](docs/design-constraints.md).
