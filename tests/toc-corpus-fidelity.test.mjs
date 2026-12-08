import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseToc } from '@wow-addon/toc-parser';
import { buildTocGlobalRegistry } from '@wow-addon/toc-metadata-adapter';
import { listGlobals } from '@wow-addon/global-registry';

test('empty hash separators are comments with original BOM/endings/source ranges', () => {
  const input = '\uFEFF## \r\n####\n##\t\r';
  const parsed = parseToc(input, 'Synthetic/Comments.toc');
  assert.deepEqual(parsed.diagnostics, []);
  assert.deepEqual(parsed.entries.map(entry => entry.kind), ['comment', 'comment', 'comment', 'blank']);
  assert.deepEqual(parsed.entries.map(entry => entry.raw), ['\uFEFF## ', '####', '##\t', '']);
  assert.deepEqual(parsed.entries[0].source.range, {
    start: { line: 0, column: 0 }, end: { line: 0, column: 4 },
  });
  assert.deepEqual(parsed.metadata.directives, []);
  assert.deepEqual(parsed.metadata.files, []);
});

test('dotted custom metadata keys retain spelling, duplicate values and JSON shape', () => {
  const parsed = parseToc([
    '## X-Fixture-2.7-Module: First',
    '## x-fixture-2.7-module: Second',
    '## SavedVariables: DB',
  ].join('\n'), 'Synthetic/Dotted.toc');
  assert.deepEqual(parsed.diagnostics, []);
  assert.deepEqual(parsed.metadata.customMetadata['X-Fixture-2.7-Module'], ['First', 'Second']);
  assert.deepEqual(parsed.metadata.directives.map(d => d.name), ['X-Fixture-2.7-Module', 'x-fixture-2.7-module', 'SavedVariables']);
  assert.deepEqual(JSON.parse(JSON.stringify(parsed)), parsed);
  assert.deepEqual(listGlobals(buildTocGlobalRegistry([parsed.metadata])), ['DB']);
});

test('conditions on dotted custom keys retain raw UTF-16 locations and order', () => {
  const input = '## X-Fixture-2.7[AllowLoadGameType vanilla]: 🧪 [AllowLoadTextLocale enUS]';
  const parsed = parseToc(input, 'Synthetic/Dotted.toc');
  assert.deepEqual(parsed.diagnostics, []);
  const directive = parsed.metadata.directives[0];
  assert.equal(directive.name, 'X-Fixture-2.7');
  assert.equal(directive.value, '🧪');
  assert.deepEqual(directive.conditions.map(c => c.raw), ['[AllowLoadGameType vanilla]', '[AllowLoadTextLocale enUS]']);
  for (const condition of directive.conditions) {
    const start = input.indexOf(condition.raw);
    assert.deepEqual(condition.source.range, {
      start: { line: 0, column: start }, end: { line: 0, column: start + condition.raw.length },
    });
  }
});

test('dotted ordinary directive names and malformed conditions remain errors without leaked globals', () => {
  for (const line of [
    '## Saved.Variables: MustNotLeak',
    '## SavedVariables[UnknownRule value]: MustNotLeak',
    '## X-Fixture-2.7[UnknownRule value]: MustNotLeak',
    '## X-Fixture/2.7: MustNotLeak',
  ]) {
    const parsed = parseToc(line, 'Synthetic/Invalid.toc');
    assert.ok(parsed.diagnostics.some(d => d.code === 'TOC0001' && d.severity === 'error'), line);
    assert.equal(parsed.entries[0].kind, 'invalid');
    assert.deepEqual(listGlobals(buildTocGlobalRegistry([parsed.metadata]), { includeConditional: true }), []);
  }
});

// Classic Era 1.15.9 build 71313 ignored these forms; see docs/TOC-SELECTION-CLIENT-PROBE.md.
test('nonempty double-hash headings without a colon are comments and hide nothing after them', () => {
  for (const line of ['## Core', '##Core', '## section heading', '## XML', '## Synthetic phase ##', '### Synthetic phase',
    '## Synthetic phase -- ordering note ##', '## NamedInHeading.lua', '## Titles and fonts', '## SavedVariablesHelper files', '## Title-bar files', '## Æøå 🧪']) {
    const input = `﻿${line}\r\n## SavedVariables: DB\r\nCore.lua`, parsed = parseToc(input, 'Synthetic/Heading.toc');
    assert.deepEqual(parsed.diagnostics, [], line);
    assert.deepEqual(parsed.entries.map(entry => entry.kind), ['comment', 'directive', 'file'], line);
    assert.equal(parsed.entries[0].raw, `﻿${line}`);
    assert.deepEqual(parsed.entries[0].source.range, {start: {line: 0, column: 0}, end: {line: 0, column: line.length + 1}});
    assert.deepEqual(parsed.metadata.files, ['Core.lua']);
    assert.deepEqual(parsed.metadata.customMetadata, {});
    assert.deepEqual(listGlobals(buildTocGlobalRegistry([parsed.metadata])), ['DB']);
  }
});

test('a known field without its colon stays an error and never becomes metadata', () => {
  for (const name of ['SavedVariables', 'SavedVariablesPerCharacter', 'LoadSavedVariablesFirst', 'Interface', 'Title', 'Title-deDE', 'Notes', 'Notes-frFR',
    'Author', 'Version', 'Dependencies', 'RequiredDeps', 'OptionalDeps', 'LoadOnDemand', 'LoadWith', 'LoadManagers', 'DefaultState',
    'AllowLoad', 'AllowLoadGameType', 'X-Fixture-2.7-Module', 'savedvariables', 'x-fixture']) {
    for (const line of [`## ${name} MustNotLeak`, `##${name}`, `## ${name}\tMustNotLeak`, `## ${name}=MustNotLeak`]) {
      const parsed = parseToc(line, 'Synthetic/MissingColon.toc');
      assert.deepEqual(parsed.diagnostics.map(d => [d.severity, d.code, d.message]), [['error', 'TOC0001', `Missing colon after TOC field ${name}`]], line);
      assert.deepEqual(parsed.diagnostics[0].source, parsed.entries[0].source);
      assert.equal(parsed.entries[0].kind, 'invalid');
      assert.deepEqual(parsed.metadata.directives, []);
      assert.deepEqual(parsed.metadata.customMetadata, {});
      assert.deepEqual(listGlobals(buildTocGlobalRegistry([parsed.metadata]), { includeConditional: true }), []);
    }
  }
});

test('unreadable double-hash lines with a colon or bracket keep the general error', () => {
  for (const line of ['## Section heading: files', '### Section: files', '## Section [AllowLoad yes]', '## SavedVariables [AllowLoad yes] MustNotLeak', '## Section ]', '## : value']) {
    const parsed = parseToc(line, 'Synthetic/Strict.toc');
    assert.deepEqual(parsed.diagnostics.map(d => [d.code, d.message]), [['TOC0001', 'Expected ## Directive: Value']], line);
    assert.equal(parsed.entries[0].kind, 'invalid');
    assert.deepEqual(listGlobals(buildTocGlobalRegistry([parsed.metadata]), { includeConditional: true }), []);
  }
});

test('indentation still belongs to a file path rather than a hash comment', () => {
  const parsed = parseToc(' ## ', 'Synthetic/Indented.toc');
  assert.equal(parsed.entries[0].kind, 'file');
  assert.deepEqual(parsed.metadata.files, [' ##']);
  assert.ok(parsed.diagnostics.some(d => d.code === 'TOC0006'));
});
