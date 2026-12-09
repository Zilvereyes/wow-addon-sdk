import type { Diagnostic, SourceReference } from '@wow-addon/diagnostics';
/**
 * @public
 */
export type ActivationState = 'unconditional' | 'conditional' | 'unknown';
/**
 * Derived availability only; static declarations retain ActivationState.
 *
 * @public
 */
export type ResolvedAvailability = 'active' | 'inactive' | 'unknown';
/**
 * `game-api` marks a name that the game provides, such as one read by
 * `@wow-addon/game-api-names`.
 *
 * @public
 */
export type GlobalKind = 'saved-variable' | 'frame' | 'lua-global' | 'game-api';
/**
 * @public
 */
export type GlobalScope = 'account' | 'character';
/**
 * Opaque condition provenance supplied by an adapter/provider. The registry
 * retains these fields without interpreting grammar, validity or truth.
 * SourceReference and its positions are readonly too (issue #103).
 *
 * @public
 */
export interface ConditionDescriptor {
    readonly providerId: string;
    readonly name: string;
    readonly values: readonly string[];
    readonly raw: string;
    readonly source: SourceReference;
}
/**
 * Provider-neutral global symbol; origin-specific metadata belongs to the adapter, not the registry.
 *
 * @public
 */
export interface GlobalDeclaration {
    readonly name: string;
    readonly addonId: string;
    readonly kind: GlobalKind;
    readonly scope?: GlobalScope;
    readonly activationState: ActivationState;
    readonly source: SourceReference;
    /** Missing/empty provenance never overrides activationState or implies truth. */
    readonly conditions?: readonly ConditionDescriptor[];
}
/**
 * @public
 */
export interface GlobalRegistryEntry {
    readonly name: string;
    readonly declarations: readonly GlobalDeclaration[];
}
/**
 * @public
 */
export interface GlobalRegistry {
    readonly entries: readonly GlobalRegistryEntry[];
    readonly diagnostics: readonly Diagnostic[];
}
/**
 * @public
 */
export interface ListGlobalsOptions {
    readonly includeConditional?: boolean;
    readonly includeUnknown?: boolean;
}
/**
 * Preserve first-seen order and all provenance; warn on incompatible scopes within one addon.
 *
 * @public
 */
export declare function buildGlobalRegistry(declarations: readonly GlobalDeclaration[]): GlobalRegistry;
/**
 * Only unconditionally available symbols are returned unless explicitly requested.
 *
 * @public
 */
export declare function listGlobals(registry: GlobalRegistry, options?: ListGlobalsOptions): string[];
