import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createSelectedSourceHost} from '../scripts/selected-source-host.mjs';
import {traceSelectedSources} from '../scripts/selected-source-engine.mjs';
import {context} from './selected-source-engine-fixtures.mjs';
import {getGraphRequest} from '../scripts/selected-source-context.mjs';
import {analyzeSelectedSourceAggregate} from '../scripts/selected-source-graph.mjs';

async function fixture(run) {
  const temporary = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temporary, 'wow-sdk-graph-composed-'));
  try {
    fs.mkdirSync(path.join(root, 'Demo'));
    fs.writeFileSync(path.join(root, 'Demo', 'Demo_Vanilla.toc'), 'Core.lua');
    fs.writeFileSync(path.join(root, 'Demo', 'Core.lua'), 'X=1');
    await run(root);
  } finally {
    assert.equal(path.dirname(root), temporary); assert.ok(path.basename(root).startsWith('wow-sdk-graph-composed-'));
    fs.rmSync(root, {recursive: true, force: true});
  }
}
const requested = limits => context(row => {
  row.profile.addons[0].tocPaths = ['Demo/Demo_Vanilla.toc']; row.profile.limits = limits;
});

test('composed native host shares exact payload/probe allowance with graph and integrity reads', () => fixture(async root => {
  // Eleven payload bytes twice; each read must first fit its extra growth probe.
  for (const [allowance, complete, expectedOpens] of [[23, true, 4], [22, false, 3]]) {
    const opened = [], io = {...fs, openSync(name, flags, ...rest) {
      assert.equal(flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC), 0);
      opened.push(name); return fs.openSync(name, flags, ...rest);
    }};
    const input = requested({readBytes: allowance}), host = await createSelectedSourceHost(root, input, {io});
    const trace = await traceSelectedSources(input, host);
    assert.equal(trace.groups[0].resolutionEligible, complete, JSON.stringify({issues: trace.issues,
      group: trace.groups[0], files: [...trace.files.values()], metrics: trace.budget.metrics(), opened}));
    assert.equal(trace.files.size, 2); assert.equal(trace.analyses.length, 2);
    assert.equal(opened.length, expectedOpens);
    assert.equal(trace.budget.metrics().readBytes, complete ? 22 : 19);
    assert.equal(trace.issues.some(row => row.code === 'SGRAPH0005'), !complete);
    const lua = [...trace.files.values()].find(row => row.language === 'lua');
    assert.equal(lua.failureCounts.resource, complete ? 0 : 1); assert.equal(lua.failureCounts.read, 0);
    assert.equal(fs.readFileSync(path.join(root, 'Demo', 'Core.lua'), 'utf8'), 'X=1');
  }
}));

test('the aggregate reports a Windows helper protocol failure during discovery', () => fixture(async root => {
  const config = requested({});
  let ready = false;
  const inspectorFactory = () => ({
    async inspect(paths) {
      if (ready) throw Error('graph-attributes-protocol');
      return paths.map(() => ({ok: true, reparsePoint: false}));
    },
    async close() {},
  });
  const host = await createSelectedSourceHost(root, config, {inspectorFactory});
  ready = true;
  const report = await analyzeSelectedSourceAggregate(getGraphRequest(config), host);
  assert.deepEqual(report.failureDetailsByCode, {listDirectory: {'graph-attributes-protocol': 1}});
  assert.equal(report.discovery.complete, false);
  assert.equal(report.status, 'failed');
  assert.equal(report.issuesByCode.SGRAPH0006, 1);
}));


test('an expired operation retains an attribute timeout detail without changing its budget rejection', () => fixture(async root => {
  let now = 0, ready = false;
  const config = requested({operationMilliseconds: 100});
  const inspectorFactory = () => ({
    async inspect(paths) {
      if (ready) {now = 100; throw Error('graph-attributes-timeout');}
      return paths.map(() => ({ok: true, reparsePoint: false}));
    },
    async close() {},
  });
  const host = await createSelectedSourceHost(root, config, {inspectorFactory, now: () => now});
  ready = true;
  await assert.rejects(analyzeSelectedSourceAggregate(getGraphRequest(config), host), error => {
    assert.equal(error.code, 'SGRAPH0005');
    assert.deepEqual(error.failureDetailsByCode, {listDirectory: {'graph-attributes-timeout': 1}});
    return true;
  });
}));


test('an initialization attribute timeout keeps its budget code and fixed detail', () => fixture(async root => {
  let now = 0;
  const config = requested({operationMilliseconds: 100});
  const inspectorFactory = () => ({
    async inspect() {now = 100; throw Error('graph-attributes-timeout');},
    async close() {},
  });
  await assert.rejects(createSelectedSourceHost(root, config, {inspectorFactory, now: () => now}), error => {
    assert.equal(error.code, 'graph-native-budget');
    assert.equal(error.subcode, 'graph-attributes-timeout');
    assert.deepEqual(error.failureDetailsByCode, {initializeHost: {'graph-attributes-timeout': 1}});
    return true;
  });
}));

test('a budget already expired before attribute inspection adds no inspection detail', () => fixture(async root => {
  let now = 0, inspections = 0;
  const config = requested({operationMilliseconds: 100});
  const inspectorFactory = () => ({
    async inspect(paths) {inspections++; return paths.map(() => ({ok: true, reparsePoint: false}));},
    async close() {},
  });
  const host = await createSelectedSourceHost(root, config, {inspectorFactory, now: () => now});
  const initializedInspections = inspections;
  now = 100;
  await assert.rejects(analyzeSelectedSourceAggregate(getGraphRequest(config), host), error => {
    assert.equal(error.code, 'SGRAPH0005');
    assert.deepEqual(error.failureDetailsByCode, {});
    return true;
  });
  assert.equal(inspections, initializedInspections);
}));

test('a nonpositive helper allowance does not create an attribute-timeout detail', () => fixture(async root => {
  let now = 0, inspections = 0;
  const config = requested({operationMilliseconds: 100});
  const inspectorFactory = () => ({
    async inspect(paths) {inspections++; return paths.map(() => ({ok: true, reparsePoint: false}));},
    async close() {},
  });
  const host = await createSelectedSourceHost(root, config, {inspectorFactory, now: () => now});
  const initializedInspections = inspections;
  now = 100;
  await assert.rejects(analyzeSelectedSourceAggregate(getGraphRequest(config), host), error => {
    assert.equal(error.code, 'SGRAPH0005');
    assert.deepEqual(error.failureDetailsByCode, {});
    return true;
  });
  assert.equal(inspections, initializedInspections);
}));

test('composed host operation clock starts before traversal and cannot reset after bootstrap', () => fixture(async root => {
  let now = 0, opened = 0;
  const io = {...fs, openSync(...args) {opened++; return fs.openSync(...args);}};
  const inspectorFactory = () => ({async inspect(paths) {return paths.map(() => ({ok: true, reparsePoint: false}));}, async close() {}});
  const input = requested({operationMilliseconds: 100}), host = await createSelectedSourceHost(root, input, {io, inspectorFactory, now: () => now});
  now = 100;
  const trace = await traceSelectedSources(input, host);
  assert.equal(trace.fatal, 'resource'); assert.equal(opened, 0); assert.deepEqual(trace.analyses, []);
  assert.equal(trace.budget.cleanupDeadline(), 10_100);
  now = 10_100;
  assert.equal(trace.budget.cleanupDeadline(), 10_100);
  assert.throws(() => trace.budget.remaining(), {code: 'SGRAPH0005'});
}));
