import type { Diagnostic, SourceReference } from '@wow-addon/diagnostics';
/**
 * @beta
 */
export type ActivationState = 'unconditional' | 'conditional' | 'unknown';
/**
 * Derived availability only; static declarations retain ActivationState.
 *
 * @beta
 */
export type ResolvedAvailability = 'active' | 'inactive' | 'unknown';
/**
 * `game-api` marks a name that the game provides, such as one read by
 * `@wow-addon/game-api-names`.
 *
 * @beta
 */
export type GlobalKind = 'saved-variable' | 'frame' | 'lua-global' | 'game-api';
/**
 * @beta
 */
export type GlobalScope = 'account' | 'character';
/**
 * Opaque condition provenance supplied by an adapter/provider. The registry
 * retains these fields without interpreting grammar, validity or truth.
 * Readonly is shallow; SourceReference retains its existing mutable shape.
 *
 * @beta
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
 * @beta
 */
export interface GlobalDeclaration {
    name: string;
    addonId: string;
    kind: GlobalKind;
    scope?: GlobalScope;
    activationState: ActivationState;
    source: SourceReference;
    /** Missing/empty provenance never overrides activationState or implies truth. */
    readonly conditions?: readonly ConditionDescriptor[];
}
/**
 * @beta
 */
export interface GlobalRegistryEntry {
    name: string;
    declarations: GlobalDeclaration[];
}
/**
 * @beta
 */
export interface GlobalRegistry {
    entries: GlobalRegistryEntry[];
    diagnostics: Diagnostic[];
}
/**
 * @beta
 */
export interface ListGlobalsOptions {
    includeConditional?: boolean;
    includeUnknown?: boolean;
}
/**
 * Preserve first-seen order and all provenance; warn on incompatible scopes within one addon.
 *
 * @beta
 */
export declare function buildGlobalRegistry(declarations: readonly GlobalDeclaration[]): GlobalRegistry;
/**
 * Only unconditionally available symbols are returned unless explicitly requested.
 *
 * @beta
 */
export declare function listGlobals(registry: GlobalRegistry, options?: ListGlobalsOptions): string[];
