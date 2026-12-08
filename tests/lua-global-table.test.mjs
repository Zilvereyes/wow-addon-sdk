import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLua } from '@wow-addon/lua-analysis';

const analyze = (text, options = {}) => analyzeLua(text, 'Fixture.lua', { addonId: 'demo', ...options });
const body = (text, parameters = []) => analyze(text, { context: { kind: 'function-body', parameters, variadic: false } });
const names = result => result.declarations.map(declaration => declaration.name);
const states = result => result.declarations.map(declaration => declaration.activationState);
function slice(text, { source: { range: { start, end } } }) {
  assert.equal(start.line, end.line);
  return text.split(/\r\n|\r|\n/)[start.line].slice(start.column, end.column);
}
function complete(result, expected = []) {
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.complete, true);
  assert.deepEqual(names(result), expected);
}
// Each expected entry is the exact source text of one warning.
function warned(text, expected, declared = ['DB'], result = analyze(text)) {
  assert.equal(result.complete, false, text);
  assert.deepEqual(result.diagnostics.map(diagnostic => diagnostic.code), expected.map(() => 'LUA0004'), text);
  assert.deepEqual(result.diagnostics.map(diagnostic => slice(text, diagnostic)), expected, text);
  assert.deepEqual(names(result), declared, text);
  assert.ok(states(result).every(state => state === 'unknown'), text);
}

test('literal names in _G are declarations with the range of the name only', () => {
  const text = '﻿T="😀"; _G.A = 1\r\n_G["B"], _G[ \'C\' ], D = 1, 2, 3\rfunction _G.E() _G.F = 1 end\nif x then _G.G = 1 end';
  const result = analyze(text);
  complete(result, ['T', 'A', 'B', 'C', 'D', 'E', 'F', 'G']);
  for (const declaration of result.declarations) assert.equal(slice(text, declaration), declaration.name);
  assert.deepEqual(states(result), [...Array(6).fill('unconditional'), 'unknown', 'unknown']);
  const shebang = '#!lua\n_G.A = 1';
  assert.equal(slice(shebang, analyze(shebang, { allowShebang: true }).declarations[0]), 'A');
});

test('a literal name in parentheses has the range of the name', () => {
  for (const text of ['_G[("A")] = 1', '(_G).A = 1', '_G[ ( "A" ) ] = 1']) {
    const result = analyze(text);
    complete(result, ['A']);
    assert.equal(slice(text, result.declarations[0]), 'A');
  }
  warned('DB = 1; _G[("setfenv")](1, {})', ['_G']);
});

test('inherited conditions also apply to literal names in _G', () => {
  const range = { start: { line: 0, column: 0 }, end: { line: 0, column: 1 } };
  const conditions = [{ providerId: 'p', name: 'n', values: ['v'], raw: 'r', source: { file: 'A.toc', range } }];
  const result = analyze('_G.A = 1', { conditions });
  assert.equal(result.declarations[0].activationState, 'conditional');
  assert.deepEqual(result.declarations[0].conditions, conditions);
});

test('reads of _G and writes to fields below a global create no declaration', () => {
  for (const text of ['DB = _G.A', 'DB = _G["A"]', 'DB = _G[name]', 'DB = _G[name .. "Text"]', 'DB = _G["a b"]', 'DB = _G["end"]',
    'DB = 1; _G.A()', 'DB = 1; _G[name]:Hide()', 'DB = 1; _G.A.b = 1', 'DB = 1; _G[name].b = 1',
    'DB = 1; function _G.A.b() end', 'DB = 1; function _G.A:b() end']) complete(analyze(text), ['DB']);
});

test('computed writes and other uses of _G stay incomplete', () => {
  for (const text of ['DB = 1; _G[name] = 1', 'DB = 1; _G["a b"] = 1', 'DB = 1; _G["end"] = 1', 'DB = 1; _G["\\65"] = 1',
    'DB = 1; _G[ [[A]] ] = 1', 'DB = 1; _G[1] = 1', 'DB = 1; use(_G)', 'DB = 1; local env = _G', 'DB = 1; _G:A()',
    'DB = 1; function _G:A() end', 'DB = 1; for k in pairs(_G) do end', 'DB = 1; local x = _G[_G]']) warned(text, ['_G']);
  warned('DB = 1; _G = {}', ['_G'], ['DB', '_G']);
});

test('functions that change the environment are also found through _G', () => {
  for (const name of ['_G', 'getfenv', 'setfenv', 'load', 'loadstring', 'dofile', 'require']) {
    warned(`DB = 1; local f = _G.${name}`, ['_G']);
    warned(`DB = 1; local f = _G["${name}"]`, ['_G']);
    // The same declarations as for a plain assignment, plus the warning.
    for (const write of [`_G.${name} = nil`, `_G["${name}"] = nil`, `function _G.${name}() end`]) warned(`DB = 1; ${write}`, ['_G'], ['DB', name]);
    warned(`DB = 1; ${name} = nil`, [name], ['DB', name]);
  }
  warned('_G.A = 1; setfenv(1, {})', ['setfenv'], ['A']);
});

test('one direct local copy named _G is the same table', () => {
  complete(analyze('local _G = _G; _G.A = 1; function F() _G["B"] = 1; return _G[name] end'), ['A', 'F', 'B']);
  complete(analyze('_G.A = 1; local type, _G = type, _G; _G.B = 1'), ['A', 'B']);
  warned('local _G = _G; DB = 1; _G[name] = 1; use(_G)', ['_G', '_G']);
  warned('local _G = _G; DB = 1; _G.setfenv(1, {})', ['_G']);
});

test('a local copy is not followed when the name _G has another meaning in the source', () => {
  for (const rest of ['_G = {}', 'local _G = {}', 'for _G in iterator do end', 'for _G = 1, 2 do end',
    'local function f(_G) end', 'local function _G() end', 'function _G() end']) {
    warned(`local _G = _G; _G.A = 1; DB = 1; ${rest}`, ['_G']);
  }
  warned('do local _G = _G; _G.A = 1 end; DB = 1', ['_G']);
  warned('local type, _G = _G, type; _G.A = 1; DB = 1', ['_G']);
  complete(analyze('local _G = {}; _G.A = 1; _G[name] = 1; DB = 1'), ['DB']);
  complete(analyze('local function f(_G) _G.A = 1 end; DB = 1'), ['DB']);
});

test('handler bodies use the same rules and a parameter does not hide a name in _G', () => {
  const result = body('_G.self = 1; self = 2; local _G = _G; _G.A = 1', ['self']);
  complete(result, ['self', 'A']);
  assert.deepEqual(states(result), ['unknown', 'unknown']);
  complete(body('_G.A = 1; _G[name] = 1', ['_G']));
  complete(body('local _G = _G; _G.A = 1', ['_G']));
});
