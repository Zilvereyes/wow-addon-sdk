# Client evidence for XML handler contexts

An inline Lua body in an XML handler such as `<OnMouseUp>` runs inside a function that the client creates. The names of that function's parameters are locals in the body. The SDK analyzes such a body only when the caller supplies those names and says whether `...` is allowed. [The earlier comparison](REVIEW-HANDLER-CONTEXT-EVIDENCE.md) found candidates in a historical client model and selected none of them, because they were not bound to the intended Classic Era version.

This page records what one Classic Era client showed on 2026-12-07 and 2026-12-08: version `1.15.9`, build `71313`, interface `11509`. The user ran four self-authored probes. The results were read from the probes' saved variables. The second and third runs were also checked against their chat output, and the fourth gave the same result after `/reload`.

## Method

Each tested pair of owner type and handler had two hidden frames:

```xml
<Frame name="ProbeNamed1" hidden="true">
  <Scripts><OnMouseUp>ProbeSeen(self, button)</OnMouseUp></Scripts>
</Frame>
<Frame name="ProbeVariadic1" hidden="true">
  <Scripts><OnMouseUp>ProbeSeen(select("#", ...), ...)</OnMouseUp></Scripts>
</Frame>
```

After login, the probe fetched each compiled handler with `GetScript` and called it with the frame and six marker strings. `ProbeSeen` called `debuglocals(2)`, which listed every local of the handler body with its value. The markers show the position of each parameter and expose parameters that the body does not mention.

The second frame tests `...`. `GetScript` returned a function for `OnEvent` and nothing for every other handler. The same handlers returned a function when the body did not use `...`.

## Observed contexts

| Handler | Parameters | `...` |
| --- | --- | --- |
| `OnLoad`, `OnShow`, `OnHide`, `OnEnable`, `OnDisable`, `OnDragStop`, `OnReceiveDrag` | self | no |
| `OnEnterPressed`, `OnEscapePressed`, `OnTabPressed`, `OnEditFocusGained`, `OnEditFocusLost` | self | no |
| `OnClick`, `PreClick`, `PostClick` | self, button, down | no |
| `OnEnter`, `OnLeave` | self, motion | no |
| `OnEvent` | self, event | yes |
| `OnUpdate` | self, elapsed | no |
| `OnMouseDown`, `OnDragStart`, `OnDoubleClick` | self, button | no |
| `OnMouseUp` | self, button, upInside | no |
| `OnMouseWheel` | self, delta | no |
| `OnKeyDown`, `OnKeyUp` | self, key | no |
| `OnChar` | self, text | no |
| `OnSizeChanged` | self, w, h | no |
| `OnTextChanged` | self, userInput | no |
| `OnCursorChanged` | self, x, y, w, h, context | no |
| `OnVerticalScroll` | self, offset | no |
| `OnValueChanged` on `Slider` | self, value, userInput | no |
| `OnValueChanged` on `StatusBar` | self, value | no |
| `OnPlay`, `OnPause` | self | no |
| `OnLoop` | self, loopState | no |
| `OnStop` | self, requested | no |
| `OnFinished` on `AnimationGroup` | self, requested | no |
| `OnFinished` on `Alpha` | self | no |

Three handlers differ from the historical model: `upInside`, `context` and the `Slider` form of `userInput` are not in it. The seven handler kinds that were already selected matched.

## Owner types

`OnValueChanged` and `OnFinished` show that the owner type can change the parameters. A handler row in the private inline profile can therefore name its owner, the element that contains `<Scripts>`:

```json
{
  "element": { "namespaceUri": null, "localName": "OnFinished" },
  "owner": { "namespaceUri": null, "localName": "AnimationGroup" },
  "context": { "kind": "function-body", "parameters": ["self", "requested"], "variadic": false }
}
```

A row for the exact owner is used first, then a row without `owner`. If neither exists, the body is skipped and reported as missing context. A handler that has only owner rows is never analyzed with the parameters of another owner. Profiles without `owner` work as before.

The first two probes covered 71 pairs of owner type and handler. The third added `OnFinished` on `AnimationGroup` and `Alpha`, `OnStop` on `AnimationGroup`, and `OnDoubleClick` on `Button`. Apart from `OnValueChanged` and `OnFinished`, every handler tested on more than one owner type had the same parameters on each. `OnClick` on a plain `Frame` could not be read; the client raised an error for that script type.

The fourth probe covered animations:

- `AnimationGroup` with `OnLoad`, `OnPlay`, `OnPause`, `OnLoop`, `OnStop`, `OnFinished` and `OnUpdate`.
- `Alpha`, `Animation`, `FlipBook`, `LineScale`, `LineTranslation`, `Path`, `Rotation`, `Scale`, `TextureCoordTranslation`, `Translation` and `VertexColor` with the same handlers except `OnLoop`.

All 11 animation elements had the same parameters as `Alpha`. Only `OnFinished` differed between them and `AnimationGroup`. None of these handlers accepted `...`; the client's log had a compile error for each body that used it.

## Spelling

The client treated an element named `Onload`, with a lowercase `l`, as `OnLoad` on `Frame` and `GameTooltip`: `GetScript("OnLoad")` returned its body, with the parameter `self`. The SDK compares names exactly, so a caller must list this spelling itself. No other spelling was tested.

## Limits

- `OnLoop` was tested only on `AnimationGroup`. Animation elements that are not listed above were not tested.
- The animations were never played.
- This is evidence from one client build. Other builds, game versions and untested owner types need their own observation. Retail and the other Classic versions were [left out](https://github.com/Zilvereyes/wow-addon-sdk/issues/82#issuecomment-7533590647).
- The probe called the handlers itself. It shows the locals of the compiled body, not when the client calls a handler or which values it passes.
- `debuglocals` was given six values after `self`. A handler with more parameters than that would not be fully described.
- The SDK has no built-in handler table. These contexts remain explicit caller input, and nothing here adds a default or a generic fallback.

[Authored tests](../tests/xml-handler-contexts.test.mjs) run the documented contexts through XML analysis, Lua analysis and resolution. They also check that this table and the tested contexts are the same. They show that the SDK honors the contexts, not that another client supplies them.
