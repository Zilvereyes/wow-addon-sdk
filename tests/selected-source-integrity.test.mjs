import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {observeGroupIntegrity, validIntegrity, sumIntegrity, emptyIntegrity} from '../scripts/selected-source-integrity.mjs';
import {runGroupedSelectedSources} from '../scripts/selected-source-grouped.mjs';
import {createSelectedSourceCounts} from '../scripts/selected-source-accounting.mjs';
import {bindGraphHostBudget, createGraphBudget, graphHostBudget} from '../scripts/selected-source-budget.mjs';
import {createGraphFileHost} from '../scripts/selected-source-native.mjs';
import {context as graphContext} from './selected-source-engine-fixtures.mjs';

function temporary(run) {
  const base = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), 'wow-sdk-integrity-'));
  return Promise.resolve().then(() => run(base)).finally(() => {
    assert.equal(path.dirname(base), path.resolve(os.tmpdir()));
    fs.rmSync(base, {recursive: true, force: true});
  });
}
const nativeError = kind => Object.assign(Error('graph-native-' + kind), {code: 'graph-native-' + kind});
function fixture(base) {
  const root = path.join(base, 'root');
  fs.mkdirSync(path.join(root, 'PrivateAddon'), {recursive: true});
  fs.writeFileSync(path.join(root, 'PrivateAddon', 'PrivateCore.lua'), 'PrivateGlobal=1');
  return root;
}
const read = root => async key => {
  const bytes = fs.readFileSync(path.join(root, key));
  return {bytes, fingerprint: bytes.toString()};
};
const list = root => async key => {
  const entries = fs.readdirSync(path.join(root, key), {withFileTypes: true})
    .map(entry => `${entry.isDirectory() ? 'd' : 'f'}:${entry.name}`).sort();
  return {fingerprint: entries.join('\0'), entries: []};
};

test('a read followed by unchanged bytes yields equal digests and no change', () => temporary(async base => {
  const root = fixture(base), observer = observeGroupIntegrity({readSource: read(root)}, root);
  await observer.host.readSource('PrivateAddon/PrivateCore.lua', 10);
  const summary = await observer.finish();
  assert.equal(summary.filesObserved, 1); assert.equal(summary.changedDuringGroup, 0); assert.equal(summary.hashUnavailable, 0);
  assert.equal(summary.contentDigestBefore, summary.contentDigestAfter);
  assert.equal(summary.phases.readSource.calls, 2); assert.ok(validIntegrity(summary));
}));

test('a source modified after its first read is counted and changes the after digest only', () => temporary(async base => {
  const root = fixture(base), file = path.join(root, 'PrivateAddon', 'PrivateCore.lua');
  const observer = observeGroupIntegrity({readSource: read(root)}, root);
  await observer.host.readSource('PrivateAddon/PrivateCore.lua', 10);
  fs.writeFileSync(file, 'PrivateGlobal=2');
  const summary = await observer.finish();
  assert.equal(summary.changedDuringGroup, 1); assert.notEqual(summary.contentDigestBefore, summary.contentDigestAfter);
}));

test('a source removed after its first read is unavailable, never silently equal', () => temporary(async base => {
  const root = fixture(base), observer = observeGroupIntegrity({readSource: read(root)}, root);
  await observer.host.readSource('PrivateAddon/PrivateCore.lua', 10);
  fs.rmSync(path.join(root, 'PrivateAddon', 'PrivateCore.lua'));
  const summary = await observer.finish();
  assert.equal(summary.hashUnavailable, 1); assert.equal(summary.changedDuringGroup, 0);
  assert.notEqual(summary.contentDigestBefore, summary.contentDigestAfter);
}));

test('native read failures are counted by fixed code per phase and still rethrown unchanged', () => temporary(async base => {
  const root = fixture(base), failure = nativeError('changed'), other = Error('PrivateMessage');
  const host = {readSource: async key => {throw key === 'a.lua' ? failure : other;}, listDirectory: async () => {throw nativeError('io');}};
  const observer = observeGroupIntegrity(host, root);
  await assert.rejects(observer.host.readSource('a.lua', 1), error => error === failure);
  await assert.rejects(observer.host.readSource('b.lua', 1), error => error === other);
  await assert.rejects(observer.host.listDirectory('PrivateAddon'), {code: 'graph-native-io'});
  const summary = await observer.finish();
  assert.deepEqual(summary.phases.readSource.nativeCodes, {'graph-native-changed': 1, other: 1});
  assert.deepEqual(summary.phases.listDirectory.nativeCodes, {'graph-native-io': 1});
  assert.equal(summary.phases.readSource.rejected, 2); assert.equal(summary.phases.readSource.calls, 2);
  assert.equal(JSON.stringify(summary).includes('PrivateMessage'), false);
}));

