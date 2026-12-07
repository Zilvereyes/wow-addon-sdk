import {test} from 'node:test';
import assert from 'node:assert/strict';
import {traceSelectedSources} from '../scripts/selected-source-engine.mjs';
import {createGraphBudget, bindGraphHostBudget} from '../scripts/selected-source-budget.mjs';
import {emptyGraphCalls} from '../scripts/selected-source-analysis.mjs';
import {composeGraphResolution} from '../scripts/selected-source-resolution.mjs';
import {buildSelectedSourceAggregate} from '../scripts/selected-source-accounting.mjs';
import {context, memoryHost, simple, slash} from './selected-source-engine-fixtures.mjs';

test('shared graph budget denies before allocation and rolls back rejected owned copies', () => {
  let now = 0; const p = context(input => input.profile.limits = {retainedRecords: 12, retainedStringUnits: 20, readBytes: 10});
  const budget = createGraphBudget(p, {now: () => now, accountContext: false});
  const owned = budget.copy({values: ['same', 'same']}); assert.deepEqual(owned, {values: ['same', 'same']});
  const before = budget.metrics(); assert.throws(() => budget.copy({values: ['x'.repeat(21)]}), error => error.code === 'SGRAPH0005');
  assert.deepEqual(budget.metrics(), before);
  assert.throws(() => budget.copy({['x'.repeat(21)]: ''}), error => error.code === 'SGRAPH0005');
  assert.deepEqual(budget.metrics(), before);
  budget.use('readBytes', 10); assert.throws(() => budget.use('readBytes', 1), error => error.code === 'SGRAPH0005');
  now = 900000; assert.throws(() => budget.check(), error => error.code === 'SGRAPH0005');
});

test('rejecting a copied projection returns only its own debit after cache reclamation', () => {
  const prepared = context(input => {input.profile.limits = {retainedRecords: 4, retainedStringUnits: 32};});
  const budget = createGraphBudget(prepared, {accountContext: false});
  budget.retain(3, 7);
  let reclaims = 0;
  const rejected = new Error('Authored projection rejected.');
  assert.throws(() => budget.copy([{child: {}}], () => {
    reclaims++; budget.release('retainedRecords', 2); budget.release('retainedStringUnits', 4);
  }, owned => {
    assert.deepEqual(owned, [{child: {}}]);
    throw rejected;
  }), error => error === rejected);
  assert.equal(reclaims, 1);
  assert.equal(budget.metrics().retainedRecords, 1);
  assert.equal(budget.metrics().retainedStringUnits, 3);
});

test('discarded engine directory copies return their own retention charges', async () => {
  async function reject(early) {
    const prepared = context(), budget = createGraphBudget(prepared);
    const fixture = memoryHost({}, host => {
      host.listDirectory = async () => ({fingerprint: early ? false : 'authored',
        entries: [{name: 'NotAValidEntry', kind: 'invalid', reparsePoint: false}]});
    });
    bindGraphHostBudget(fixture.host, budget, prepared);
    const trace = await traceSelectedSources(prepared, fixture.host);
    assert.equal(trace.directories.size, 0);
    assert.ok(trace.issues.some(issue => issue.code === 'SGRAPH0007'));
    assert.equal(fixture.closes, 1);
    return {metrics: budget.metrics(), issues: trace.issues};
  }
  assert.deepEqual(await reject(false), await reject(true));
});

test('discarded engine analysis copies return their own retention charges', async () => {
  async function reject(early) {
    const tocPath = 'Demo/Demo_Vanilla.toc';
    const prepared = context(input => {input.profile.addons[0].tocPaths = [tocPath];});
    const budget = createGraphBudget(prepared);
    const fixture = memoryHost({[tocPath]: 'Main.lua', 'Demo/Main.lua': 'One=1; Two=2'}, host => {
      const analyze = host.analyze;
      host.analyze = async input => {
        const reply = await analyze(input);
        if (input.language === 'lua') {
          reply.result.result.declarations.at(-1).source.file = 'Wrong.lua';
          if (early) reply.unexpected = true;
        }
        return reply;
      };
    });
    bindGraphHostBudget(fixture.host, budget, prepared);
    const trace = await traceSelectedSources(prepared, fixture.host);
    assert.equal(trace.analyses.length, 1);
    assert.equal(trace.groups[0].resolutionEligible, false);
    assert.ok(trace.issues.some(issue => issue.code === 'SGRAPH0007'));
    assert.equal(fixture.closes, 1);
    return {metrics: budget.metrics(), issues: trace.issues};
  }
  assert.deepEqual(await reject(false), await reject(true));
});

