# Stage 7 evidence checklist

[Issue #11](https://github.com/Zilvereyes/wow-addon-sdk/issues/11) tracks acceptance of the selected-source graph against the opt-in local corpus. Preserve the scope, budgets and acceptance policy approved in that issue.

## Record each run

- Bind the source commit, Node version, addon client and build, profile digests, and workload to the report.
- Record the run mode as a full invocation or a sum of per-group invocations. For resumed groups, record the number reused and the number run again.
- Report selected sources, returned parser verdicts, rejected files, diagnostic occurrences and final source and directory integrity separately. A bounded run may report partial coverage.
- Retain timings and sampled parent and worker RSS with the sampling interval. Compare performance on the same workload and runtime.
- Record failures using stable codes. List unrelated directory churn as a hypothesis when the run does not establish its cause.
- Export counts and fixed error categories. Keep user paths, addon names, source bytes and local profile files out of public evidence.

## Review sequence

1. Review the resumable runner and VCS discovery accounting in [PR #48](https://github.com/Zilvereyes/wow-addon-sdk/pull/48): head `cb006c01966d7e8cd040ecf2bb6aea423ff78b0e`, based on `main` `648e97fcede2aeddac65dca346a6fc43914b0928`.
2. Review the dependent integrity observer in [#51](https://github.com/Zilvereyes/wow-addon-sdk/pull/51), head `199c0d1df393c2732615d10498a072f46c03ffeb`; rejection controls in [#52](https://github.com/Zilvereyes/wow-addon-sdk/pull/52), head `e40c56bad8c76d1cb3800058700b57a560f977ec`; and failure phase/subcode reporting in [#53](https://github.com/Zilvereyes/wow-addon-sdk/pull/53), head `574f56eb7a52c45327f611208a4d0369c5f0b94d`. Their bases are respectively #48, #51 and #52 at the listed preceding commits.
3. The four graph implementation PRs #48/#51/#52/#53 are `CLEAN`; exact-head CI passed on Ubuntu 24.04 and Windows × Node 22/24. The integrated #53 head also passed the full local Windows Node 26.14.0 gate: 727 tests, 723 passed, 4 Linux-only tests skipped, 0 failed; architecture, dependencies, API, exports and licensed package-content gates passed.
4. The read-only Classic Era inventory and bounded loader observation are recorded in [PR #58](https://github.com/Zilvereyes/wow-addon-sdk/pull/58), current head `91dbe190db2f31d020b8d4e350d9bd6f1be5820d`, based on source commit `648e97fcede2aeddac65dca346a6fc43914b0928`; its inventory report originated at `da0ee7abc9a102389821ec6190d5e53202d07878`. Static inventory remains explicitly incomplete (`fullParsing=false`) with parser/projection residuals. The separate selected-source graph acceptance is in progress under #53 at `574f56eb7a52c45327f611208a4d0369c5f0b94d`; its final aggregate and source-integrity totals are not yet available. Track progress and residuals in [Issue #11](https://github.com/Zilvereyes/wow-addon-sdk/issues/11).
5. First consumer [vscode-wow-toc PR #15](https://github.com/Zilvereyes/vscode-wow-toc/pull/15), head `50bf593ef7538b535929adea84fd4a2c1a37d63c`, has Windows/Ubuntu tests and CodeQL passing. Its regression tests assert that `EACCES` remains unverifiable while `ENOENT` alone produces a missing-file diagnostic. The local VS Code 1.149 extension-host pilot passed missing Include/Script diagnostics, UTF-16 ranges after astral Unicode, and unknown-condition suppression; this pilot is not currently a CI check. The Classic Era loader probe has since run on version 1.15.9 / build 70576 / interface 11509 / project 2 with fixture commit `da0ee7abc9a102389821ec6190d5e53202d07878`: TOC Lua, `[Family] Classic`, `[Game] Vanilla`, and direct/nested XML Script/Include paths relative to the containing XML file loaded; corresponding AddOns-root-relative variants did not. This is bounded evidence for one build and fixture, not a universal client policy; resolver profiles remain unchanged pending separate contract review. See the [Issue #11 probe record](https://github.com/Zilvereyes/wow-addon-sdk/issues/11#issuecomment-7426292822). Keep synthetic CI separate from installed-corpus evidence.
6. Evaluate editor dependencies separately. The VS Code extensions pin the SDK by commit, and this evidence process does not require changing that pin.

### Public file-reference boundary

The public `AddOnFileReference` exposes a path plus source and condition provenance; it does not resolve or read the referenced file. Selected-source filesystem traversal remains separate host tooling behind an explicit caller-supplied root and profile. For that host, parser source identities use the matched root-relative spelling; physical absolute installation roots do not enter SDK identities or public reports. See the [public-surface inventory](PUBLIC-SURFACE.md#addon-metadata-sixteen-contracts-and-values) and [selected-source graph proposal](PROPOSAL-SELECTED-SOURCE-GRAPH.md).

The active SDK pack and node_modules directories are reproducible from the locked inputs. Use an isolated clone for acceptance checks and write receipts outside the input tree.
