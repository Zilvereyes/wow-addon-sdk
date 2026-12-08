import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {analyzeSelectedSourceEvidence} from '../scripts/selected-source-graph.mjs';
import {assessKnownDeviations, recordSourceEvidence, validateKnownDeviations} from '../scripts/selected-source-deviations.mjs';
import {getGraphRequest} from '../scripts/selected-source-context.mjs';
import {context, memoryHost, simple, slash} from './selected-source-engine-fixtures.mjs';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const XML = '<Ui foo:bar="a b"/>', LUA = 'function f() return ... end', TOC = '## Title Broken\nCore.lua';
const LIMIT = 16 * 1024 * 1024;
const row = (sourcePath, content, cause, diagnostics = 1) => ({sourcePath, sha256: sha256(content), cause, diagnostics});
const list = (...deviations) => ({schemaVersion: 1, deviations});

async function assess(files, deviations, {alterContext = () => {}, alterHost = () => {}, alterEvidence = () => {}} = {}) {
  const request = getGraphRequest(context(alterContext)), {host} = memoryHost(files, alterHost);
  const sources = recordSourceEvidence(host), evidence = await analyzeSelectedSourceEvidence(request, host, {onBeforeClose: sources.verifyOversized});
  alterEvidence(evidence);
  return {evidence, result: assessKnownDeviations({...evidence, profile: request.profile, sources, deviations: validateKnownDeviations(deviations)})};
}
const faulty = () => ({...simple(), 'Demo/View.xml': XML, 'Demo/Core.lua': LUA, 'Demo/Demo_Mainline.toc': TOC});
const known = () => [row('Demo/View.xml', XML, 'XML0002'), row('Demo/Core.lua', LUA, 'LUA0002'), row('Demo/Demo_Mainline.toc', TOC, 'TOC0001')];
// A second, clean group keeps at least one selected TOC when the first group's selection is withheld.
const second = input => {input.profile.addons.push({logicalAddonId: 'authored/second', directory: 'Second', addonBaseName: 'Second', tocPaths: ['Second/Second_Vanilla.toc']});};
const withSecond = files => ({...files, 'Second/Second_Vanilla.toc': 'Own.lua', 'Second/Own.lua': 'Own=1'});
const rejected = (result, reasons) => {assert.equal(result.verdict, 'rejected'); assert.deepEqual(result.reasons, reasons);};

test('an exact list accepts the run without changing its failed status', async () => {
  const {result, evidence} = await assess(faulty(), list(...known()));
  assert.equal(result.verdict, 'accepted-with-known-deviations'); assert.deepEqual(result.reasons, {});
  assert.deepEqual(result.knownDeviations, {TOC0001: {files: 1, diagnostics: 1}, LUA0002: {files: 1, diagnostics: 1},
    XML0002: {files: 1, diagnostics: 1}, 'toc-size-limit': {files: 0, diagnostics: 0}});
  assert.equal(result.aggregate.status, 'failed'); assert.equal(result.aggregate, evidence.aggregate);
  const serialized = JSON.stringify(result);
  for (const secret of ['Demo', 'Core', 'View', 'sourcePath', sha256(XML)]) assert.equal(serialized.includes(secret), false, secret);
});

test('a warning beside a listed deviation is reported but does not block', async () => {
  const files = {...simple(), 'Demo/View.xml': XML, 'Demo/Core.lua': '_G[name]=2'};
  const {result} = await assess(files, list(row('Demo/View.xml', XML, 'XML0002')));
  assert.equal(result.verdict, 'accepted-with-known-deviations');
  assert.equal(result.aggregate.languages.lua.analysisDiagnosticsByCode.LUA0004, 1);
});

test('new, changed, miscounted, misclassified and stale entries all reject', async () => {
  const [xml, lua, toc] = known();
  rejected((await assess(faulty(), list(xml, lua))).result, {'unlisted-deviation': 1});
  rejected((await assess(faulty(), list(xml, lua, {...toc, sha256: sha256('older')}))).result, {'changed-file': 1});
  rejected((await assess(faulty(), list(xml, lua, {...toc, diagnostics: 2}))).result, {'different-deviation': 1});
  rejected((await assess(faulty(), list(xml, lua, {...toc, cause: 'toc-size-limit', diagnostics: 0}))).result, {'different-deviation': 1});
  rejected((await assess(faulty(), list(xml, lua, toc, row('Demo/Never.lua', LUA, 'LUA0002')))).result, {'stale-entry': 1});
});

