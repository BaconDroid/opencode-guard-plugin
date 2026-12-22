import { type BypassMatchers } from "./bypass";
import type { FailureNotice } from "./config";
import { type ExtractedChange } from "./diff";
import type { PendingToolCall } from "./pending";
export declare function outputFailed(text: string): boolean;
export declare function tryResolveConfig<T>(getter: () => T): T | undefined;
export declare function resolveGuardConfig<T>(getResolved: () => T, fallback: T): T;
export declare class SessionOnce {
    private readonly seen;
    claim(key: string): boolean;
}
export declare function extractAfterChanges(toolLower: string, metadata: unknown, pendingCall: PendingToolCall | undefined): ExtractedChange[];
export declare const REMOVAL_BLOCKING_MARKERS: BypassMatchers;
export declare function allowFailureNotice(mode: FailureNotice | undefined, claimed: SessionOnce, key: string): boolean;
export declare function textHasBypass(text: string, matchers: BypassMatchers): boolean;
export declare function contentHasBypass(content: string | undefined, matchers: BypassMatchers): boolean;
export declare function contentHasDisableMarker(content: string | undefined, matchers: BypassMatchers): boolean;
