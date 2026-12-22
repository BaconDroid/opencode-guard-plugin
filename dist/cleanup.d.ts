import type { StripPolicy } from "./core/config";
import type { ResolvedTestGuard } from "./core/dispatch";
import type { HookInput } from "./types";
export interface CleanupItem {
    name: string;
    rule: string;
}
export interface CleanupStderrSummary {
    removed: CleanupItem[];
    kept: CleanupItem[];
    note?: string;
    summary: boolean;
    policy?: string;
}
export interface CleanupFileReport {
    filePath: string;
    display: string;
    removed: CleanupItem[];
    kept: CleanupItem[];
    summary: boolean;
    note?: string;
    error?: string;
    policy?: string;
    contentChanged?: boolean;
    warning?: string;
}
export interface CleanupReport {
    directory: string;
    files: CleanupFileReport[];
    skipped: string[];
    binaryAvailable: boolean;
    unsupported: boolean;
    version?: string;
    generatedAt: string;
    stripPolicy: StripPolicy;
    reportedPolicy?: string;
    propose?: boolean;
}
export type CleanupRun = {
    kind: "output";
    stderr: string;
    exitCode: number;
} | {
    kind: "did-not-run";
    reason: string;
};
export interface CleanupDeps {
    run?: (input: HookInput, binaryPath: string, timeoutMs: number, policy: StripPolicy, propose: boolean) => Promise<CleanupRun>;
}
export interface CleanupOptions {
    directory: string;
    testPatterns?: string[];
    paths?: string[];
    cliPath?: string;
    timeoutMs?: number;
    stripPolicy?: StripPolicy;
    propose?: boolean;
}
export declare function parseCleanupSummary(stderr: string): CleanupStderrSummary;
export declare function collectCleanup(options: CleanupOptions, deps?: CleanupDeps): Promise<CleanupReport>;
export declare function renderCleanup(report: CleanupReport): string;
export declare function runCleanup(options: CleanupOptions, deps?: CleanupDeps): Promise<string>;
export declare function createGuardCleanupTool(options: {
    directory: string;
    getConfig: () => ResolvedTestGuard;
    deps?: CleanupDeps;
}): {
    description: string;
    args: {
        paths: import("zod").ZodOptional<import("zod").ZodArray<import("zod").ZodString>>;
        propose: import("zod").ZodOptional<import("zod").ZodBoolean>;
    };
    execute(args: {
        paths?: string[] | undefined;
        propose?: boolean | undefined;
    }, context: import("@opencode-ai/plugin").ToolContext): Promise<string>;
};
export declare const GUARD_CLEANUP_COMMAND: {
    template: string;
    description: string;
};
