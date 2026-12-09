import { WoWClient, WoWGameMode, type TocParseResult } from '@wow-addon/addon-metadata';
/**
 * @public
 */
export interface TocParseOptions {
    /** Explicit environment selection; never inferred from a Hardcore/SoD TOC suffix. */
    readonly client?: WoWClient;
    readonly gameMode?: WoWGameMode;
}
/**
 * @public
 */
export declare function parseToc(content: string, tocPath: string, options?: TocParseOptions): TocParseResult;
