import type { MinConfidence, StripPolicy } from "./core/config";
import type { ExtractedChange } from "./core/diff";
import { REMOVAL_MIN_VERSIONS } from "./constants";
import type { CheckResult, HookInput, TestCheckerFinding, TestCheckerResult } from "./types";
export declare function commentHookInput(options: {
    sessionID: string;
    toolName: string;
    cwd: string;
    toolInput: HookInput["tool_input"];
}): HookInput;
export declare function testCheckerHookInput(options: {
    sessionID: string;
    toolName: string;
    cwd: string;
    isTestFile: boolean;
    toolInput: HookInput["tool_input"];
}): HookInput;
export declare function changeTestCheckerHookInput(change: Pick<ExtractedChange, "filePath" | "isNew" | "oldText" | "newText">, options: {
    sessionID: string;
    cwd: string;
    isTestFile: boolean;
}): HookInput;
export declare function getCommentCheckerPath(): Promise<string | null>;
export declare function getCommentCheckerPathSync(): string | null;
export declare function startBackgroundInit(): void;
export declare function getTestCheckerPath(): Promise<string | null>;
export declare function getTestCheckerPathSync(): string | null;
export declare function startTestCheckerBackgroundInit(): void;
export declare function resolveTestCheckerPath(cliPath: string | undefined, syncPath?: () => string | null, resolvePath?: () => Promise<string | null>): Promise<string | null>;
interface RemovalOptions {
    strip?: boolean;
    propose?: boolean;
    stripPolicy?: StripPolicy;
}
export interface RunOptions extends RemovalOptions {
    cliPath?: string;
    prompt?: string;
    timeoutMs?: number;
    minConfidence?: MinConfidence;
    expectedVersion?: string;
}
export type CheckerBinaryName = keyof typeof REMOVAL_MIN_VERSIONS;
export declare function removalVersionReason(binaryPath: string, binaryName: CheckerBinaryName, timeoutMs?: number): Promise<string | null>;
export declare function runCommentChecker(input: HookInput, options?: RunOptions): Promise<CheckResult>;
export declare function parseWithheldNotice(stderr: string): string | undefined;
export declare function parseCleanupSummary(stderr: string): string | undefined;
export declare function parseSkippedNotice(stderr: string): string | undefined;
export interface RunTestOptions extends RemovalOptions {
    cliPath?: string;
    timeoutMs?: number;
    expectedVersion?: string;
    minConfidence?: MinConfidence;
}
export declare function parseTestCheckerFindings(stderr: string, fallbackFile?: string): TestCheckerFinding[] | null;
export declare function runTestChecker(input: HookInput, options?: RunTestOptions): Promise<TestCheckerResult>;
export {};
