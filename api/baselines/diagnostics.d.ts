/**
 * Shared, editor-agnostic diagnostic contracts. All positions are 0-based UTF-16; ends are exclusive.
 *
 * @public
 */
export interface SourcePosition {
    readonly line: number;
    readonly column: number;
}
/**
 * @public
 */
export interface SourceRange {
    readonly start: SourcePosition;
    readonly end: SourcePosition;
}
/**
 * @public
 */
export interface SourceReference {
    readonly file: string;
    readonly range: SourceRange;
}
/**
 * @public
 */
export type DiagnosticSeverity = 'error' | 'warning' | 'info';
/**
 * @public
 */
export interface Diagnostic {
    readonly code: string;
    readonly severity: DiagnosticSeverity;
    readonly message: string;
    readonly source: SourceReference;
    readonly related?: readonly SourceReference[];
}
