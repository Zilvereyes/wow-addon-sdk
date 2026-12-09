# Migration: readonly fields and public exports

This change is part of version 1.0.0. It changes types only. Every function returns the same values as before.

## What changes

- The fields of these types are now `readonly`, and their lists are `readonly` arrays:

  | Package | Types |
  | --- | --- |
  | `@wow-addon/diagnostics` | `SourcePosition`, `SourceRange`, `SourceReference`, `Diagnostic` |
  | `@wow-addon/addon-metadata` | `InlineCondition`, `MetadataDirective`, `AddOnFileReference`, `SavedVariableDeclaration`, `AddOnMetadata`, `TocEntry`, `TocParseResult` |
  | `@wow-addon/toc-parser` | `TocParseOptions` |
  | `@wow-addon/global-registry` | `GlobalDeclaration`, `GlobalRegistryEntry`, `GlobalRegistry`, `ListGlobalsOptions` |

  `AddOnMetadata.customMetadata` is now `Readonly<Record<string, readonly string[]>>`. The other packages already used `readonly`.
- The 80 exports of diagnostics, addon-metadata, toc-parser, global-registry, toc-metadata-adapter, lua-analysis, xml-parser and xml-analysis are now `@public` instead of `@beta`. The 16 exports of file-references, luals-globals and game-api-names stay `@beta`. See the [API policy](API-POLICY.md#rules-for-public-exports).

## What to check in your code

- **Code that changes a result** no longer compiles. Make a copy first:

  ~~~ts
  const result = parseToc(text, 'MyAddon/MyAddon.toc');
  const files = [...result.metadata.files, 'Extra.lua'];
  const metadata = { ...result.metadata, files };
  ~~~

- **A `readonly` list passed to a function that takes `T[]`** no longer compiles. Change the parameter to `readonly T[]` if the function only reads it, or pass a copy with `[...list]`.
- **Objects that you build yourself**, such as a `GlobalDeclaration` for `buildGlobalRegistry` or a `SourceReference`, are written the same way as before. Only assigning to a field afterwards is refused.
- **JavaScript** is not affected, because `readonly` exists only in TypeScript.
