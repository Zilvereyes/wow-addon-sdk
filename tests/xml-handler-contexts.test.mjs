/** Handler contexts observed in one Classic Era build; see docs/HANDLER-CONTEXT-CLIENT-PROBE.md.
 * They are caller input in these tests. The SDK has no built-in handler table.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {traceSelectedSources} from '../scripts/selected-source-engine.mjs';
import {composeGraphResolution} from '../scripts/selected-source-resolution.mjs';
import {context, memoryHost} from './selected-source-engine-fixtures.mjs';

const observed = {
  OnLoad: 'self', OnShow: 'self', OnHide: 'self', OnEnable: 'self', OnDisable: 'self', OnDragStop: 'self', OnReceiveDrag: 'self',
  OnEnterPressed: 'self', OnEscapePressed: 'self', OnTabPressed: 'self', OnEditFocusGained: 'self', OnEditFocusLost: 'self',
  OnClick: 'self, button, down', PreClick: 'self, button, down', PostClick: 'self, button, down',
  OnEnter: 'self, motion', OnLeave: 'self, motion', OnEvent: 'self, event', OnUpdate: 'self, elapsed',
  OnMouseDown: 'self, button', OnDragStart: 'self, button', OnMouseUp: 'self, button, upInside', OnMouseWheel: 'self, delta',
  OnKeyDown: 'self, key', OnKeyUp: 'self, key', OnChar: 'self, text', OnSizeChanged: 'self, w, h', OnTextChanged: 'self, userInput',
  OnCursorChanged: 'self, x, y, w, h, context', OnVerticalScroll: 'self, offset', OnValueChanged: 'self, value, userInput',
};
const kinds = Object.keys(observed), variadic = new Set(['OnEvent']);
const element = localName => ({namespaceUri: null, localName});

async function run(body, contexts = observed) {
  const prepared = context(input => {
    input.xmlPolicy.handlerElements = kinds.map(element);
    input.inlineProfile.handlers = Object.entries(contexts).map(([name, parameters]) => ({element: element(name),
      context: {kind: 'function-body', parameters: parameters.split(', '), variadic: variadic.has(name)}}));
  });
  const fixture = memoryHost({'Demo/Demo_Vanilla.toc': 'View.xml', 'Demo/Demo_Mainline.toc': '',
    'Demo/View.xml': `<Ui><Frame><Scripts>${kinds.map(name => `<${name}>${body(name)}</${name}>`).join('\n')}</Scripts></Frame></Ui>`});
  const trace = await traceSelectedSources(prepared, fixture.host), result = composeGraphResolution(prepared, trace);
  const inline = trace.analyses.find(row => row.result.language === 'xml').result.inline;
  assert.equal(inline.length, kinds.length);
  return {group: trace.groups[0], inline: new Map(kinds.map((name, index) => [name, inline[index]])),
    globals: result.resolved.entries.map(entry => entry.name)};
}

test('the documented table and the tested contexts are the same', () => {
  const rows = readFileSync(new URL('../docs/HANDLER-CONTEXT-CLIENT-PROBE.md', import.meta.url), 'utf8').split(/\r?\n/u)
    .map(line => /^\| (`.*) \| (self[^|]*) \| (yes|no) \|$/u.exec(line)).filter(Boolean);
  const documented = new Map();
  for (const [, names, parameters, dots] of rows) {
    if (names.includes('`StatusBar`')) {assert.equal(parameters, 'self, value'); continue;} // An inline profile can hold one form only.
    for (const [, name] of names.replace(' on `Slider`', '').matchAll(/`(\w+)`/gu)) {
      assert.equal(documented.has(name), false, name); documented.set(name, parameters);
      assert.equal(dots === 'yes', variadic.has(name), name);
    }
  }
  assert.deepEqual(Object.fromEntries([...documented].sort()), Object.fromEntries(Object.entries(observed).sort()));
});

test('every observed parameter is local in its handler and other assignments stay global', async () => {
  const {group, inline, globals} = await run(name => `${observed[name].split(', ').map(parameter => `${parameter}=1`).join('; ')}; Out${name}=1`);
  assert.deepEqual(globals, kinds.map(name => `Out${name}`));
  assert.ok([...inline.values()].every(row => row.status === 'analyzed' && row.analysis.complete));
  assert.equal(group.analysisComplete, true); assert.equal(group.resolutionEligible, true);
  // A parameter of one handler is not local in another.
  const crossed = await run(name => name === 'OnMouseDown' ? 'upInside=1' : name === 'OnKeyDown' ? 'button=1' : '');
  assert.deepEqual(crossed.globals, ['upInside', 'button']);
});

test('the three parameters missing from the historical model would otherwise be reported as globals', async () => {
  const extra = {OnMouseUp: 'upInside', OnCursorChanged: 'context', OnValueChanged: 'userInput'};
  const body = name => Object.hasOwn(extra, name) ? `${extra[name]}=1` : '';
  assert.deepEqual((await run(body)).globals, []);
  const historical = {...observed, OnMouseUp: 'self, button', OnCursorChanged: 'self, x, y, w, h', OnValueChanged: 'self, value'};
  assert.deepEqual((await run(body, historical)).globals, kinds.filter(name => Object.hasOwn(extra, name)).map(name => extra[name]));
});

test('only OnEvent accepts varargs and a handler outside the profile is never analyzed', async () => {
  const dots = await run(() => 'local first = ...');
  for (const [name, row] of dots.inline) {
    assert.equal(row.status, 'analyzed');
    assert.deepEqual(row.analysis.diagnostics.map(diagnostic => diagnostic.code), variadic.has(name) ? [] : ['LUA0002'], name);
  }
  const {OnShow, ...without} = observed;
  assert.equal(OnShow, 'self');
  const partial = await run(name => `Out${name}=1`, without);
  for (const [name, row] of partial.inline) assert.equal(row.status, name === 'OnShow' ? 'missing-context' : 'analyzed', name);
  assert.equal(partial.inline.get('OnShow').analysis, null);
  assert.deepEqual(partial.globals, kinds.filter(name => name !== 'OnShow').map(name => `Out${name}`));
  assert.equal(partial.group.analysisComplete, false);
});