test('a false source verification is separated into a false report on unchanged bytes and a real change', () => temporary(async base => {
  const root = fixture(base), file = path.join(root, 'PrivateAddon', 'PrivateCore.lua');
  const host = {readSource: read(root), verifySource: async () => false};
  const observer = observeGroupIntegrity(host, root);
  await observer.host.readSource('PrivateAddon/PrivateCore.lua', 10);
  assert.equal(await observer.host.verifySource('PrivateAddon/PrivateCore.lua', 'f', 10), false);
  fs.writeFileSync(file, 'PrivateGlobal=2');
  assert.equal(await observer.host.verifySource('PrivateAddon/PrivateCore.lua', 'f', 10), false);
  const summary = await observer.finish();
  assert.equal(summary.phases.verifySource.calls, 2); assert.equal(summary.phases.verifySource.falseResults, 2);
  assert.equal(summary.phases.verifySource.falseWithoutChange, 1);
}));

test('a false directory verification is separated by an independent name snapshot', () => temporary(async base => {
  const root = fixture(base);
  const host = {listDirectory: list(root), verifyDirectory: async () => false};
  const observer = observeGroupIntegrity(host, root);
  await observer.host.listDirectory('PrivateAddon');
  await observer.host.verifyDirectory('PrivateAddon', 'd');
  fs.writeFileSync(path.join(root, 'PrivateAddon', 'PrivateNew.lua'), '');
  await observer.host.verifyDirectory('PrivateAddon', 'd');
  const summary = await observer.finish();
  assert.equal(summary.phases.verifyDirectory.falseResults, 2); assert.equal(summary.phases.verifyDirectory.falseWithoutChange, 1);
  assert.equal(summary.directoriesObserved, 1);
}));

test('diagnostic probes and final observations always release native handoffs', () => temporary(async base => {
  const root = fixture(base); let released = 0;
  const host = {
    async readSource() {return {bytes: Buffer.from('x'), fingerprint: 'source'};},
    async listDirectory() {return {fingerprint: 'directory', entries: []};},
    async verifySource() {return false;}, async verifyDirectory() {return false;},
    releaseHandoff() {released++;},
  };
  const observer = observeGroupIntegrity(host, root);
  const source = await observer.host.readSource('PrivateAddon/PrivateCore.lua', 4);
  const directory = await observer.host.listDirectory('PrivateAddon');
  host.releaseHandoff(source); host.releaseHandoff(directory); // The normal caller owns these results.
  await observer.host.verifySource('PrivateAddon/PrivateCore.lua', 'source', 4);
  await observer.host.verifyDirectory('PrivateAddon', 'directory');
  await observer.finish();
  assert.equal(released, 6);
}));

test('native changed evidence is counted separately from unavailable observations', () => temporary(async base => {
  const root = fixture(base), native = await createGraphFileHost(root, graphContext(), {inspectorFactory: null, transientHandoffs: true});
  try {
    const observer = observeGroupIntegrity(native, root);
    const source = await observer.host.readSource(path.join('PrivateAddon', 'PrivateCore.lua'), 4 * 1024 * 1024);
    native.releaseHandoff(source);
    const listing = await observer.host.listDirectory('PrivateAddon'); native.releaseHandoff(listing);
    fs.writeFileSync(path.join(root, 'PrivateAddon', 'PrivateCore.lua'), 'PrivateGlobal=2');
    const summary = await observer.finish();
    assert.equal(summary.hashUnavailable, 0); assert.equal(summary.changedDuringGroup, 1);
    assert.equal(summary.directoriesUnavailable, 0); assert.equal(summary.directoriesChangedDuringGroup, 0);
  } finally {await native.close();}
}));