test('traversal-only directory rows yield their budget before final integrity checks', async () => {
  async function run(padding, changed = false) {
    const prepared = context(), budget = createGraphBudget(prepared);
    const files = simple();
    for (let index = 0; index < padding; index++) files['Demo/AuthoredExtra' + index + '.txt'] = '';
    const beforeIntegrity = [];
    const fixture = memoryHost(files, host => {
      const verifySource = host.verifySource, verifyDirectory = host.verifyDirectory;
      host.verifySource = async (...args) => {
        if (beforeIntegrity.length === 0) beforeIntegrity.push(budget.metrics());
        return verifySource(...args);
      };
      host.verifyDirectory = async (key, fingerprint) =>
        changed && key === 'Demo' ? false : verifyDirectory(key, fingerprint);
    });
    bindGraphHostBudget(fixture.host, budget, prepared);
    const trace = await traceSelectedSources(prepared, fixture.host);
    assert.equal(fixture.closes, 1);
    assert.equal(beforeIntegrity.length, 1);
    return {trace, beforeIntegrity: beforeIntegrity[0], afterIntegrity: budget.metrics()};
  }
  const small = await run(0), padded = await run(128);
  assert.deepEqual(padded.beforeIntegrity, small.beforeIntegrity);
  assert.deepEqual(padded.afterIntegrity, small.afterIntegrity);
  assert.deepEqual(padded.trace.analyses, small.trace.analyses);
  assert.deepEqual(padded.trace.occurrences, small.trace.occurrences);
  assert.equal(padded.trace.discovery.entriesVisited - small.trace.discovery.entriesVisited, 128);
  assert.ok(padded.trace.groups.every(group => group.resolutionEligible));
  const changed = await run(128, true);
  assert.equal(changed.trace.directories.get('Demo').valid, false);
  assert.equal(changed.trace.discovery.complete, false);
  assert.ok(changed.trace.issues.some(issue => issue.code === 'SGRAPH0006'));
  assert.ok(changed.trace.groups.every(group => !group.resolutionEligible));
});

test('actual selected graph traverses depth-first, retains duplicates and reuses only identical analyses', async () => {
  const fixture = memoryHost(simple());
  const trace = await traceSelectedSources(context(), fixture.host);
  assert.equal(fixture.closes, 1);
  assert.deepEqual(fixture.reads, ['Demo/Demo_Vanilla.toc', 'Demo/Demo_Mainline.toc', 'Demo/View.xml', 'Demo/Child.xml', 'Demo/Core.lua']);
  assert.equal(trace.groups[0].graphComplete, true);
  assert.deepEqual(trace.occurrences.map(row => [row.kind, slash(row.sourcePath)]), [
    ['file', 'Demo/Demo_Vanilla.toc'], ['file', 'Demo/View.xml'], ['file', 'Demo/Child.xml'],
    ['inline-chunk', 'Demo/Child.xml'], ['inline-chunk', 'Demo/View.xml'], ['file', 'Demo/Core.lua'],
    ['file', 'Demo/Core.lua'], ['file', 'Demo/Core.lua'],
  ]);
  assert.deepEqual(trace.occurrences.filter(row => slash(row.sourcePath).endsWith('/Core.lua')).map(row => row.reuse), ['invoked', 'reused', 'reused']);
  assert.equal(trace.analyses.length, 5);
  assert.equal(fixture.calls.filter(row => row.language === 'lua').length, 1);
  assert.deepEqual(trace.guardEvaluations.map(row => row.evaluation.availability), Array(5).fill('active'));
  assert.equal(trace.references.length, 5);
});

