import {mock, test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createSelectedSourceCounts} from '../scripts/selected-source-accounting.mjs';
import {receiptDigest} from '../scripts/selected-source-grouped-receipt.mjs';
import {createSourceIdentity} from '../scripts/selected-source-provenance.mjs';
import {createSelectedSourceHost} from '../scripts/selected-source-host.mjs';
import {groupFailureSubcode} from '../scripts/selected-source-failures.mjs';
import {context} from './selected-source-engine-fixtures.mjs';
import {groupDigest, groupFileName, mergeAggregates, runGroupedSelectedSources} from '../scripts/selected-source-grouped.mjs';

const full = fileURLToPath(new URL('../scripts/inspect-selected-addon-sources.mjs', import.meta.url));
const grouped = fileURLToPath(new URL('../scripts/inspect-selected-addon-sources-by-group.mjs', import.meta.url));
const json = filename => JSON.parse(fs.readFileSync(new URL(filename, import.meta.url), 'utf8'));

function temporary(run) {
  const base = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), 'wow-sdk-grouped-'));
  const cleanup = () => {
    assert.equal(path.dirname(base), path.resolve(os.tmpdir()));
    fs.rmSync(base, {recursive: true, force: true});
  };
  return Promise.resolve().then(() => run(base)).finally(cleanup);
}

function emptyInstallation(base) {
  const root = path.join(base, 'installation');
  fs.mkdirSync(root);
  const receipts = path.join(base, 'receipts');
  fs.mkdirSync(receipts);
  return {root, receipts};
}

const addon = name => ({logicalAddonId: `private/${name}`, directory: name, addonBaseName: name, tocPaths: [`${name}/${name}_Vanilla.toc`]});
const requestFor = names => ({profile: {schemaVersion: 1, id: 'authored/grouped', addons: names.map(addon)}, luaInputProfile: 'bounded'});
function counts(status, selected = 1, complete = true) {
  const result = createSelectedSourceCounts();
  Object.assign(result, {status, completeUnderPolicy: complete});
  Object.assign(result.selection, {requestedGroups: 1, selected, noMatch: 1 - selected});
  Object.assign(result.languages.lua, {sourceRequestsSubmitted: 2, analysisDiagnosticsByCode: {LUA0001: 1}});
  return result;
}
const seams = (analyzeRow, calls = []) => ({
  prepare: () => ({}), createHost: async () => ({async close() {}}), verifyInputs: async () => true,
  analyze: async (request, _host, {onVerifiedInputs}) => {
    const name = request.profile.addons[0].directory; calls.push(name);
    const outcome = await analyzeRow(name);
    if (outcome.status !== 'failed') onVerifiedInputs({directories: new Map([['', {valid: true, fingerprint: 'authored'}]]),
      files: new Map(), budget: {retain() {}, check() {}}});
    return outcome;
  },
  now: (() => {let tick = 0; return () => (tick += 10);})(),
});

test('merge sums counts and histograms and combines completeness flags as a conjunction', () => {
  const incomplete = counts('incomplete', 0, false);
  Object.assign(incomplete.languages.lua, {sourceRequestsSubmitted: 3, analysisDiagnosticsByCode: {LUA0001: 2, LUA0004: 1}});
  const merged = mergeAggregates([counts('passed'), incomplete]);
  assert.deepEqual(merged.issuesByCode, {});
  assert.equal(merged.selection.requestedGroups, 2); assert.equal(merged.selection.selected, 1);
  assert.equal(merged.languages.lua.sourceRequestsSubmitted, 5);
  assert.deepEqual(merged.languages.lua.analysisDiagnosticsByCode, {LUA0001: 3, LUA0004: 1});
  assert.equal(merged.completeUnderPolicy, false); assert.equal(merged.fullParsing, false);
});

test('merge rejects names, lists, unknown flags, bad keys and unsafe counts', () => {
  for (const bad of [{...counts('passed'), extra: 'private-name'}, {...counts('passed'), extra: [1]}, {...counts('passed'), extra: true},
    {...counts('passed'), 'bad key': 1}, {...counts('passed'), extra: -1}, {...counts('passed'), extra: Number.MAX_SAFE_INTEGER + 1},
    {...counts('passed'), schemaVersion: 2}, {...counts('passed'), status: 'unknown'}]) {
    assert.throws(() => mergeAggregates([bad]), {code: 'grouped-receipt'});
  }
  assert.throws(() => mergeAggregates([]), {code: 'grouped-receipt'});
  assert.throws(() => mergeAggregates([{schemaVersion: 1, status: 'passed', selection: {selected: 1}},
    {schemaVersion: 1, status: 'passed'}]), {code: 'grouped-receipt'});
  assert.throws(() => mergeAggregates([{schemaVersion: 1, status: 'passed', ['__proto__']: {x: 1}}]), {code: 'grouped-receipt'});
});

test('a failing group does not stop later groups and only that group repeats on resume', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  const request = requestFor(['PrivateAlpha', 'PrivateBeta', 'PrivateGamma']);
  const first = [], second = [];
  let broken = true;
  const run = (calls, resume = true) => runGroupedSelectedSources({root, request, receiptDirectory: receipts, resume, runtimeId: 'authored-release',
    ...seams(name => {if (name === 'PrivateBeta' && broken) throw Object.assign(new Error('private failure text'), {code: 'SGRAPH0005'}); return counts('passed');}, calls)});
  const one = await run(first);
  assert.deepEqual(first, ['PrivateAlpha', 'PrivateBeta', 'PrivateGamma']);
  assert.equal(one.exitCode, 1); assert.equal(one.report.status, 'failed');
  assert.deepEqual(one.report.groups, {total: 3, completed: 2, threw: 1, resumed: 0, passed: 2, incomplete: 0, faulted: 0});
  assert.equal(one.report.aggregate.selection.requestedGroups, 2);
  assert.ok(fs.existsSync(path.join(receipts, groupFileName(0)))); assert.ok(fs.existsSync(path.join(receipts, groupFileName(2))));
  assert.equal(fs.existsSync(path.join(receipts, groupFileName(1))), false);
  const failure = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0002.failed.json'), 'utf8'));
  assert.deepEqual(Object.keys(failure).sort(), ['code', 'digest', 'durationMilliseconds', 'failureDetailsByCode', 'index', 'integrity', 'kind', 'outcome', 'parentPeakRssKiB', 'phase', 'schemaVersion', 'subcode']);
  assert.equal(failure.code, 'SGRAPH0005');
  assert.equal(failure.phase, 'analyzeGroup');
  assert.equal(failure.subcode, 'SGRAPH0005');
  broken = false;
  const two = await run(second);
  assert.deepEqual(second, ['PrivateBeta']);
  assert.equal(two.exitCode, 0); assert.equal(two.report.status, 'passed');
  assert.deepEqual(two.report.groups, {total: 3, completed: 3, threw: 0, resumed: 2, passed: 3, incomplete: 0, faulted: 0});
  assert.equal(two.report.aggregate.selection.requestedGroups, 3);
  assert.equal(fs.existsSync(path.join(receipts, 'group-0002.failed.json')), false);
  assert.deepEqual(two.report.timing.perGroupMilliseconds.length, 3);
}));

