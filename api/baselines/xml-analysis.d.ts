import type { XmlValue } from '@wow-addon/xml-parser';
import type { Diagnostic, SourceRange, SourceReference } from '@wow-addon/diagnostics';
import type { ConditionDescriptor, GlobalDeclaration } from '@wow-addon/global-registry';
/** Exact expanded-name selector; null denotes no namespace. @public */
export interface XmlElementSelector {
    readonly namespaceUri: string | null;
    readonly localName: string;
}
/** Explicit, disjoint caller vocabulary; no game schema or default widget list. @public */
export interface XmlAnalysisPolicy {
    readonly roots: readonly XmlElementSelector[];
    readonly frameElements: readonly XmlElementSelector[];
    readonly includeElements: readonly XmlElementSelector[];
    readonly scriptElements: readonly XmlElementSelector[];
    readonly handlerContainers: readonly XmlElementSelector[];
    readonly handlerElements: readonly XmlElementSelector[];
}
/**
 * A named frame that a template creates in every frame that inherits it.
 * `name` is the text after a leading `$parent` when `parentRelative` is true,
 * and the whole name otherwise. It is null when the name cannot be resolved.
 * `parent` is the index of the nearest named child above this one, or null
 * for the inheriting frame itself. @public
 */
export interface XmlTemplateChild {
    readonly name: string | null;
    readonly parentRelative: boolean;
    readonly parent: number | null;
    readonly source: SourceReference;
}
/** A template (`virtual="true"`), with the children of the templates it inherits included. @public */
export interface XmlTemplate {
    readonly name: string;
    readonly children: readonly XmlTemplateChild[];
    readonly source: SourceReference;
}
/** Caller-owned inventory identity and inherited restrictions, copied per call. @public */
export interface XmlAnalysisOptions {
    readonly addonId: string;
    readonly policy: XmlAnalysisPolicy;
    readonly conditions?: readonly ConditionDescriptor[];
    /** Templates from files that were loaded earlier, in load order, such as an earlier result's `templates`. */
    readonly templates?: readonly XmlTemplate[];
}
/** Unresolved frame/template fact; an optional declaration always has unknown activation. @public */
export interface XmlFrameCandidate {
    readonly elementIndex: number;
    readonly name: XmlValue | null;
    readonly virtual: XmlValue | null;
    readonly inherits: XmlValue | null;
    readonly source: SourceReference;
    readonly declarationIndex: number | null;
}
/** An unresolved source-bearing target. No path resolution or file access occurs. @public */
export interface XmlFileReference {
    readonly elementIndex: number;
    readonly kind: 'include' | 'script';
    readonly target: XmlValue;
    readonly source: SourceReference;
}
/** Decoded direct-child body, with disjoint original maps; not a Lua parse verdict. @public */
export interface XmlInlineScript {
    readonly elementIndex: number;
    readonly kind: 'chunk' | 'handler';
    readonly body: XmlValue;
    readonly source: SourceReference;
}
/** Complete means extraction under caller policy, never runtime loading/reachability. @public */
export interface XmlAnalysisResult {
    readonly schemaVersion: 1;
    readonly complete: boolean;
    readonly frames: readonly XmlFrameCandidate[];
    readonly references: readonly XmlFileReference[];
    readonly scripts: readonly XmlInlineScript[];
    readonly declarations: readonly GlobalDeclaration[];
    readonly diagnostics: readonly Diagnostic[];
    /** The input templates followed by this file's templates. A later template replaces one with the same name. */
    readonly templates: readonly XmlTemplate[];
}
/**
 * Extract bounded XML facts under an explicit caller policy, without executing
 * source, fetching references or inferring a game schema. Namespace-aware XML
 * syntax budgets remain unchanged. All declarations have unknown activation.
 * Native option getters are caller code; only documented own fields are read.
 * Options: 1 Mi UTF-16 string units, 50,000 selector/condition/value entries,
 * 128 selectors per role, 256 conditions and 1,024 values per condition.
 * Output: 50,000 fact/declaration/condition/value-cell/mapping records total.
 * Input/backend/resource failures expose no partial facts; XUI0004 warnings
 * preserve independent facts with complete=false. They include handlers that
 * are skipped because the policy does not list their name or owner. An XML0006
 * warning from the XML parser is passed on and does not change completeness.
 * Returned nested records are independently owned, not runtime frozen. Inline
 * bodies are not parsed as Lua.
 * A name that starts with `$parent`, and the named children of inherited
 * templates, give declarations by the rules observed on Classic Era 1.15.9
 * (see docs/PARENT-NAMES-CLIENT-PROBE.md). Only templates defined earlier in
 * the file or given in `templates` are used. Names that depend on untested
 * rules or unknown templates get no declaration. Templates passed on from
 * the input count toward the output limit. A failed result returns no
 * templates, so callers keep their previous list. A file whose root is not
 * in `policy.roots` passes the input templates on unchanged.
 * Callers own process/heap/deadline supervision; this API is not a JS sandbox.
 * @public
 */
export declare function analyzeXml(content: string, sourcePath: string, options: XmlAnalysisOptions): XmlAnalysisResult;
/** One ordered original contribution to a decoded range; points may be anchors. @public */
export interface XmlMappedSourcePart {
    readonly decodedRange: SourceRange;
    readonly kind: 'literal' | 'entity' | 'normalized' | 'anchor';
    readonly source: SourceReference;
}
/** One query occurrence with disjoint source parts retained in original order. @public */
export interface XmlSourceMapping {
    readonly decodedRange: SourceRange;
    readonly parts: readonly XmlMappedSourcePart[];
}
/** Batch-atomic owned source mappings, independent from Lua or loader semantics. @public */
export interface XmlSourceMappingResult {
    readonly schemaVersion: 1;
    readonly complete: boolean;
    readonly mappings: readonly XmlSourceMapping[];
    readonly diagnostics: readonly Diagnostic[];
}
/**
 * Map decoded UTF-16 ranges to ordered original XML contributions without
 * parsing XML or Lua, executing source or resolving references. Literal parts
 * clip by offset; entity/normalized intersections retain whole raw spans.
 * Point seams prefer the next contribution; EOF excludes trailing raw gaps.
 * Decoded endpoints follow Lua's CRLF canonicalization: a part boundary
 * between CR and LF collapses to the break start without losing raw parts.
 * Snapshot documented own fields and dense own numeric cells once. Original
 * and decoded input are each limited to 1 Mi units, source-file strings to
 * 1 Mi consumed and emitted units, and arrays to 50,000 cells. Combined output
 * mappings/parts are limited to 50,000 records before allocation. Every failure
 * returns no mappings. Native getters remain caller code, not sandboxed input.
 * @public
 */
export declare function mapXmlValueRanges(content: string, sourcePath: string, value: XmlValue, ranges: readonly SourceRange[]): XmlSourceMappingResult;