test('a selected TOC with a listed TOC0001 explains its SGRAPH0008', async () => {
  const files = {...simple(), 'Demo/Demo_Vanilla.toc': TOC};
  const {result} = await assess(files, list(row('Demo/Demo_Vanilla.toc', TOC, 'TOC0001')));
  assert.deepEqual(result.aggregate.issuesByCode, {SGRAPH0008: 1}); assert.equal(result.verdict, 'accepted-with-known-deviations');
});

// The memory host rejects one TOC like the native read limit and identifies it like the guarded host.
const limited = ({code = 'graph-native-input', inspect = () => ({byteLength: LIMIT + 1, sha256: sha256('large'), fingerprint: 'stable'}), caseComparison, tocPath} = {}) => ({
  alterContext(input) {
    second(input); if (caseComparison) input.profile.pathPolicy.caseComparison = caseComparison;
    if (tocPath) input.profile.addons[0].tocPaths[1] = tocPath;
  },
  alterHost(host) {
    const read = host.readSource; let inspections = 0;
    host.readSource = async (name, maximum) => {
      if (slash(name).endsWith('Mainline.toc')) throw Object.assign(Error('authored limit'), {code});
      return read(name, maximum);
    };
    host.inspectOversizedToc = async () => inspect(inspections++);
  },
});
const size = {sourcePath: 'Demo/Demo_Mainline.toc', sha256: sha256('large'), cause: 'toc-size-limit', diagnostics: 0};
const technical = {'technical-failure': 1, 'unexplained-selection': 1, 'stale-entry': 1};

test('only a verified read-limit rejection is a size deviation', async () => {
  const files = withSecond(simple()), run = async (options, entry = size) => (await assess(files, list(entry), limited(options))).result;
  const result = await run();
  assert.equal(result.verdict, 'accepted-with-known-deviations'); assert.equal(result.knownDeviations['toc-size-limit'].files, 1);
  rejected(await run({}, {...size, sha256: sha256('other')}), {'changed-file': 1});
  // A quota failure on the same large file is technical, even though its size could be confirmed.
  rejected(await run({code: 'graph-native-budget'}), technical);
  rejected(await run({inspect: () => ({byteLength: LIMIT, sha256: size.sha256, fingerprint: 'stable'})}), technical);
  rejected(await run({inspect() {throw Error('unreadable');}}), technical);
  // The final identification before close must still match.
  rejected(await run({inspect: index => ({byteLength: LIMIT + 1, sha256: size.sha256, fingerprint: 'stamp' + index})}), technical);
  rejected(await run({inspect(index) {if (index > 0) throw Error('replaced'); return {byteLength: LIMIT + 1, sha256: size.sha256, fingerprint: 'stable'};}}), technical);
});

test('a quota failure beside a read-limit rejection of the same file still rejects', async () => {
  const {result} = await assess(withSecond(simple()), list(size), {...limited(), alterEvidence({trace}) {
    for (const file of trace.files.values()) if (slash(file.sourcePath) === size.sourcePath) file.failureCounts.resource++;
  }});
  rejected(result, technical);
});

test('unloaded candidates match the size deviation by normalized path and the configured case policy', async () => {
  const files = withSecond(simple()), run = async options => (await assess(files, list(size), limited(options))).result;
  for (const caseComparison of ['exact', 'ascii-insensitive-unique']) {
    assert.equal((await run({caseComparison, tocPath: 'Demo/./Demo_Mainline.toc'})).verdict, 'accepted-with-known-deviations', caseComparison);
  }
  assert.equal((await run({tocPath: 'Demo/demo_mainline.toc'})).verdict, 'accepted-with-known-deviations');
  // Under exact comparison the differently spelled candidate is missing, even while another group names the large file.
  const options = limited({caseComparison: 'exact', tocPath: 'Demo/demo_mainline.toc'});
  const {result} = await assess(files, list(size), {...options, alterContext(input) {
    options.alterContext(input);
    input.profile.addons.push({...input.profile.addons[0], logicalAddonId: 'authored/third', tocPaths: ['Demo/Demo_Mainline.toc']});
  }});
  rejected(result, {'unexplained-selection': 1});
});