test('unknown and false guards retain original issues even on empty targets, without reading inactive paths', async () => {
  const files = simple(); files['Demo/Demo_Vanilla.toc'] = 'Empty.lua [AllowLoadTextLocale enUS]\nBad$[Unknown].lua [AllowLoadGameType other]';
  files['Demo/Empty.lua'] = '-- no declaration';
  const fixture = memoryHost(files);
  const trace = await traceSelectedSources(context(input => input.conditionPolicy.rules = input.conditionPolicy.rules.filter(row => row.name !== 'AllowLoadTextLocale')), fixture.host);
  assert.equal(trace.groups[0].analysisComplete, false);
  assert.equal(trace.guardEvaluations[0].evaluation.availability, 'unknown');
  assert.deepEqual(trace.guardEvaluations[0].evaluation.issues.map(row => row.code), ['CONDEVAL0003']);
  assert.equal(trace.references[0].targetValue, 'Empty.lua');
  assert.equal(trace.analyses.find(row => row.result.language === 'lua').result.result.declarations.length, 0);
  assert.ok(!fixture.reads.some(name => name.includes('Bad')));
  assert.equal(trace.references[1].status, 'inactive');
});

test('ancestor cycles stop at the original occurrence while a diamond retains ordinary repeated paths', async () => {
  const cyclic = simple(); cyclic['Demo/View.xml'] = '<Ui><Include file="Child.xml"/></Ui>';
  cyclic['Demo/Child.xml'] = '<Ui><Include file="../Demo/View.xml"/></Ui>';
  const first = memoryHost(cyclic), stopped = await traceSelectedSources(context(), first.host);
  const cycle = stopped.references.find(row => row.status === 'cycle');
  assert.ok(cycle); assert.equal(slash(cycle.targetSourcePath), 'Demo/View.xml');
  assert.equal(stopped.occurrences[cycle.cycleAncestorOccurrenceId].sourcePath, cycle.targetSourcePath);
  assert.equal(stopped.groups[0].resolutionEligible, false);
  assert.equal(first.calls.filter(row => row.language === 'xml').length, 2);
  const diamond = simple(); diamond['Demo/View.xml'] = '<Ui><Include file="Left.xml"/><Include file="Right.xml"/></Ui>';
  diamond['Demo/Left.xml'] = diamond['Demo/Right.xml'] = '<Ui><Include file="Shared.xml"/></Ui>';
  diamond['Demo/Shared.xml'] = '<Ui><Script file="Core.lua"/></Ui>';
  const second = memoryHost(diamond), traced = await traceSelectedSources(context(), second.host);
  assert.equal(traced.references.some(row => row.status === 'cycle'), false);
  const copies = traced.occurrences.filter(row => slash(row.sourcePath) === 'Demo/Shared.xml');
  assert.equal(copies.length, 2); assert.equal(copies[0].analysisId, copies[1].analysisId);
  assert.deepEqual(copies.map(row => row.reuse), ['invoked', 'reused']);
  assert.equal(second.calls.filter(row => slash(row.sourcePath) === 'Demo/Shared.xml').length, 1);
});

test('exact logical association scopes cached analyses and late shared-source changes invalidate every consumer', async () => {
  const input = context(row => {
    const original = row.profile.addons[0]; original.logicalAddonId = '__proto__';
    row.profile.addons.push({...structuredClone(original), logicalAddonId: 'x:α'},
      {logicalAddonId: 'independent', directory: 'Independent', addonBaseName: 'Independent', tocPaths: ['Independent/Independent_Vanilla.toc']});
  });
  const files = {...simple(), 'Independent/Independent_Vanilla.toc': 'Unique.lua', 'Independent/Unique.lua': 'Independent=1'};
  const fixture = memoryHost(files, (host, values) => {
    const verify = host.verifySource;
    host.verifySource = async (...args) => {if (slash(args[0]) === 'Demo/Core.lua') values.set('Demo/Core.lua', 'Changed=1'); return verify(...args);};
  });
  const trace = await traceSelectedSources(input, fixture.host);
  assert.deepEqual(fixture.calls.filter(row => slash(row.sourcePath) === 'Demo/Core.lua').map(row => row.addonId), ['__proto__', 'x:α']);
  assert.equal(fixture.reads.filter(name => name === 'Demo/Core.lua').length, 1);
  assert.deepEqual(trace.groups.map(row => row.resolutionEligible), [false, false, true]);
  const failed = [...trace.files.values()].find(row => slash(row.sourcePath) === 'Demo/Core.lua');
  assert.equal(failed.verdict, null); assert.equal(failed.integrity.verificationFailures, 1);
});