test('a partial receipt write is cleaned so the same process can retry', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['AlphaDir']);
  const write = fs.writeFileSync;
  let injected = false;
  const stub = mock.method(fs, 'writeFileSync', function (filename, data, options) {
    if (!injected && String(filename).endsWith(`group-0001.json.${process.pid}.tmp`)) {
      injected = true;
      write.call(fs, filename, 'partial receipt', options);
      throw Object.assign(Error('simulated disk-full detail'), {code: 'ENOSPC'});
    }
    return write.call(fs, filename, data, options);
  });
  try {
    await assert.rejects(runGroupedSelectedSources({root, request, receiptDirectory: receipts,
      ...seams(() => counts('passed'))}), {code: 'ENOSPC'});
  } finally {stub.mock.restore();}
  assert.equal(injected, true);
  assert.equal(fs.existsSync(path.join(receipts, `group-0001.json.${process.pid}.tmp`)), false);
  const retried = await runGroupedSelectedSources({root, request, receiptDirectory: receipts,
    ...seams(() => counts('passed'))});
  assert.equal(retried.exitCode, 0);
  assert.equal(retried.report.groups.completed, 1);
}));
test('receipts and the batch receipt never contain addon identities, directories or error text', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  const request = requestFor(['PrivateAlpha', 'PrivateBeta']);
  await runGroupedSelectedSources({root, request, receiptDirectory: receipts,
    ...seams(name => {if (name === 'PrivateBeta') throw Error('PrivateBeta failed in C:\\Users\\private'); return counts('passed');})});
  const text = fs.readdirSync(receipts).map(name => fs.readFileSync(path.join(receipts, name), 'utf8')).join('\n');
  assert.ok(text.includes('selected-source-batch'));
  for (const forbidden of ['Private', 'private', 'C:\\', 'failed in']) assert.equal(text.includes(forbidden), false, forbidden);
}));

test('a changed profile, group or runtime label invalidates old receipts; --no-resume repeats everything', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  const request = requestFor(['AlphaDir', 'BetaDir']);
  const run = (override = {}, calls = []) => runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    ...override, ...seams(() => counts('passed'), calls)});
  await run();
  const same = []; assert.equal((await run({}, same)).report.groups.resumed, 2); assert.deepEqual(same, []);
  const labelled = []; await run({runtimeId: 'other-build'}, labelled); assert.deepEqual(labelled, ['AlphaDir', 'BetaDir']);
  const forced = []; await run({resume: false, runtimeId: 'other-build'}, forced); assert.deepEqual(forced, ['AlphaDir', 'BetaDir']);
  const changed = {...request, profile: {...request.profile, addons: [{...request.profile.addons[0], tocPaths: ['AlphaDir/AlphaDir_Mainline.toc']}, request.profile.addons[1]]}};
  const calls = [];
  await runGroupedSelectedSources({root, request: changed, receiptDirectory: receipts, runtimeId: 'other-build', ...seams(() => counts('passed'), calls)});
  assert.deepEqual(calls, ['AlphaDir']);
  assert.notEqual(groupDigest(request, request.profile.addons[0]), groupDigest(request, request.profile.addons[1]));
}));

test('tampered, wrong-index or oversized receipts are repeated and a returned fault is retried', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  const request = requestFor(['AlphaDir', 'BetaDir', 'GammaDir']);
  let fault = true;
  const run = calls => runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    ...seams(name => (name === 'GammaDir' && fault ? counts('failed', 0, false) : counts('passed')), calls)});
  assert.equal((await run([])).report.status, 'failed');
  fs.writeFileSync(path.join(receipts, groupFileName(0)), '{"schemaVersion":1}');
  fs.writeFileSync(path.join(receipts, groupFileName(1)), ' '.repeat(1024 * 1024 + 1));
  fault = false;
  const calls = [];
  const result = await run(calls);
  assert.deepEqual(calls, ['AlphaDir', 'BetaDir', 'GammaDir']);
  assert.equal(result.report.status, 'passed');
}));

test('receipt paths inside the corpus are rejected before analysis or writes', () => temporary(async base => {
  const root = path.join(base, 'installation'), nested = path.join(root, 'child');
  fs.mkdirSync(nested, {recursive: true});
  const alias = path.join(base, 'alias');
  fs.symlinkSync(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  for (const receiptDirectory of [root, nested, path.join(alias, 'child')]) {
    const calls = [];
    await assert.rejects(runGroupedSelectedSources({root, receiptDirectory, request: requestFor(['AlphaDir']),
      ...seams(() => counts('passed'), calls)}), {code: 'grouped-receipt'});
    assert.deepEqual(calls, []);
    assert.deepEqual(fs.readdirSync(root), ['child']);
    assert.deepEqual(fs.readdirSync(nested), []);
  }
}));

test('resume retries a changed count, missing field, or extra histogram key', () => temporary(async base => {
  const root = path.join(base, 'installation'), receipts = path.join(base, 'receipts');
  fs.mkdirSync(root); fs.mkdirSync(receipts);
  const request = requestFor(['AlphaDir']);
  const run = calls => runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    ...seams(() => counts('passed'), calls)});
  await run([]);
  const filename = path.join(receipts, groupFileName(0));
  for (const mutate of [
    row => { row.aggregate.selection.selected++; },
    row => { delete row.aggregate.selection.noMatch; },
    row => { row.aggregate.issuesByCode.PrivateName = 1; },
  ]) {
    const row = JSON.parse(fs.readFileSync(filename, 'utf8'));
    mutate(row);
    if (!Object.hasOwn(row.aggregate.selection, 'noMatch') || row.aggregate.issuesByCode.PrivateName) {
      row.payloadDigest = receiptDigest([row.inputs, row.aggregate, row.durationMilliseconds, row.parentPeakRssKiB]);
    }
    fs.writeFileSync(filename, JSON.stringify(row));
    const calls = [];
    const result = await run(calls);
    assert.deepEqual(calls, ['AlphaDir']);
    assert.equal(result.report.groups.resumed, 0);
    assert.equal(result.report.aggregate.selection.selected, 1);
  }
}));

