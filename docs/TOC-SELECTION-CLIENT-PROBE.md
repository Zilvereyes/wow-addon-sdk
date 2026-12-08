# Synthetic client evidence for TOC selection

The explicit-policy selector can be implemented under the user's v0.3.1 approval. A built-in WoW loader policy still needs independent evidence. This staging-only generator prepares eight authored scenarios without asserting their winners or modifying a game installation. [One Classic Era build has been tested](#follow-up-toc-variants-and-lookup-order-2026-12-08).

```powershell
# Parent directory must already exist; output directory must be new.
# Replace the Interface argument with select(4, GetBuildInfo()) from the target client.
node scripts/create-toc-selection-probe.mjs '<new-staging-directory>' '<Interface-version>'
```

Generation refuses existing directories, missing parents and every resolved path beneath an `AddOns` directory, including junction/symlink aliases. It has no install, overwrite, delete, enabling or game-launch action. Partial staging is left intact without a ready manifest. The final `probe.ready.json` lists relative file paths, byte lengths and SHA-256 hashes. Each scenario carries the SDK MIT license. Tests use disposable authored fixtures, not installed AddOn source.

| Scenario | Candidate suffixes | Question |
| --- | --- | --- |
| EraAll | Vanilla, Classic, unsuffixed | Which candidate wins when all three exist? |
| EraFamily | Classic, unsuffixed | Does this client prefer the family variant? |
| EraSpecific | Vanilla, unsuffixed | Does this client prefer the concrete variant? |
| MainlineAll | Standard, Mainline, unsuffixed | What is the ordering of concrete/family forms? |
| MainlineFamily | Mainline, unsuffixed | Does this client prefer this family variant? |
| Unsuffixed | unsuffixed | Control: can the probe load at all? |
| FutureFallback | SDKFuture, unsuffixed | How does the loader handle an unfamiliar suffix? |
| Headings | unsuffixed with two nonempty hash headings | Does loading continue past the headings? |

