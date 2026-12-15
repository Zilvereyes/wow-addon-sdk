import type { Diagnostic } from '@wow-addon/diagnostics';
import type { ConditionDescriptor, GlobalDeclaration } from '@wow-addon/global-registry';
/**
 * Fixed parser budgets. Corpus callers own stack/heap/deadline supervision.
 *
 * @public
 */
export type LuaAnalysisProfile = 'bounded' | 'corpus';
/** Explicit entry scope; host parameters and variadic permission are never inferred. @public */
export type LuaAnalysisContext = {
    readonly kind: 'chunk';
} | {
    readonly kind: 'function-body';
    readonly parameters: readonly string[];
    readonly variadic: boolean;
};
/**
 * Caller-owned source association and optional inherited restrictions.
 * This package never discovers files or infers TOC reachability. Conditions
 * are copied without interpreting their grammar or truth.
 *
 * @public
 */
export interface LuaAnalysisOptions {
    readonly addonId: string;
    readonly conditions?: readonly ConditionDescriptor[];
    readonly profile?: LuaAnalysisProfile;
    readonly allowShebang?: boolean;
    readonly context?: LuaAnalysisContext;
}
/**
 * Lua 5.1 syntax plus a conservative lexical declaration projection.
 * Complete does not prove runtime execution, values, every possible global
 * mutation or reachability. No backend AST is exposed. Returned trees are
 * independent of inputs and other calls; readonly is not runtime freezing.
 *
 * @public
 */
export interface LuaAnalysisResult {
    readonly schemaVersion: 1;
    readonly complete: boolean;
    readonly declarations: readonly GlobalDeclaration[];
    readonly diagnostics: readonly Diagnostic[];
}
/**
 * Analyze original text without executing it. The explicit profile is Lua 5.1,
 * ASCII identifiers, uninterpreted string values and one optional leading BOM.
 * Preserve original UTF-16 offsets/endings. Bound input to 1 Mi code units,
 * nodes to 50,000 and accepted AST depth to 256 by default. Explicit corpus
 * profile allows 32 Mi units, 4,000,000 nodes and depth 1,024; these are not a
 * CPU/memory sandbox. Callers own process/stack/heap/deadline supervision.
 * Hashbang preprocessing requires allowShebang:true; defaults stay strict.
 * Omitted/chunk context preserves file behavior. Explicit function-body uses
 * at most128 supplied ASCII parameter cells/16Ki context string units, checks
 * its own variadic permission and returns only unknown global activation.
 * Host signatures are never inferred. Function-body leading BOM/hashbangs
 * are syntax errors; allowShebang:true is invalid for that context. New
 * context fields are owned snapshots; duplicate parameter names stay local.
 * Direct chunk bindings before a possible return retain static unconditional
 * or inherited-conditional flags. Bindings after a possible chunk return
 * and other flow/function assignments remain unknown. Literal names in _G
 * are treated like the plain global name, and reads of _G with a computed name
 * are ignored. Other dynamic environment access makes the projection
 * incomplete and all returned bindings unknown.
 * Invalid syntax/resource/input yields no declarations. Native getters remain
 * caller code; only documented input projections are validated/copied.
 *
 * @public
 */
export declare function analyzeLua(content: string, sourcePath: string, options: LuaAnalysisOptions): LuaAnalysisResult;
