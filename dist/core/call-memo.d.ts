import { type ExtractedChange } from "./diff";
export declare function callMemoKey(sessionID: string, callID: string, tool: string): string;
export declare class CallMemo {
    private readonly store;
    preimage(callID: string, filePath: string): string | undefined;
    read(key: string, filePath: string): string | undefined;
    changes(callID: string, derive: () => ExtractedChange[]): ExtractedChange[];
    private entry;
}
