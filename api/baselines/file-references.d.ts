import type { Diagnostic, SourceReference } from '@wow-addon/diagnostics';
/**
 * One path to check. Expand variables such as `[Family]` before the call.
 *
 * @beta
 */
export interface FileReference {
    /** The path as written in the TOC or XML file. Both `\` and `/` separate folders. */
    readonly path: string;
    /**
     * Folders below the root to try, in order. Use `''` for the root itself and the actual upper/lower case.
     * The next folder is tried only when the file is missing.
     */
    readonly directories: readonly string[];
    /** The position to show in diagnostics. */
    readonly source: SourceReference;
}
/**
 * Why a path was not checked.
 *
 * @beta
 */
export type FileReferenceRejection = 'outside-root' | 'invalid-path' | 'variable' | 'link' | 'wrong-type' | 'ambiguous';
/**
 * `file` is the actual path below the root, with `/` between folders.
 *
 * @beta
 */
export type FileReferenceResult = {
    readonly status: 'found' | 'case-mismatch';
    readonly file: string;
} | {
    readonly status: 'missing' | 'unreadable';
} | {
    readonly status: 'rejected';
    readonly reason: FileReferenceRejection;
};
/**
 * `results` has one item for each reference, in the same order.
 *
 * @beta
 */
export interface FileReferenceReport {
    readonly results: readonly FileReferenceResult[];
    readonly diagnostics: readonly Diagnostic[];
}
/**
 * Checks whether each referenced file exists below `root`, can be opened and is written with the same upper/lower case.
 * It does not read file content, follow references inside files or evaluate conditions.
 * The promise is rejected when `root` is not an accessible folder or an argument has the wrong shape.
 *
 * @beta
 */
export declare function checkFileReferences(root: string, references: readonly FileReference[]): Promise<FileReferenceReport>;
