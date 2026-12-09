# Game API names from your own game

The SDK does not include a list of the names that World of Warcraft provides, such as `CreateFrame` or `C_Timer.After`. The lists we found either have no license, are Blizzard's own UI source, or use terms that do not fit MIT ([issue #85](https://github.com/Zilvereyes/wow-addon-sdk/issues/85)). This folder lets you collect the names from your own game instead.

## Collect the names

1. Close the game. Copy the folder `SDKGameApiDump` into the game's `Interface/AddOns` folder.
2. Start the game. In the AddOns list, disable every other AddOn and enable **WoW AddOn SDK Game API Dump**. If the game says the AddOn is out of date, allow out-of-date AddOns for this run.
3. Log in to a character. The chat says how many names were saved. If it says that other AddOns are loaded, disable them and try again.
4. Log out, or type `/reload`, so that the game writes the file. It is in `WTF/Account/<account>/SavedVariables/SDKGameApiDump.lua`.
5. Close the game, and remove the `SDKGameApiDump` folder from `Interface/AddOns` again.

The AddOn only reads the game. It saves one variable, `SDKGameApiDumpDB`: the game version, build and interface number that the game reports, its project ID, the date, the number of other AddOns that were loaded (an enabled load-on-demand AddOn that has not loaded cannot add names, so it is not counted), and the names.

## Turn the file into JSON

```powershell
node examples/game-api-names/convert.mjs "C:\Path\To\WTF\Account\MyAccount\SavedVariables\SDKGameApiDump.lua" --out game-api.json
```

Build the SDK with `npm run build` first. The script stops with a message if the file was changed or other AddOns were loaded.

## What the file contains, and what it does not

- Every global name whose value is a function, table, string, number, boolean or userdata, with that type. Only names that are valid Lua identifiers are kept.
- For a global table, its functions one level down, such as `C_Timer.After`. Methods of frames such as `UIParent` are not listed.
- Only what exists at login. Names that appear when a load-on-demand Blizzard AddOn loads later, events, console variables and argument types are not included.
- Only the build it was collected from. Collect it again after a patch, and keep one file per game version.

Keep the file to yourself. Do not commit it, attach it to an issue or include it in a package.

## Use it

```js
import fs from 'node:fs';
import { readGameApiNames, toGameApiDeclarations } from '@wow-addon/game-api-names';
import { buildGlobalRegistry } from '@wow-addon/global-registry';

const names = readGameApiNames(JSON.parse(fs.readFileSync('game-api.json', 'utf8')));
const registry = buildGlobalRegistry([...toGameApiDeclarations(names, 'game-api.json'), ...addonDeclarations]);
```

Each declaration has the kind `game-api` and the add-on ID `game@<version>.<build>`. The interface number in an AddOn's `.toc` file does not tell which of these names exist; only the build in the file does.