test('a missing candidate TOC is never explained by the list', async () => {
  const files = withSecond(simple()); delete files['Demo/Demo_Mainline.toc'];
  files['Demo/Demo_Vanilla.toc'] = TOC;
  const {result} = await assess(files, list(row('Demo/Demo_Vanilla.toc', TOC, 'TOC0001')), {alterContext: second});
  rejected(result, {'unexplained-selection': 1});
});

test('missing references, failed workers, changed sources and partial discovery cannot be listed', async () => {
  const only = row('Demo/View.xml', XML, 'XML0002'), files = () => ({...simple(), 'Demo/View.xml': XML});
  const missing = files(); missing['Demo/Demo_Vanilla.toc'] += '\nGone.lua';
  rejected((await assess(missing, list(only))).result, {'graph-issue': 1});
  for (const message of ['graph-analysis-exit', 'graph-analysis-backend', 'graph-analysis-invariant', 'graph-analysis-resource']) {
    const {result} = await assess(files(), list(only), {alterHost(host) {
      const analyze = host.analyze;
      host.analyze = request => {if (request.language === 'lua') throw Error(message); return analyze(request);};
    }});
    assert.equal(result.verdict, 'rejected', message); assert.ok(result.reasons['technical-failure'] > 0, message);
  }
  const encoding = files(); encoding['Demo/Core.lua'] = Buffer.from([0xff, 0xfe, 0x41]);
  assert.ok((await assess(encoding, list(only))).result.reasons['technical-failure'] > 0);
  const changed = await assess(files(), list(only), {alterHost(host) {
    const verify = host.verifySource; host.verifySource = (name, previous) => slash(name).endsWith('View.xml') ? false : verify(name, previous);
  }});
  assert.ok(changed.result.reasons['source-integrity'] > 0); assert.equal(changed.result.verdict, 'rejected');
  const partial = await assess(files(), list(only), {alterHost(_host, _files, directories) {
    directories.get('').push({name: 'Linked', kind: 'link', reparsePoint: true});
  }});
  rejected(partial.result, {'incomplete-discovery': 1});
});

test('fatal runs, resolver issues and unlistable error diagnostics reject', async () => {
  const deviations = list(row('Demo/View.xml', XML, 'XML0002')), files = {...simple(), 'Demo/View.xml': XML};
  const altered = async alterEvidence => (await assess(files, deviations, {alterEvidence})).result;
  rejected(await altered(({trace}) => {trace.fatal = 'SGRAPH0005';}), {'fatal-run': 1});
  rejected(await altered(({aggregate}) => {aggregate.resolution.issuesByCode.RESOLVE0001 = 2;}), {'resolver-issue': 2});
  rejected(await altered(({composition}) => {composition.resolved.diagnostics.push({code: 'SV0001', severity: 'error'});}), {'resolver-issue': 1});
  rejected(await altered(({aggregate}) => {aggregate.selection.ambiguous = 1;}), {'unexplained-selection': 1});
  rejected(await altered(({aggregate}) => {aggregate.selection.selected = 0;}), {'no-selected-group': 1});
  // An inline Lua syntax error belongs to an XML file and is not one of the approved causes.
  const inline = {...files, 'Demo/Demo_Vanilla.toc': 'View.xml\nInline.xml', 'Demo/Inline.xml': `<Ui><Script>${LUA}</Script></Ui>`};
  rejected((await assess(inline, deviations)).result, {'unsupported-error': 1});
});

test('the list is strictly validated and nonempty', () => {
  const entry = row('Demo/View.xml', XML, 'XML0002');
  assert.equal(validateKnownDeviations(list(entry)).size, 1);
  for (const invalid of [null, [], {}, list(), {...list(entry), extra: 1}, {...list(entry), schemaVersion: 2}, list({...entry, extra: 1}),
    list(entry, entry), list(entry, {...entry, sourcePath: 'Demo\\View.xml'}), list({...entry, sourcePath: ''}), list({...entry, sha256: 'ABC'}),
    list({...entry, sha256: entry.sha256.toUpperCase()}), list({...entry, cause: 'SGRAPH0003'}), list({...entry, cause: 'toString'}),
    list({...entry, diagnostics: 0}), list({...entry, diagnostics: 1.5}), list({...entry, cause: 'toc-size-limit'})]) {
    assert.throws(() => validateKnownDeviations(invalid), /Invalid known-deviation list/u, JSON.stringify(invalid));
  }
});

