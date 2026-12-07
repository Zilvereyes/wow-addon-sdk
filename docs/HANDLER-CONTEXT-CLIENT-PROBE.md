# Client evidence for XML handler contexts

An inline Lua body in an XML handler such as `<OnMouseUp>` runs inside a function that the client creates. The names of that function's parameters are locals in the body. The SDK analyzes such a body only when the caller supplies those names and says whether `...` is allowed. [The earlier comparison](REVIEW-HANDLER-CONTEXT-EVIDENCE.md) found candidates in a historical client model and selected none of them, because they were not bound to the intended Classic Era version.

This page records what one Classic Era client showed on 2026-12-07: version `1.15.9`, build `71313`, interface `11509`. The user ran two self-authored probes. The results were read from the probes' saved variables, and the second run was also checked against its chat output.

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
| `OnMouseDown`, `OnDragStart` | self, button | no |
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

Three handlers differ from the historical model: `upInside`, `context` and the `Slider` form of `userInput` are not in it. The seven handler kinds that were already selected matched.

## Owner types

`OnValueChanged` shows that the owner type can change the parameters. An inline profile maps a handler's element name only, so it cannot describe both forms at once. A caller must choose the form that fits its sources, or leave the handler out when both occur.

The probes covered 71 pairs of owner type and handler. Apart from `OnValueChanged`, every handler tested on more than one owner type had the same parameters on each. `OnClick` on a plain `Frame` could not be read; the client raised an error for that script type.

## Limits

- The probes did not cover animation handlers such as `OnFinished` and `OnStop`, `OnDoubleClick`, or handler names with different letter case.
- This is evidence from one client build. Other builds, game versions and untested owner types need their own observation.
- The probe called the handlers itself. It shows the locals of the compiled body, not when the client calls a handler or which values it passes.
- `debuglocals` was given six values after `self`. A handler with more parameters than that would not be fully described.
- The SDK has no built-in handler table. These contexts remain explicit caller input, and nothing here adds a default or a generic fallback.

[Authored tests](../tests/xml-handler-contexts.test.mjs) run the documented contexts through XML analysis, Lua analysis and resolution. They also check that this table and the tested contexts are the same. They show that the SDK honors the contexts, not that another client supplies them.
