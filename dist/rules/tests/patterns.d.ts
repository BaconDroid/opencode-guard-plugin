export interface ExtensionTestNameRule {
    readonly extensions: readonly string[];
    readonly filename_prefixes: readonly string[];
    readonly filename_suffixes: readonly string[];
}
export interface PathPredicateContract {
    readonly source: string;
    readonly ref: string;
    readonly generated_from: string;
    readonly test_path_segments: readonly string[];
    readonly test_filename_prefixes: readonly string[];
    readonly test_filename_infixes: readonly string[];
    readonly extension_test_name_rules: readonly ExtensionTestNameRule[];
    readonly extension_languages: Readonly<Record<string, string>>;
    readonly harness_path_substrings: readonly string[];
    readonly harness_basenames: readonly string[];
    readonly harness_filename_prefixes: readonly string[];
    readonly sensitive_harness_path_substrings: readonly string[];
    readonly sensitive_harness_basenames: readonly string[];
    readonly sensitive_harness_filename_prefixes: readonly string[];
}
export declare const PATH_PREDICATE_CONTRACT: PathPredicateContract;
export interface TestPathTable {
    readonly directorySegments: readonly string[];
    readonly filenamePrefixes: readonly string[];
    readonly filenameInfixes: readonly string[];
}
export declare const TEST_PATH_TABLE: TestPathTable;
export declare const DEFAULT_TEST_PATTERNS: string[];
export interface HarnessPathTable {
    readonly pathSubstrings: readonly string[];
    readonly filenames: readonly string[];
    readonly filenamePrefixes: readonly string[];
}
export declare const HARNESS_PATH_TABLE: HarnessPathTable;
export declare const TEST_CONFIG_BASENAMES: readonly string[];
export declare const SENSITIVE_HARNESS_PATH_TABLE: HarnessPathTable;
export declare function matchesTestPathTable(filePath: string, table?: TestPathTable): boolean;
export declare function isTestPath(filePath: string, patterns: string[]): boolean;
export declare function isHarnessPath(filePath: string): boolean;
export declare function isTestConfigPath(filePath: string): boolean;
export declare function isSelectedTestPath(filePath: string, patterns: string[]): boolean;
export declare function isTestFileForAnalysis(filePath: string, patterns: string[]): boolean;
export declare const PLACEHOLDER_PATTERN: RegExp;
