# Migration: v0.7.0 to v0.8.0

No types or exports change, so TypeScript code that uses v0.7.0 still compiles. Some results change. Schema versions and dependencies outside the SDK are the same.

Update all eight packages together. They depend on each other with exact version numbers.

| Function | v0.7.0 | v0.8.0 |
| --- | --- | --- |
| `parseToc()` on a heading such as `## Core ##` | `invalid` entry and `TOC0001` | `comment` entry, no diagnostic |
| `analyzeLua()` on `_G.Foo = 1` | `LUA0004`, no declaration | Declaration of `Foo` |
| `analyzeLua()` on a read such as `_G[name]` | `LUA0004` | No diagnostic |
| `parseXml()` on an undeclared `xsi` prefix in the root attribute `xsi:schemaLocation` | `XML0002`, not complete | `XML0006` warning, complete |
| `analyzeXml()` on a handler that the policy does not list | Skipped without a diagnostic | `XUI0004` warning, not complete |

## What to check in your code

- **Do not use the number of diagnostics to decide whether a file is valid.** A complete XML result can now contain the warning `XML0006`. Check `complete` or `severity`:

  ~~~ts
  const result = parseXml(text, path);
  const errors = result.diagnostics.filter(item => item.severity === 'error');
  ~~~

- **Expect more declarations from Lua files.** Names that are assigned through `_G` are now included. Files that previously had only supported uses of `_G` are now complete, and their direct declarations are no longer `unknown`.
- **List every handler you need in the XML policy.** If the policy lists only some handlers, a file with others is now incomplete. The facts that were found before are still returned. Policies without `handlerContainers` keep their results.
- **Handle the new code `XML0006`** if your tool has a list of known codes.

A TOC line that starts with a known field name but has no colon, such as `## SavedVariables MyDB`, is still an error. Its message is now `Missing colon after TOC field SavedVariables`.

The exact rules are in [diagnostic codes](DIAGNOSTIC-CODES.md) and [the rules for `_G`](DESIGN-LUA-ANALYSIS.md#lexical-provider-semantics). The [changelog](../CHANGELOG.md) also lists the changes to the repository's own scripts, which are not part of the packages.
