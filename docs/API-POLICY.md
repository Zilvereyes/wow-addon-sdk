# API Compatibility Policy

## Public and beta exports

There are 96 exports (21 runtime values or functions, 75 type-only). The plan approved in [#87](https://github.com/Zilvereyes/wow-addon-sdk/issues/87) decides their status, and [#103](https://github.com/Zilvereyes/wow-addon-sdk/issues/103) carries it out:

| Status | Packages | Exports |
| --- | --- | ---: |
| `@public` | diagnostics, addon-metadata, toc-parser, global-registry, toc-metadata-adapter, lua-analysis, xml-parser, xml-analysis | 80 |
| `@beta` | file-references, luals-globals, game-api-names | 16 |

The public packages are the eight in the 0.8.0 release. The beta packages are newer, have no users yet, and can still change in any version. They can become `@public` in a later minor version. Every field of a public type is `readonly`; see the [migration note](MIGRATION-READONLY.md).

Until 1.0.0 is released ([#104](https://github.com/Zilvereyes/wow-addon-sdk/issues/104)), public exports can still change with a reviewed proposal. API changes require reviewed declaration snapshots in `api/baselines`, reviewed reports in `packages/*/etc/*.api.md` and migration notes. The [public surface inventory](PUBLIC-SURFACE.md) records each export's purpose.

## Rules for public exports

From 1.0.0, these rules apply to `@public` exports. `@beta` exports are not covered.

| Change | Version |
| --- | --- |
| A new diagnostic code | minor |
| A diagnostic code removed, or its meaning or severity changed | major |
| A new member of a union that callers supply, such as `WoWClient` | minor |
| A new member of a union that the SDK returns, such as `GlobalKind`, a status or a reason | minor, listed under **New union members** in the changelog |
| More or fewer facts for the same input because a rule follows new client evidence | minor, with a migration note |
| A fix that makes results match the documented rules | patch |
| A public export removed or renamed, or a type made narrower for callers | major |

Unions stay closed: the SDK does not widen them to `string`. Code that switches over a union the SDK returns must have a default branch for values it does not know. It should report them as unsupported and treat unknown availability as not active. `Diagnostic.code` is already a string.

## 0.3.5 — Architectural Freeze

An architectural freeze establishes stable dependency rules, documented exports, client-aware resolver regression coverage, reviewed API snapshots, a migration record, license-complete npm packages and CI gates. It does **not** constitute a public API compatibility guarantee or a SemVer 1.0 release. See [v0.3.5 roadmap #7](https://github.com/Zilvereyes/wow-addon-sdk/issues/7) and [design issue #6](https://github.com/Zilvereyes/wow-addon-sdk/issues/6).

The [v0.3.5 acceptance record](RELEASE-READINESS-v0.3.5.md) maps each requirement to source, tests and final-head evidence. It freezes the existing core graph; future parser/provider package additions require their own reviewed boundary decisions. The user-selected main protection requires PRs and four supported checks, enforced for administrators; chat authorization is distinct from GitHub review state.

## 1.0.0 — Consumer Stability

From 1.0.0 the project intends to follow SemVer: breaking public API changes require a major version increment; compatible new features minor; bugfixes patch.

## Checks

- `npm run check:architecture` checks import boundaries, package declarations, references and cycles.
- `npm run check:deps` runs dependency-cruiser.
- `npm run check:api` checks compiled declaration snapshots.
- Strict `npm run api:extractor` validates eleven committed reports as a mandatory CI gate. Its preflight requires enabled canonical report/entry/temp destinations before invoking any package CLI. Only run `npm run api:extractor:local` for deliberate report regeneration and review.
- `npm run check:packages` asserts five four-file core payloads, one six-file Lua payload, one five-file XML syntax payload with retained third-party notice, one four-file XML analysis payload, one four-file file reference payload and one four-file Lua Language Server payload. The public-export audit enforces root-only entry points, identical SDK MIT licenses, exact backend source/license hashes and their actual root/deep runtime entry points without importing them.
- Workspace runtime declarations use the reviewed dependencies fields; optional/peer/bundled alternatives cannot bypass graph/pin checks. Unsupported backend entrypoint redirects are rejected, including ESM-only mappings.

Versioned serialized metadata (`METADATA_SCHEMA_VERSION`) is separate from the npm package SemVer version.
