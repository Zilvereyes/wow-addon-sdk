/**
 * Independent, JSON-serializable contracts. VS Code/LuaLS/Continue are intentionally absent.
 *
 * @public
 */
export declare const METADATA_SCHEMA_VERSION: 2;
/**
 * @public
 */
export declare enum WoWClient {
    Unknown = "unknown",
    Retail = "retail",
    ClassicEra = "classic-era",
    BurningCrusadeClassic = "tbc-classic",
    WrathClassic = "wrath-classic",
    CataclysmClassic = "cataclysm-classic",
    MistsClassic = "mists-classic"
}
/**
 * Hardcore and Season of Discovery are game modes, not unique WOW_PROJECT_ID values.
 *
 * @public
 */
export declare enum WoWGameMode {
    Unknown = "unknown",
    Normal = "normal",
    Hardcore = "hardcore",
    SeasonOfDiscovery = "season-of-discovery"
}
/**
 * @public
 */
export type WoWClientFamily = 'unknown' | 'classic' | 'mainline';
import type { Diagnostic, SourceReference } from '@wow-addon/diagnostics';
/**
 * @public
 */
export type SavedVariableScope = 'account' | 'character';
/**
 * @public
 */
export interface InlineCondition {
    /** Original casing is preserved. Interpret the name case-insensitively. */
    readonly name: string;
    readonly values: readonly string[];
    readonly raw: string;
    readonly source: SourceReference;
}
/**
 * @public
 */
export interface MetadataDirective {
    readonly name: string;
    readonly normalizedName: string;
    readonly value: string;
    readonly rawValue: string;
    readonly source: SourceReference;
    readonly conditions: readonly InlineCondition[];
}
/**
 * @public
 */
export interface AddOnFileReference {
    readonly path: string;
    readonly source: SourceReference;
    readonly conditions: readonly InlineCondition[];
}
/**
 * @public
 */
export interface SavedVariableDeclaration {
    readonly name: string;
    readonly scope: SavedVariableScope;
    readonly validIdentifier: boolean;
    readonly source: SourceReference;
    readonly conditions: readonly InlineCondition[];
}
/**
 * @public
 */
export interface AddOnMetadata {
    readonly schemaVersion: typeof METADATA_SCHEMA_VERSION;
    readonly name: string;
    readonly tocPath: string;
    /** Specific client, if deducible from suffix. Unknown for family-wide TOCs. */
    readonly client: WoWClient;
    readonly clientFamily: WoWClientFamily;
    readonly gameMode: WoWGameMode;
    readonly tocSuffix: string | null;
    /** First interface version retained for compatibility; see interfaceVersions. */
    readonly interface?: string;
    readonly interfaceVersions: readonly string[];
    readonly savedVariables: readonly string[];
    readonly savedVariablesPerCharacter: readonly string[];
    readonly dependencies: readonly string[];
    readonly optionalDependencies: readonly string[];
    readonly files: readonly string[];
    readonly embeddedLibraries: readonly string[];
    /** Plain object for wire/JSON safety; directive spellings are retained. */
    readonly customMetadata: Readonly<Record<string, readonly string[]>>;
    /** Lossless semantic entries, including duplicates/conditions. */
    readonly directives: readonly MetadataDirective[];
    readonly fileEntries: readonly AddOnFileReference[];
    readonly savedVariableDeclarations: readonly SavedVariableDeclaration[];
    readonly sourceReferences: readonly SourceReference[];
}
/**
 * @public
 */
export interface TocEntry {
    readonly kind: 'blank' | 'comment' | 'directive' | 'file' | 'invalid';
    readonly raw: string;
    readonly source: SourceReference;
    readonly directive?: MetadataDirective;
    readonly fileEntry?: AddOnFileReference;
}
/**
 * @public
 */
export interface TocParseResult {
    readonly metadata: AddOnMetadata;
    readonly entries: readonly TocEntry[];
    readonly diagnostics: readonly Diagnostic[];
}
/**
 * Version of the separate client-environment input; metadata remains schema 2.
 *
 * @public
 */
export declare const CLIENT_ENVIRONMENT_SCHEMA_VERSION: 1;
/**
 * Explicit caller-supplied environment. Omitted optional fields mean unknown.
 * Unsupported values never imply activation. A contradictory known client/family
 * must be diagnosed by a selector rather than silently repaired.
 * Readonly fields are a TypeScript contract, not runtime validation or freezing.
 *
 * @public
 */
export interface ClientEnvironment {
    readonly schemaVersion: typeof CLIENT_ENVIRONMENT_SCHEMA_VERSION;
    readonly client: WoWClient;
    readonly clientFamily: WoWClientFamily;
    readonly gameMode?: WoWGameMode;
    readonly gameType?: string;
    readonly textLocale?: string;
}
/**
 * Caller-owned identity scoped to an installation or workspace. The caller
 * supplies a non-empty opaque ID shared by all variants of one logical AddOn.
 * No path, case or Unicode normalization is implied; validation is caller-owned.
 *
 * @public
 */
export interface AddOnIdentity {
    readonly logicalAddonId: string;
}
/**
 * Exact source identity, separate from logical identity and active selection.
 * Set tocVariantId to JSON.stringify([logicalAddonId, tocPath]). Preserve the
 * original path, supplied suffix and UTF-16 source reference without normalization.
 * Readonly is shallow: the existing SourceReference shape remains unchanged.
 *
 * @public
 */
export interface TocVariantIdentity extends AddOnIdentity {
    readonly tocVariantId: string;
    readonly tocPath: string;
    readonly tocSuffix: string | null;
    readonly source: SourceReference;
}
