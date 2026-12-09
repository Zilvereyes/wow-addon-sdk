# Architecture – WoW AddOn SDK

## Dependency rules

```text
@wow-addon/diagnostics                  # independent
      ↑                 ↑
addon-metadata      global-registry      # siblings: no mutual dependencies
      ↑                 ↑
  toc-parser            |                # never imports registry
      \                 /
       toc-metadata-adapter              # official bridge, imports metadata+registry+diagnostics
```

`file-references` is a separate leaf that imports only `diagnostics`. It is the only package with file system access: `check-architecture.mjs` allows it `node:fs/promises` and `node:path`, and rejects Node.js modules in every other package. No package imports it.

`luals-globals` is a separate leaf that imports only types from `global-registry`. It produces text for Lua Language Server and has no file system access. No package imports it.

`game-api-names` is a separate leaf that imports only types from `global-registry`. It reads text and values that the caller supplies, has no file system access and contains no game data. No package imports it.

`toc-parser` uses `diagnostics` and `addon-metadata`. The registry uses only `diagnostics`. `toc-metadata-adapter` translates metadata into `GlobalDeclaration[]` and can call `buildGlobalRegistry` for convenience.

These checks protect the architecture:

1. `scripts/check-architecture.mjs` scans TypeScript AST imports, manifests and tsconfig references. It prevents cycles and forbidden dependencies. It also works offline when TypeScript is installed.
2. `.dependency-cruiser.cjs` is a second check of the dependency graph and needs dependency-cruiser.
3. `scripts/check-api-snapshots.mjs` compares the compiled API contract with the committed `.d.ts` baselines and fails closed.
4. `packages/*/api-extractor.json` and `packages/*/etc/*.api.md` configure the strict API Extractor check, which is required in CI and has versioned reports. Reports that are regenerated locally need an explicit review.
5. `scripts/check-public-exports.mjs` checks the package exports, the identical SDK MIT licenses in all eleven publishable workspaces, and the separately approved backend and license hashes.
6. `scripts/check-package-contents.mjs` rejects missing or unexpected files in npm's actual dry-run list.

v0.3.0 adds four beta contracts to `addon-metadata`: a separate environment schema 1, the client environment, and the logical and exact TOC variant identities. Metadata schema 2 and the behavior of the parser and registry do not change. See the [migration](MIGRATION-v0.2-to-v0.3.md).

The optional `scripts/inspect-addon-corpus.mjs` is local tooling outside the core. It reads TOC files. With explicit flags, it can also run Lua and XML syntax, the XML provider and inline Lua in supervised workers. It checks source positions, decoded mappings and aggregated diagnostics. The separate `scripts/inspect-selected-addon-sources.mjs` follows the reference graph from selected TOC files. File access and processes stay in the tooling. See the [implementation](IMPLEMENTATION-SELECTED-SOURCE-GRAPH.md) and the [acceptance results](STAGE-7-ACCEPTANCE.md).

v0.3.1 places the pure `selectTocVariant` and four related contracts in `toc-metadata-adapter`, which is already the approved semantic bridge. It uses an explicit caller policy and returns a variant ID with derived issues. It does not change static metadata or the registry. It adds no packages, loader tables, file system access or reverse imports. See the [approved design](DESIGN-v0.3.1.md).

## Syntax, semantics and registry

`parseToc(text, path)` returns an AST-like list of `entries`, `AddOnMetadata` and parse diagnostics. `AddOnMetadata.savedVariableDeclarations` preserves the origin and `InlineCondition[]`.

`toGlobalDeclarations([metadata])` produces global SavedVariables with `activationState: 'unconditional' | 'conditional'`. It does **not** evaluate client conditions. Consumers can supply `activationState: 'unknown'` to `buildGlobalRegistry` themselves.

