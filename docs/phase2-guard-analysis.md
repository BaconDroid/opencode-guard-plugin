# Phase 2 analysis - guard plugin stack (2026-12-22)

Phase 1 (simplification, dead code, shared helpers, test tables, binary release 0.11.0 /
0.6.0, F8 exported docs, F9 comment blocks, F10 narrower demotion, GD8 contract lib,
F11 release alignment) is closed. Phase 2 goals: per-call efficiency, aggressiveness,
auto-delete robustness, standardisation/reuse.

In progress: explorer lane for the plugin hot path and binary invocation cost; candidates
will be appended as P2-n rows with evidence, expected value, risk and validation.
