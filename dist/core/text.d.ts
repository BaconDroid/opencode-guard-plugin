export declare function appendSection(lines: string[], heading: string, bullets: string[], intro?: string): void;
export declare function appendTable(lines: string[], heading: string, headers: readonly string[], rows: readonly (readonly string[])[]): void;
export declare function summaryFrom(text: string, marker: string): string | undefined;
export declare function decodeXml(value: string): string;
export declare function escapeCell(value: string): string;
export declare function parseXmlAttributes(attrText: string): Record<string, string>;
