# Client evidence for `$parent` names and XML templates

An XML frame name can start with `$parent`. The client replaces it with a name from the frame's surroundings. Frames inside a template (`virtual="true"`) are created again for every frame that inherits the template. Today `analyzeXml` resolves neither, as [issue #79](https://github.com/Zilvereyes/wow-addon-sdk/issues/79) describes.

This page records what one Classic Era client showed on 2026-12-09: version `1.15.9`, build `71313`, interface `11509`. The user ran one self-authored probe of two AddOns. The results were read from the probe's saved variables after `/reload`, and from `Logs/FrameXML.log`. The SDK does not use these results yet.

## Method

The probe AddOn listed a dependency on a second AddOn with one template. It loaded two XML files. Each tested case had a root frame whose `OnLoad` handler registered it, so that frames without a global name could also be inspected:

```xml
<Frame name="Sdk79G3">
  <Frames><Frame><Frames><Frame name="$parentSdk79C3a"/></Frames></Frame></Frames>
  <Scripts><OnLoad>Sdk79Register(self, "3a")</OnLoad></Scripts>
</Frame>
```

After login, the probe walked each root's child frames, regions, animation groups and animations and saved `GetName()` for each. It also saved every global whose name contained `Sdk79`. All 48 such globals had the same name as the object they pointed to.

## Observed names

| Case | XML | Name in the client |
| --- | --- | --- |
| Named parent | `Sdk79P1` › `$parentSdk79C1` | `Sdk79P1Sdk79C1` |
| Region under `Layers` | `Sdk79P1` › `FontString $parentSdk79C1Text` | `Sdk79P1Sdk79C1Text` |
| Three levels | `Sdk79P2` › `$parentSdk79C2a` › `$parentSdk79C2b` › `$parentSdk79C2c` | `Sdk79P2Sdk79C2aSdk79C2bSdk79C2c` |
| Unnamed parent, named grandparent | `Sdk79G3` › unnamed › `$parentSdk79C3a` | `Sdk79G3Sdk79C3a` |
| No named ancestor | unnamed › `$parentSdk79C3b` | `TopSdk79C3b` |
| Top level, `parent="UIParent"` | `$parentSdk79C5a` | `UIParentSdk79C5a` |
| Top level, no `parent` attribute | `$parentSdk79C5b` | `TopSdk79C5b` |
| Upper case | `$ParentSdk79C4Title`, `$PARENTSdk79C4Upper` | `Sdk79P4Sdk79C4Title`, `Sdk79P4Sdk79C4Upper` |
| `$parent` later in the name | `Sdk79C4Mid$parentEnd` | `Sdk79C4Mid$parentEnd` |
| `$parent` twice | `$parentSdk79C4Twice$parent` | `Sdk79P4Sdk79C4Twice$parent` |
| Animation group | `Sdk79P10` › `$parentSdk79C10Group` | `Sdk79P10Sdk79C10Group` |
| Animation | … › `$parentSdk79C10Alpha` | `Sdk79P10Sdk79C10GroupSdk79C10Alpha` |

In short:

- Only `$parent` at the start of a name is replaced, in any upper or lower case.
- It is replaced by the name of the nearest named ancestor. Unnamed frames in between are skipped.
- The parent of a region (such as a `FontString` under `Layers`) is the frame that owns it. The parent of an animation is its animation group.
- At the top level, `$parent` is replaced by the value of the `parent` attribute. Without that attribute, or without any named ancestor, it is replaced by `Top`.

## Observed templates

| Case | Result |
| --- | --- |
| Frame `Sdk79I6` inherits a template with child `$parentSdk79C6` | `Sdk79I6Sdk79C6`, also for regions and deeper children |
| Unnamed frame inherits the same template | `TopSdk79C6` |
| `$parentSdk79I6Inner` inside `Sdk79P6` inherits the template | `Sdk79P6Sdk79I6InnerSdk79C6` |
| Template inherits a template, each with one child | Both children are created, the base template's child first |
| `inherits="Sdk79T7c, Sdk79T7d"` | Both children are created, in that order |
| Template from another AddOn, which is a dependency | The children are created |
| Template defined later in the same file | `FrameXML.log`: "Couldn't find inherited node". The frame exists without the template's children |
| Template defined in a later file of the same AddOn | The same error and result |
| Template child with a fixed name, template used twice | Both children are named `Sdk79C9Fixed` and one global exists |

So a template's children are named as if they were written inside the inheriting frame, and a template must be loaded before it is used.

## Limits

- Only this Classic Era build was tested. Retail and the other Classic versions were not.
- Which of the two `Sdk79C9Fixed` frames the global points to was not recorded.
- A `parent` attribute on a frame below the top level, and `parent` values other than `UIParent`, were not tested.
- Templates created from Lua, and Blizzard's own templates, were not tested. Their children cannot be known from an AddOn's XML.
- `parentKey`, `CreateFrame` and other ways of naming frames from Lua were not tested.
