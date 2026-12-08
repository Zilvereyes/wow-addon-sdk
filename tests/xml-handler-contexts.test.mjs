/** Handler contexts observed in one Classic Era build; see docs/HANDLER-CONTEXT-CLIENT-PROBE.md.
 * They are caller input in these tests. The SDK has no built-in handler table.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {traceSelectedSources} from '../scripts/selected-source-engine.mjs';
import {composeGraphResolution} from '../scripts/selected-source-resolution.mjs';
import {validateXmlInlineProfile} from '../scripts/xml-inline-lua-validation.mjs';
import {context, memoryHost} from './selected-source-engine-fixtures.mjs';

// A key is a handler, or "handler on owner" where the parameters depend on the owner type.
const observed = {
  OnLoad: 'self', OnShow: 'self', OnHide: 'self', OnEnable: 'self', OnDisable: 'self', OnDragStop: 'self', OnReceiveDrag: 'self',
  OnEnterPressed: 'self', OnEscapePressed: 'self', OnTabPressed: 'self', OnEditFocusGained: 'self', OnEditFocusLost: 'self',
  OnClick: 'self, button, down', PreClick: 'self, button, down', PostClick: 'self, button, down', OnDoubleClick: 'self, button',
  OnEnter: 'self, motion', OnLeave: 'self, motion', OnEvent: 'self, event', OnUpdate: 'self, elapsed',
  OnMouseDown: 'self, button', OnDragStart: 'self, button', OnMouseUp: 'self, button, upInside', OnMouseWheel: 'self, delta',
  OnKeyDown: 'self, key', OnKeyUp: 'self, key', OnChar: 'self, text', OnSizeChanged: 'self, w, h', OnTextChanged: 'self, userInput',
  OnCursorChanged: 'self, x, y, w, h, context', OnVerticalScroll: 'self, offset',
  OnPlay: 'self', OnPause: 'self', OnLoop: 'self, loopState', OnStop: 'self, requested',
  'OnValueChanged on Slider': 'self, value, userInput', 'OnValueChanged on StatusBar': 'self, value',
  'OnFinished on AnimationGroup': 'self, requested', 'OnFinished on Alpha': 'self',
};
const keys = Object.keys(observed), variadic = new Set(['OnEvent']);
const element = localName => ({namespaceUri: null, localName});
const split = key => {const [handler, owner] = key.split(' on '); return {handler, owner};};
const output = key => `Out${key.replaceAll(' ', '')}`;
const handlerRows = contexts => Object.entries(contexts).map(([key, parameters]) => {
  const {handler, owner} = split(key);
  return {element: element(handler), ...(owner && {owner: element(owner)}),
    context: {kind: 'function-body', parameters: parameters.split(', '), variadic: variadic.has(handler)}};
});

/** One element per key. A key without an owner is placed on a Frame. */
async function run(body, contexts = observed, placed = keys) {
  const prepared = context(input => {
    input.xmlPolicy.frameElements = [...new Set(['Frame', ...placed.map(key => split(key).owner).filter(Boolean)])].map(element);
    input.xmlPolicy.handlerElements = [...new Set(placed.map(key => split(key).handler))].map(element);
    input.inlineProfile.handlers = handlerRows(contexts);
  });
  const fixture = memoryHost({'Demo/Demo_Vanilla.toc': 'View.xml', 'Demo/Demo_Mainline.toc': '',
    'Demo/View.xml': `<Ui>${placed.map(key => {
      const {handler, owner = 'Frame'} = split(key);
      return `<${owner}><Scripts><${handler}>${body(key)}</${handler}></Scripts></${owner}>`;
    }).join('\n')}</Ui>`});
  const trace = await traceSelectedSources(prepared, fixture.host), result = composeGraphResolution(prepared, trace);
  const inline = trace.analyses.find(row => row.result.language === 'xml').result.inline;
  assert.equal(inline.length, placed.length);
  return {group: trace.groups[0], inline: new Map(placed.map((key, index) => [key, inline[index]])),
    globals: result.resolved.entries.map(entry => entry.name)};
}

test('the documented table and the tested contexts are the same', () => {
  const documented = new Map();
  for (const line of readFileSync(new URL('../docs/HANDLER-CONTEXT-CLIENT-PROBE.md', import.meta.url), 'utf8').split(/\r?\n/u)) {
    const row = /^\| (`.*) \| (self[^|]*) \| (yes|no) \|$/u.exec(line);
    if (!row) continue;
    for (const name of row[1].split(', ')) {
      const key = name.replaceAll('`', '');
      assert.equal(documented.has(key), false, key); documented.set(key, row[2]);
      assert.equal(row[3] === 'yes', variadic.has(key), key);
    }
  }
  assert.deepEqual(Object.fromEntries([...documented].sort()), Object.fromEntries(Object.entries(observed).sort()));
});