The registry groups declarations by `name` for lookup, but preserves every declaration with its `source`, `addonId`, `kind` and `scope`. The static TOC adapter still uses the TOC path as `addonId`. The separate resolver selects a variant first and uses the logical AddOn ID on its copies of the declarations. The registry gives the warning `SV0001` for incompatible SavedVariables scopes within the same `addonId`. The resolver passes only copies that are known to be active to this check.

`listGlobals()` returns only unconditional globals. Select `includeConditional` or `includeUnknown` explicitly when that is safe for the consumer.

## Diagnostics and positions

`SourceRange = {start:{line,column},end:{line,column}}`. Positions are zero-based UTF-16 code units, and the end position is exclusive. `Diagnostic.code` is stable, while `message` may be localized. The code defines no VS Code CodeActions, QuickFixes or editor dependencies.

## Roadmap

See the [version history and roadmap](VERSION-HISTORY.md#roadmap).

## JavaScript/TypeScript ABI

v0.3.2 adds opaque `ConditionDescriptor` records and an optional declaration field inside `global-registry`, using its existing diagnostics dependency only. The TOC adapter supplies independent copies of condition arrays/values/source ranges; registry aggregation preserves supplied objects and never interprets provider grammar or condition truth. Static activation/listing and source identities are unchanged. See [condition design](DESIGN-v0.3.2.md) for absence and ownership semantics.

v0.3.3 keeps the neutral `ResolvedAvailability` type in global-registry and the environment-aware evaluator in the existing adapter leaf. It derives availability under explicit caller comparisons without adding environment state to static records, importing metadata into the registry or creating a new package edge. The [evaluation design](DESIGN-v0.3.3.md) defines unknown/failure handling and conservative combination. v0.3.4 composes this with selection before creating a resolved global view.

v0.3.4's [resolver](DESIGN-v0.3.4.md) lives in that same leaf: select exact source variants, consume selected metadata/associated provider projections, copy declarations under caller logical IDs, evaluate them and derive activeGlobals. Static activation/provenance stays distinct from evaluation. Only known-active copied records feed existing registry conflict checks; no reverse import, filesystem dependency or parser package is added. The new result schema 1 is separate from metadata schema 2.

The [pre-freeze review](PRE-FREEZE-REVIEW.md) records why evaluator/orchestration placement is retained: a provider can produce registry contracts without importing the orchestration leaf. An external caller composes providers and resolver; a neutral orchestration package remains an explicit future design choice. Naming ConditionEvaluationRule changes no edge or runtime behavior. Every export remains beta; [the surface inventory](PUBLIC-SURFACE.md) identifies the 52 core contracts, five Lua, nine XML syntax, twelve XML analysis, five file reference and five Lua Language Server exports (88 overall).

The approved [v0.4.0 Lua extension](DESIGN-LUA-ANALYSIS.md) exercises that producer boundary. Lua analysis imports registry and diagnostics types plus pinned luaparse 0.3.1. Internal syntax and lexical-provider modules are distinct. That milestone added three root beta exports (55 overall) and tested Lua plus TOC declaration composition in the external caller. The later selected-source graph remains in private tooling. Repository checks enforce Lua source and license hashes and the allowed manifest and import edges.

The approved [v0.4.1 corpus profile](DESIGN-LUA-CORPUS-PROFILE.md) adds the fourth Lua type and optional fields without a new package edge or dependency. Node child/thread supervision and file transport stay in tooling; the SDK remains pure. [Actual syntax verdicts and remaining limitations](LOCAL-CORPUS-TESTING.md#approved-v041-corpus-files-profile) do not establish selected-source reachability or complete runtime availability.

The XML A–F increment was approved by the user on 2026-11-17 ([decision on #11](https://github.com/Zilvereyes/wow-addon-sdk/issues/11#issuecomment-6947486320), [coordination on #6](https://github.com/Zilvereyes/wow-addon-sdk/issues/6#issuecomment-6947485801)). `@wow-addon/xml-parser` adds a seventh workspace with only diagnostics and exact saxes 6.0.0 / xmlchars 2.2.0 dependencies. No existing package imports it. This is a pure syntax producer: flat preorder elements, original-order text, owned namespace names, attributes and original-source decoded maps; no registry imports, XML provider, schema interpretation, filesystem, process or network integration. Shared source contracts and metadata/environment schemas remain unchanged. XML result schema 1 is independent.

The fixed XML budgets are 1 Mi UTF-16 input units before source indexing, 50,000 combined element/attribute/text/mapping records, element depth 256 and 2 Mi aggregate decoded UTF-16 units. Namespace constraints default to enabled; only direct SDK callers can explicitly disable them. DTD/XML 1.1 rejection, fixed fail-closed diagnostics and empty error projections preserve an honest syntax contract. Direct callers own heap/deadline supervision. Local tooling uses strict UTF-8 with retained BOM, at most 4 Mi input bytes (also subject to the generic caller cap), a 256 MiB old-space child, a 10-second request deadline and a 32 MiB output cap. It verifies source bounds, raw slices, decoded-map coverage, JSON round trips and aggregate before/after source hashes. These are verification mechanisms; current-run results and CI acceptance belong in dated evidence records. See [XML migration](MIGRATION-v0.4-to-v0.5.md).

`addon-metadata` can be serialized as JSON, but the JSON structure of `SourceRange` changed in v0.2.0. `METADATA_SCHEMA_VERSION = 2` identifies the new serialized format. Payloads from v0.1 must be migrated to it.

The approved v0.6.0 `xml-analysis` extension is an optional semantic leaf importing only xml-parser, diagnostics and global-registry. The earlier seven public APIs and five core boundaries are unchanged. The syntax package gains no registry import or reverse edge; no new third-party dependency is added. Shared versions/internal ranges advance together and all 84 existing external lock records remain exact. The new four-file payload contains only package.json, LICENSE and dist/index.js/index.d.ts.

Provider schema 1 is independent. Candidate declarations always have unknown activation; explicit vocabulary/structural rules select facts, not game runtime semantics. Include/Script targets are not opened. Mapped inline bodies do not invoke the Lua parser. Options consume bounded numeric own cells, with no custom iterator evaluation; sources/conditions/maps copy documented fields only. Syntax projections are validated for immediate parent structure and original source/value mappings before any facts escape. Resource/backend/input errors discard the entire provider projection. [The provider migration](MIGRATION-v0.5-to-v0.6.md) defines exact budgets and error behavior.

Corpus integration stays in tooling: the existing fixed XML worker optionally returns syntax and provider envelopes over the same text, with separate counters. Whole provider results, warning sources, source ranges, decoded maps and original source-integrity rereads must all validate before atomic fact credit. Fixed corpus identity is inventory association only; no XML provider declarations enter the installed selected-TOC resolver. Parser-only behavior is preserved. User-facing [profile guidance](XML-PROVIDER-PROFILES.md) distinguishes authored examples from an actual local vocabulary.

Approved v0.7.0 adds explicit Lua context without a wrapper or new package edge. Function-body parameters seed lexical locals; root varargs follow the supplied context and nested functions retain their own permission. Globals remain activation-unknown. The XML-analysis mapper imports no Lua package: it validates decoded ranges and emits ordered disjoint original-source parts as sidecars, preserving the core declaration source contract. Bounded own-field snapshots, exact UTF-16 paths/ranges and atomic resource failure apply throughout. [Migration](MIGRATION-v0.6-to-v0.7.md) specifies caps and CRLF canonicalization.

Only tooling composes XML bodies, explicit contexts, actual Lua analysis and mapping. Its opt-in envelope has independent inline counters; missing signatures are skips/incomplete, not inferred parameters. Lua/XML reads use bounded read-only descriptors with identity and final pathname checks. The five core boundaries, external dependency pins, schemas, and existing default chunk behavior remain unchanged.
