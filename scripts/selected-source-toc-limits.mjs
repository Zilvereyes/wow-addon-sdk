/** The TOC read limit and the reduced result for large TOCs, shared by every selected-source endpoint. */
export const TOC_BYTES = 16 * 1024 * 1024;
const FULL_RESULT_UNITS = 8 * 1024 * 1024;

/** Above this size, custom fields are parsed and checked but not returned. The graph does not use them. */
export const omitsCustomTocFields = content => content.length > FULL_RESULT_UNITS;

/** X-Embeds is not custom here because the metadata lists its libraries. */
export function isCustomTocField(name) {
  const key = name.toLowerCase();
  return key.startsWith('x-') && key !== 'x-embeds';
}

export function withoutCustomTocFields({metadata, entries, diagnostics}) {
  const directives = metadata.directives.filter(row => !isCustomTocField(row.name));
  const omitted = new Set(metadata.directives.filter(row => isCustomTocField(row.name)).map(row => row.source.range.start.line));
  return {
    metadata: {
      ...metadata, directives,
      sourceReferences: metadata.sourceReferences.filter(source => !omitted.has(source.range.start.line)),
      customMetadata: Object.fromEntries(Object.entries(metadata.customMetadata).filter(([name]) => !isCustomTocField(name))),
    },
    entries: entries.filter(entry => entry.kind !== 'directive' || !isCustomTocField(entry.directive.name)),
    diagnostics,
  };
}
