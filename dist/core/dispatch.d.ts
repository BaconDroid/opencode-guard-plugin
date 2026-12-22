import { type TestCheckerRunner } from "./analyzer";
import { type CallMemo } from "./call-memo";
import type { GuardBaseConfig, Severity, TestEngine } from "./config";
import type { ToolGuard } from "../types";
export interface ResolvedTestGuard extends GuardBaseConfig {
    testPatterns: string[];
    testCommand?: string | null;
    checks: Record<string, Severity>;
    engine?: TestEngine;
    directory?: string;
}
export type TestGuard = ToolGuard;
export interface TestGuardDeps {
    runTestChecker?: TestCheckerRunner;
    memo?: CallMemo;
}
export declare function createTestGuard(getResolved: () => ResolvedTestGuard, deps?: TestGuardDeps): TestGuard;