test('CLI follows a TOC at the read limit, accepts a listed one just above it, and fails closed', async () => {
  const command = fileURLToPath(new URL('../scripts/accept-selected-addon-sources.mjs', import.meta.url));
  const json = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wow-sdk-deviations-'));
  try {
    const root = path.join(base, 'private-installation'), large = '#'.repeat(LIMIT + 1);
    const field = `## X-Data: ${'v'.repeat(116)}\n`, edge = 'Edge.lua\n' + field.repeat(Math.floor((LIMIT - 9) / field.length));
    const graph = json('../docs/proposals/selected-source-graph-profile.json'), [demo] = graph.addons;
    graph.addons = [{...demo, tocPaths: ['Demo/Demo_Vanilla.toc']},
      {...demo, logicalAddonId: 'authored/large', directory: 'Large', addonBaseName: 'Large', tocPaths: ['Large/Large.toc']},
      {...demo, logicalAddonId: 'authored/edge', directory: 'Edge', addonBaseName: 'Edge', tocPaths: ['Edge/Edge_Vanilla.toc']}];
    for (const [name, content] of [['Demo/Demo_Vanilla.toc', 'View.xml\nCore.lua'], ['Demo/View.xml', XML], ['Demo/Core.lua', 'Core=1'],
      ['Large/Large.toc', large], ['Edge/Edge_Vanilla.toc', edge.padEnd(LIMIT)], ['Edge/Edge.lua', 'Edge=1']]) {
      fs.mkdirSync(path.dirname(path.join(root, name)), {recursive: true}); fs.writeFileSync(path.join(root, name), content);
    }
    const save = (name, value) => {const file = path.join(base, name); fs.writeFileSync(file, JSON.stringify(value)); return file;};
    const args = [root, '--graph-profile', save('graph.json', graph), '--resolution-profile', save('resolution.json', json('../examples/classic-era-resolution-profile.json')),
      '--xml-provider-profile', save('xml.json', json('../examples/xml-provider-profile.json')), '--xml-inline-lua-profile', save('inline.json', json('../examples/xml-inline-lua-profile.json'))];
    const run = (...extra) => {
      const {status, stdout, stderr} = spawnSync(process.execPath, [command, ...args, ...extra], {encoding: 'utf8', windowsHide: true, timeout: 120000});
      return {status, stdout, stderr};
    };
    const entries = [row('Demo/View.xml', XML, 'XML0002'), row('Large/Large.toc', large, 'toc-size-limit', 0)];
    const accepted = run('--known-deviations', save('known.json', list(...entries))), output = JSON.parse(accepted.stdout);
    assert.equal(accepted.status, 0, accepted.stderr); assert.equal(accepted.stderr, '');
    assert.equal(output.verdict, 'accepted-with-known-deviations'); assert.equal(output.aggregate.status, 'failed');
    assert.equal(output.knownDeviations['toc-size-limit'].files, 1);
    assert.equal(output.aggregate.languages.toc.syntaxAcceptedFiles, 2); assert.equal(output.aggregate.languages.lua.syntaxAcceptedFiles, 2);
    for (const secret of ['Demo', 'Large', 'Edge', 'private-installation', base]) assert.equal(accepted.stdout.includes(secret), false, secret);
    const partial = run('--known-deviations', save('partial.json', list(entries[0])));
    assert.equal(partial.status, 1); assert.deepEqual(JSON.parse(partial.stdout).reasons, {'unlisted-deviation': 1});
    for (const result of [run(), run('--known-deviations', save('bad.json', list())), run('--known-deviations', path.join(base, 'absent.json'))]) {
      assert.deepEqual(result, {status: 2, stdout: '', stderr: 'Invalid selected-source acceptance input.\n'});
    }
  } finally {fs.rmSync(base, {recursive: true, force: true});}
});