test('one writer owns a receipt directory until completion', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  const suffix = root + '-receipts';
  fs.mkdirSync(suffix);
  const request = requestFor(['AlphaDir']);
  let unblock, entered;
  const ready = new Promise(resolve => {entered = resolve;});
  const hold = new Promise(resolve => {unblock = resolve;});
  const run = (receiptDirectory, analyzeRow) => runGroupedSelectedSources({root, request, receiptDirectory, runtimeId: 'authored-release', ...seams(analyzeRow)});
  const first = run(receipts, async () => {entered(); await hold; return counts('passed');});
  await ready;
  try {
    await assert.rejects(run(receipts, () => assert.fail('second writer ran')), {code: 'grouped-receipt-busy'});
    assert.equal((await run(suffix, () => counts('passed'))).exitCode, 0);
  } finally {unblock(); await first;}
  assert.equal((await run(receipts, () => assert.fail('matching receipt was not reused'))).report.groups.resumed, 1);
}));

test('the receipt directory must be an absolute real directory', () => temporary(async base => {
  const request = requestFor(['AlphaDir']);
  fs.writeFileSync(path.join(base, 'file'), 'x');
  for (const receiptDirectory of ['relative', path.join(base, 'file'), path.join(base, 'missing'), '\\\\server\\share']) {
    await assert.rejects(runGroupedSelectedSources({root: base, request, receiptDirectory, ...seams(() => counts('passed'))}));
  }
}));

// Actual native end-to-end comparison on authored fixtures. Groups share no files, so the sum equals one full run.
function profiles(base, names) {
  const data = {graph: json('../docs/proposals/selected-source-graph-profile.json'), resolution: json('../examples/classic-era-resolution-profile.json'),
    xml: json('../examples/xml-provider-profile.json'), inline: json('../examples/xml-inline-lua-profile.json')};
  data.graph.addons = names.map(addon);
  const directory = path.join(base, 'profiles'); fs.mkdirSync(directory);
  const paths = Object.fromEntries(Object.keys(data).map(key => [key, path.join(directory, key + '.json')]));
  for (const [key, value] of Object.entries(data)) fs.writeFileSync(paths[key], JSON.stringify(value));
  return paths;
}
const profileArgs = paths => ['--graph-profile', paths.graph, '--resolution-profile', paths.resolution,
  '--xml-provider-profile', paths.xml, '--xml-inline-lua-profile', paths.inline];
const profileDigest = filename => createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
const snapshot = root => Object.fromEntries(fs.readdirSync(root, {recursive: true}).filter(name => fs.statSync(path.join(root, name)).isFile())
  .sort().map(name => [name, createHash('sha256').update(fs.readFileSync(path.join(root, name))).digest('hex')]));
const execute = (script, args) => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8', timeout: 180000, windowsHide: true});

