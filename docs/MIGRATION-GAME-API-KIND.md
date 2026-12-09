# Migration: the global kind `game-api`

This change is part of version 1.0.0. It adds the package `@wow-addon/game-api-names` and one member to a type in `@wow-addon/global-registry`. Runtime results of the existing packages do not change.

## What changes

`GlobalKind` was `'saved-variable' | 'frame' | 'lua-global'`. It is now `'saved-variable' | 'frame' | 'lua-global' | 'game-api'`. `game-api` marks a name that the game provides. Only `toGameApiDeclarations` creates such declarations; the TOC, Lua and XML analysis never do.

## What to check in your code

- **A `switch` over `GlobalKind` that handles every case** no longer compiles with `never` checks, or falls through to its default. Add a case for `game-api`.
- **Code that treats every declaration as an AddOn global** should check the kind. A `game-api` declaration's `addonId` is `game@<version>.<build>`, for example `game@1.15.9.71313`, not the name of an AddOn.
- **`resolveGlobalRegistry` in `toc-metadata-adapter`** works on AddOn declarations. It still treats a provider declaration with kind `game-api` as invalid (`RESOLVE0003`). Add the game's names with `buildGlobalRegistry` instead.
- **`createLuaLsGlobals`** writes every name it gets as `any`. If an editor extension already describes the WoW API, leave the `game-api` declarations out, so that its types are kept.
