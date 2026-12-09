# Public surface review: frozen core and approved extensions

Core review baseline: v0.3.5 integrated at `0cee5c9`, including the user's named rule. The five core root entry points retain **52 beta declarations**. Approved Lua/profile milestones reached 56, XML syntax reached 65 and XML provider A–D reached 73. Approved v0.7.0 inline Lua A–E adds five, for 78 across the same eight workspaces. The ninth workspace, `file-references`, adds five, for 83. The tenth, `luals-globals`, adds five more, for 88. Two XML template types bring the total to 90. The eleventh workspace, `game-api-names`, adds six, for **96 overall: 21 runtime values/functions and 75 type-only contracts**. The original 30 exports, core ABI and earlier defaults remain; Lua options gain explicit optional context and XML analysis gains a separate mapper. Nothing is promoted to public stability or removed merely to reduce a count.

The source inventory is 16 metadata, five diagnostics, eleven registry, two TOC parser, eighteen adapter, five Lua, nine XML syntax, fourteen XML analysis, five file reference, five Lua Language Server and six game API names exports, each requiring exactly one `@beta`. Source AST auditing, compiled declaration snapshots and strict API Extractor are the acceptance gates; current-run outcomes are recorded separately. Backend objects and internal syntax-module exports do not become root API. Every root export has one consumer-purpose row below.

## Diagnostics: five shared contracts

| Export | Consumer need / disposition |
| --- | --- |
| `SourcePosition` | Construct and inspect zero-based UTF-16 positions; retain |
| `SourceRange` | Exchange end-exclusive spans across providers; retain |
| `SourceReference` | Attach original files/spans to declarations and issues; retain |
| `DiagnosticSeverity` | Type editor-neutral severity handling; retain |
| `Diagnostic` | Exchange parser/registry diagnostics without editor dependencies; retain |

## AddOn metadata: sixteen contracts and values

| Export | Consumer need / disposition |
| --- | --- |
| `METADATA_SCHEMA_VERSION` | Runtime discriminator for metadata schema 2; retain |
| `WoWClient` | Construct explicit client inputs / inspect parsed suffix classifications; retain |
| `WoWGameMode` | Represent modes separately from client IDs; retain |
| `WoWClientFamily` | Type family-wide applicability and explicit unknown; retain |
| `SavedVariableScope` | Construct/inspect account vs character metadata; retain |
| `InlineCondition` | Inspect exact parser condition provenance; retain |
| `MetadataDirective` | Inspect ordered directive spelling/value/source; retain |
| `AddOnFileReference` | Inspect path/conditions without filesystem resolution; retain |
| `SavedVariableDeclaration` | Inspect name/scope/identifier validity/provenance; retain |
| `AddOnMetadata` | Consume or serialize the parser's metadata projection; retain |
| `TocEntry` | Inspect ordered raw entries and recovery kinds; retain |
| `TocParseResult` | Type parser result and diagnostic handling; retain |
| `CLIENT_ENVIRONMENT_SCHEMA_VERSION` | Runtime discriminator for separate environment schema 1; retain |
| `ClientEnvironment` | Supply explicit client/family/optional knowledge; retain |
| `AddOnIdentity` | Share caller logical identity across variants; retain |
| `TocVariantIdentity` | Associate exact source keys and original provenance; retain |

## Global registry: eleven provider-neutral exports

| Export | Consumer need / disposition |
| --- | --- |
| `ActivationState` | Type declaration-time unconditional/conditional/unknown flags; retain |
| `ResolvedAvailability` | Type derived active/inactive/unknown independently; retain |
| `GlobalKind` | Type saved-variable/frame/Lua declarations; retain, including the optional XML provider's unknown frame candidates |
| `GlobalScope` | Type registry scope independently of TOC metadata; retain |
| `ConditionDescriptor` | Supply opaque condition provenance from any provider; retain |
| `GlobalDeclaration` | Construct provider outputs without parser/metadata dependencies; retain |
| `GlobalRegistryEntry` | Inspect all declarations for one exact name; retain |
| `GlobalRegistry` | Consume static aggregate entries/diagnostics; retain |
| `ListGlobalsOptions` | Explicitly opt into conditional/unknown static names; retain |
| `buildGlobalRegistry` | Aggregate supplied declarations and same-AddOn scope conflicts; retain |
| `listGlobals` | Use the existing static visibility contract; retain |

## TOC parser: two exports

| Export | Consumer need / disposition |
| --- | --- |
| `TocParseOptions` | Supply explicit client/mode overrides to parsing; retain |
| `parseToc` | Parse strings without filesystem or game execution; retain |

## TOC metadata adapter and orchestration: eighteen exports

