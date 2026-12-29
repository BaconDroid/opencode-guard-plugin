import type { AutoFix, MinConfidence, Severity, StripPolicy } from "../../core/config";
import type { Analyzer, TestCheckerRunner } from "../../core/analyzer";
export interface TestEngineConfig {
    enabled: boolean;
    testPatterns: string[];
    checks: Record<string, Severity>;
    isTestFile?: boolean;
    minConfidence?: MinConfidence;
    autoFix?: AutoFix;
    stripPolicy?: StripPolicy;
    directory?: string;
    timeoutMs?: number;
}
export declare function createTestEngineAnalyzer(getConfig: () => TestEngineConfig, run?: TestCheckerRunner): Analyzer;