The 16 TOCs point to 16 distinct marker Lua files. A loaded marker prints one `SDK_TOC_PROBE|schema=1|case=...|variant=...` line with client build/Interface/project information and the result of reading its own dotted custom metadata key. It adds no persistent variables, frame hooks, network messages or settings changes. The metadata accessor is documented in [Blizzard's generated API documentation](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_APIDocumentationGenerated/AddOnsDocumentation.lua); that API signature alone does not establish suffix precedence or Classic client behavior.

## Separate manual runtime evidence

### User-reported Classic Era loader probe

The user supplied output from a local Classic Era client run. The reported client identity was version `1.15.9`, build `70576`, build date `Oct 22 2026`, interface `11509`, project `2`. The probe reported:

| Probe case | Reported result |
| --- | --- |
| TOC Lua entry | Loaded |
| XML Script at AddOn-root-relative path | Not selected; the XML-directory candidate also existed and loaded |
| XML Script at containing-XML-directory-relative path | Loaded |
| Nested XML Script at AddOn-root-relative path | Not selected; the XML-directory candidate also existed and loaded |
| Nested XML Script at containing-XML-directory-relative path | Loaded |
| XML Include at AddOn-root-relative path | Not selected; the XML-directory candidate also existed and loaded |
| XML Include at containing-XML-directory-relative path | Loaded |
| XML Include/Script at AddOn-root-relative path | Not selected; the XML-directory candidate also existed and loaded |
| XML Include/Script at containing-XML-directory-relative path | Loaded |
| XML Lua Include at AddOn-root-relative path | Not selected; the XML-directory candidate also existed and loaded |
| XML Lua Include at containing-XML-directory-relative path | Loaded |
| TOC family variable | Loaded |
| TOC game variable | Loaded |

Every XML case in this fixture has a file at both path bases. The results therefore show which candidate wins when both exist. They do not show what the client does when the XML-directory target is missing. The follow-up below records one such Script that loaded, without identifying the lookup rule behind it.

This is user-reported runtime evidence for those cases on that build. It supports the observed directory-relative XML-reference behavior and successful family/game-variable expansion in TOC entries. It does not establish a general suffix-precedence or fallback policy, nor explain why a particular negative marker failed. The complete loader-probe AddOn source, ready-manifest digest, enabled-case list and a raw unfiltered log were not attached to this result, so the observation is not independently reproducible from the public record alone. No private client paths, installed AddOn sources or unrelated chat output are retained here.

### Follow-up: missing XML-directory target (2026-12-07)

The user supplied chat output from a second self-authored probe in the Classic Era client. The probe TOC declared interface `11509`; the client version and build were not recorded for this run. `Sub\Probe.xml` was loaded from the TOC, and each Lua target existed at one location only.

| Reference in `Sub\Probe.xml` | Only existing target | Reported result |
| --- | --- | --- |
| `<Script file="Sub\A_FromRoot.lua"/>` | `Sub\A_FromRoot.lua`; `Sub\Sub\` did not exist | Loaded |
| `<Script file="A_Control.lua"/>` | `Sub\A_Control.lua` | Loaded |
| `<Include file="B_Include.lua"/>` | `Sub\B_Include.lua` | Loaded |
| `<Include file="B_Control.xml"/>` with a nested Script | `Sub\B_Control.xml` | Loaded |

The TOC entries `C_Family_[Family].lua` and `C_Game_[Game].lua` selected the `Classic` and `Vanilla` files from nine candidates each.

The first probe shows which candidate was selected when both existed. The follow-up shows that a Script can load when only the alternate candidate exists. They used different references, and the follow-up build is unknown, so a lookup order that prefers the XML directory and then tries another base is an inference and not an observation. `Sub\Probe.xml` is in `Sub`, and the parent of `Sub` is the AddOn root. The follow-up therefore cannot distinguish the AddOn root from the parent of the XML directory. The deeper fixture below identifies the base on one build. To test the order, keep the Script reference and client build fixed and vary which candidate files exist. This follow-up did not test alternate bases for Include. The SDK resolver and profiles are unchanged.

### Follow-up: deeper fixture (2026-12-07)

The user supplied chat output from a third self-authored probe on Classic Era version `1.15.9`, build `71313`, interface `11509`. `Deep\Er\Probe.xml` was loaded from the TOC, and every target existed at one location only.

| Reference in `Deep\Er\Probe.xml` | Only existing target | Reported result |
| --- | --- | --- |
| First and last `<Script>` controls | XML directory | Loaded |
| `<Script file="RootOnly\ScriptRoot.lua"/>` | AddOn root | Loaded |
| `<Include file="RootOnly\IncludeLuaRoot.lua"/>` | AddOn root | Loaded |
| `<Include file="RootOnly\IncludeXmlRoot.xml"/>` | AddOn root | Loaded |
| `<Script file="ParentOnly\ScriptParent.lua"/>` | Parent of the XML directory | Not loaded |
| `<Include file="ParentOnly\IncludeLuaParent.lua"/>` | Parent of the XML directory | Not loaded |

On this build, the alternate base was the AddOn root and not the parent of the XML directory, for both Script and Include. The two-candidate loader probe reported its XML-directory markers in the same login, with no root markers. The XML-directory-first order is therefore observed on the same build, but with different references. These are observations of one client build. [A later test](#follow-up-toc-variants-and-lookup-order-2026-12-08) used the same references.

### Follow-up: lines without a colon (2026-12-07)

The user ran a fourth self-authored probe on Classic Era version `1.15.9`, build `71313`, interface `11509`. The results are from the second load, after `/reload`. The saved file and the chat output agreed.

| Case | Reported result |
| --- | --- |
| Lua entries after `## Core`, `## Core ##` and `## Presets -- needs to be the last ##` | Loaded |
| Lua file named only in a heading, `## NamedInHeading.lua` | Not loaded |
| `## SavedVariables <name>` and `## SavedVariablesPerCharacter <name>` | Value not restored |
| `## Author <text>` and `## X-SdkProbe-NoColon <text>` | No metadata |
| `SavedVariables`, `SavedVariablesPerCharacter` and an `X-` field with a colon (controls) | Restored or returned |

On this build, none of the tested `##` lines without a colon had an effect, and loading continued after them. Other field names were not tested without a colon. [The parser rule](DIAGNOSTIC-CODES.md) reads such lines as comments unless they start with a known field name.

### Follow-up: TOC variants and lookup order (2026-12-08)

The user ran the eight generated scenarios and three more self-authored AddOns on Classic Era version `1.15.9`, build `71313`, interface `11509`, project `2`. The results were read from a saved file. They were the same after login and after `/reload`, and the TOC results agreed with the chat output. All AddOns in the test were reported as loaded.

The generator's ready manifest had the SHA-256 `8de365142425bebcc15b3c759c5d9f4bf336fd40af195d3466c55d8a231816a8`. Afterwards, lines that save the result were added to each marker file, so those files differ from the hashes in the manifest. The TOC files were not changed. The game mode was not recorded, and other AddOns were installed.

Each TOC scenario gave exactly one marker:

| Scenario | Candidates | Loaded |
| --- | --- | --- |
| EraAll | Vanilla, Classic, unsuffixed | Vanilla |
| EraFamily | Classic, unsuffixed | Classic |
| EraSpecific | Vanilla, unsuffixed | Vanilla |
| MainlineAll | Standard, Mainline, unsuffixed | unsuffixed |
| MainlineFamily | Mainline, unsuffixed | unsuffixed |
| Unsuffixed | unsuffixed | unsuffixed |
| FutureFallback | SDKFuture, unsuffixed | unsuffixed |
| Headings | unsuffixed | unsuffixed |

On this build, `_Vanilla` was used before `_Classic`, and `_Classic` before the file without a suffix. `_Mainline`, `_Standard` and the invented suffix were not used when a file without a suffix existed.

The three other AddOns had identical copies of `Deep\Er\Probe.xml`, with a Script, an Include of a Lua file and an Include of an XML file. Only the location of the targets differed:

| Existing targets | Loaded for all three references |
| --- | --- |
| XML directory and AddOn root | XML directory only |
| XML directory | XML directory |
| AddOn root | AddOn root |

On this build, the client used the target in the XML directory when it existed, and otherwise the one in the AddOn root. This is now observed with the same references on the same build.

Not tested:

- AddOns where no TOC file has a matching suffix and no file without a suffix exists
- Other suffixes, other spellings of a suffix, and TOC files with another interface number
- Retail and the other Classic versions. They were not available and were [left out](https://github.com/Zilvereyes/wow-addon-sdk/issues/82#issuecomment-7533590647).

The SDK still has no built-in loader policy. The caller supplies the order of suffixes and the lookup rules.

## Running the generated scenarios again

Copying the generated scenarios into an installation and enabling them requires a separate explicit user decision. Run only in a suitable test environment after checking the ready manifest and confirming the current Interface version. Preserve existing AddOns and avoid replacing folders with the same names.

For a reproducible suffix-policy run, record the manifest digest, exact client product/version/build/Interface, game mode, enabled probe folders, emitted markers and any load errors. The unsuffixed control must load; an absent marker alone does not distinguish a precedence rule from a disabled/outdated/erroring AddOn. Multiple markers for one case or a failed control are unresolved evidence. Restart the client between any approved fixture changes so cached TOC discovery cannot be confused with a fresh load. Retain observation and inference separately.

The generator and its outputs are covered by Node integration checks: deterministic manifests/hashes, matching TOC/marker references, expected cases, output refusal and no AddOns writes. These checks do not run Lua or the game. The only client results are the ones recorded above. The parser reads the two headings in the Headings case as comments.