test('source provenance captures raw tracked bytes despite lossy textconv configuration', () => temporary(base => {
  const repository = path.join(base, 'repository'); fs.mkdirSync(repository);
  const git = (args, options = {}) => {
    const result = spawnSync('git', args, {cwd: repository, encoding: 'utf8', ...options});
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  git(['init', '--quiet']); git(['config', 'user.name', 'SDK test']); git(['config', 'user.email', 'sdk-test@example.invalid']);
  fs.writeFileSync(path.join(repository, '.gitattributes'), '*.lua diff=lossy\n');
  const source = path.join(repository, 'input.lua'); fs.writeFileSync(source, 'Before=1\n');
  git(['add', '.']); git(['commit', '--quiet', '-m', 'fixture']);
  // Git appends the input filename to textconv commands; printf ignores it,
  // so both versions collapse to identical converted output if textconv runs.
  git(['config', 'diff.lossy.textconv', 'printf same']);
  const first = createSourceIdentity(repository);
  fs.writeFileSync(source, 'After=2\n');
  const second = createSourceIdentity(repository);
  assert.notEqual(first.trackedDiffSha256, second.trackedDiffSha256,
    'configured lossy textconv cannot hide a tracked source change');
  assert.deepEqual(Object.keys(second).sort(), ['commit', 'trackedDiffSha256']);
}));

test('source provenance pins the tracked diff to the observed commit if HEAD moves', () => {
  const observedCommit = 'a'.repeat(40), nextCommit = 'b'.repeat(40);
  let head = observedCommit;
  const identity = createSourceIdentity('repository', (_file, args) => {
    if (args[0] === 'rev-parse') return head + '\n';
    assert.deepEqual(args, ['diff', '--binary', '--no-ext-diff', '--no-textconv', '--no-color', observedCommit, '--']);
    head = nextCommit;
    return Buffer.from('tracked snapshot');
  });
  assert.equal(identity.commit, observedCommit);
  assert.equal(identity.trackedDiffSha256, createHash('sha256').update('tracked snapshot').digest('hex'));
  assert.equal(head, nextCommit);
});

test('source provenance pipes Git output and replaces failures without stderr details', () => {
  const observations = [];
  const failure = Object.assign(new Error('private checkout path'), {stderr: Buffer.from('fatal: C:\\\\Users\\\\private')});
  assert.throws(() => createSourceIdentity('C:\\\\private\\\\repo', (file, args, options) => {
    observations.push({file, args, options}); throw failure;
  }), error => error.message === 'Unable to capture selected-source provenance.' && !error.message.includes('private'));
  assert.equal(observations.length, 1);
  assert.deepEqual(observations[0].options.stdio, ['ignore', 'pipe', 'pipe']);
  assert.deepEqual(observations[0].args, ['rev-parse', '--verify', 'HEAD']);
});

test('actual per-group CLI sums to the same additive counts as one full run and resumes from receipts', () => temporary(async base => {
  const names = ['DemoOne', 'DemoTwo', 'DemoThree'], root = path.join(base, 'private-installation');
  for (const name of names) fs.mkdirSync(path.join(root, name), {recursive: true});
  fs.writeFileSync(path.join(root, 'DemoOne', 'DemoOne_Vanilla.toc'), '## SavedVariables: PrivateDB\nView.xml\nCore.lua\n');
  fs.writeFileSync(path.join(root, 'DemoOne', 'View.xml'), '<Ui><Script>PrivateInline=1</Script></Ui>');
  fs.writeFileSync(path.join(root, 'DemoOne', 'Core.lua'), 'PrivateGlobal=1');
  fs.writeFileSync(path.join(root, 'DemoTwo', 'DemoTwo_Vanilla.toc'), 'Two.lua\n');
  fs.writeFileSync(path.join(root, 'DemoTwo', 'Two.lua'), 'PrivateTwo=2');
  fs.writeFileSync(path.join(root, 'DemoThree', 'DemoThree_Vanilla.toc'), 'Three.lua\n');
  fs.writeFileSync(path.join(root, 'DemoThree', 'Three.lua'), 'PrivateThree=3');
  const paths = profiles(base, names), receipts = path.join(base, 'receipts'); fs.mkdirSync(receipts);
  const before = snapshot(root);
  const whole = execute(full, [root, ...profileArgs(paths), '--lua-input-profile', 'corpus-files']);
  assert.equal(whole.status, 0, whole.stderr);
  const expected = JSON.parse(whole.stdout);
  const clientArgs = ['--client-family', 'classic-era', '--client-version', '1.15.9', '--client-build', '70576',
    '--client-interface', '11509', '--client-project', '2'];
  const args = [root, ...profileArgs(paths), '--receipt-directory', receipts, '--lua-input-profile', 'corpus-files',
    '--runtime-id', 'authored-release', ...clientArgs];
  const one = execute(grouped, args);
  assert.equal(one.status, 0, one.stderr + one.stdout); assert.equal(one.stderr, '');
  const batch = JSON.parse(one.stdout);
  assert.equal(batch.kind, 'selected-source-batch'); assert.equal(batch.aggregation, 'sum-of-per-group-runs');
  assert.equal(batch.schemaVersion, 4);
  assert.match(batch.provenance.source.commit, /^[0-9a-f]{40,64}$/u);
  assert.match(batch.provenance.source.trackedDiffSha256, /^[0-9a-f]{64}$/u);
  assert.deepEqual(batch.provenance.runtime, {node: process.version, platform: process.platform, arch: process.arch});
  assert.deepEqual(batch.provenance.client, {family: 'classic-era', version: '1.15.9', build: 70576,
    interfaceVersion: 11509, project: 2});
  assert.deepEqual(batch.provenance.profileDigests, {graph: profileDigest(paths.graph), resolution: profileDigest(paths.resolution),
    xmlProvider: profileDigest(paths.xml), xmlInlineLua: profileDigest(paths.inline)});
  assert.equal(batch.provenance.luaInputProfile, 'corpus-files');
  assert.deepEqual(batch.groups, {total: 3, completed: 3, threw: 0, resumed: 0, passed: 3, incomplete: 0, faulted: 0});
  assert.equal(batch.status, 'passed');
  for (const key of ['requestedGroups', 'selected', 'explicitCandidateRows', 'selectedCandidateRows']) assert.equal(batch.aggregate.selection[key], expected.selection[key], key);
  for (const language of ['toc', 'lua', 'xml']) {
    for (const key of ['eligibleSourceFiles', 'uniqueFilesRead', 'syntaxVerdictFiles', 'syntaxAcceptedFiles', 'sourceRequestsSubmitted', 'sourceRequestsCompleted']) {
      assert.equal(batch.aggregate.languages[language][key], expected.languages[language][key], `${language}.${key}`);
    }
  }
  assert.equal(batch.aggregate.confirmedApiCalls.analyzeLua.returned, expected.confirmedApiCalls.analyzeLua.returned);
  assert.equal(batch.aggregate.resolution.declarations, expected.resolution.declarations);
  assert.equal(batch.aggregate.inlineLua.attemptedBodies, expected.inlineLua.attemptedBodies);
  assert.equal(fs.readdirSync(receipts).filter(name => /^group-\d{4}\.json$/u.test(name)).length, 3);
  const text = fs.readdirSync(receipts).map(name => fs.readFileSync(path.join(receipts, name), 'utf8')).join('\n');
  for (const forbidden of ['Demo', 'Private', 'Core.lua', 'View.xml', root, base]) assert.equal(text.includes(forbidden), false, forbidden);
  // Resume: nothing is repeated, then one removed receipt repeats exactly one group.
  const again = JSON.parse(execute(grouped, args).stdout);
  assert.equal(again.groups.resumed, 3); assert.deepEqual(again.aggregate, batch.aggregate);
  fs.rmSync(path.join(receipts, groupFileName(1)));
  const partial = JSON.parse(execute(grouped, args).stdout);
  assert.equal(partial.groups.resumed, 2); assert.deepEqual(partial.aggregate, batch.aggregate);
  const forced = JSON.parse(execute(grouped, [...args, '--no-resume']).stdout);
  assert.equal(forced.groups.resumed, 0); assert.deepEqual(forced.aggregate, batch.aggregate);
  const changedClient = [...args]; changedClient[changedClient.indexOf('--client-version') + 1] = '1.15.10';
  const newIdentity = JSON.parse(execute(grouped, changedClient).stdout);
  assert.equal(newIdentity.groups.resumed, 0);
  assert.equal(newIdentity.provenance.client.version, '1.15.10');
  assert.deepEqual(snapshot(root), before);
}));

test('per-group CLI requires the receipt directory and the exact flag set', () => temporary(async base => {
  const root = path.join(base, 'installation'); fs.mkdirSync(path.join(root, 'DemoOne'), {recursive: true});
  const paths = profiles(base, ['DemoOne']), receipts = path.join(base, 'receipts'); fs.mkdirSync(receipts);
  const valid = [root, ...profileArgs(paths), '--receipt-directory', receipts];
  const failure = {status: 2, stdout: '', stderr: 'Invalid selected-source graph input.\n'};
  for (const bad of [valid.slice(0, -2), [...valid, '--receipt-directory', receipts], [...valid, '--output', 'x'], [...valid, '--runtime-id', 'bad id'],
    [...valid, '--lua-input-profile', 'bounded'], [...valid, '--client-family', 'classic-era'],
    [...valid, '--client-family', 'classic', '--client-version', '1.2', '--client-build', '2', '--client-interface', '3', '--client-project', '0'],
    ['relative', ...valid.slice(1)], [...valid, '--no-resume', '--no-resume']]) {
    const result = execute(grouped, bad);
    assert.deepEqual({status: result.status, stdout: result.stdout, stderr: result.stderr}, failure);
  }
}));

test('resume checks sibling dependencies, installation identity and discovery', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  const group = path.join(root, 'Authored'), sibling = path.join(root, 'Shared');
  fs.mkdirSync(group); fs.mkdirSync(sibling);
  fs.writeFileSync(path.join(group, 'Authored_Vanilla.toc'), '..\\Shared\\Core.lua\n..\\.git\\Referenced.lua\n');
  fs.mkdirSync(path.join(root, '.git', 'objects'), {recursive: true});
  fs.writeFileSync(path.join(root, '.git', 'objects', 'Unrelated.lua'), 'Ignored=1\n');
  fs.writeFileSync(path.join(root, '.git', 'Referenced.lua'), 'Explicit=1\n');
  const lua = path.join(sibling, 'Core.lua');
  fs.writeFileSync(lua, 'Other=1\n');
  const args = [root, ...profileArgs(profiles(base, ['Authored'])), '--receipt-directory', receipts, '--runtime-id', 'authored-release'];
  const call = (input = args) => {
    const result = execute(grouped, input);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  const first = call();
  assert.ok(first.aggregate, JSON.stringify(first)); assert.equal(first.aggregate.languages.lua.syntaxAcceptedFiles, 2);
  assert.equal(first.aggregate.discovery.found.lua, 1);
  assert.equal(first.aggregate.languages.lua.explicitlyReferencedOutsideDiscoveryFiles, 1);
  assert.equal(first.aggregate.languages.lua.notRequestedSourceFiles, 0);
  assert.equal(first.aggregate.discovery.found.lua + first.aggregate.languages.lua.explicitlyReferencedOutsideDiscoveryFiles,
    first.aggregate.languages.lua.eligibleSourceFiles + first.aggregate.languages.lua.notRequestedSourceFiles);
  const stored = JSON.parse(fs.readFileSync(path.join(receipts, groupFileName(0)), 'utf8'));
  assert.equal(stored.inputs.sourceIds.length, 3);
  assert.ok(stored.inputs.vcsDirectoryIds.length >= 1);
  fs.writeFileSync(path.join(root, '.git', 'objects', 'Fetched.lua'), 'Fetched=1\\n');
  try {
    fs.symlinkSync(path.join(base, 'outside-private-source.lua'), path.join(root, '.git', 'objects', 'UnrelatedLink.lua'), 'file');
  } catch (error) {
    assert.ok(['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code), error.code);
  }
  assert.match(stored.inputs.directoryDigest, /^[0-9a-f]{64}$/u);
  assert.equal(typeof stored.parentPeakRssKiB, 'number');
  assert.equal(call().groups.resumed, 1);
  assert.equal(call(args.slice(0, -2)).groups.resumed, 0);
  assert.equal(call().groups.resumed, 0);
  fs.writeFileSync(lua, 'Other=2\n');
  assert.equal(call().groups.resumed, 0);
  fs.writeFileSync(path.join(sibling, 'art.blp'), 'authored');
  const inventoryChanged = call();
  assert.equal(inventoryChanged.groups.resumed, 0);
  assert.equal(inventoryChanged.aggregate.discovery.entriesVisited, first.aggregate.discovery.entriesVisited + 1);
  const other = path.join(base, 'other-installation');
  fs.cpSync(root, other, {recursive: true});
  assert.equal(call([other, ...args.slice(1)]).groups.resumed, 0);
}));

test('oversized reusable input proof is omitted without aborting completed batch publication', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  const directories = new Map();
  for (let index = 0; index < 17000; index++) {
    directories.set('.git/objects/' + String(index).padStart(5, '0'), {valid: true, fingerprint: 'a'.repeat(64)});
  }
  const trace = {directories, files: new Map(), budget: {retain() {}, check() {}}};
  let analyzed = 0;
  const options = {root, request: requestFor(['AlphaDir']), receiptDirectory: receipts, runtimeId: 'authored-release',
    prepare: () => ({}), createHost: async () => ({async close() {}}),
    analyze: async (_request, _host, {onVerifiedInputs}) => {analyzed++; onVerifiedInputs(trace); return counts('passed');},
    verifyInputs: async () => true};
  const first = await runGroupedSelectedSources(options);
  assert.equal(first.report.status, 'passed');
  const stored = JSON.parse(fs.readFileSync(path.join(receipts, groupFileName(0)), 'utf8'));
  assert.equal(stored.inputs, null);
  assert.equal(stored.payloadDigest, receiptDigest([null, stored.aggregate, stored.integrity, stored.durationMilliseconds, stored.parentPeakRssKiB]));
  assert.ok(Buffer.byteLength(JSON.stringify(stored) + '\n') <= 1024 * 1024);
  const second = await runGroupedSelectedSources(options);
  assert.equal(second.report.groups.resumed, 0);
  assert.equal(analyzed, 2);
}));

