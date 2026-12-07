# Classic Era corpus inventory — 2026-12-04

## Scope and reproducibility

This is the aggregate record of a read-only TOC, Lua and XML inventory run. It used SDK commit `648e97fcede2aeddac65dca346a6fc43914b0928`, Windows Node `v26.14.0` / npm `12.2.0`, the existing caller-owned Classic Era selection/condition/resolution profiles, the XML provider and inline-context profiles, the Lua `corpus-files` preset, and a 32 MiB file ceiling. The local AddOns root and all per-file details remain private. All five profiles matched their start-of-run SHA-256 values at close.

Discovery visited **16,058 entries**, skipped zero links, and every discovered TOC/Lua/XML source was submitted and returned a parser response. The runner reported zero read, worker, backend or projection-invariant failures. The command exited **1** because of parser diagnostics, incomplete conservative projections and the explicitly missing loader-reference graph. `fullParsing` remains false.

Reproduce locally from the SDK repository. Substitute the selected local root; do not put that root or per-file output into an issue, pull request or checked-in receipt.

```powershell
node scripts/inspect-addon-corpus.mjs '<local-Classic-Era-AddOns-directory>' --max-entries 100000 --max-file-bytes 33554432 --lua-analysis --lua-input-profile corpus-files --xml-analysis --xml-provider-profile examples/xml-provider-profile.json --xml-inline-lua-profile examples/xml-inline-lua-profile.json --selection-profile examples/classic-era-selection-profile.json --condition-profile examples/classic-era-condition-profile.json --resolution-profile examples/classic-era-resolution-profile.json --require-all-parsers
```

## Per-language results

| Language / stage | Discovered | Submitted / completed | Accepted | Rejected or incomplete | Diagnostics and checked provenance |
| --- | ---: | ---: | ---: | ---: | --- |
| TOC syntax | 462 | 462 / 462 | 456 | 6 TOCs with errors | `TOC0001` ×20, `TOC0002` ×6, `TOC0004` ×12; 435,844 checked source references |
| Lua corpus profile | 6,461 | 6,461 / 6,461 | 6,460 syntax verdicts | 1 syntax rejection; 1,488 conservative projections incomplete | `LUA0002` ×1, `LUA0004` ×6,592; 13,443 checked source references; zero encoding, input, resource, read, worker, backend or invariant failures |
| XML syntax / namespace | 1,226 | 1,226 / 1,226 | 1,185 | 41 syntax rejections | `XML0002` ×41; 299,976 checked source references and 90,870 decoded mappings; all 1,226 final source-integrity checks matched |
| XML provider projection | 1,226 (1,185 eligible) | 1,226 / 1,226 syntax; 1,185 / 1,185 projections | 78 complete projections | 1,107 incomplete projections; 41 rejected before projection | `XUI0004` ×1,107; 2,938 source references and 1,121 decoded mappings checked; resolved-provider participation remains false |
| Inline Lua from XML | 39 bodies | 39 / 39 | 39 syntax results; 35 lexical projections complete | 4 lexical projections incomplete | `LUA0004` ×28; 62 source references checked; no missing handler contexts or resource/backend blocks |

The runner validated source positions/projections against each original input before crediting these aggregate counts. TOC, Lua and XML source-reference totals use their separate validators; XML decoded-value mapping totals are separate from parser references. This is aggregate provenance evidence, not a corpus export.

## Caller-owned selection snapshot

The supplied resolver profile covered 110 groups / 259 TOC candidates: 108 selected and two no-match, with no unresolved, ambiguous or invalid groups. Evaluation counted 394 SavedVariable declarations (374 active, 20 inactive); the resolved view retained 192 declarations (172 active, 20 inactive). These values describe the supplied example policies. They do not prove which TOC or file the game client loads. Lua and XML inventory facts did not participate in this resolution (`resolvedProviderParticipation=false`).

## Residuals and decision boundary

- TOC parser errors and warnings remain visible; no third-party TOC was changed or waived.
- Lua syntax produced 6,460 complete syntax verdicts, while 1,488 lexical projections retained unknown/incomplete status. Four files used byte-preserving transport; all other submitted inputs used strict UTF-8. The one Lua syntax rejection and all `LUA0004` diagnostics require bounded classification before changing parser policy.
- XML produced 1,185 valid syntax verdicts and 41 syntax rejections. Provider extraction was complete for 78 of 1,185 eligible files; the remaining 1,107 `XUI0004` projections are unresolved under the supplied provider profile. Inline Lua found 39 bodies, all syntactically valid, with four lexically incomplete bodies.
- The example suffix, condition and XML vocabularies remain caller policies. Static inventory does not infer `Family`/`Game` substitutions or Include/Script path bases; the single-build client measurements below are bounded runtime evidence and still need separate policy review before resolver behavior changes.
- This inventory command does not include the selected-source loader-reference graph. The separate Stage 7 grouped graph run is in progress at runner commit `574f56eb7a52c45327f611208a4d0369c5f0b94d` over 110 groups / 259 candidates; final aggregate receipts, residuals and source-integrity totals remain outstanding. The open SDK issue [#11](https://github.com/Zilvereyes/wow-addon-sdk/issues/11) and graph-stage PRs track that work.
- The self-authored manual probe in [`examples/classic-era-loader-probe`](../examples/classic-era-loader-probe/README.md) was installed and run on Classic Era **1.15.9 / build 70576 / interface 11509 / project 2**. The probe fixture at SDK commit `da0ee7abc9a102389821ec6190d5e53202d07878` recorded TOC Lua, `[Family]` with `Classic`, and `[Game]` with `Vanilla` as loaded. For direct and nested XML `Script`, nested XML `Include`, and XML-to-Lua `Include`, the candidate relative to the containing XML file loaded, and the candidate at the AddOn root was not selected. Both candidates existed in every case, so this run measured precedence and not fallback. See the [2026-12-07 follow-up](TOC-SELECTION-CLIENT-PROBE.md#follow-up-missing-xml-directory-target-2026-12-07). This is runtime evidence for one client build and this fixture, not a universal client matrix or third-party add-on guarantee. The resolver profile and path policy remain unchanged pending separate contract review. See the [Issue #11 pilot record](https://github.com/Zilvereyes/wow-addon-sdk/issues/11#issuecomment-7426292822).

The first consumer remains [vscode-wow-toc PR #15](https://github.com/Zilvereyes/vscode-wow-toc/pull/15): it distinguishes missing files from access errors and preserves UTF-16 diagnostic spans. At this snapshot its GitHub test and CodeQL checks passed, but the SDK graph and EACCES editorhost proof still need their own evidence.
