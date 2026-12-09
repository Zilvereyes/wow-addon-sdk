// Turns the saved variables of the SDK's game API dump AddOn into a JSON file.
// Usage: node examples/game-api-names/convert.mjs <SDKGameApiDump.lua> [--out <file>]
// The file is in the WTF folder of the game, under Account/<account>/SavedVariables.
// Without --out, the JSON is printed. Keep the JSON file to yourself; do not publish it.
import fs from 'node:fs';
import path from 'node:path';
import { parseGameApiDump } from '@wow-addon/game-api-names';

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const out = outIndex >= 0 ? args[outIndex + 1] : undefined;
const inputs = outIndex >= 0 ? args.slice(0, outIndex) : args;
if (inputs.length !== 1 || (outIndex >= 0 && (!out || outIndex + 2 !== args.length))) {
  console.error('Usage: node examples/game-api-names/convert.mjs <SDKGameApiDump.lua> [--out <file>]');
  process.exit(2);
}

let names;
try {
  names = parseGameApiDump(fs.readFileSync(inputs[0], 'utf8'));
} catch (error) {
  console.error(`Cannot read the dump: ${error.message}`);
  process.exit(1);
}
const text = `${JSON.stringify(names, null, 2)}\n`;
const summary = `${names.names.length} names from ${names.game.version} (build ${names.game.build})`;
if (out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  console.log(`Wrote ${summary}.`);
} else {
  process.stdout.write(text);
  console.error(`${summary}.`);
}