test('late corrupted provider association blocks that entire group without invalidating an independent valid request', async () => {
  const input = context(row => row.profile.addons.push({...structuredClone(row.profile.addons[0]), logicalAddonId: 'bad'}));
  const fixture = memoryHost(simple(), host => {
    const analyze = host.analyze;
    host.analyze = async request => {const reply = await analyze(request);
      if (request.addonId === 'bad' && request.language === 'lua') reply.result.result.declarations[0].addonId = 'wrong'; return reply;};
  });
  const trace = await traceSelectedSources(input, fixture.host);
  assert.deepEqual(trace.groups.map(row => row.resolutionEligible), [true, false]);
  assert.equal(trace.issues.some(row => row.code === 'SGRAPH0007' && row.logicalAddonId === 'bad'), true);
  const source = [...trace.files.values()].find(row => slash(row.sourcePath) === 'Demo/Core.lua');
  assert.equal(source.verdict, true); assert.equal(source.unknownStages > 0, true);
  assert.equal(trace.analyses.some(row => row.result.language === 'lua' && row.result.result.declarations.some(declaration => declaration.addonId === 'wrong')), false);
});

test('depth/analysis denial precedes descendant content reads and cache eviction does not invent parser calls', async () => {
  for (const limits of [{graphDepth: 1}, {analysisRecords: 2}, {occurrences: 1}]) {
    const fixture = memoryHost(simple()), trace = await traceSelectedSources(context(row => row.profile.limits = limits), fixture.host);
    assert.equal(trace.groups[0].resolutionEligible, false); assert.equal(trace.issues.some(row => row.code === 'SGRAPH0005'), true);
    assert.deepEqual(fixture.reads, ['Demo/Demo_Vanilla.toc', 'Demo/Demo_Mainline.toc']);
  }
  const fixture = memoryHost(simple()), trace = await traceSelectedSources(context(row => row.profile.limits = {textCacheBytes: 256}), fixture.host);
  assert.equal(trace.groups[0].resolutionEligible, true); assert.equal(trace.analyses.length, 5);
  assert.ok(fixture.reads.filter(name => name === 'Demo/Demo_Vanilla.toc').length > 1,
    'eviction must force a source reread');
  assert.equal(fixture.calls.filter(row => row.language === 'lua').length, 1);
  assert.equal(trace.budget.metrics().textCacheBytes, 0);
});

test('fresh failed requests consume the analysis cap and initial budget denial still closes the host', async () => {
  const files = simple(); files['Demo/Demo_Vanilla.toc'] = 'Core.lua\nCore.lua';
  const fixture = memoryHost(files, host => {const analyze = host.analyze;
    host.analyze = request => request.language === 'lua' ? Promise.reject(Error('graph-analysis-exit')) : analyze(request);});
  const trace = await traceSelectedSources(context(row => {row.profile.addons[0].tocPaths = ['Demo/Demo_Vanilla.toc']; row.profile.limits = {analysisRecords: 2};}), fixture.host);
  const source = [...trace.files.values()].find(row => row.language === 'lua');
  assert.equal(source.submitted, 1); assert.equal(source.failed, 1); assert.equal(source.unknownStages, 1);
  assert.equal(trace.budget.metrics().analysisRecords, 2); assert.equal(trace.groups[0].resolutionEligible, false);
  const denied = memoryHost(simple());
  const result = await traceSelectedSources(context(row => row.profile.limits = {retainedRecords: 1}), denied.host);
  assert.equal(result.fatal, 'resource');
  assert.equal(denied.closes, 1); assert.deepEqual(denied.reads, []);
  const constructorDenied = memoryHost(simple());
  await assert.rejects(traceSelectedSources(context(row => row.profile.limits = {retainedStringUnits: 1}), constructorDenied.host), error => error.code === 'SGRAPH0005');
  assert.equal(constructorDenied.closes, 1); assert.deepEqual(constructorDenied.reads, []);
});