test('ancestor-only directory mutation leaves descendant source and directory observations unavailable', () => temporary(async base => {
  const root = fixture(base), native = await createGraphFileHost(root, graphContext(), {inspectorFactory: null, transientHandoffs: true});
  try {
    const observer = observeGroupIntegrity(native, root);
    const sourcePath = path.join('PrivateAddon', 'PrivateCore.lua');
    const rootDirectory = await observer.host.listDirectory(''); native.releaseHandoff(rootDirectory);
    const source = await observer.host.readSource(sourcePath, 4 * 1024 * 1024); native.releaseHandoff(source);
    const directory = await observer.host.listDirectory('PrivateAddon'); native.releaseHandoff(directory);
    fs.mkdirSync(path.join(root, 'UnrelatedAddon'));
    const summary = await observer.finish();
    assert.equal(summary.hashUnavailable, 1); assert.equal(summary.changedDuringGroup, 0);
    assert.equal(summary.directoriesObserved, 2);
    assert.equal(summary.directoriesUnavailable, 1);
    assert.equal(summary.directoriesChangedDuringGroup, 1); // The observed root listing itself changed.
    assert.ok(validIntegrity(summary));
  } finally {await native.close();}
}));

test('transient native verification failures are unavailable, not source or directory changes', () => temporary(async base => {
  const root = fixture(base); let failStat = false, failListing = false;
  const io = {...fs,
    lstatSync(target, ...args) {
      if (failStat) {failStat = false; throw Object.assign(Error('transient stat failure'), {code: 'EACCES'});}
      return fs.lstatSync(target, ...args);
    },
    opendirSync(target, ...args) {
      if (failListing) {failListing = false; throw Object.assign(Error('transient listing failure'), {code: 'EACCES'});}
      return fs.opendirSync(target, ...args);
    },
  };
  const native = await createGraphFileHost(root, graphContext(), {inspectorFactory: null, transientHandoffs: true, io});
  try {
    const observer = observeGroupIntegrity(native, root);
    const sourcePath = path.join('PrivateAddon', 'PrivateCore.lua');
    const source = await observer.host.readSource(sourcePath, 4 * 1024 * 1024); native.releaseHandoff(source);
    const directory = await observer.host.listDirectory('PrivateAddon'); native.releaseHandoff(directory);
    failStat = true;
    assert.equal(await observer.host.verifySource(sourcePath, source.fingerprint, 4 * 1024 * 1024), false);
    failListing = true;
    assert.equal(await observer.host.verifyDirectory('PrivateAddon', directory.fingerprint), false);
    const summary = await observer.finish();
    assert.equal(summary.changedDuringGroup, 0); assert.equal(summary.hashUnavailable, 0);
    assert.equal(summary.directoriesChangedDuringGroup, 0); assert.equal(summary.directoriesUnavailable, 0);
  } finally {await native.close();}
}));

test('budget-denied finalization keeps bounded integrity counts and marks outstanding observations unavailable', () => temporary(async base => {
  const root = fixture(base), context = graphContext();
  const budget = createGraphBudget(context, {accountContext: false});
  const host = {async readSource() {return {fingerprint: 'source'};}};
  bindGraphHostBudget(host, budget, context);
  const observer = observeGroupIntegrity(host, root, context);
  await observer.host.readSource('PrivateAddon/PrivateCore.lua', 64);
  budget.retain(context.request.profile.limits.retainedRecords - budget.metrics().retainedRecords, 0);
  const summary = await observer.finish();
  assert.ok(validIntegrity(summary));
  assert.equal(summary.filesObserved, 1); assert.equal(summary.hashUnavailable, 1);
  assert.equal(summary.directoriesObserved, 0); assert.equal(summary.phases.readSource.calls, 1);
}));

test('observer construction failure closes the newly created native host', () => temporary(async base => {
  const root = fixture(base), receipts = path.join(base, 'receipts'), context = graphContext(); fs.mkdirSync(receipts);
  const budget = createGraphBudget(context, {accountContext: false});
  budget.retain(context.request.profile.limits.retainedRecords, 0);
  let closed = 0, analyzed = 0;
  const result = await runGroupedSelectedSources({root, request: {profile: {schemaVersion: 1, id: 'authored/grouped', addons: [
    {logicalAddonId: 'private/addon', directory: 'PrivateAddon', addonBaseName: 'PrivateAddon', tocPaths: ['PrivateAddon/PrivateAddon.toc']}]}},
    receiptDirectory: receipts, runtimeId: 'integrity-construction-test', prepare: () => context,
    createHost: async (_root, selectedContext) => {
      const host = {async close() {closed++;}};
      bindGraphHostBudget(host, budget, selectedContext);
      return host;
    }, analyze: async () => {analyzed++; return {...createSelectedSourceCounts(), status: 'passed', completeUnderPolicy: true};}});
  assert.equal(result.report.status, 'failed'); assert.equal(closed, 1); assert.equal(analyzed, 0);
}));

