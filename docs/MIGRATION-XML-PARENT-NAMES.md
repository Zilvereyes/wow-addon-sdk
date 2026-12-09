# Migration: `$parent` names and XML templates

This change is part of version 1.0.0. It changes `@wow-addon/xml-analysis` only. Existing TypeScript code still compiles: the new option is optional, and the new result field and types are additions.

## What changes

| Input to `analyzeXml()` | Before | Now |
| --- | --- | --- |
| `<Frame name="A"><Frames><Frame name="$parentB"/></Frames></Frame>` | Declaration of `A` only | Declarations of `A` and `AB` |
| A top-level `<Frame name="$parentB"/>` | No declaration | Declaration of `TopB` |
| `<Frame name="$parentB" parent="UIParent"/>` at the top level | No declaration | Declaration of `UIParentB` |
| `<Frame name="I" inherits="T"/>`, where template `T` comes earlier and has a child `$parentA` | Declaration of `I` only | Declarations of `I` and `IA` |
| The same, but `T` comes later or is unknown | Declaration of `I` only | The same |

The rules come from a test on Classic Era 1.15.9 (build 71313), described in [client evidence for `$parent` names](PARENT-NAMES-CLIENT-PROBE.md). In short:

- Only `$parent` at the start of a name is replaced, in any upper or lower case. It becomes the name of the nearest named ancestor in the policy's `frameElements`, and unnamed frames in between are skipped.
- At the top level, `$parent` becomes the `parent` attribute's value. Without that attribute, or without any named ancestor, it becomes `Top`.
- A template's named children are declared again for every frame that inherits it. A name without `$parent` is declared again with the same name.
- A declaration points to the name as written, so a template child's declaration points into the template, which can be in another file.

A name gets no declaration when it depends on something that was not tested: a `parent` attribute below the top level, an empty `name=""`, a `virtual` value other than `true` or `false`, a named element between two frames that is not in `frameElements`, or an unknown template. The frame is still listed in `frames`, as before.

## What to check in your code

- **Expect more declarations from XML files.** All of them have activation `unknown`, as before. The same name can now appear more than once.
- **Pass templates from earlier files** if you want template children from other files. Analyze the files in load order and give each call the previous result's `templates`:

  ~~~ts
  let templates: readonly XmlTemplate[] = [];
  for (const file of filesInLoadOrder) {
    const result = analyzeXml(file.text, file.path, { addonId, policy, templates });
    // A failed result returns no templates. Keep the earlier ones. A file whose root
    // is not in the policy's roots passes the templates on unchanged.
    if (!result.diagnostics.some(item => item.severity === 'error')) templates = result.templates;
  }
  ~~~

  An AddOn that uses templates from a dependency needs the dependency's templates first. Templates that are passed on count toward the result's limit of 50,000 records. Blizzard's own templates are not known to the SDK, so their children are not declared.
- **List every frame type you use in `frameElements`,** including regions such as `FontString` and `Texture`, and `AnimationGroup` and the animation types if you want their names. Other elements are treated as containers between frames.
- **Code that checks the exact keys of the result** must accept the new `templates` field.
