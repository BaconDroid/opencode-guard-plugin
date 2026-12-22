export type Severity = "off" | "warn";
export type TestEngine = "binary" | "regex";
export declare function asEngine(value: unknown): TestEngine | undefined;
export type StripPolicy = "conservative" | "balanced" | "aggressive";
export declare function asStripPolicy(value: unknown): StripPolicy | undefined;
export type MinConfidence = "low" | "medium" | "high";
export declare function asMinConfidence(value: unknown): MinConfidence | undefined;
export type FailureNotice = "once" | "always" | "off";
export declare function asFailureNotice(value: unknown): FailureNotice | undefined;
export type AutoFix = "off" | "propose" | "apply";
export declare function asAutoFix(value: unknown): AutoFix | undefined;
export interface GuardBaseConfig {
    enabled: boolean;
    customPrompt?: string;
    appendPrompt?: string;
    maxWarningsPerFile: number;
    dedupWindowMs?: number;
    triggerTools?: Set<string>;
    timeoutMs?: number;
    autoFix?: AutoFix;
    stripPolicy?: StripPolicy;
    minConfidence?: MinConfidence;
    failureNotice?: FailureNotice;
}
export interface CommandAdapterConfig {
    enabled: boolean;
    command?: string;
    timeoutMs?: number;
}
export declare function asString(value: unknown): string | undefined;
export declare function asCount(value: unknown, minimum: number): number | undefined;
export declare function asTools(value: unknown): string[] | undefined;
export declare function asPatterns(value: unknown): string[] | undefined;
export declare function asBoolean(value: unknown, fallback: boolean): boolean;
export declare function asLevel(value: unknown): Severity | undefined;
export interface ResolveInputs {
    options?: Record<string, unknown>;
    config?: Record<string, unknown>;
}
export declare function resolveOption<T>(coerce: (value: unknown) => T | undefined, envKey: string, key: string, inputs: ResolveInputs, legacyEnvKeys?: readonly string[]): T | undefined;
export interface RuleConfigSources {
    envPrefix: string;
    options?: Record<string, unknown>;
    config?: Record<string, unknown>;
    aliases?: Readonly<Record<string, readonly string[]>>;
}
export declare function resolveRuleConfig(schema: Record<string, Severity>, sources: RuleConfigSources): Record<string, Severity>;
export declare function asRecord(value: unknown): Record<string, unknown> | undefined;