test('verified resource/backend receipts stay distinct from crashes and never grant syntax credit', async () => {
  for (const kind of ['resource', 'backend', 'exit']) {
    const files = simple(); files['Demo/Demo_Vanilla.toc'] = 'View.xml';
    const fixture = memoryHost(files, host => {const analyze = host.analyze;
      host.analyze = request => {
        if (request.language !== 'xml') return analyze(request);
        const calls = emptyGraphCalls(); calls.parseXml = {invoked: 1, returned: 1}; calls.analyzeXml.invoked = 1;
        throw Object.assign(Error(`graph-analysis-${kind}`), {confirmedApiCalls: calls});
      };});
    const trace = await traceSelectedSources(context(), fixture.host), source = [...trace.files.values()].find(row => row.language === 'xml');
    assert.equal(source.submitted, 1); assert.equal(source.failed, 1); assert.equal(source.verdict, null);
    assert.equal(source.failures.has(kind === 'exit' ? 'worker' : kind), true);
    assert.equal(source.unknownStages, kind === 'exit' ? 1 : 0);
    assert.equal(source.failedCalls.length, kind === 'exit' ? 0 : 1);
    assert.equal(trace.groups[0].resolutionEligible, false);
  }
});

test('discovery skips version-control directories without listing them or marking discovery incomplete', async () => {
  async function run(folder) {
    const files = simple();
    files[`Demo/${folder}/objects/ab/Packed.lua`] = 'Packed=1';
    files[`Demo/${folder}/Mirror.toc`] = 'Packed.lua';
    files[`Demo/${folder}/Mirror.xml`] = '<Ui/>';
    const listed = [];
    const fixture = memoryHost(files, host => {
      const listDirectory = host.listDirectory;
      host.listDirectory = async name => {
        listed.push(slash(name));
        // Authored churn: a directory under this folder vanishes while it is being listed.
        if (slash(name).startsWith(`Demo/${folder}`)) throw Object.assign(Error('authored vanished directory'), {code: 'ENOENT'});
        return listDirectory(name);
      };
    });
    const trace = await traceSelectedSources(context(), fixture.host);
    assert.equal(fixture.closes, 1);
    return {trace, listed};
  }
  for (const folder of ['.git', '.GIT', '.svn', '.hg']) {
    const {trace, listed} = await run(folder);
    assert.equal(trace.discovery.complete, true, folder);
    assert.equal(trace.discovery.excludedVcsDirectories, 1, folder);
    assert.ok(!listed.some(name => name.startsWith(`Demo/${folder}`)), folder);
    assert.ok(!trace.issues.some(issue => issue.code === 'SGRAPH0006'), folder);
    assert.deepEqual(trace.discovery.found, {toc: 2, lua: 3, xml: 2}, folder);
    assert.ok(trace.groups.every(group => group.resolutionEligible), folder);
  }
  const control = await run('gitstuff');
  assert.equal(control.trace.discovery.excludedVcsDirectories, 0);
  assert.equal(control.trace.discovery.complete, false);
  assert.ok(control.trace.issues.some(issue => issue.code === 'SGRAPH0006'));
});

test('explicit references into a version-control directory are still resolved and analyzed', async () => {
  const files = simple();
  files['Demo/Demo_Vanilla.toc'] = '.git/Inside.lua';
  files['Demo/.git/Inside.lua'] = 'Inside=1';
  const fixture = memoryHost(files);
  const trace = await traceSelectedSources(context(), fixture.host);
  assert.equal(fixture.closes, 1);
  assert.equal(trace.discovery.excludedVcsDirectories, 1);
  assert.equal(trace.discovery.complete, true);
  assert.ok(fixture.reads.includes('Demo/.git/Inside.lua'));
  assert.ok(trace.occurrences.some(row => slash(row.sourcePath) === 'Demo/.git/Inside.lua'));
  assert.equal(trace.discovery.found.lua, 3);
});