test('a true verification is not a false report, wrapping keeps host results, and finish runs once', () => temporary(async base => {
  const root = fixture(base), reader = read(root);
  const observer = observeGroupIntegrity({readSource: async key => reader(key), verifySource: async () => true, other: () => 7}, root);
  const result = await observer.host.readSource('PrivateAddon/PrivateCore.lua', 10);
  assert.equal(result.fingerprint, 'PrivateGlobal=1');
  assert.equal(await observer.host.verifySource('PrivateAddon/PrivateCore.lua', 'f', 10), true);
  assert.equal(observer.host.other(), 7);
  const summary = await observer.finish();
  assert.equal(summary.phases.verifySource.falseResults, 0); await assert.rejects(observer.finish(), /already finished/u);
}));

test('the observer keeps the native host bound to the same graph budget', () => temporary(async base => {
  const root = fixture(base), context = graphContext(), host = {async readSource() {return {bytes: Buffer.from('x'), fingerprint: 'x'};}};
  const budget = createGraphBudget(context, {accountContext: false});
  bindGraphHostBudget(host, budget, context);
  const observer = observeGroupIntegrity(host, root, context);
  assert.equal(graphHostBudget(observer.host, context), budget);
  const before = budget.metrics();
  await observer.host.readSource('PrivateAddon/PrivateCore.lua', 64);
  assert.ok(budget.metrics().retainedRecords > before.retainedRecords);
  await observer.finish();
  assert.equal(budget.metrics().retainedRecords, before.retainedRecords - 2);
  assert.equal(budget.metrics().retainedStringUnits, before.retainedStringUnits);
}));

test('both observer reads preserve the native source byte limit', () => temporary(async base => {
  const root = fixture(base), limits = [];
  const host = {async readSource(_key, maximumBytes) {
    limits.push(maximumBytes);
    return {bytes: Buffer.from('x'), fingerprint: 'x'};
  }};
  const observer = observeGroupIntegrity(host, root);
  await observer.host.readSource('PrivateAddon/PrivateCore.lua', 64);
  await observer.finish();
  assert.deepEqual(limits, [64, 64]);
}));

test('summary validation rejects extra keys, bad digests and non-count values; sums add counts only', () => {
  const good = emptyIntegrity();
  assert.ok(validIntegrity(good));
  for (const bad of [{...good, path: 'PrivateAddon'}, {...good, contentDigestBefore: 'x'}, {...good, filesObserved: -1},
    {...good, phases: {...good.phases, readSource: {...good.phases.readSource, nativeCodes: {'Private Name': 1}}}},
    {...good, phases: {...good.phases, extra: {}}}, null, []]) assert.equal(validIntegrity(bad), false);
  for (const code of ['graph-native-identity', 'graph-native-ambiguous', 'graph-native-unsupported', 'graph-native-missing', 'graph-native-blocked']) {
    const observed = emptyIntegrity(); observed.phases.readSource.nativeCodes[code] = 1;
    assert.ok(validIntegrity(observed), code);
  }
  const a = emptyIntegrity(), b = emptyIntegrity();
  a.filesObserved = 2; b.filesObserved = 3; b.changedDuringGroup = 1; b.phases.readSource.nativeCodes['graph-native-io'] = 4;
  const total = sumIntegrity([a, b]);
  assert.equal(total.filesObserved, 5); assert.equal(total.groupsWithChange, 1); assert.equal(total.phases.readSource.nativeCodes['graph-native-io'], 4);
  assert.equal('contentDigestBefore' in total, false);
  const overflow = (field, phaseField) => {
    const first = emptyIntegrity(), second = emptyIntegrity();
    if (phaseField === 'calls') first.phases.readSource.calls = Number.MAX_SAFE_INTEGER;
    else if (phaseField === 'nativeCodes') first.phases.readSource.nativeCodes['graph-native-io'] = Number.MAX_SAFE_INTEGER;
    else first[field] = Number.MAX_SAFE_INTEGER;
    if (phaseField === 'calls') second.phases.readSource.calls = 1;
    else if (phaseField === 'nativeCodes') second.phases.readSource.nativeCodes['graph-native-io'] = 1;
    else second[field] = 1;
    assert.throws(() => sumIntegrity([first, second]), {code: 'grouped-integrity'});
  };
  overflow('filesObserved'); overflow('directoriesUnavailable');
  overflow(null, 'calls'); overflow(null, 'nativeCodes');
});