test('a missing explicitly requested TOC under a VCS directory never leaves reusable proof', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['AlphaDir']);
  request.profile.addons[0].tocPaths = ['AlphaDir/.git/Missing.toc'];
  let analyzed = 0;
  const trace = {directories: new Map([['AlphaDir/.git', {valid: true, fingerprint: 'directory'}]]),
    files: new Map(), budget: {retain() {}, check() {}}};
  const options = {root, request, receiptDirectory: receipts, runtimeId: 'authored-release', prepare: () => ({}),
    createHost: async () => ({async close() {}}), verifyInputs: async () => true,
    analyze: async (_single, _host, {onVerifiedInputs}) => {analyzed++; onVerifiedInputs(trace); return counts('incomplete');}};
  const first = await runGroupedSelectedSources(options);
  const receipt = JSON.parse(fs.readFileSync(path.join(receipts, groupFileName(0)), 'utf8'));
  assert.equal(first.report.status, 'incomplete'); assert.equal(receipt.inputs, null);
  assert.equal((await runGroupedSelectedSources(options)).report.groups.resumed, 0);
  assert.equal(analyzed, 2);
}));

test('proof-only retention exhaustion keeps completed analysis and withholds reuse', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['AlphaDir']);
  let analyzed = 0;
  const trace = {directories: new Map(), files: new Map(), budget: {retain() {
    throw Object.assign(Error('budget'), {code: 'SGRAPH0005', limit: 'retainedRecords'});
  }, check() {}}};
  const run = () => runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    prepare: () => ({}), createHost: async () => ({async close() {}}), verifyInputs: async () => true,
    analyze: async (_single, _host, {onVerifiedInputs}) => {analyzed++; onVerifiedInputs(trace); return counts('passed');}});
  const first = await run();
  const receipt = JSON.parse(fs.readFileSync(path.join(receipts, groupFileName(0)), 'utf8'));
  assert.equal(first.report.status, 'passed'); assert.equal(receipt.inputs, null);
  assert.equal((await run()).report.groups.resumed, 0); assert.equal(analyzed, 2);
}));

