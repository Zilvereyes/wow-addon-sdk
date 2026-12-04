# Classic Era loader probe

This self-authored AddOn is a manual probe for the WoW client's file-loading behavior. It is not part of the SDK runtime or package output, does not scan or modify another AddOn, and has not been installed or run in a game client.

## What it distinguishes

- Nested XML `<Script>` references whose root-relative and XML-directory-relative candidates contain different markers.
- A normal XML `<Include>` from a nested XML file, with distinct candidates at both path bases.
- A nested XML file loaded via `<Include>`, with independent markers for the selected XML and each referenced Lua candidate.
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
| `xml-script:*:root-relative` | Client resolved a nested XML Script target from the AddOn root. |
| `xml-script:*:xml-directory-relative` | Client resolved that target from the nested XML directory. |
| `xml-include:*:root-relative` / `xml-include:*:xml-directory-relative` | Client followed an ordinary XML Include and identifies the path base it used. |
| `xml-include-script:*` | Identifies the path base used to resolve the `<Script>` inside the selected included XML file. |
| `xml-lua-include:*` | The marker identifies whether a Lua target was executed through Include and which candidate path won. No marker plus a parse/load error is evidence against that form. |
| `toc:family-variable` / `toc:game-variable` | The client expanded the corresponding token to the candidate directory present in this probe. |

An absent marker alone is inconclusive if the AddOn was disabled, the client had not rescanned it, or an earlier XML load error interrupted execution. Keep those conditions separate from a positive loader result. Candidate files with the same logical name intentionally contain different markers, so the printed result records which path was selected.

This probe keeps results only in memory for the current client session; it declares no SavedVariables and writes no persistent AddOn data. It supplements the SDK's synthetic fixtures. It does not choose or change a public SDK policy by itself; interpretations should be recorded against the exact client build before considering a contract change.