test('a Lua file reached through Include is analyzed in order like the same Script target', async () => {
  async function run(element, policy) {
    const files = simple();
    files['Demo/Demo_Vanilla.toc'] = 'View.xml\nCore.lua';
    files['Demo/View.xml'] = `<Ui><${element} file="First.lua"/><Include file="Child.xml"/></Ui>`;
    files['Demo/First.lua'] = 'First=1';
    const fixture = memoryHost(files);
    const trace = await traceSelectedSources(context(input => {
      if (policy) input.profile.pathPolicy.includeTargets = policy;
    }), fixture.host);
    assert.equal(fixture.closes, 1);
    return {trace, reads: fixture.reads, order: trace.occurrences.map(row => [row.kind, slash(row.sourcePath)])};
  }
  const script = await run('Script'), include = await run('Include', 'xml-and-lua');
  assert.deepEqual(include.order, script.order);
  assert.deepEqual(include.reads, script.reads);
  assert.deepEqual(include.trace.issues, []);
  assert.equal(include.trace.groups[0].graphComplete, true);
  assert.equal(include.trace.groups[0].resolutionEligible, true);
  const strict = await run('Include');
  assert.ok(!strict.reads.includes('Demo/First.lua'));
  assert.deepEqual(strict.trace.issues.map(issue => issue.code), ['SGRAPH0002']);
  assert.equal(strict.trace.groups[0].resolutionEligible, false);
});

test('AddOn-root fallback resolves and analyzes XML targets in order and counts each one', async () => {
  async function run(policy, alter = () => {}) {
    const files = simple();
    files['Demo/Demo_Vanilla.toc'] = 'Deep\\Er\\View.xml';
    files['Demo/Deep/Er/View.xml'] = '<Ui><Script file="Lib\\First.lua"/><Include file="Lib\\Part.xml"/><Script file="Near.lua"/></Ui>';
    files['Demo/Deep/Er/Near.lua'] = 'Near=1'; files['Demo/Near.lua'] = 'Wrong=1';
    files['Demo/Lib/First.lua'] = 'First=1'; files['Demo/Lib/Part.xml'] = '<Ui><Script file="Last.lua"/></Ui>'; files['Demo/Lib/Last.lua'] = 'Last=1';
    alter(files);
    const prepared = context(input => {if (policy) input.profile.pathPolicy.xmlReferenceFallback = policy;});
    const fixture = memoryHost(files), trace = await traceSelectedSources(prepared, fixture.host);
    assert.equal(fixture.closes, 1);
    const aggregate = buildSelectedSourceAggregate(prepared, trace, composeGraphResolution(prepared, trace));
    return {trace, graph: aggregate.graph, order: trace.occurrences.map(row => slash(row.sourcePath)), codes: trace.issues.map(row => row.code)};
  }
  const loaded = await run('addon-root');
  assert.deepEqual(loaded.order, ['Demo/Demo_Vanilla.toc', 'Demo/Deep/Er/View.xml', 'Demo/Lib/First.lua', 'Demo/Lib/Part.xml', 'Demo/Lib/Last.lua', 'Demo/Deep/Er/Near.lua']);
  assert.deepEqual(loaded.codes, []);
  assert.deepEqual(loaded.trace.references.map(row => row.addonRootFallback), [false, true, true, false, false]);
  assert.equal(loaded.graph.addonRootFallbackReferences, 2);
  assert.equal(loaded.graph.missingReferences, 0);
  assert.equal(loaded.trace.groups[0].resolutionEligible, true);
  const strict = await run();
  assert.deepEqual(strict.codes, ['SGRAPH0003', 'SGRAPH0003']);
  assert.equal(strict.graph.addonRootFallbackReferences, 0);
  const absent = await run('addon-root', files => {delete files['Demo/Lib/First.lua'];});
  assert.deepEqual(absent.codes, ['SGRAPH0003']);
  assert.equal(absent.graph.addonRootFallbackReferences, 1);
});
