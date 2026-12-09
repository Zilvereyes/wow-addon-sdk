# What is an XML profile?

A profile is a small configuration file for the SDK analysis. It says which XML elements the analysis must recognize. It does not change any WoW settings or run AddOn code.

| Construct | What the analysis records |
| --- | --- |
| `<Ui>` | The recognized root of the document |
| `<Frame name="MyFrame">` | A possible frame and global with unknown activation |
| `<Include file="Other.xml">` | A file reference, kept without opening the file |
| `<Script file="Code.lua">` | A reference to a Lua file |
| `<Script>…</Script>` | Inline text with exact positions in the original XML |
| `<Frame><Scripts><OnLoad>…</OnLoad></Scripts></Frame>` | Handler text with exact positions |

Namespaces are also part of the recognition. Two elements with the same name can belong to different XML vocabularies. The profile therefore uses both the local name and the identity of the namespace. A prefix is not the identity of an element.

A profile is an assumption for the analysis. It does not prove what the game's loader does, and neither does seeing a name or structure in installed AddOns.

## The example profile

The [example profile](../examples/xml-provider-profile.json) is self-written for synthetic examples. It covers the six constructs above **without XML namespaces** (`namespaceUri: null`). `Frame` is its only frame element and `OnLoad` its only handler. It is not a complete Classic Era profile.

Elements outside the selected vocabulary do not automatically become widgets or scripts. An unknown root gives `XUI0004` and an incomplete result. So does a handler when the profile does not list its name or frame type. See [the rules](DIAGNOSTIC-CODES.md#v060-xml-facts).

You can run the example without a game installation:

```powershell
node scripts/inspect-addon-corpus.mjs examples/xml-provider --xml-analysis --xml-provider-profile examples/xml-provider-profile.json
```

It records an unknown frame candidate, an unopened file reference and two inline texts. `NotTraversed.xml` is missing on purpose, because this analysis does not follow references. The result therefore still has `fullParsing: false`. The inline texts are not run or counted as parsed Lua.

## Lua inside XML

An XML profile does not say which parameters a handler has. To analyze inline Lua, the caller also supplies a separate context profile with the parameters and whether `...` is allowed. A handler without a context is skipped and reported. The [migration to v0.7](MIGRATION-v0.6-to-v0.7.md) has a self-written example.

[Client probes](HANDLER-CONTEXT-CLIENT-PROBE.md) on Classic Era 1.15.9 (build 71313) recorded the parameters of the tested handlers. The [limits](HANDLER-CONTEXT-CLIENT-PROBE.md#limits) list what was not tested. The SDK has no built-in handler table. A [separate client probe](PARENT-NAMES-CLIENT-PROBE.md) recorded how the same client names `$parent` frames and template children; `analyzeXml` does not resolve them yet.

## Format and results

The format is `{ "schemaVersion": 1, "policy": { ... } }`. The [approved contract](PROPOSAL-XML-PROVIDER.md) describes exact matching, limits and errors. The [migration to v0.6](MIGRATION-v0.5-to-v0.6.md) shows how to use the API.

Runs against an installed AddOns folder use private profiles that are not in this repository. See the [acceptance results](STAGE-7-ACCEPTANCE.md). The first runs are in the [provider result](https://github.com/Zilvereyes/wow-addon-sdk/issues/11#issuecomment-6951837363) and the [inline Lua report](REVIEW-INLINE-LUA-CORPUS.md).
