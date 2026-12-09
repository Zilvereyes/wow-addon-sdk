# Independent review triage — 2026-11-15

> **Historical page.** The status of each backlog item was added on 2026-12-08. For the current status, see the [roadmap](VERSION-HISTORY.md#roadmap) and [#89](https://github.com/Zilvereyes/wow-addon-sdk/issues/89).

Reviewer suggestions require reproduction or a documented standard before implementation.

## Fixed in this patch
- Map both ends of malformed TOC header spans to original offsets after known inline conditions have been removed.
- Permit `import('./local.js', options)` when the target is a string literal; continue rejecting computed specifiers, forbidden package dependencies, and extra `require()` arguments.
- Six regression tests cover those scenarios; no public API migration.

## Backlog (not implemented on 2026-11-15)
- TSTL multi-return typing (`LuaMultiReturn`), nil and table semantics: future TypeScript-to-Lua adapter and API type provider. **Status:** not planned.
- Retail/Classic API versioning and game-mode resolution: future API-definition provider, not parser/registry internals. **Status:** API names are read by `game-api-names` from the user's own game, after v0.8.0 ([#85](https://github.com/Zilvereyes/wow-addon-sdk/issues/85)). Game modes are selected through the caller's policy, and client evidence for other versions is open, [#82](https://github.com/Zilvereyes/wow-addon-sdk/issues/82).
- X-Embeds, missing files, case mismatches and safe paths: opt-in filesystem validation adapter. **Status:** open, [#83](https://github.com/Zilvereyes/wow-addon-sdk/issues/83).
- Incremental parsing and cache invalidation: future workspace/LSP layer; clear stale entries on file deletion. **Status:** not planned.
- Packaging: strictly allowlisted game assets and code, path traversal protection, and exclusion of development artifacts. **Status:** not planned for AddOns. The contents of the SDK's own npm packages are checked in CI.
- Public-export audit, immutable contracts, unique diagnostic code enforcement, UTF-16 range cases, AddOn identity: architecture hardening before freeze. **Status:** finished in [v0.3.5](RELEASE-READINESS-v0.3.5.md), except an automatic check for unique diagnostic codes. The rule for diagnostic codes is open, [#87](https://github.com/Zilvereyes/wow-addon-sdk/issues/87).

## TOC paths: correction to Gemini
Warcraft Wiki recommends **backslashes** for TOC file paths to avoid XML Include issues. Forward slashes must not be universally imposed. Preserve the original spelling and normalize only in a compatibility-aware validation adapter.
Filesystem case sensitivity depends on the underlying volume, not solely the operating system.

References:
- https://warcraft.wiki.gg/wiki/TOC_format
- https://typescripttolua.github.io/docs/advanced/language-extensions/
