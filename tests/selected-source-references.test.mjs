/** Whole-chain checks: selected TOC, references, providers and resolution use the actual SDK APIs. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {traceSelectedSources} from '../scripts/selected-source-engine.mjs';
import {composeGraphResolution} from '../scripts/selected-source-resolution.mjs';
import {buildSelectedSourceAggregate} from '../scripts/selected-source-accounting.mjs';
import {context, memoryHost, slash} from './selected-source-engine-fixtures.mjs';

async function run(files, alter) {
  const prepared = context(alter), fixture = memoryHost(files), trace = await traceSelectedSources(prepared, fixture.host);
  assert.equal(fixture.closes, 1);
  const result = composeGraphResolution(prepared, trace);
  return {trace, result, reads: fixture.reads, graph: buildSelectedSourceAggregate(prepared, trace, result).graph,
    codes: trace.issues.map(issue => issue.code)};
}

test('references keep their original spelling, decoded value, expanded value and matched file apart', async () => {
  const {trace, codes, result} = await run({
    'Demo/Demo_Vanilla.toc': '## Title: Å🙂\r\nUI\\[Branch]//VIEW.xml\r\n', 'Demo/Demo_Mainline.toc': '',
    'Demo/UI/Era/View.xml': '<Ui><!--🙂--><Script file="..&#92;Part[Branch]&amp;A.LUA"/><Include file="./Child.xml"/></Ui>',
    'Demo/UI/PartEra&A.lua': 'Part=1', 'Demo/UI/Era/Child.xml': '<Ui><Script file="../../../Sibling/Core.lua"/></Ui>', 'Sibling/Core.lua': 'Core=1',
  });
  assert.deepEqual(codes, []);
  assert.deepEqual(trace.references.map(row => [row.rawTarget, row.targetValue, row.expandedTarget, slash(row.targetSourcePath), row.status]), [
    ['UI\\[Branch]//VIEW.xml', 'UI\\[Branch]//VIEW.xml', 'UI\\Era//VIEW.xml', 'Demo/UI/Era/View.xml', 'resolved'],
    ['..&#92;Part[Branch]&amp;A.LUA', '..\\Part[Branch]&A.LUA', '..\\PartEra&A.LUA', 'Demo/UI/PartEra&A.lua', 'resolved'],
    ['./Child.xml', './Child.xml', './Child.xml', 'Demo/UI/Era/Child.xml', 'resolved'],
    ['../../../Sibling/Core.lua', '../../../Sibling/Core.lua', '../../../Sibling/Core.lua', 'Sibling/Core.lua', 'resolved'],
  ]);
  // Every reference names the file that contains it, also when the target is in another AddOn directory.
  assert.deepEqual(trace.references.map(row => slash(row.source.file)),
    ['Demo/Demo_Vanilla.toc', 'Demo/UI/Era/View.xml', 'Demo/UI/Era/View.xml', 'Demo/UI/Era/Child.xml']);
  assert.deepEqual(result.declarationOrigins.map(row => [row.declaration.name, slash(row.declaration.source.file)]),
    [['Part', 'Demo/UI/PartEra&A.lua'], ['Core', 'Sibling/Core.lua']]);
  assert.ok(trace.occurrences.every(row => row.logicalAddonId === 'authored/demo'));
});

test('a name that differs only by ASCII case is ambiguous, even when one spelling is exact', async () => {
  const files = {'Demo/Demo_Vanilla.toc': '## SavedVariables: DB\nCore.lua', 'Demo/Demo_Mainline.toc': '',
    'Demo/Core.lua': 'Exact=1', 'Demo/CORE.lua': 'Other=1'};
  for (const caseComparison of ['ascii-insensitive-unique', 'exact']) {
    const {trace, graph, reads, codes, result} = await run(files, input => {input.profile.pathPolicy.caseComparison = caseComparison;});
    assert.deepEqual(trace.references.map(row => [row.status, row.targetSourcePath]), [['ambiguous', null]], caseComparison);
    assert.equal(graph.ambiguousReferences, 1); assert.deepEqual(codes, ['SGRAPH0003']);
    assert.equal(reads.some(name => /core/iu.test(name)), false);
    assert.equal(trace.groups[0].resolutionEligible, false); assert.deepEqual(result.resolved.entries, []);
  }
  // ASCII folding must not fold other letters.
  const unicode = {'Demo/Demo_Vanilla.toc': 'å.lua', 'Demo/Demo_Mainline.toc': '', 'Demo/Å.lua': 'Upper=1', 'Demo/å.lua': 'Lower=1'};
  assert.deepEqual((await run(unicode)).result.declarationOrigins.map(row => row.declaration.name), ['Lower']);
  delete unicode['Demo/å.lua'];
  assert.equal((await run(unicode)).trace.references[0].status, 'missing');
  const spelling = {'Demo/Demo_Vanilla.toc': 'core.LUA', 'Demo/Demo_Mainline.toc': '', 'Demo/Core.lua': 'Core=1'};
  assert.equal((await run(spelling)).trace.references[0].status, 'resolved');
  assert.equal((await run(spelling, input => {input.profile.pathPolicy.caseComparison = 'exact';})).trace.references[0].status, 'missing');
});

test('one unusable reference keeps its own outcome and withholds the whole group from resolution', async () => {
  for (const [target, status, code, counter] of [
    ['Missing.lua', 'missing', 'SGRAPH0003', 'missingReferences'],
    ['../../Outside.lua', 'blocked', 'SGRAPH0002', 'blockedReferences'],
    ['C:\\Outside.lua', 'blocked', 'SGRAPH0002', 'blockedReferences'],
    ['Folder.lua', 'blocked', 'SGRAPH0002', 'blockedReferences'],
    ['[Unknown].lua', 'unsupported', 'SGRAPH0002', 'unsupportedReferences'],
    ['$parent.lua', 'unsupported', 'SGRAPH0002', 'unsupportedReferences'],
    ['View.xml', 'cycle', 'SGRAPH0004', 'cyclicReferences'],
  ]) {
    const element = target.endsWith('.xml') ? 'Include' : 'Script';
    const {trace, graph, reads, codes, result} = await run({'Demo/Demo_Vanilla.toc': '## SavedVariables: DB\nView.xml', 'Demo/Demo_Mainline.toc': '',
      'Demo/View.xml': `<Ui><${element} file="${target}"/><Script file="After.lua"/></Ui>`, 'Demo/After.lua': 'After=1', 'Demo/Folder.lua/Inner.lua': 'Inner=1'});
    const row = trace.references[1];
    assert.equal(row.status, status, target); assert.equal(row.targetValue, target); assert.equal(slash(row.source.file), 'Demo/View.xml');
    assert.deepEqual(codes, [code], target); assert.equal(graph[counter], 1, target);
    // Later siblings are still analyzed, but nothing from the group reaches the resolver.
    assert.deepEqual(reads, ['Demo/Demo_Vanilla.toc', 'Demo/Demo_Mainline.toc', 'Demo/View.xml', 'Demo/After.lua'], target);
    assert.equal(trace.groups[0].resolutionEligible, false); assert.deepEqual(result.resolved.entries, [], target);
  }
});

test('no provider contributes a global from a TOC that was not selected', async () => {
  const variant = name => ({
    [`Demo/${name}.xml`]: `<Ui><Frame name="${name}Frame"><Scripts><OnLoad>self=1; ${name}Handler=1</OnLoad></Scripts></Frame>` +
      `<Script>${name}Chunk=1</Script><Script file="${name}.lua"/><Script file="Shared.lua"/></Ui>`,
    [`Demo/${name}.lua`]: `${name}Lua=1`,
  });
  const files = {'Demo/Demo_Vanilla.toc': '## SavedVariables: EraDB\nEra.xml', 'Demo/Demo_Mainline.toc': '## SavedVariables: MainDB\nMain.xml',
    ...variant('Era'), ...variant('Main'), 'Demo/Shared.lua': 'Shared=1'};
  const era = await run(files), main = await run(files, input => {
    input.environment.client = input.selectionPolicy.client = 'retail';
    input.environment.clientFamily = input.selectionPolicy.clientFamily = 'mainline';
    input.selectionPolicy.suffixPrecedence = ['Mainline', null];
  });
  for (const [own, other, value] of [['Era', 'Main', era], ['Main', 'Era', main]]) {
    const names = [`${own}DB`, `${own}Frame`, `${own}Handler`, `${own}Chunk`, `${own}Lua`, 'Shared'];
    assert.deepEqual(value.codes, []); assert.equal(value.trace.groups[0].resolutionEligible, true);
    // entries also contain globals with unknown availability, such as frames and handler assignments.
    assert.deepEqual(value.result.resolved.entries.map(entry => entry.name), names);
    assert.deepEqual(value.result.declarationOrigins.map(row => row.declaration.name), names);
    assert.ok(value.result.resolved.entries.every(entry => entry.declarations.every(row =>
      row.tocVariantId === value.trace.groups[0].selection.selectedVariantId)));
    assert.ok(value.result.resolved.activeGlobals.every(name => names.includes(name)));
    assert.equal(value.reads.some(name => name.startsWith(`Demo/${other}.`)), false);
  }
  const none = await run(files, input => {input.selectionPolicy.suffixPrecedence = ['Wrath'];});
  assert.equal(none.trace.groups[0].selection.status, 'no-match'); assert.deepEqual(none.result.resolved.entries, []);
  assert.deepEqual(none.reads, ['Demo/Demo_Vanilla.toc', 'Demo/Demo_Mainline.toc']);
});
