import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseToc} from '@wow-addon/toc-parser';
import {createGraphAnalyzer} from '../scripts/selected-source-analysis-client.mjs';
import {snapshotGraphAnalysisRequest, verifyGraphAnalysisReply, emptyGraphCalls} from '../scripts/selected-source-analysis.mjs';

const MI = 1024 * 1024;
const json = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const request = content => ({language: 'toc', content, sourcePath: 'Large/Large_Vanilla.toc', addonId: 'authored/large', conditions: [],
  luaProfile: 'bounded', allowShebang: false, xmlPolicy: json('../examples/xml-provider-profile.json').policy,
  inlineProfile: json('../examples/xml-inline-lua-profile.json')});
const reply = parsed => {
  const confirmedApiCalls = emptyGraphCalls(); confirmedApiCalls.parseToc = {invoked: 1, returned: 1};
  return {result: {language: 'toc', parsed}, confirmedApiCalls, failure: null};
};
// Custom fields with and without a condition, one past the client's line limit, and lines that only resemble custom fields.
const HEAD = ['﻿## X-First: 1', '## Title: Large', '## X-Embeds: LibA, LibB', '## x-embeds: LibC', '## SavedVariables: DB, DB', '##X-Plain:a',
  '## X-Guarded [AllowLoadGameType vanilla]: b', `## X-Long: ${'c'.repeat(1100)}`, '## X-Broken [Unknown]: d', '## X-NoColon', '# X-Comment: e',
  '﻿## X-Later: f', 'One.lua', '## X-Between: g', 'Two.lua [AllowLoadGameType vanilla]', ''].join('\r\n');
/** Pad with long comments, so that the size changes without many entries. */
function padded(size) {
  const rest = size - HEAD.length, line = `#${'p'.repeat(MI - 2)}\n`;
  return HEAD + line.repeat(Math.floor(rest / MI)) + '#'.repeat(rest % MI);
}
const isCustom = name => /^x-/iu.test(name) && name.toLowerCase() !== 'x-embeds';
function withoutCustom(full) {
  const parsed = structuredClone(full), {metadata} = parsed;
  const lines = new Set(metadata.directives.filter(row => isCustom(row.name)).map(row => row.source.range.start.line));
  const keep = source => !lines.has(source.range.start.line);
  parsed.entries = parsed.entries.filter(row => keep(row.source));
  metadata.directives = metadata.directives.filter(row => keep(row.source));
  metadata.sourceReferences = metadata.sourceReferences.filter(keep);
  for (const name of Object.keys(metadata.customMetadata)) if (isCustom(name)) delete metadata.customMetadata[name];
  return parsed;
}
const plain = value => JSON.parse(JSON.stringify(value));

test('a TOC of exactly 16 MiB with many custom fields fits the existing worker limits, and one more character is refused', async () => {
  const row = index => `## X-Data-${index}: ${'v'.repeat(120)}\n`;
  const parts = [HEAD]; let size = HEAD.length;
  for (let index = 0; size + row(index).length <= 16 * MI; index++) {parts.push(row(index)); size += row(index).length;}
  const content = parts.join('') + ' '.repeat(16 * MI - size);
  assert.equal(content.length, 16 * MI); assert.ok(parts.length > 100000);
  const client = createGraphAnalyzer();
  try {
    const {result, confirmedApiCalls} = await client.analyze(request(content)), {metadata, diagnostics} = result.parsed;
    assert.deepEqual(confirmedApiCalls.parseToc, {invoked: 1, returned: 1});
    assert.deepEqual(metadata.fileEntries.map(file => file.path), ['﻿## X-Later: f', 'One.lua', 'Two.lua']);
    assert.deepEqual(metadata.embeddedLibraries, ['LibA', 'LibB', 'LibC']);
    assert.deepEqual(metadata.directives.map(directive => directive.name), ['Title', 'X-Embeds', 'x-embeds', 'SavedVariables']);
    assert.deepEqual(diagnostics, plain(parseToc(HEAD, 'Large/Large_Vanilla.toc').diagnostics));
    assert.ok(diagnostics.some(item => item.code === 'TOC0005'), 'a diagnostic on an omitted field is kept');
    assert.ok(JSON.stringify(result).length < 64 * 1024);
    await assert.rejects(client.analyze(request(`${content} `)), /graph-analysis-input/u);
  } finally {await client.close();}
});

test('custom fields are omitted only above 8 Mi characters', async () => {
  const client = createGraphAnalyzer();
  try {
    for (const [size, expected] of [[8 * MI, full => full], [8 * MI + 1, withoutCustom]]) {
      const input = request(padded(size)); assert.equal(input.content.length, size);
      const full = plain(parseToc(input.content, input.sourcePath));
      assert.deepEqual((await client.analyze(input)).result.parsed, expected(full), String(size));
    }
  } finally {await client.close();}
});

test('the receiver rejects a result in the wrong form for its size', () => {
  const input = size => snapshotGraphAnalysisRequest(request(padded(size)));
  const small = input(8 * MI), large = input(8 * MI + 1);
  const full = value => plain(parseToc(value.content, value.sourcePath));
  verifyGraphAnalysisReply(reply(full(small)), small);
  verifyGraphAnalysisReply(reply(withoutCustom(full(large))), large);
  assert.throws(() => verifyGraphAnalysisReply(reply(withoutCustom(full(small))), small));
  assert.throws(() => verifyGraphAnalysisReply(reply(full(large)), large));
});

test('the receiver rejects every other change to a result without custom fields', () => {
  const input = snapshotGraphAnalysisRequest(request(padded(8 * MI + 1)));
  const full = plain(parseToc(input.content, input.sourcePath)), valid = withoutCustom(full);
  const custom = full.entries.find(row => row.kind === 'directive' && isCustom(row.directive.name));
  const changes = {
    'missing file': parsed => {parsed.metadata.fileEntries.pop();},
    'missing entry': parsed => {parsed.entries.splice(1, 1);},
    'missing last entry': parsed => {parsed.entries.pop();},
    'extra last entry': parsed => {parsed.entries.push(parsed.entries.at(-1));},
    'returned custom entry': parsed => {parsed.entries.unshift(custom);},
    'returned custom value': parsed => {parsed.metadata.customMetadata['X-First'] = ['1'];},
    'returned custom directive': parsed => {parsed.metadata.directives.unshift(custom.directive);},
    'missing library field': parsed => {delete parsed.metadata.customMetadata['X-Embeds'];},
    'missing diagnostic': parsed => {parsed.diagnostics = parsed.diagnostics.filter(row => row.code !== 'TOC0005');},
    'changed diagnostic': parsed => {parsed.diagnostics.find(row => row.code === 'TOC0005').source.range.end.column--;},
    'reordered entries': parsed => {parsed.entries.reverse();},
  };
  for (const [name, change] of Object.entries(changes)) {
    const parsed = structuredClone(valid); change(parsed);
    assert.throws(() => verifyGraphAnalysisReply(reply(parsed), input), undefined, name);
  }
});