test('failed final source verification grants no reusable input receipt', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  const group = path.join(root, 'Authored');
  fs.mkdirSync(group);
  fs.writeFileSync(path.join(group, 'Authored_Vanilla.toc'), 'Core.lua\n');
  const lua = path.join(group, 'Core.lua');
  fs.writeFileSync(lua, 'Other=1\n');
  const paths = profiles(base, ['Authored']);
  const resolution = JSON.parse(fs.readFileSync(paths.resolution, 'utf8'));
  const request = {profile: JSON.parse(fs.readFileSync(paths.graph, 'utf8')), ...resolution,
    xmlPolicy: JSON.parse(fs.readFileSync(paths.xml, 'utf8')).policy,
    inlineProfile: JSON.parse(fs.readFileSync(paths.inline, 'utf8')), luaInputProfile: 'bounded'};
  const changed = await runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    async createHost(directory, context, options) {
      const host = await createSelectedSourceHost(directory, context, options);
      const verify = host.verifySource;
      host.verifySource = async (...args) => {
        if (args[0].endsWith('Core.lua')) fs.writeFileSync(lua, 'Other=2\n');
        return verify(...args);
      };
      return host;
    }});
  assert.equal(changed.report.status, 'failed');
  assert.equal(fs.existsSync(path.join(receipts, groupFileName(0))), false);
  const failed = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.equal(failed.outcome, 'failed');
  const rerun = await runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release'});
  assert.equal(rerun.report.groups.resumed, 0);
  assert.equal(rerun.report.status, 'passed', JSON.stringify(rerun.report));
}));

test('fixed graph and grouped failure codes are kept and anything else becomes null', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  const request = requestFor(['AlphaDir', 'BetaDir', 'GammaDir']);
  const codes = {AlphaDir: 'graph-native-attributes', BetaDir: 'graph-private-addon', GammaDir: 'SGRAPH0005'};
  await runGroupedSelectedSources({root, request, receiptDirectory: receipts,
    ...seams(name => {throw Object.assign(new Error('private text'), {code: codes[name]});})});
  const read = index => JSON.parse(fs.readFileSync(path.join(receipts, `group-000${index}.failed.json`), 'utf8')).code;
  assert.equal(read(1), 'graph-native-attributes'); assert.equal(read(2), null); assert.equal(read(3), 'SGRAPH0005');
  const fallback = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0002.failed.json'), 'utf8'));
  assert.equal(fallback.phase, 'analyzeGroup'); assert.equal(fallback.subcode, 'unknown');
}));

test('native helper failures keep fixed subcodes in failed group and batch receipts', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['Timeout', 'Protocol']);
  let invocation = 0;
  const subcodes = ['graph-attributes-timeout', 'graph-attributes-protocol'];
  const result = await runGroupedSelectedSources({root, request, receiptDirectory: receipts,
    ...seams(() => {throw Error('Unexpected analysis');}),
    createHost: async (directory, _ignored, options) => {
      const subcode = subcodes[invocation++];
      return createSelectedSourceHost(directory, context(), {...options,
        inspectorFactory: () => ({
          async inspect() {throw Error(subcode);},
          async close() {if (subcode === 'graph-attributes-timeout') throw Error('graph-attributes-reap');},
        }),
      });
    },
  });
  for (const [index, subcode] of subcodes.entries()) {
    const failure = JSON.parse(fs.readFileSync(path.join(receipts, `group-000${index + 1}.failed.json`), 'utf8'));
    assert.equal(failure.code, 'graph-native-attributes');
    assert.equal(failure.phase, 'initializeHost'); assert.equal(failure.subcode, subcode);
  }
  assert.deepEqual(result.report.groupFailuresByCode, {initializeHost: Object.fromEntries(subcodes.map(code => [code, 1]))});
}));

test('replay timeout details survive a later fresh-initialization budget failure', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['ReplayTimeout']);
  const replayDetails = {listDirectory: {'graph-attributes-timeout': 1}};
  let hostCalls = 0;
  const run = () => runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    ...seams(() => counts('passed')),
    createHost: async () => {
      hostCalls++;
      if (hostCalls === 3) throw Object.assign(Error('budget spent'), {code: 'graph-native-budget'});
      return {nativeFailures: hostCalls === 2 ? replayDetails : {}, async close() {}};
    },
    verifyInputs: async () => {throw Object.assign(Error('replay timed out'), {code: 'graph-native-budget'});},
  });
  const first = await run();
  assert.equal(first.report.status, 'passed');
  const second = await run();
  assert.equal(second.report.status, 'failed');
  assert.deepEqual(second.report.failureDetailsByCode, replayDetails);
  const failure = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.deepEqual(failure.failureDetailsByCode, replayDetails);
  const batch = JSON.parse(fs.readFileSync(path.join(receipts, 'batch-receipt.json'), 'utf8'));
  assert.deepEqual(batch.failureDetailsByCode, replayDetails);
}));

test('replay helper failures survive a verification miss and later fresh-host budget failure', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['ReplayMiss']);
  const replayDetails = {listDirectory: {'graph-attributes-timeout': 1}};
  let hostCalls = 0;
  const result = () => runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    ...seams(() => counts('passed')),
    createHost: async () => {
      hostCalls++;
      if (hostCalls === 3) throw Object.assign(Error('budget spent'), {code: 'graph-native-budget'});
      return {nativeFailures: hostCalls === 2 ? replayDetails : {}, async close() {}};
    },
    verifyInputs: async () => hostCalls === 2 ? false : true,
  });
  const first = await result();
  assert.equal(first.report.status, 'passed');
  const second = await result();
  assert.equal(second.report.status, 'failed');
  assert.deepEqual(second.report.failureDetailsByCode, replayDetails);
  const failure = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.deepEqual(failure.failureDetailsByCode, replayDetails);
  const batch = JSON.parse(fs.readFileSync(path.join(receipts, 'batch-receipt.json'), 'utf8'));
  assert.deepEqual(batch.failureDetailsByCode, replayDetails);
}));

