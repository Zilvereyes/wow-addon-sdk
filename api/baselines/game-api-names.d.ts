import type { GlobalDeclaration } from '@wow-addon/global-registry';
/**
 * The Lua type of a name that the game provides.
 *
 * @beta
 */
export type GameApiValueType = 'function' | 'table' | 'string' | 'number' | 'boolean' | 'userdata';
/**
 * One name that the game provides. A name with one dot, such as `C_Timer.After`,
 * is a function in a global table.
 *
 * @beta
 */
export interface GameApiName {
    readonly name: string;
    readonly type: GameApiValueType;
}
/**
 * The names that one game build provided at login, as collected by the SDK's
 * dump AddOn. The interface number is what the game reported, not a value
 * taken from a TOC file.
 *
 * @beta
 */
export interface GameApiNames {
    readonly schemaVersion: 1;
    readonly game: {
        readonly version: string;
        readonly build: string;
        readonly interface: number;
        readonly projectId: number;
    };
    readonly collected: {
        readonly method: 'in-game-dump';
        readonly dumpVersion: 1;
        readonly date: string;
    };
    readonly names: readonly GameApiName[];
}
/**
 * Reads the SavedVariables file that the SDK's dump AddOn wrote. The file must
 * have exactly the form the game writes, no other AddOn may have been loaded
 * when the dump ran, and every name must be valid. Only loaded AddOns can add
 * globals; an enabled load-on-demand AddOn that has not loaded is not counted. The names are sorted by code unit.
 *
 * @throws TypeError if the text is not such a file.
 * @beta
 */
export declare function parseGameApiDump(text: string): GameApiNames;
/**
 * Checks a value read from a JSON file made by {@link parseGameApiDump} and
 * returns a copy.
 *
 * @throws TypeError if a field is missing, extra or wrong.
 * @beta
 */
export declare function readGameApiNames(value: unknown): GameApiNames;
/**
 * Returns one declaration for each top-level name, in list order. Members such
 * as `C_Timer.After` are not globals and get no declaration. The add-on ID is
 * `game@<version>.<build>`, so every declaration records the game build it
 * came from. All source positions point to the start of `file`.
 *
 * @throws TypeError if `names` is not valid or `file` is empty.
 * @beta
 */
export declare function toGameApiDeclarations(names: GameApiNames, file: string): GlobalDeclaration[];
