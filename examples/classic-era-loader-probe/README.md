# Classic Era loader probe

This self-authored AddOn is a manual probe for the WoW client's file-loading behavior. It is not part of the SDK runtime or package output and does not scan or modify another AddOn. An earlier version was run once on Classic Era 1.15.9/build 70576; the observed results and exact fixture commit are recorded in the [Classic Era inventory receipt](../../docs/REVIEW-CLASSIC-ERA-INVENTORY-2026-12-04.md). The current fixture edits have not been rerun in-game, and the single run does not establish a universal loader policy.

## What it distinguishes

- Nested XML `<Script>` references whose root-relative and XML-directory-relative candidates contain different markers.
- A normal XML `<Include>` from a nested XML file, with distinct candidates at both path bases.
- A nested XML file loaded via `<Include>`, with an inline marker for the selected XML and separate file markers for each referenced Lua candidate.
- A `.lua` file reached through XML `<Include>`, with separate root and XML-directory candidates.
- The Classic Era expansions of `[Family]` and `[Game]`, using the values documented by the wowlua-ls TOC guide as hypotheses (`Classic` and `Vanilla`).

Every candidate writes a unique key and chat marker through `Probe.lua`. A missing marker means that candidate did not execute; inspect the client's AddOn error output before assigning a cause.

## Manual use

1. Copy only the `WoWAddonSDKLoaderProbe` folder into the selected Classic Era client's `Interface/AddOns` directory. Do not copy it over an existing AddOn.
2. Restart the client so it discovers the new TOC, enable **WoW AddOn SDK Classic Era Loader Probe** in the AddOns list, then enter the world.
3. Run `/sdkloaderprobe` and record the client build plus each marker shown or absent. Also record any client error that names one of the probe files.
4. Remove the probe folder after the observation. No account data or existing AddOn source needs to be shared.

The probe uses interface `11509`, matching the Classic Era TOC shown in the user's supplied project screenshot. If the selected client reports this version as outdated, enable it only for this isolated probe and report the client build; do not change another AddOn's interface value.

## Interpretation

| Observation | Evidence it provides |
| --- | --- |
| `toc:lua` | The probe's TOC-loaded entry Lua file executed. |
| `xml-script:direct-root-relative` / `xml-script:nested-root-relative` | The client resolved the direct or nested XML Script target from the AddOn root. |
| `xml-script:direct-xml-directory-relative` / `xml-script:nested-xml-directory-relative` | The client resolved the direct or nested XML Script target from its containing XML directory. |
| `xml-include:root-relative` / `xml-include:xml-directory-relative` | The inline marker identifies which candidate XML was selected by Include, independently of any `<Script>` path resolution inside it. |
| `xml-include-script:root-relative` / `xml-include-script:xml-directory-relative` | Identifies which Lua candidate executed from a `<Script>` inside the selected included XML. It identifies a path policy only when the two candidate paths differ. |
| `xml-lua-include:root-relative` / `xml-lua-include:xml-directory-relative` | The marker identifies whether a Lua target was executed through Include and which candidate path won. No marker plus a parse/load error is evidence against that form. |
| `toc:family-variable` / `toc:game-variable` | The client expanded the corresponding token to the candidate directory present in this probe. |

An absent marker alone is inconclusive if the AddOn was disabled, the client had not rescanned it, or an earlier XML load error interrupted execution. Keep those conditions separate from a positive loader result. Candidate files with the same logical name intentionally contain different markers, so the printed result records which path was selected. Both candidates exist in every XML case. A case shows precedence only when the two paths differ and exactly one of its two markers appears; that marker names the selected candidate. If both markers are absent, the reference may not have run. Precedence does not show that the client ignores the AddOn root when the XML-directory target is missing; see the [follow-up observation](../../docs/TOC-SELECTION-CLIENT-PROBE.md#follow-up-missing-xml-directory-target-2026-12-07). When Include selects the root-level `NestedIncludeProbe.xml`, that XML's directory is the AddOn root: root-relative and XML-directory-relative Script policies resolve to the same path and cannot be distinguished by that scenario. The inline marker still records the Include winner independently.

This probe keeps results only in memory for the current client session; it declares no SavedVariables and writes no persistent AddOn data. It supplements the SDK's synthetic fixtures. It does not choose or change a public SDK policy by itself; interpretations should be recorded against the exact client build before considering a contract change.
