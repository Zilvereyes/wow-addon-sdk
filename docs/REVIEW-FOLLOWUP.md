# Follow-up review: parser quality and future SDK capabilities

> **Historical page.** It is an early backlog from version 0.2.x. The status of each item was added on 2026-12-08. For the current status, see the [roadmap](VERSION-HISTORY.md#roadmap) and [#89](https://github.com/Zilvereyes/wow-addon-sdk/issues/89).

## Implemented and regression-tested in 0.2.x

- UTF-8 BOM at the beginning of TOC files, mixed CRLF/LF/CR line endings, UTF-16 source ranges.
- Case-insensitive directive handling and preservation of repeated custom X-* metadata.
- Misspelled header conditions now produce TOC0001 instead of unconditional declarations.
- Trailing empty CSV segments now map to the end of the directive value.
- TypeScript ImportTypeNode and dynamic import/require boundaries are checked.
- Node test discovery works without a shell-expanded wildcard.

## Separate packages / later milestones

- File path resolution, missing file diagnostics, and case mismatch diagnostics: a **filesystem-aware validation adapter**, not the pure TOC parser. Filesystem case-sensitivity varies by volume and mount; do not equate every macOS installation with case-sensitive filesystem behavior. Support both normalized and exact path comparisons, plus game client path conventions. **Status:** done in `@wow-addon/file-references`, [#83](https://github.com/Zilvereyes/wow-addon-sdk/issues/83). The caller supplies the folders to try.
- WoW API symbol data per Retail/Classic variants and Interface number: a **versioned API-definition provider**. Do not confuse TOC Interface values with an authoritative API inventory. **Status:** the package `game-api-names` reads names collected in the user's own game, with the game version and build, after v0.8.0 ([#85](https://github.com/Zilvereyes/wow-addon-sdk/issues/85)). The SDK ships no API data.
- Custom globals and embedded libraries: explicit **symbol providers**, merged through the provider-neutral global registry, with provenance and collision handling. **Status:** callers can add names from their own providers to the registry. Ready-made lists for common libraries are not planned.
- Lua/XML and $parent frame analysis: separate parser and **reference-graph** packages. **Status:** the Lua and XML parsers are finished. The reference graph is finished as private tooling. `$parent` is open, [#79](https://github.com/Zilvereyes/wow-addon-sdk/issues/79).
- AddOn release ZIP and CurseForge/Wago deployment: optional **packaging/publishing adapters**. Deterministic asset filtering, license checks, and TOC load-order verification belong there. **Status:** not planned.
- TypeScript-to-Lua or Luau: separate compilation tooling. esbuild/rollup alone output JavaScript, **not Lua**. **Status:** not planned.
- API Extractor required reports, npm lockfile, npm ci, branch protections: **repository hardening** milestone. CI status alone does not establish branch protection. **Status:** finished. CI uses the lockfile and runs API Extractor, and a ruleset protects `main`.

Do not add VS Code, LuaLS, AI, game runtime files, filesystem APIs or network APIs to SDK core packages.