| Export | Consumer need / disposition |
| --- | --- |
| `toGlobalDeclarations` | Translate SavedVariables with static activation/provenance; retain |
| `buildTocGlobalRegistry` | Existing convenience composition for static callers; retain |
| `TocSelectionPolicy` | Construct explicit versioned priorities/applicability; retain |
| `TocSelectionCandidate` | Associate parsed metadata with exact variant identity; retain |
| `TocSelectionIssue` | Handle selection failures and source arrays; retain |
| `TocSelectionResult` | Handle all five selection outcomes; retain |
| `selectTocVariant` | Select before evaluating declarations; retain |
| `ConditionEvaluationRule` | Reuse/type individual policy rules without indexed-access syntax; add at user request |
| `ConditionEvaluationPolicy` | Construct explicit provider/name/field/comparison semantics; retain |
| `ConditionEvaluationIssue` | Handle fixed evaluation codes and copied sources; retain |
| `ConditionEvaluationResult` | Inspect availability, reason and retained unknown-term issues; retain |
| `evaluateGlobalConditions` | Derive availability without changing static records; retain in approved leaf for now |
| `ProviderDeclarationSet` | Associate external declarations with exact provider/variant; retain |
| `GlobalResolutionInput` | Group one logical AddOn's candidates and providers; retain |
| `ResolvedGlobalDeclaration` | Inspect exact origins, copied static declaration and evaluation; retain |
| `GlobalResolutionIssue` | Handle root/group failures without fabricated source; retain |
| `ResolvedGlobalRegistry` | Consume selected entries, partial completeness and active names; retain |
| `resolveGlobalRegistry` | Compose selection, evaluation and active-only conflict checks; retain |

## Lua extension: five approved exports

| Export | Consumer need / disposition |
| --- | --- |
| `LuaAnalysisOptions` | Supply exact caller identity and optional inherited provider restrictions; add |
| `LuaAnalysisProfile` | Select a fixed bounded/corpus budget explicitly; defaults retain the original profile; add in v0.4.1 |
| `LuaAnalysisContext` | Explicit chunk/function-body parameter and variadic scope without guessed host signatures; add in v0.7.0 |
| `LuaAnalysisResult` | Inspect syntax/projection completeness, independent declaration origins and diagnostics without backend AST; add |
| `analyzeLua` | Parse the explicit Lua 5.1 profile and derive conservative lexical globals without execution; add |

No internal validation, copying, canonicalization or context helpers become root API. No GlobalSymbol rename is needed. The new actual Lua provider composes with TOC metadata in tests using the existing neutral registry/selection contracts, without importing the TOC adapter itself. This does not prove Classic Era grammar conformance, an XML provider or filesystem reachability. See [the approved Lua design](DESIGN-LUA-ANALYSIS.md).

## XML syntax extension: nine approved exports

