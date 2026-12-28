import type { TestCheckerRunner } from "./core/analyzer";
import { type Language } from "./core/diff";
import type { ResolvedTestGuard } from "./core/dispatch";
export declare const MAX_FILES = 500;
export interface AuditFile {
    filePath: string;
    display: string;
    language: Language;
    isTestFile?: boolean;
    testEligible?: boolean;
}
export interface CommentFinding {
    filePath: string;
    line: number;
    action: "remove" | "adjust" | "keep";
    confidence: "high" | "medium" | "low";
    text: string;
}
export interface TestAuditFinding extends CommentFinding {
    rule: string;
}
export interface AuditReport {
    scope: string;
    comments: CommentFinding[];
    tests: TestAuditFinding[];
    skipped: string[];
    didNotRun: string[];
    generatedAt: string;
    truncated?: boolean;
    testCommand?: string | null;
}
export declare function isSecretFile(filePath: string): boolean;
export interface RepositoryFileList {
    files: string[];
    truncated: boolean;
    skipped: string[];
}
export declare function enumerateRepositoryFiles(directory: string, paths: string[] | undefined): RepositoryFileList;
export declare function listRepositoryFiles(directory: string, paths: string[] | undefined): string[];
export interface ParsedComment {
    line: number;
    text: string;
    reason?: string;
    severity?: string;
}
export declare function parseCommentsXml(xml: string): ParsedComment[];
export declare function classifyComment(comment: {
    text: string;
    reason?: string;
    severity?: string;
}): {
    action: CommentFinding["action"];
    confidence: CommentFinding["confidence"];
};
export declare function auditTestFile(file: AuditFile, includeAdvisory: boolean, deps?: TestAuditDeps): Promise<{
    findings: TestAuditFinding[];
    didNotRun?: string;
}>;
export interface CommentAuditDeps {
    directory?: string;
    runCheck?: (filePath: string, content: string) => Promise<CheckOutcome>;
}
export interface TestAuditDeps {
    directory?: string;
    runTest?: TestCheckerRunner;
}
export interface AuditDeps extends CommentAuditDeps, TestAuditDeps {
}
export interface CheckOutcome {
    findings: ParsedComment[];
    didNotRun?: string;
}
export declare function auditComments(file: AuditFile, deps?: CommentAuditDeps): Promise<{
    findings: CommentFinding[];
    didNotRun?: string;
}>;
export declare function renderAudit(report: AuditReport, format?: "markdown" | "json", directory?: string): string;
export interface AuditRunOptions {
    scope: "comments" | "tests" | "both";
    paths?: string[];
    format?: "markdown" | "json";
    includeAdvisory?: boolean;
    directory: string;
    getConfig: () => ResolvedTestGuard;
}
export declare function runAudit(options: AuditRunOptions, deps?: AuditDeps): Promise<string>;
export declare function parsePathsArgument(paths: string[] | undefined): string[] | null | undefined;
export declare function requirePathsArgument(paths: string[] | undefined): string[] | undefined;
export declare function createGuardAuditTool(options: {
    directory: string;
    getConfig: () => ResolvedTestGuard;
    deps?: AuditDeps;
}): {
    description: string;
    args: {
        scope: import("zod").ZodOptional<import("zod").ZodEnum<{
            tests: "tests";
            comments: "comments";
            both: "both";
        }>>;
        paths: import("zod").ZodOptional<import("zod").ZodArray<import("zod").ZodString>>;
        format: import("zod").ZodOptional<import("zod").ZodEnum<{
            markdown: "markdown";
            json: "json";
        }>>;
        include_advisory: import("zod").ZodOptional<import("zod").ZodBoolean>;
    };
    execute(args: {
        scope?: "tests" | "comments" | "both" | undefined;
        paths?: string[] | undefined;
        format?: "markdown" | "json" | undefined;
        include_advisory?: boolean | undefined;
    }, context: import("@opencode-ai/plugin").ToolContext): Promise<string>;
};
export declare const GUARD_AUDIT_COMMAND: {
    template: string;
    description: string;
};
