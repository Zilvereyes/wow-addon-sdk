/** Creates a definition file that tells Lua Language Server about an AddOn's global names. It writes no files. */
import type { ActivationState, GlobalDeclaration } from '@wow-addon/global-registry';
/**
 * Options for {@link createLuaLsGlobals}.
 *
 * @beta
 */
export interface LuaLsGlobalsOptions {
    /** The activation states to include. Default: `['unconditional', 'unknown']`. */
    readonly include?: readonly ActivationState[];
}
/**
 * `excluded`: the activation state is not included.
 * `invalid-name`: the name is not a valid Lua 5.1 name, or it is `goto`.
 * `goto` is valid in Lua 5.1, but Lua 5.2 and later reserve it, and the file must also be readable when
 * Lua Language Server is set to one of those versions.
 *
 * @beta
 */
export type LuaLsSkipReason = 'excluded' | 'invalid-name';
/**
 * One declaration whose name is not in the file.
 *
 * @beta
 */
export interface LuaLsSkippedGlobal {
    /** The name as declared. */
    readonly name: string;
    /** Why the name is not in the file. */
    readonly reason: LuaLsSkipReason;
    /** A copy of the declaration's source position. */
    readonly source: GlobalDeclaration['source'];
}
/**
 * The file text and which names it contains.
 *
 * @beta
 */
export interface LuaLsGlobalsResult {
    /** The whole file, starting with `---@meta`. Lines end with `\n`. */
    readonly text: string;
    /** The names in the file, sorted. */
    readonly globals: readonly string[];
    /** Declarations whose name is not in the file, in input order. */
    readonly skipped: readonly LuaLsSkippedGlobal[];
}
/**
 * Creates the text of a `---@meta` file with one `---@type any` entry for each global name.
 * Save it anywhere in the workspace; Lua Language Server finds it without a change to its settings.
 * Throws a TypeError when an argument has the wrong shape.
 *
 * @beta
 */
export declare function createLuaLsGlobals(declarations: readonly GlobalDeclaration[], options?: LuaLsGlobalsOptions): LuaLsGlobalsResult;
