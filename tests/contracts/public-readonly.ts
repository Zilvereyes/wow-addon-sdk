import type { SourcePosition, SourceReference, Diagnostic } from '@wow-addon/diagnostics';
import type { AddOnMetadata, InlineCondition, MetadataDirective, AddOnFileReference, SavedVariableDeclaration, TocEntry,
  TocParseResult } from '@wow-addon/addon-metadata';
import { parseToc, type TocParseOptions } from '@wow-addon/toc-parser';
import { buildGlobalRegistry, type GlobalDeclaration, type GlobalRegistry, type GlobalRegistryEntry,
  type ListGlobalsOptions } from '@wow-addon/global-registry';

declare const position: SourcePosition;
declare const reference: SourceReference;
declare const diagnostic: Diagnostic;
declare const metadata: AddOnMetadata;
declare const condition: InlineCondition;
declare const directive: MetadataDirective;
declare const file: AddOnFileReference;
declare const saved: SavedVariableDeclaration;
declare const entry: TocEntry;
declare const options: TocParseOptions;
declare const declaration: GlobalDeclaration;
declare const registryEntry: GlobalRegistryEntry;
declare const listOptions: ListGlobalsOptions;
const result: TocParseResult = parseToc('## Title: X', 'X.toc');
const registry: GlobalRegistry = buildGlobalRegistry([declaration]);
// Reading still works, and results can still be passed on.
const files: readonly string[] = metadata.files;
const again: GlobalRegistry = buildGlobalRegistry(registry.entries.flatMap(item => item.declarations));
void [files, again, result];

// @ts-expect-error readonly
position.line = 1;
// @ts-expect-error readonly
reference.range = reference.range;
// @ts-expect-error readonly
diagnostic.message = 'x';
// @ts-expect-error readonly list
diagnostic.related?.push(reference);
// @ts-expect-error readonly
metadata.name = 'x';
// @ts-expect-error readonly list
metadata.files.push('x');
// @ts-expect-error readonly record
metadata.customMetadata.X = [];
// @ts-expect-error readonly list inside the record
metadata.customMetadata.X?.push('x');
// @ts-expect-error readonly list
condition.values.push('x');
// @ts-expect-error readonly
directive.value = 'x';
// @ts-expect-error readonly list
file.conditions.push(condition);
// @ts-expect-error readonly
saved.scope = 'account';
// @ts-expect-error readonly
entry.raw = 'x';
// @ts-expect-error readonly list
result.diagnostics.push(diagnostic);
// @ts-expect-error readonly
options.client = metadata.client;
// @ts-expect-error readonly
declaration.name = 'x';
// @ts-expect-error readonly list
registryEntry.declarations.push(declaration);
// @ts-expect-error readonly list
registry.entries.push(registryEntry);
// @ts-expect-error readonly
listOptions.includeUnknown = true;
// A mutable copy is still possible.
const copy: string[] = [...metadata.files];
copy.push('x');