test('replay helper failures survive fresh-analysis integrity rejection', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['ReplayIntegrity']);
  const replayDetails = {listDirectory: {'graph-attributes-timeout': 1}};
  const analysisDetails = {readSource: {'graph-attributes-protocol': 1}};
  let hostCalls = 0;
  const result = () => runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    prepare: () => ({}),
    createHost: async () => {
      hostCalls++;
      if (hostCalls === 2) return {nativeFailures: replayDetails, async close() {}};
      let reads = 0;
      return {nativeFailures: {}, async readSource() {
        if (hostCalls === 3 && ++reads > 1) throw Object.assign(Error('private read failure'), {code: 'graph-attributes-protocol'});
        return {fingerprint: 'before', bytes: Buffer.from('x')};
      }, async close() {}};
    },
    verifyInputs: async () => hostCalls === 2 ? false : true,
    analyze: async (_single, host, {onVerifiedInputs}) => {
      await host.readSource('AlphaDir/Core.lua', 64);
      onVerifiedInputs({directories: new Map([['', {valid: true, fingerprint: 'authored'}]]),
        files: new Map(), budget: {retain() {}, check() {}}});
      return {...counts('passed'), failureDetailsByCode: analysisDetails};
    },
  });
  assert.equal((await result()).report.status, 'passed');
  const second = await result();
  assert.equal(second.report.status, 'failed');
  assert.deepEqual(second.report.failureDetailsByCode, {
    ...analysisDetails, listDirectory: {'graph-attributes-timeout': 1},
  });
  const failure = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.deepEqual(failure.failureDetailsByCode, second.report.failureDetailsByCode);
  const batch = JSON.parse(fs.readFileSync(path.join(receipts, 'batch-receipt.json'), 'utf8'));
  assert.deepEqual(batch.failureDetailsByCode, second.report.failureDetailsByCode);
  assert.equal(failure.code, 'grouped-source-unavailable');
}));

test('replay helper failures remain visible when fresh analysis succeeds', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['ReplayRecovered']);
  const replayDetails = {listDirectory: {'graph-attributes-timeout': 1}};
  let hostCalls = 0;
  const run = () => runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    ...seams(() => counts('passed')),
    createHost: async () => ({nativeFailures: ++hostCalls === 2 ? replayDetails : {}, async close() {}}),
    verifyInputs: async () => hostCalls === 2 ? false : true,
  });
  assert.equal((await run()).report.status, 'passed');
  const recovered = await run();
  assert.equal(recovered.report.status, 'passed');
  assert.deepEqual(recovered.report.aggregate.failureDetailsByCode, replayDetails);
  const receipt = JSON.parse(fs.readFileSync(path.join(receipts, groupFileName(0)), 'utf8'));
  assert.deepEqual(receipt.aggregate.failureDetailsByCode, replayDetails);
}));

test('observer setup preserves host-close failure diagnostics', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['ObserverCloseFailure']);
  const observerError = Object.assign(Error('observer setup failed'), {code: 'grouped-receipt'});
  const closeError = Error('graph-analysis-reap');
  const result = await runGroupedSelectedSources({root, request, receiptDirectory: receipts,
    prepare: () => ({}), analyze: async () => {throw Error('Unexpected analysis');},
    createHost: async () => {
      const host = {async close() {throw closeError;}};
      Object.defineProperty(host, 'listDirectory', {get() {throw observerError;}});
      return host;
    },
  });
  assert.equal(result.report.status, 'failed');
  const failure = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.equal(failure.subcode, 'grouped-receipt');
  assert.deepEqual(failure.failureDetailsByCode, {closeHost: {'graph-analysis-reap': 1}});
}));

test('observer setup records every allowlisted cause from an aggregate host-close failure', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['ObserverCloseAggregate']);
  const observerError = Object.assign(Error('observer setup failed'), {code: 'grouped-receipt'});
  const cleanupError = new AggregateError([
    Error('graph-analysis-reap'), Object.assign(Error('graph-attributes-reap'), {code: 'graph-native-attributes'}),
    Object.assign(Error('attributes unavailable'), {subcode: 'graph-attributes-unavailable'}),
  ], 'private cleanup detail');
  const result = await runGroupedSelectedSources({root, request, receiptDirectory: receipts,
    prepare: () => ({}), analyze: async () => {throw Error('Unexpected analysis');},
    createHost: async () => {
      const host = {async close() {throw cleanupError;}};
      Object.defineProperty(host, 'listDirectory', {get() {throw observerError;}});
      return host;
    },
  });
  assert.equal(result.report.status, 'failed');
  const failure = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.equal(failure.subcode, 'grouped-receipt');
  assert.deepEqual(failure.failureDetailsByCode, {closeHost: {
    'graph-analysis-reap': 1, 'graph-attributes-reap': 1, 'graph-attributes-unavailable': 1,
  }});
  assert.equal(JSON.stringify(failure).includes('private cleanup detail'), false);
}));

test('a single-cause AggregateError preserves its fixed group subcode', () => {
  const wrapped = new AggregateError([Object.assign(new Error('graph-attributes-reap'), {code: 'graph-native-attributes'})]);
  assert.equal(groupFailureSubcode(wrapped), 'graph-attributes-reap');
  assert.equal(groupFailureSubcode(new AggregateError([Error('graph-attributes-reap'), Error('graph-attributes-timeout')])), 'unknown');
  const native = Error('graph-analysis-reap');
  const graphPhase = Object.assign(new Error('analysis failed', {cause: native}), {phase: 'traceGraph'});
  assert.equal(groupFailureSubcode(new AggregateError([graphPhase])), 'graph-analysis-reap');
  const reverseOrder = new AggregateError([Object.assign(Error('phase wrapper'), {phase: 'traceGraph', cause: native})]);
  assert.equal(groupFailureSubcode(reverseOrder), 'graph-analysis-reap');
});

test('merged group failure details sum only fixed phase and subcode pairs', () => {
  const left = {...counts('passed'), failureDetailsByCode: {analyzeSource: {'graph-analysis-exit': 1}}};
  const right = {...counts('failed'), failureDetailsByCode: {analyzeSource: {'graph-analysis-exit': 2}}};
  assert.deepEqual(mergeAggregates([left, right]).failureDetailsByCode, {analyzeSource: {'graph-analysis-exit': 3}});
  for (const bad of [{analyzeSource: {'private-label': 1}}, {initializeHost: {'graph-analysis-exit': 1}},
    {analyzeSource: {'graph-analysis-exit': -1}}, {analyzeSource: ['graph-analysis-exit']}]) {
    assert.throws(() => mergeAggregates([{...left, failureDetailsByCode: bad}]), {code: 'grouped-receipt'});
  }
});