test('every observed parameter is local in its handler and other assignments stay global', async () => {
  const {group, inline, globals} = await run(key => `${observed[key].split(', ').map(parameter => `${parameter}=1`).join('; ')}; ${output(key)}=1`);
  assert.deepEqual(globals, keys.map(output));
  assert.ok([...inline.values()].every(row => row.status === 'analyzed' && row.analysis.complete));
  assert.equal(group.analysisComplete, true); assert.equal(group.resolutionEligible, true);
  // A parameter of one handler is not local in another.
  const crossed = await run(key => key === 'OnMouseDown' ? 'upInside=1' : key === 'OnKeyDown' ? 'button=1' : '');
  assert.deepEqual(crossed.globals, ['upInside', 'button']);
});

test('the three parameters missing from the historical model would otherwise be reported as globals', async () => {
  const extra = {OnMouseUp: 'upInside', OnCursorChanged: 'context', 'OnValueChanged on Slider': 'userInput'};
  const body = key => Object.hasOwn(extra, key) ? `${extra[key]}=1` : '';
  assert.deepEqual((await run(body)).globals, []);
  const historical = {...observed, OnMouseUp: 'self, button', OnCursorChanged: 'self, x, y, w, h', 'OnValueChanged on Slider': 'self, value'};
  assert.deepEqual((await run(body, historical)).globals, keys.filter(key => Object.hasOwn(extra, key)).map(key => extra[key]));
});

test('only OnEvent accepts varargs and a handler outside the profile is never analyzed', async () => {
  const dots = await run(() => 'local first = ...');
  for (const [key, row] of dots.inline) {
    assert.equal(row.status, 'analyzed');
    assert.deepEqual(row.analysis.diagnostics.map(diagnostic => diagnostic.code), variadic.has(key) ? [] : ['LUA0002'], key);
  }
  const {OnShow, ...without} = observed;
  assert.equal(OnShow, 'self');
  const partial = await run(key => `${output(key)}=1`, without);
  for (const [key, row] of partial.inline) assert.equal(row.status, key === 'OnShow' ? 'missing-context' : 'analyzed', key);
  assert.equal(partial.inline.get('OnShow').analysis, null);
  assert.deepEqual(partial.globals, keys.filter(key => key !== 'OnShow').map(output));
  assert.equal(partial.group.analysisComplete, false);
});

test('the exact owner comes first, then the row without an owner, and an owner-only handler has no other fallback', async () => {
  const placed = ['OnFinished on AnimationGroup', 'OnFinished on Alpha', 'OnFinished on Scale'], body = () => 'requested=1';
  const statuses = value => placed.map(key => value.inline.get(key).status);
  const exact = await run(body, {'OnFinished on AnimationGroup': 'self, requested', 'OnFinished on Alpha': 'self'}, placed);
  assert.deepEqual(statuses(exact), ['analyzed', 'analyzed', 'missing-context']);
  assert.equal(exact.inline.get(placed[0]).analysis.declarations.length, 0);
  assert.deepEqual(exact.inline.get(placed[1]).analysis.declarations.map(row => row.name), ['requested']);
  assert.equal(exact.group.analysisComplete, false);
  // Row order in the profile does not matter.
  for (const contexts of [{OnFinished: 'self', 'OnFinished on AnimationGroup': 'self, requested'},
    {'OnFinished on AnimationGroup': 'self, requested', OnFinished: 'self'}]) {
    const general = await run(body, contexts, placed);
    assert.deepEqual(statuses(general), ['analyzed', 'analyzed', 'analyzed']);
    assert.deepEqual(placed.map(key => general.inline.get(key).analysis.declarations.length), [0, 1, 1]);
  }
  // Owner names are exact, like handler names.
  assert.deepEqual(statuses(await run(body, {'OnFinished on alpha': 'self'}, placed)), Array(3).fill('missing-context'));
});

test('owner is optional, validated and part of a row identity', () => {
  const profile = handlers => ({schemaVersion: 1, chunkContext: {kind: 'chunk'}, handlers});
  const [plain] = handlerRows({OnFinished: 'self'}), [alpha] = handlerRows({'OnFinished on Alpha': 'self'});
  assert.deepEqual(validateXmlInlineProfile(profile([plain])), profile([plain]));
  assert.equal(Object.hasOwn(validateXmlInlineProfile(profile([plain])).handlers[0], 'owner'), false);
  const other = {...alpha, owner: {namespaceUri: 'urn:other', localName: 'Alpha'}};
  assert.deepEqual(validateXmlInlineProfile(profile([plain, alpha, other])), profile([plain, alpha, other]));
  for (const handlers of [[plain, plain], [alpha, alpha],
    ...[null, undefined, 'Alpha', [], {}, {localName: 'Alpha'}, {namespaceUri: null}, {namespaceUri: '', localName: 'Alpha'},
      {namespaceUri: null, localName: ''}, {namespaceUri: null, localName: 'x:Alpha'}].map(owner => [{...plain, owner}])]) {
    assert.throws(() => validateXmlInlineProfile(profile(handlers)));
    assert.throws(() => context(input => {input.inlineProfile.handlers = handlers;}));
  }
});
