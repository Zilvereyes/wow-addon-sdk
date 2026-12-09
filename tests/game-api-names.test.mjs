/** Rules approved in issue #85. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseGameApiDump, readGameApiNames, toGameApiDeclarations } from '@wow-addon/game-api-names';
import { buildGlobalRegistry, listGlobals } from '@wow-addon/global-registry';
import { analyzeLua } from '@wow-addon/lua-analysis';
import { verifyTypeScriptContract } from './test-node.mjs';

// A made-up dump in the format the game writes: CRLF, one value per line, no indentation.
const dump = [
  '',
  'SDKGameApiDumpDB = {',
  '["dumpVersion"] = 1,',
  '["version"] = "1.15.9",',
  '["build"] = "71313",',
  '["interface"] = 11509,',
  '["projectId"] = 2,',
  '["date"] = "2026-12-09",',
  '["otherAddOns"] = 0,',
  '["names"] = {',
  '"table C_Timer", -- [1]',
  '"function CreateFrame", -- [2]',
  '"function C_Timer.After", -- [3]',
  '"string SOME_TEXT",',
  '"number NUM_BAG_SLOTS",',
  '},',
  '}',
  '',
].join('\r\n');

const expected = {
  schemaVersion: 1,
  game: { version: '1.15.9', build: '71313', interface: 11509, projectId: 2 },
  collected: { method: 'in-game-dump', dumpVersion: 1, date: '2026-12-09' },
  names: [
    { name: 'C_Timer', type: 'table' },
    { name: 'C_Timer.After', type: 'function' },
    { name: 'CreateFrame', type: 'function' },
    { name: 'NUM_BAG_SLOTS', type: 'number' },
    { name: 'SOME_TEXT', type: 'string' },
  ],
};

test('a dump from the game becomes a sorted list that records the game version and how it was collected', () => {
  assert.deepEqual(parseGameApiDump(dump), expected);
  assert.deepEqual(parseGameApiDump(dump.replaceAll('\r\n', '\n')), expected);
  // The JSON file round-trips through readGameApiNames.
  assert.deepEqual(readGameApiNames(JSON.parse(JSON.stringify(expected))), expected);
});

test('a dump that is not exactly in the expected form is rejected', () => {
  const change = (from, to) => dump.replace(from, to);
  for (const text of [
    '',
    change('SDKGameApiDumpDB = {', 'OtherDB = {'),
    change('["dumpVersion"] = 1,', '["dumpVersion"] = 2,'),
    change('["otherAddOns"] = 0,', '["otherAddOns"] = 1,'),
    change('["build"] = "71313",', ''),
    change('["build"] = "71313",', '["build"] = "71313",\r\n["build"] = "71314",'),
    change('["date"] = "2026-12-09",', '["date"] = "yesterday",'),
    change('"function CreateFrame", -- [2]', '"function Create-Frame",'),
    change('"function CreateFrame", -- [2]', '"coroutine CreateFrame",'),
    change('"function CreateFrame", -- [2]', '"function CreateFrame",\r\n"table CreateFrame",'),
    change('"table C_Timer", -- [1]', ''),
    change('"function C_Timer.After", -- [3]', '"function C_Timer.After.Again",'),
    change('"string SOME_TEXT",', '"string SOME_TEXT" .. x,'),
    change('["names"] = {', '["extra"] = true,\r\n["names"] = {'),
  ]) assert.throws(() => parseGameApiDump(text), TypeError, JSON.stringify(text.slice(0, 80)));
  assert.throws(() => parseGameApiDump(42), TypeError);
});

test('a JSON file with missing or wrong fields is rejected', () => {
  const copy = () => structuredClone(expected);
  for (const change of [
    value => { value.schemaVersion = 2; },
    value => { delete value.game.build; },
    value => { value.game.interface = '11509'; },
    value => { value.game.version = '1.15'; },
    value => { value.collected.method = 'wiki'; },
    value => { value.names[0].type = 'thread'; },
    value => { value.names.push({ name: 'CreateFrame', type: 'table' }); },
    value => { value.names.splice(0, 1); },
    value => { value.names[0].extra = true; },
    value => { value.extra = true; },
  ]) {
    const value = copy();
    change(value);
    assert.throws(() => readGameApiNames(value), TypeError);
  }
  assert.throws(() => readGameApiNames(null), TypeError);
});

test('declarations cover top-level names, with the game version as their source', () => {
  const declarations = toGameApiDeclarations(expected, 'game-api/classic-era-71313.json');
  const source = { file: 'game-api/classic-era-71313.json', range: { start: { line: 0, column: 0 }, end: { line: 0, column: 0 } } };
  assert.deepEqual(declarations, ['C_Timer', 'CreateFrame', 'NUM_BAG_SLOTS', 'SOME_TEXT'].map(name =>
    ({ name, addonId: 'game@1.15.9.71313', kind: 'game-api', activationState: 'unconditional', source })));
  // The names reach the global registry next to AddOn globals, and can be told apart by kind.
  const registry = buildGlobalRegistry([...declarations, { name: 'CreateFrame', addonId: 'MyAddon', kind: 'lua-global',
    activationState: 'unconditional', source }]);
  assert.deepEqual(listGlobals(registry), ['C_Timer', 'CreateFrame', 'NUM_BAG_SLOTS', 'SOME_TEXT']);
  assert.deepEqual(registry.entries[1].declarations.map(d => d.kind), ['game-api', 'lua-global']);
  assert.throws(() => toGameApiDeclarations(expected, ''), TypeError);
  assert.throws(() => toGameApiDeclarations({ ...expected, schemaVersion: 2 }, 'x.json'), TypeError);
});

test('the results do not share objects with the input', () => {
  const input = structuredClone(expected);
  const result = readGameApiNames(input);
  input.names[0].name = 'Changed';
  input.game.build = '1';
  assert.equal(result.names[0].name, 'C_Timer');
  assert.equal(result.game.build, '71313');
});

test('the example converts a saved dump into a JSON file', () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'wow-sdk-game-api-'));
  try {
    fs.writeFileSync(path.join(top, 'SDKGameApiDump.lua'), dump);
    const out = path.join(top, 'out', 'names.json');
    const run = spawnSync(process.execPath, ['examples/game-api-names/convert.mjs', path.join(top, 'SDKGameApiDump.lua'), '--out', out], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), expected);
    assert.match(run.stdout, /5 names from 1\.15\.9 \(build 71313\)/);
    const bad = spawnSync(process.execPath, ['examples/game-api-names/convert.mjs'], { encoding: 'utf8' });
    assert.equal(bad.status, 2);
  } finally {
    fs.rmSync(top, { recursive: true, force: true });
  }
});

test('the dump AddOn only reads the game and writes one saved variable', () => {
  const folder = 'examples/game-api-names/SDKGameApiDump';
  const toc = fs.readFileSync(`${folder}/SDKGameApiDump.toc`, 'utf8');
  assert.match(toc, /^## SavedVariables: SDKGameApiDumpDB$/m);
  assert.match(toc, /^SDKGameApiDump\.lua$/m);
  const lua = fs.readFileSync(`${folder}/SDKGameApiDump.lua`, 'utf8');
  // The only global it assigns is the saved variable.
  const result = analyzeLua(lua, 'SDKGameApiDump/SDKGameApiDump.lua', { addonId: 'SDKGameApiDump' });
  assert.deepEqual(result.declarations.map(d => d.name), ['SDKGameApiDumpDB']);
  assert.deepEqual(result.diagnostics.filter(d => d.severity === 'error'), []);
});

test('game-api-names exports enforce the approved readonly contracts', () => {
  verifyTypeScriptContract('tests/contracts/game-api-names.ts');
});