test('a replay miss keeps the original per-group deadline for fresh analysis', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['AlphaDir']);
  request.profile.limits = {operationMilliseconds: 100};
  let clock = 0, replay = false, analyzed = 0;
  const beganValues = [];
  const options = {root, request, receiptDirectory: receipts, runtimeId: 'authored-release',
    prepare: () => ({}), now: () => clock,
    async createHost(_root, _context, {now, began}) {
      beganValues.push(began);
      return {async close() {}, checkDeadline() {
        if (now() - began >= 100) throw Object.assign(Error('deadline'), {code: 'SGRAPH0005'});
      }};
    },
    async verifyInputs() {replay = true; clock = 100; return false;},
    async analyze(_single, host, {onVerifiedInputs}) {
      analyzed++; host.checkDeadline();
      onVerifiedInputs({directories: new Map([['', {valid: true, fingerprint: 'authored'}]]),
        files: new Map(), budget: {retain() {}, check() {}}});
      return counts('passed');
    },
  };
  const first = await runGroupedSelectedSources(options);
  assert.equal(first.report.status, 'passed');
  clock = 0;
  const second = await runGroupedSelectedSources(options);
  assert.equal(replay, true);
  assert.deepEqual(beganValues, [0, 0, 0]);
  assert.equal(analyzed, 2);
  assert.equal(second.report.status, 'failed');
  const failed = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.equal(failed.code, 'SGRAPH0005');
}));

test('integrity rejection preserves validated helper failure details without publishing discarded counts', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['AlphaDir']);
  let reads = 0;
  const failureDetailsByCode = {readSource: {'graph-attributes-protocol': 1}};
  const result = await runGroupedSelectedSources({root, request, receiptDirectory: receipts,
    prepare: () => ({}),
    createHost: async () => ({
      async readSource() {
        if (++reads > 1) throw Object.assign(Error('private helper detail'), {code: 'graph-attributes-protocol'});
        return {fingerprint: 'before', bytes: Buffer.from('x')};
      },
      async close() {},
    }),
    analyze: async (_single, host, {onVerifiedInputs}) => {
      await host.readSource('AlphaDir/Core.lua', 64);
      onVerifiedInputs({directories: new Map(), files: new Map(), budget: {retain() {}, check() {}}});
      return {...counts('passed'), failureDetailsByCode};
    },
  });
  assert.equal(result.report.status, 'failed');
  assert.equal(result.report.aggregate, null);
  assert.deepEqual(result.report.failureDetailsByCode, failureDetailsByCode);
  const failed = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.deepEqual(failed.failureDetailsByCode, failureDetailsByCode);
  assert.equal(Object.hasOwn(failed, 'aggregate'), false);
}));

test('a later graph publication failure preserves only its validated trace failure details', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['AlphaDir']);
  const failureDetailsByCode = {analyzeSource: {'graph-analysis-timeout': 1}};
  const result = await runGroupedSelectedSources({root, request, receiptDirectory: receipts,
    prepare: () => ({}), createHost: async () => ({async close() {}}),
    analyze: async () => {throw Object.assign(Error('private publication detail'), {
      phase: 'composeResolution', code: 'SGRAPH0005', failureDetailsByCode,
    });},
  });
  assert.equal(result.report.status, 'failed');
  assert.deepEqual(result.report.failureDetailsByCode, failureDetailsByCode);
  const failed = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.deepEqual(failed.failureDetailsByCode, failureDetailsByCode);
  assert.equal(JSON.stringify(failed).includes('private publication detail'), false);
}));

test('finalization failures retain validated trace details in the failed group and batch', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base), request = requestFor(['AlphaDir']);
  const failureDetailsByCode = {analyzeSource: {'graph-analysis-timeout': 1}};
  const result = await runGroupedSelectedSources({root, request, receiptDirectory: receipts,
    prepare: () => ({}), createHost: async () => ({async close() {}}),
    analyze: async () => {throw Object.assign(Error('Selected-source graph analysis failed.', {
      cause: Object.assign(Error('private publication detail'), {code: 'SGRAPH0005'}),
    }), {phase: 'publishVerifiedInputs', code: 'SGRAPH0005', failureDetailsByCode});},
  });
  assert.equal(result.report.status, 'failed');
  assert.deepEqual(result.report.groupFailuresByCode, {publishVerifiedInputs: {SGRAPH0005: 1}});
  assert.deepEqual(result.report.failureDetailsByCode, failureDetailsByCode);
  const failed = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.equal(failed.phase, 'publishVerifiedInputs');
  assert.deepEqual(failed.failureDetailsByCode, failureDetailsByCode);
  assert.equal(JSON.stringify(failed).includes('private publication detail'), false);
}));

test('merge rejects a later aggregate that adds a fixed-shape key the first one lacks', () => {
  assert.throws(() => mergeAggregates([counts('passed'), {...counts('passed'), extra: 1}]), {code: 'grouped-receipt'});
  assert.throws(() => mergeAggregates([{...counts('passed'), extra: 1}, counts('passed')]), {code: 'grouped-receipt'});
  const different = counts('passed');
  different.languages.lua.analysisDiagnosticsByCode.LUA0004 = 4;
  assert.doesNotThrow(() => mergeAggregates([counts('passed'), different]));
  different.languages.lua.analysisDiagnosticsByCode.PrivateName = 1;
  assert.throws(() => mergeAggregates([different]), {code: 'grouped-receipt'});
});

test('a warnings-only group resumes only while its sources are unchanged and an error group always repeats', () => temporary(async base => {
  const {root, receipts} = emptyInstallation(base);
  for (const [name, lua] of [['Warned', '_G.Other=1\n'], ['Broken', 'local = 1\n']]) {
    fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(path.join(root, name, `${name}_Vanilla.toc`), 'Core.lua\n');
    fs.writeFileSync(path.join(root, name, 'Core.lua'), lua);
  }
  const args = [root, ...profileArgs(profiles(base, ['Warned', 'Broken'])), '--receipt-directory', receipts, '--runtime-id', 'authored-release'];
  const call = () => {
    const result = execute(grouped, args);
    assert.equal(result.status, 1); assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  const first = call();
  assert.deepEqual(first.groups, {total: 2, completed: 2, threw: 0, resumed: 0, passed: 0, incomplete: 1, faulted: 1});
  assert.equal(first.status, 'failed');
  const again = call();
  assert.equal(again.groups.resumed, 1); assert.deepEqual(again.aggregate, first.aggregate);
  fs.writeFileSync(path.join(root, 'Warned', 'Core.lua'), '_G.Other=2\n');
  assert.equal(call().groups.resumed, 0);
}));
