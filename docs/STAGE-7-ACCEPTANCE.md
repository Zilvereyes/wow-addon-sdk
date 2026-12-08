# Stage 7 evidence checklist

[Issue #11](https://github.com/Zilvereyes/wow-addon-sdk/issues/11) tracks acceptance of the selected-source graph against the opt-in local corpus. Preserve the scope, budgets and acceptance policy approved in that issue.

## Record each run

- Bind the source commit, Node version, addon client and build, profile digests, and workload to the run. Keep private profile digests and local receipt identifiers in the private receipt; publish only non-sensitive run identity and aggregate evidence.
- Record the run mode as a full invocation or a sum of per-group invocations. For resumed groups, record the number reused and the number run again.
- Report selected sources, returned parser verdicts, rejected files, diagnostic occurrences and final source and directory integrity separately. A bounded run may report partial coverage.
- Retain timings and sampled parent and worker RSS with the sampling interval. Compare performance on the same workload and runtime.
- Record failures using stable codes. List unrelated directory churn as a hypothesis when the run does not establish its cause.
- Export counts and fixed error categories. Keep user paths, addon names, source bytes and local profile files out of public evidence.

## Acceptance rule

The [approved rule](https://github.com/Zilvereyes/wow-addon-sdk/issues/11#issuecomment-7487497176) (A–E, 2026-12-07) allows Stage 7 to be accepted with known deviations:

- The run status does not change. Acceptance is a separate verdict, `accepted-with-known-deviations`, and is never reported as `passed`.
- Only `TOC0001`, `LUA0002`, `XML0002` and a TOC above the read limit can be known deviations. The limit is 16 MiB; it was 8 MiB in the runs recorded below. Technical failures, changed sources, incomplete discovery, unresolved references and resolver issues cannot.
- The private list must match the run exactly. A new error, a changed file or a stale entry rejects the run.
- Groups without a selected TOC, warnings, missing handler context and unknown availability keep the run from being `passed`. They are reported as coverage limits and do not block acceptance.

[The acceptance command](LOCAL-CORPUS-TESTING.md#acceptance-with-known-deviations) applies this rule to one full invocation. A verdict covers only the recorded commit, profiles and installation. It does not establish client conformance or close the other items in issue #11.

### All-parser requirement

Issue #11 asks for `--require-all-parsers` to pass on the intended local corpus. That flag belongs to the inventory runner, which does not follow load references and therefore always fails it. The user approved this replacement on 2026-12-07:

- The requirement is met when one full run of the acceptance command is accepted. That run uses the TOC, Lua and XML parsers, inline Lua analysis, load references and global resolution on the selected sources.
- The verdict is still `accepted-with-known-deviations`, never `passed`.
- `--require-all-parsers` is unchanged and still fails, and `fullParsing` stays `false` in both runners.
- The CI, API, architecture and distribution checks in the same item must pass separately.

## Accepted run — 2026-12-07

Verdict: **accepted with known deviations**. The run's own status is `failed`, as the acceptance rule requires.

| Item | Value |
| --- | --- |
| Mode | One full invocation, read-only |
| Source | `main` at `0c09c62da8308d44029019ff29670ea284e605e0`, clean checkout; [main CI 47867062527](https://github.com/Zilvereyes/wow-addon-sdk/actions/runs/47867062527) passed |
| Runtime | Windows, Node 26.14.0, `corpus-files` Lua input |
| Client | Classic Era 1.15.9, build 71313, interface 11509, as reported by an in-game probe earlier the same day; the command does not bind it |
| Time | 410.6 s of the 900 s operation limit; memory was not sampled |
| Groups | 112 requested: 109 selected, 2 no-match, 1 not invoked (the TOC above the read limit) |
| Discovery | Complete; one version-control directory skipped |
| Source integrity | 5,146 of 5,146 files matched; none changed |
| References | 4,886 resolved and 73 inactive; none missing, ambiguous, unsupported, blocked or cyclic |

| Language | Found | Eligible | Accepted | Rejected | Without a verdict |
| --- | ---: | ---: | ---: | ---: | ---: |
| TOC | 465 | 263 | 256 | 6 | 1 |
| Lua | 6,516 | 4,186 | 4,185 | 1 | 0 |
| XML | 1,209 | 698 | 677 | 21 | 0 |

Every deviation matched the private list by path, SHA-256, cause and count:

| Cause | Files | Diagnostics |
| --- | ---: | ---: |
| `TOC0001` | 6 | 20 |
| `LUA0002` | 1 | 1 |
| `XML0002` | 21 | 21 |
| TOC above the 8 MiB read limit | 1 | 0 |

A separate read-only check earlier that day found that all 21 XML files use the `xsi` prefix without declaring it. Each one parses without errors when only that declaration is added in memory.

Coverage limits that remain:

- 92 groups entered the resolver and 20 were blocked.
- 540 of 1,076 inline Lua bodies have no declared context and were not analyzed. The repeat below analyzes them.
- 3,231 of 4,593 declarations have unknown availability.
- Warnings: `LUA0004` 5,886 in Lua files and 23 in inline Lua, `TOC0004` 10, `TOC0002` 6, `XUI0004` 1.

### Repeat with observed handler contexts — 2026-12-07

[A client probe](HANDLER-CONTEXT-CLIENT-PROBE.md) on build 71313 showed the parameters of the 24 handler kinds in this selection that were missing from the private inline profile. The full run was repeated on `main` at `9262adb90a5384d0d2886ea231e45d9e01655759` with those contexts added. The other profiles and the list of known deviations were unchanged, and all file, group and reference counts were the same.

The verdict is again **accepted with known deviations**, with the same deviations. The run took 513.5 s; two single timings on a machine in use are not a performance comparison. Apart from the matching API call and range-mapping counts, only these results differ:

| Item | Accepted run | Repeat |
| --- | ---: | ---: |
| Inline Lua bodies analyzed | 536 of 1,076 | 1,076 of 1,076 |
| Inline Lua syntax rejected | 0 | 0 |
| Inline Lua lexically incomplete | 10 | 26 |
| Inline `LUA0004` warnings | 23 | 43 |
| Declarations with unknown availability | 3,231 of 4,593 | 3,234 of 4,596 |

Of the 1,076 bodies, 31 are `<Script>` chunks and 1,045 are handlers. The probe observed the exact owner type and handler for 1,044 handlers. The remaining one is an `OnClick` on a plain `Frame`, a script type that this client does not support there; its context comes from the `Button` form.

The total of 1,076 covers the bodies that the private XML policy finds. A later read-only check of the same selected files qualifies it:

- 337 of the 1,076 are self-closing elements, such as a handler with only a `function` attribute. The provider reports them as empty bodies.
- 11 handler elements with Lua text are not found and not counted, and the provider still reports these files as complete: eight `OnFinished` and two `OnStop` on animation elements, and one `Onload` with a lowercase `l`. The policy used here does not list these names. The next run includes them.

### Repeat with owner-specific contexts — 2026-12-07

[A third client probe](HANDLER-CONTEXT-CLIENT-PROBE.md#owner-types) on build 71313 showed the parameters of the 11 missed handlers. `OnFinished` has different parameters on `AnimationGroup` and `Alpha`, so the private inline profile can now name the owner element of a handler. The full run was repeated at `742fe661ee5812ff968af381c79cfad2b148aa0c`. The XML policy also lists `AnimationGroup`, `Alpha`, `OnFinished`, `OnStop` and `Onload`, and the inline profile has the matching contexts. The list of known deviations was unchanged.

The verdict is again **accepted with known deviations**, with the same deviations, and the run's own status is still `failed`. It took 415.9 s. Compared with the previous repeat, only these results differ, apart from the matching API call and range-mapping counts:

| Item | Previous repeat | This run |
| --- | ---: | ---: |
| Inline Lua bodies analyzed | 1,076 of 1,076 | 1,087 of 1,087 |
| Inline Lua lexically complete | 1,050 | 1,061 |
| Source occurrences in the graph | 6,069 | 6,080 |

A read-only check with this XML policy found no other handler body in the selected files. The 337 self-closing elements and the `OnClick` on a plain `Frame` described above are still included in the total.

### Repeat with TOC section headings as comments — 2026-12-08

Issue #10 changed `parseToc()`: [a `##` line without a colon is a comment unless it starts with a known field name](DIAGNOSTIC-CODES.md). All 20 `TOC0001` errors in the earlier runs were such headings. The full run was repeated at `f4c3d8556e521e0a4989f830b5471f09a75b07c6` with the same profiles. The six TOC entries were removed from the private list of known deviations, and the other 23 entries were unchanged.

The verdict is again **accepted with known deviations**: one `LUA0002`, 21 `XML0002` and the TOC above the read limit. The run's own status is still `failed`. It took 442.1 s.

A selected TOC with an error is not followed to its files. Two selected TOCs had only heading errors, so their sources are analyzed for the first time:

| Item | Previous run (`3d90eaf`) | This run |
| --- | ---: | ---: |
| TOC files accepted / rejected | 256 / 6 | 262 / 0 |
| Lua files accepted / rejected | 4,185 / 1 | 4,327 / 1 |
| XML files accepted / rejected | 677 / 21 | 717 / 21 |
| References resolved / inactive | 4,886 / 73 | 5,068 / 79 |
| Inline Lua bodies analyzed | 1,087 of 1,087 | 1,178 of 1,178 |
| Inline Lua lexically incomplete | 26 | 38 |
| `LUA0004` warnings in Lua files / inline Lua | 5,886 / 43 | 5,958 / 59 |
| Groups in the resolver / blocked | 92 / 20 | 94 / 18 |
| Declarations with unknown availability | 3,234 of 4,596 | 4,100 of 5,595 |

The sections below describe earlier runs. Their failed verdicts are unchanged.

<a id="review-sequence"></a>

## Review sequence — historical snapshot (2026-12-05)

The PR heads and CI state in this sequence describe the December 5 review snapshot. They are not current branch heads; the subsequent integrations are recorded below.

1. Review the resumable runner and VCS discovery accounting in [PR #48](https://github.com/Zilvereyes/wow-addon-sdk/pull/48): head `cb006c01966d7e8cd040ecf2bb6aea423ff78b0e`, based on `main` `648e97fcede2aeddac65dca346a6fc43914b0928`.
2. Review the dependent integrity observer in [#51](https://github.com/Zilvereyes/wow-addon-sdk/pull/51), head `199c0d1df393c2732615d10498a072f46c03ffeb`; rejection controls in [#52](https://github.com/Zilvereyes/wow-addon-sdk/pull/52), head `e40c56bad8c76d1cb3800058700b57a560f977ec`; and failure phase/subcode reporting in [#53](https://github.com/Zilvereyes/wow-addon-sdk/pull/53), head `574f56eb7a52c45327f611208a4d0369c5f0b94d`. Their bases are respectively #48, #51 and #52 at the listed preceding commits.
3. The four graph implementation PRs #48/#51/#52/#53 are `CLEAN`; exact-head CI passed on Ubuntu 24.04 and Windows × Node 22/24. On the integrated #53 head, the local Windows Node 26.14.0 gate reported 723 tests, 719 passed, 4 Linux-only tests skipped and 0 failed; architecture, dependencies, API, exports and licensed package-content gates passed. Descendant PR #59 later reports 727 tests, 723 passed and 4 skipped in its own verification.
4. The read-only Classic Era inventory and bounded loader observation were recorded in [PR #58](https://github.com/Zilvereyes/wow-addon-sdk/pull/58), then at head `265488ae2fdf077eab197ec75de3e0ad7dea7fd1`, based on source commit `648e97fcede2aeddac65dca346a6fc43914b0928`; its inventory report originated at `da0ee7abc9a102389821ec6190d5e53202d07878`. PR #58 later merged into `main` as `7a13a3a45bccaf4d1631c323dd445677d970f83e`. Static inventory remains explicitly incomplete (`fullParsing=false`) with parser/projection residuals. The selected-source grouped run under #53 at `574f56eb7a52c45327f611208a4d0369c5f0b94d` completed with a failed acceptance result, not a pass. The final 110-group result is recorded in [Issue #11](https://github.com/Zilvereyes/wow-addon-sdk/issues/11#issuecomment-7428710836); the later 100-group run and its reconciled residuals are in [PR #59](https://github.com/Zilvereyes/wow-addon-sdk/pull/59). Neither run is an acceptance pass.
5. First consumer [vscode-wow-toc PR #15](https://github.com/Zilvereyes/vscode-wow-toc/pull/15), head `9465675a7c29afc7b1036cbd148ed419c1be08d4`, has Windows/Ubuntu tests and CodeQL passing. Its regression tests assert that `EACCES` remains unverifiable while `ENOENT` alone produces a missing-file diagnostic. The local VS Code 1.149 extension-host pilot passed missing Include/Script diagnostics, UTF-16 ranges after astral Unicode, and unknown-condition suppression; this pilot is not currently a CI check. The Classic Era loader probe has since run on version 1.15.9 / build 70576 / interface 11509 / project 2 with fixture commit `da0ee7abc9a102389821ec6190d5e53202d07878`: TOC Lua, `[Family] Classic`, `[Game] Vanilla`, and direct/nested XML Script/Include paths relative to the containing XML file loaded. The corresponding AddOn-root candidates were not selected while both existed. This is bounded evidence for one build and fixture, not a universal client policy; resolver profiles remain unchanged pending separate contract review. A separate [later probe](TOC-SELECTION-CLIENT-PROBE.md#follow-up-missing-xml-directory-target-2026-12-07) used a different fixture and did not record the client build. In it, a Script loaded although no file existed at its XML-directory path. See the [Issue #11 probe record](https://github.com/Zilvereyes/wow-addon-sdk/issues/11#issuecomment-7426292822). Keep synthetic CI separate from installed-corpus evidence.

The user's actual in-game probe output for that same Classic Era build independently reports the following outcomes (unrelated chat and AddOn output omitted):

| Probe case | Observed result |
| --- | --- |
| TOC Lua entry | loaded |
| TOC `[Family]` variable | loaded |
| TOC `[Game]` variable | loaded |
| Direct and nested XML Script paths relative to the XML directory | loaded |
| XML Include, XML Script-through-Include, and XML Lua-include paths relative to the XML directory | loaded |
| Direct and nested XML Script candidates at the AddOn root | not selected; the XML-directory candidate also existed |
| XML Include, XML Script-through-Include, and XML Lua-include candidates at the AddOn root | not selected; the XML-directory candidate also existed |

This corroborates the fixture result on one user-reported build. It remains a single-client observation; it does not set a default policy or justify widening the SDK's public API. The client-specific consumer policy remains an explicit, reviewable decision.
6. Evaluate editor dependencies separately. The VS Code extensions pin the SDK by commit, and this evidence process does not require changing that pin.

After this December 5 snapshot, [PR #59](https://github.com/Zilvereyes/wow-addon-sdk/pull/59) merged into #53 as `5171f2370f4c1dae4c8df5c6f979cbfc8342fd38`; #53 merged into #52 as `965309f83a5d7b0f294237622ff7efc103148656`; #52 merged into #51 as `a9bc6ae8ff17cf9c84a3915982541b381f757007`; #51 merged into #48 as `4d39d004a4d3292688b7c07e71be5a06aa18f69d`; and #48 merged into `main` as `cb8ff59fe21828db7571bb2ed7b3d3e09db87172`. These integrations do not change the failed corpus verdict below.

### Classic Era grouped source run — 2026-12-05

This was a read-only grouped run on Windows with Node v26.14.0 and runner commit `574f56eb7a52c45327f611208a4d0369c5f0b94d`. The 110-group receipt was audited locally for index and payload integrity and for equality with a fresh aggregate merge. Exact private profile digests and the local batch-receipt digest remain in the private receipt and are not published. The historical batch receipt did not bind the XML provider/inline-profile digests or runtime/client identity. The later implementation in [PR #59](https://github.com/Zilvereyes/wow-addon-sdk/pull/59) records run provenance explicitly in the schema-4 batch receipt; schema-3 per-group receipts bind that provenance through their reuse digests. This does not retroactively change the historical receipt. Private profile files, source paths and source bytes remain local.

The run used `sum-of-per-group-runs`: 110 requested groups, 110 completed receipts, no thrown groups and no resumed groups. Six groups passed, seven were incomplete and 97 faulted; exit code 1. Selection was 93 selected groups, one no-match, 16 not invoked. The batch is `failed`, with `completeUnderPolicy=false`, `fullParsing=false` and `clientConformance=false`. Group-summed counts below are not unique corpus totals because every group repeats full-root discovery.

| Language | Found (group sum) | Eligible (group sum) | Files read (group sum) | Syntax verdicts (accepted / rejected) | Pre-verdict skips | Analysis diagnostics by code |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| TOC | 46,484 | 223 | 217 | 216 (210 / 6) | 6 read, 1 resource | `TOC0001`: 20; `TOC0004`: 10; `TOC0002`: 6 |
| Lua | 645,492 | 1,533 | 1,533 | 1,531 (1,530 / 1) | 2 read | `LUA0004`: 2,876; `LUA0002`: 1 |
| XML | 123,063 | 182 | 182 | 182 (164 / 18) | none | `XUI0004`: 128; `XML0002`: 18; inline `LUA0004`: 11 |

All three approved equations reconcile exactly: found + explicitly referenced outside discovery = eligible + not requested. The language-specific inputs/outputs are TOC 46,484 + 0 = 223 + 46,261; Lua 645,492 + 0 = 1,533 + 643,959; XML 123,063 + 0 = 182 + 122,881. Receipt revalidation found 110/110 indexes and payload digests valid, zero digest mismatches, the batch aggregate equal to a fresh merge of all group aggregates, and stdout equal to the saved batch receipt. The final run record is in [Issue #11](https://github.com/Zilvereyes/wow-addon-sdk/issues/11#issuecomment-7428710836); it is a failed result, not an acceptance pass.

Direct API call/return counts were `parseToc` 216/216, `parseXml` 182/182, `analyzeLua` 1,543/1,543, `analyzeXml` 164/164 and `mapXmlValueRanges` 12/12. Inline Lua found and attempted 12 bodies, validated 12 source mappings across 14 original parts, and accepted all 12 syntax checks; two inline Lua projections were lexically incomplete. The aggregate receipt does not preserve every individual diagnostic span. A separate bounded read-only pass now records one actual diagnostic span from each TOC, Lua and XML parser input; this is a concrete range witness, not a line-by-line audit of every emitted diagnostic.

#### Redacted corpus source-range witnesses

The witness pass ran locally against the selected Classic Era corpus using Node v26.14.0 and the built SDK APIs. It stopped at the first diagnostic found for each language. The public evidence retains only the diagnostic code and source positions; source-derived sample identifiers, the private root, profile, source paths and bytes remain local. Positions are zero-based UTF-16 code units, end-exclusive, independently converted back to offsets in the exact parser input; each range was within the input bounds.

| API | Diagnostic | Start (line, column) | End (line, column) | Absolute UTF-16 offsets |
| --- | --- | --- | --- | --- |
| `parseToc` | `TOC0004` warning | (8, 19) | (8, 19) | [278, 278) |
| `analyzeLua` | `LUA0004` warning | (97, 19) | (97, 29) | [2313, 2323) |
| `parseXml` | `XML0002` error | (0, 57) | (0, 57) | [57, 57) |

`TOC0004` is the parser's empty-list-item warning, `LUA0004` marks a syntax-tree construct outside the conservative Lua projection, and `XML0002` reports invalid XML syntax or namespace constraints. The TOC and XML diagnostics are zero-width insertion/error anchors; the Lua diagnostic covers ten UTF-16 code units. These samples establish actual corpus source positions and end-exclusive UTF-16 accounting for all three parser APIs. They do not change the failed batch verdict or resolve its discovery/integrity residuals.

No selected source content change was confirmed (`changedDuringGroup=0`; per-language changed counts are zero), but integrity was not clean: one hash was unavailable, three source verification attempts returned false, and six native source reads were rejected (five `graph-native-changed`, one `graph-native-input`). Discovery was incomplete: 1,311 directory-list operations were rejected as `graph-native-changed`, and directory verification returned 9,908 false results (9,822 recorded as false without a source change). The report does not establish a common external cause. Aggregate issue counts were `SGRAPH0006` 11,222, `SGRAPH0008` 18 and `SGRAPH0002` 14.

The graph contained 1,800 reference occurrences: 1,715 resolved, 71 inactive and 14 unsupported; missing, ambiguous and cyclic references were zero. There were 71 `CONDEVAL0006` condition exclusions and 14 unsupported variables. Resolver completeness remained false: 38 groups eligible, 72 blocked, 607 declarations, 206 active globals and 171 globals with unknown availability. One source-range witness per language is recorded above, but this is not a full diagnostic-span inventory. The historical 110-group receipt did not bind complete profile/runtime identity. In the later implementation, schema-4 batch receipts store run provenance, while schema-3 per-group receipts bind it through their reuse digests. Discovery and integrity residuals and incomplete resolver coverage still keep Stage 7 open.

### Public file-reference boundary

The public `AddOnFileReference` exposes a path plus source and condition provenance; it does not resolve or read the referenced file. Selected-source filesystem traversal remains separate host tooling behind an explicit caller-supplied root and profile. For that host, parser source identities use the matched root-relative spelling; physical absolute installation roots do not enter SDK identities or public reports. See the [public-surface inventory](PUBLIC-SURFACE.md#addon-metadata-sixteen-contracts-and-values) and [selected-source graph proposal](PROPOSAL-SELECTED-SOURCE-GRAPH.md).

The active SDK pack and node_modules directories are reproducible from the locked inputs. Use an isolated clone for acceptance checks and write receipts outside the input tree.
