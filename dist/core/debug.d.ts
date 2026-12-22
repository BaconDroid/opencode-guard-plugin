export type DebugLog = (...args: unknown[]) => void;
export declare function createDebugLog(prefix: string, enabled: boolean): DebugLog;
export declare function guardDebugEnabled(): boolean;
export declare function commentDebugEnabled(): boolean;
export declare function testDebugEnabled(): boolean;