The user approved XML A–F on 2026-11-17 ([decision](https://github.com/Zilvereyes/wow-addon-sdk/issues/11#issuecomment-6947486320)). These exports belong only to the new `@wow-addon/xml-parser` root entry point. They do not widen existing core contracts.

| Export | Consumer need / disposition |
| --- | --- |
| `XmlParseOptions` | Explicit optional namespace constraints, enabled by default; add |
| `XmlName` | Inspect original qualified spelling and owned local/prefix/namespace metadata; add |
| `XmlMappedSpan` | Relate a decoded end-exclusive UTF-16 interval to literal/normalized/entity source provenance; add |
| `XmlValue` | Consume decoded attribute/text values with complete original-source mapping; add |
| `XmlAttribute` | Inspect original name/value/quoted-attribute ranges in source order; add |
| `XmlElement` | Inspect flat preorder elements with parent indices and open/close/original ranges; add |
| `XmlText` | Inspect original-order element text and CDATA with decoded mappings; add |
| `XmlParseResult` | Handle independent schema 1, syntax completeness, flat projections and diagnostics; add |
| `parseXml` | Parse bounded XML 1.0 documents without executing source or fetching references; add |

All eight types expose readonly contracts, with independently owned per-call records and no runtime freeze. `complete` concerns accepted syntax and provenance only. DTDs/XML 1.1 are rejected; every failure empties both element and text projections. Namespaces are checked by default; `{ namespaceAware: false }` is an explicit direct-API grammar choice and makes no game-loader claim. The fixed budgets, decoded-map interpretation and remaining XML provider/reference-graph work are described in [XML migration](MIGRATION-v0.4-to-v0.5.md). Neither saxes/xmlchars objects nor worker controls become public API.

## XML fact extension: eight approved exports

The user approved provider A–D on 2026-11-17. These belong only to `@wow-addon/xml-analysis`; syntax-only consumers retain their existing dependencies/API.

| Export | Consumer need / disposition |
| --- | --- |
| `XmlElementSelector` | Select exact namespace URI/local name pairs |
| `XmlAnalysisPolicy` | Supply disjoint explicit vocabularies and structural roles |
| `XmlAnalysisOptions` | Associate caller identity, policy and inherited conditions |
| `XmlFrameCandidate` | Retain literal, virtual, inherited and unresolved name facts with declaration indices |
| `XmlFileReference` | Inspect unresolved Include/Script targets and exact value maps |
| `XmlInlineScript` | Inspect chunk/handler body text with original disjoint decoded maps |
| `XmlAnalysisResult` | Handle independent schema 1, owned ordered facts, unknown declarations and diagnostics |
| `analyzeXml` | Parse namespace-aware XML and extract bounded policy facts without execution or file traversal |

All seven new interfaces have readonly fields. Imported existing source/declaration types keep their original ABI. Runtime outputs are independently owned. No caller/backend extras or custom array iterators become public projection. complete describes extraction under policy, not loader participation or parsed inline Lua. See [migration and limits](MIGRATION-v0.5-to-v0.6.md).

## XML templates: two additional exports (issue #79)

The user approved the plan for issue 79 on 2026-12-09, and the naming rules after the [client test](PARENT-NAMES-CLIENT-PROBE.md). `analyzeXml` now declares `$parent` names and the named children of inherited templates. `XmlAnalysisOptions` gains the optional `templates` field and `XmlAnalysisResult` gains `templates`. See the [migration note](MIGRATION-XML-PARENT-NAMES.md).

| Export | Consumer need / disposition |
| --- | --- |
| `XmlTemplate` | Pass a template's named children from one file to the files loaded after it |
| `XmlTemplateChild` | One named child of a template, relative to the inheriting frame or with a fixed name |

## XML original-source mapping: four additional approved exports

These bring xml-analysis to twelve root exports without a Lua package import or new edge. Original XML and mapped decoded values are validated; returned occurrence sidecars do not replace existing core source fields.

| Export | Consumer need / disposition |
| --- | --- |
| `XmlMappedSourcePart` | Preserve each ordered literal/entity/normalized contribution or point anchor |
| `XmlSourceMapping` | Retain one query occurrence and all disjoint original parts |
| `XmlSourceMappingResult` | Distinguish batch mapping success from syntax/lexical completeness |
| `mapXmlValueRanges` | Validate and map a bounded batch against original content without parsing or execution |

See [source0.7 migration](MIGRATION-v0.6-to-v0.7.md) for limits, point/CRLF behavior and decoder identity separation. No inherited condition source is remapped.

## File references: five approved exports

[Approved in issue #83](https://github.com/Zilvereyes/wow-addon-sdk/issues/83#issuecomment-7534609690). These belong only to `@wow-addon/file-references`, which is not in v0.8.0. No other package imports it.

| Export | Consumer need / disposition |
| --- | --- |
| `FileReference` | Supply a path, the folders to try in order and the source position |
| `FileReferenceRejection` | Tell apart the reasons why a path was not checked |
| `FileReferenceResult` | Tell apart found, missing, unreadable, different case and rejected, with the actual path |
| `FileReferenceReport` | Read the results in the order of the references, and the diagnostics |
| `checkFileReferences` | Check references below a folder that the caller selects |

The function lists folders and opens each file to see whether it can be read. It does not read file content. `..` is allowed as long as the path stays below the selected folder, and links below that folder are not followed. The check describes the folder at the time of the call; files can change afterwards. If a file or folder is replaced with a link during the check, the result is `link`. Node.js has no way to lock the path, so this is not a security boundary against a program that changes the folder at the same time. See the [diagnostic codes](DIAGNOSTIC-CODES.md#file-references-not-in-v080).

## Lua Language Server: five approved exports

[Approved in issue #84](https://github.com/Zilvereyes/wow-addon-sdk/issues/84#issuecomment-7553053503). These belong only to `@wow-addon/luals-globals`, which is not in v0.8.0. No other package imports it.

| Export | Consumer need / disposition |
| --- | --- |
| `LuaLsGlobalsOptions` | Choose the activation states to include |
| `LuaLsSkipReason` | Tell apart a left-out activation state and an invalid Lua name |
| `LuaLsSkippedGlobal` | Read a left-out declaration with its source position |
| `LuaLsGlobalsResult` | Read the file text, the included names and the left-out declarations |
| `createLuaLsGlobals` | Turn `GlobalDeclaration[]` into a `---@meta` file |

By default, `unconditional` and `unknown` names are included. Names that are not valid in Lua 5.1 are left out, and so is `goto`: it is valid in Lua 5.1, but Lua Language Server reports `goto = nil` as a syntax error unless it is set to Lua 5.1. Every name is typed `any`; frame types need WoW API definitions ([#85](https://github.com/Zilvereyes/wow-addon-sdk/issues/85)). The text is the same for the same input, so a caller can compare it with the saved file before writing. The function writes no files and does not change editor settings.

## Game API names: six approved exports

[Approved in issue #85](https://github.com/Zilvereyes/wow-addon-sdk/issues/85). These belong only to `@wow-addon/game-api-names`, which is not in v0.8.0. No other package imports it. `global-registry` also gains the `GlobalKind` member `game-api`; see the [migration note](MIGRATION-GAME-API-KIND.md).

| Export | Consumer need / disposition |
| --- | --- |
| `GameApiValueType` | Tell apart the Lua types of the game's names |
| `GameApiName` | Read one name and its type; a name with one dot is a function in a global table |
| `GameApiNames` | Read the game version, build, interface number, project ID, how and when the names were collected, and the names |
| `parseGameApiDump` | Turn the dump AddOn's saved variables into `GameApiNames` |
| `readGameApiNames` | Check a value read from a JSON file and copy it |
| `toGameApiDeclarations` | Turn the top-level names into `GlobalDeclaration[]` with kind `game-api` and add-on ID `game@<version>.<build>` |

The functions throw `TypeError` for input that is not exactly in the expected form. A dump made while other AddOns were loaded is rejected; an enabled load-on-demand AddOn that has not loaded is not counted, because it cannot add globals. The interface number is the one the game reported, not a TOC value. Source positions point to the start of the caller's file label. The package reads no files and ships no game data.

## Compatibility disposition

Closed literal unions currently describe the accepted values of the installed SDK version. Adding an issue code, reason, result status, client/mode or symbol kind can break exhaustive consumer TypeScript switches. Treat such a change as an API compatibility change requiring reviewed snapshots, changelog and migration guidance, even if existing runtime paths retain their values. Beta status permits reviewed evolution; it does not make these changes invisible or consumer-safe.

Keep current unions in this increment. Widening codes to arbitrary strings would weaken existing validation contracts and negative type tests, and would itself change the approved interface. Version-tolerant consumers should include an explicit fallback that reports unsupported data and treats unrecognized availability conservatively; never infer active from an unfamiliar issue/status. Shared `Diagnostic.code` is already a string and remains unchanged. Decide stable extension guarantees separately before v1.0.

See [the pre-freeze disposition](PRE-FREEZE-REVIEW.md) for evaluator placement, branch protection and outstanding parser evidence.


## File references and client-policy boundary

The parsers describe references; they do not resolve them. The optional `file-references` package checks them in folders that the caller chooses. `AddOnFileReference` exposes the parsed path string, its source location and inherited conditions. The XML provider's `XmlFileReference` exposes the target and its source-value mapping. These values are parser facts, not filesystem paths that the SDK has checked. The parsers do not read or stat targets, normalize/canonicalize them, apply root containment, or assign missing-versus-access-denied outcomes. Source identity is the caller-supplied label carried into parser diagnostics and results; it is not an absolute-path or canonical-file guarantee.

Callers own candidate discovery, path-base rules, conditions, path variables and reading file content. `file-references` handles containment below the selected folder and the diagnostics for missing and unreadable files. The private selected-source host has its own implementation and does not use the package. In an editor, a definite `ENOENT` may support a missing-file diagnostic; permission or other access failures remain unverifiable, and an unknown client condition must not trigger a speculative lookup. See the [consumer verification and failure distinctions](STAGE-7-ACCEPTANCE.md#review-sequence).

Client selection is also explicit caller policy. `TocSelectionPolicy` supplies candidate suffix precedence and applicability; the SDK contains no inferred Blizzard loader table. Parsed `[Family]`/`[Game]` classifications are metadata, not proof that a client loads a candidate. The bounded Classic Era observation recorded in the [Stage 7 evidence](STAGE-7-ACCEPTANCE.md) is limited to the reported 1.15.9/build 70576 fixture: TOC Lua and family/game variables loaded, and XML references selected the containing XML directory when a candidate also existed at the AddOn root. In a separate [later probe](TOC-SELECTION-CLIENT-PROBE.md#follow-up-missing-xml-directory-target-2026-12-07) with no recorded client build, a Script loaded although no file existed at its XML-directory path. That probe did not test lookup order or identify the exact alternate base. Neither observation establishes suffix precedence or a universal policy. Until separate evidence and review support a policy, consumers must choose and label their own explicit policy; the SDK must not silently promote this observation to a default.
