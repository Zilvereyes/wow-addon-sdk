# Migration: v0.8.0 to v1.0.0

Update all eleven packages together. They depend on each other with exact version numbers. Three of them are new, so install all eleven files from the release.

Coming from v0.7.0 or earlier? Read the [migration from v0.7 to v0.8](MIGRATION-v0.7-to-v0.8.md) first. Version 0.8.0 changed some TOC, Lua and XML results, including the new diagnostics `XML0006` and `XUI0004`.

| Change | Packages | What to check | Details |
| --- | --- | --- | --- |
| Fields and lists are `readonly` | diagnostics, addon-metadata, toc-parser, global-registry | TypeScript code that writes to a result no longer compiles. Copy the result first. JavaScript is not affected. | [Readonly fields](MIGRATION-READONLY.md) |
| `GlobalKind` gains `game-api` | global-registry | Code that switches over every kind needs a case or a default branch. | [The kind `game-api`](MIGRATION-GAME-API-KIND.md) |
| `$parent` names and template children are declared | xml-analysis | Expect more declarations from XML files. Pass templates from earlier files if you want children from other files. | [`$parent` names and XML templates](MIGRATION-XML-PARENT-NAMES.md) |
| New packages | file-references, luals-globals, game-api-names | Nothing, unless you use them. They are `@beta` and can still change in a minor version. | [README](../README.md#the-packages) |

## What 1.0.0 promises

The 80 exports of diagnostics, addon-metadata, toc-parser, global-registry, toc-metadata-adapter, lua-analysis, xml-parser and xml-analysis are `@public`. From now on they change only as the [rules for public exports](API-POLICY.md#rules-for-public-exports) allow:

- A removed or renamed export, or a type made narrower for callers, needs a new major version.
- A new diagnostic code or a new union member needs a new minor version. New members of unions that the SDK returns are listed under **New union members** in the [changelog](../CHANGELOG.md).
- Code that switches over a union the SDK returns should have a default branch for values it does not know.