test('the runner stores the summary in each group receipt, sums it into the batch and repeats receipts without one', () => temporary(async base => {
  const root = fixture(base), receipts = path.join(base, 'receipts'); fs.mkdirSync(receipts);
  fs.mkdirSync(path.join(root, 'PrivateOther')); fs.writeFileSync(path.join(root, 'PrivateOther', 'PrivateOther.toc'), 'PrivateCore.lua\n');
  const request = {profile: {schemaVersion: 1, id: 'authored/grouped', addons: ['PrivateAddon', 'PrivateOther'].map(name =>
    ({logicalAddonId: `private/${name}`, directory: name, addonBaseName: name, tocPaths: [`${name}/${name}.toc`]}))}, luaInputProfile: 'bounded'};
  let analyses = 0;
  const clock = (() => {let t = 0; return () => (t += 5);})();
  const run = () => runGroupedSelectedSources({root, request, receiptDirectory: receipts, runtimeId: 'integrity-test', prepare: () => ({}),
    createHost: async () => ({readSource: read(root), async close() {}}), verifyInputs: async () => true, now: clock,
    analyze: async (_single, host, {onVerifiedInputs}) => {
      analyses++; await host.readSource('PrivateAddon/PrivateCore.lua', 10);
      onVerifiedInputs({directories: new Map([['', {valid: true, fingerprint: 'd'}]]),
        files: new Map([['PrivateAddon/PrivateCore.lua', {valid: true, fingerprint: 'f',
          integrity: {matching: 1, changed: 0, verificationFailures: 0}}]]), budget: {retain() {}, check() {}}});
      return {...createSelectedSourceCounts(), status: 'passed', completeUnderPolicy: true};
    }});
  const first = await run();
  assert.equal(first.report.status, 'passed', JSON.stringify(first.report));
  assert.equal(first.report.integrity.filesObserved, 2); assert.equal(first.report.integrity.phases.readSource.calls, 4);
  assert.equal(first.report.integrity.groupsWithChange, 0);
  const receipt = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.json'), 'utf8'));
  assert.ok(validIntegrity(receipt.integrity));
  for (const text of [JSON.stringify(first.report), JSON.stringify(receipt)]) for (const secret of ['PrivateAddon', 'PrivateCore', 'PrivateOther', root]) assert.equal(text.includes(secret), false);
  const before = analyses; await run(); assert.equal(analyses, before); // Both valid receipts are reused.
  delete receipt.integrity; fs.writeFileSync(path.join(receipts, 'group-0001.json'), JSON.stringify(receipt));
  await run(); assert.equal(analyses, before + 1); // Only the group whose receipt lost its summary repeats.
}));

test('failed groups retain integrity evidence in their receipt and batch totals', () => temporary(async base => {
  const root = fixture(base), receipts = path.join(base, 'receipts'), file = path.join(root, 'PrivateAddon', 'PrivateCore.lua');
  fs.mkdirSync(receipts);
  const request = {profile: {schemaVersion: 1, id: 'authored/grouped', addons: [{logicalAddonId: 'private/addon',
    directory: 'PrivateAddon', addonBaseName: 'PrivateAddon', tocPaths: ['PrivateAddon/PrivateAddon.toc']}]}, luaInputProfile: 'bounded'};
  const result = await runGroupedSelectedSources({root, request, receiptDirectory: receipts, prepare: () => ({}),
    createHost: async () => ({readSource: read(root)}), analyze: async (_single, host) => {
      await host.readSource('PrivateAddon/PrivateCore.lua', 64);
      fs.writeFileSync(file, 'PrivateGlobal=2');
      throw Error('authored analysis failure');
    }});
  assert.equal(result.report.status, 'failed');
  assert.equal(result.report.integrity.changedDuringGroup, 1);
  const failed = JSON.parse(fs.readFileSync(path.join(receipts, 'group-0001.failed.json'), 'utf8'));
  assert.equal(failed.integrity.changedDuringGroup, 1);
}));

