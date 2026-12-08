import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeXml } from '@wow-addon/xml-analysis';

const select = (localName, namespaceUri = null) => ({ namespaceUri, localName });
const policy = changes => ({ roots: [select('Ui')], frameElements: [select('Frame')], includeElements: [select('Include')],
  scriptElements: [select('Script')], handlerContainers: [select('Scripts')], handlerElements: [select('OnLoad')], ...changes });
const analyze = (text, changes) => analyzeXml(text, 'Fixture.xml', { addonId: 'demo', policy: policy(changes) });
const bodies = result => result.scripts.map(script => script.body.value);
// Each expected entry is the exact single-line source of one warned element.
function warned(text, expected, scripts = [], result = analyze(text)) {
  assert.deepEqual(result.diagnostics.map(({ code, severity, message, source: { range: { start, end } } }) => {
    assert.deepEqual([code, severity, message, start.line, end.line],
      ['XUI0004', 'warning', 'Unsupported or ambiguous XML construct under the caller policy.', 0, 0]);
    return text.slice(start.column, end.column);
  }), expected, text);
  assert.equal(result.complete, expected.length === 0, text);
  assert.deepEqual(bodies(result), scripts, text);
  return result;
}

test('an unlisted handler on a recognized frame is reported and other facts are kept', () => {
  const result = warned('<Ui><Frame name="A"><Scripts><OnLoad>x()</OnLoad><OnClick>😀()</OnClick></Scripts></Frame><Include file="b.xml"/><Script>y()</Script></Ui>',
    ['<OnClick>😀()</OnClick>'], ['x()', 'y()']);
  assert.deepEqual(result.declarations.map(declaration => declaration.name), ['A']);
  assert.equal(result.references.length, 1);
});

test('spelling and namespace are compared exactly, and elements without Lua text are reported too', () => {
  for (const handler of ['<Onload>x()</Onload>', '<onLoad>x()</onLoad>', '<OnShow/>', '<OnShow function="F"/>', '<OnShow></OnShow>',
    '<OnLoad xmlns="urn:other">x()</OnLoad>', '<OnShow>a<Nested/>b</OnShow>']) {
    warned(`<Ui><Frame><Scripts>${handler}</Scripts></Frame></Ui>`, [handler]);
  }
});

test('a container with handlers on an unlisted owner is reported once', () => {
  const container = '<Scripts><OnLoad>x()</OnLoad><OnClick>y()</OnClick></Scripts>';
  warned(`<Ui><Button name="B">${container}</Button></Ui>`, [container]);
  warned(`<Ui>${container}</Ui>`, [container]);
  warned(`<Ui><Frame><Layers>${container}</Layers></Frame></Ui>`, [container]);
});

test('empty containers and handler names outside a container are not reported', () => {
  for (const content of ['<Button><Scripts/></Button>', '<Button><Scripts> <!-- <OnLoad/> --> </Scripts></Button>', '<Frame><Scripts/></Frame>',
    '<Frame><OnClick>x()</OnClick></Frame>', '<Button><OnLoad>x()</OnLoad></Button>']) warned(`<Ui>${content}</Ui>`, []);
});

test('an element in a recognized container has one warning, also when it is a container itself', () => {
  const inner = '<Scripts><OnLoad>x()</OnLoad></Scripts>';
  warned(`<Ui><Frame><Scripts>${inner}</Scripts></Frame></Ui>`, [inner]);
  const outer = `<Scripts>${inner}</Scripts>`;
  warned(`<Ui><Button>${outer}</Button></Ui>`, [outer, inner]);
});

test('a policy that lists every owner and handler is complete, and one without containers ignores handlers', () => {
  const text = '<Ui><Button><Scripts><OnLoad>a</OnLoad><Onload>b</Onload><OnClick>c</OnClick></Scripts></Button></Ui>';
  warned(text, [], ['a', 'b', 'c'], analyze(text, { frameElements: [select('Button')],
    handlerElements: ['OnLoad', 'Onload', 'OnClick'].map(name => select(name)) }));
  warned(text, [], [], analyze(text, { handlerContainers: [], handlerElements: [] }));
});
