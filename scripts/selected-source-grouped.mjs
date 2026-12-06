/** Resumable per-group selected-source runner. Private tooling, opt-in and read-only.
 *
 * Each requested group runs as its own single-group request with the unchanged profiles and limits.
 * A group receipt stores derived counts, timing, and opaque digests of the verified inputs.
 * It never stores paths, addon identities, file names or error messages.
 * The final batch receipt is the sum of the per-group runs and is not one original full request.
 */
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {readBoundedFile} from './read-bounded-file.mjs';
import {prepareGraphContext} from './selected-source-context.mjs';
import {createSelectedSourceHost} from './selected-source-host.mjs';
import {analyzeSelectedSourceAggregate} from './selected-source-graph.mjs';
import {createSelectedSourceCounts, validSelectedSourceCounts} from './selected-source-accounting.mjs';
import {captureVerifiedInputs, receiptDigest, validInputReceipt, verifyReceiptInputs} from './selected-source-grouped-receipt.mjs';
import {GRAPH_LIMITS} from './selected-source-profile.mjs';
import {observeGroupIntegrity, validIntegrity, sumIntegrity} from './selected-source-integrity.mjs';
import {analysisSubcode, attributeSubcode, countFailure, graphFailurePhase, groupFailureSubcode, isCorpusFailureCode, isCorpusFailurePhase} from './selected-source-failures.mjs';

export const GROUPED_SCHEMA_VERSION = 3;
export const BATCH_SCHEMA_VERSION = 4;
const RECEIPT_LIMIT = 1024 * 1024;
const FAILURE_CODES = new Set(['SGRAPH0001', 'SGRAPH0005', 'SGRAPH0007',
  'graph-native-attributes', 'graph-native-budget', 'graph-native-busy', 'graph-native-changed',
  'graph-native-closed', 'graph-native-containment', 'graph-native-directory', 'graph-native-encoding',
  'graph-native-identity', 'graph-native-input', 'graph-native-io', 'graph-native-link',
  'graph-native-read', 'graph-native-root', 'graph-native-missing',
  'graph-native-ambiguous', 'graph-native-unsupported', 'graph-native-blocked',
  'grouped-receipt', 'grouped-integrity', 'grouped-source-changed', 'grouped-source-unavailable']);
const BATCH_FILE = 'batch-receipt.json';
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const invalidReceipt = () => Object.assign(new Error('Invalid grouped receipt.'), {code: 'grouped-receipt'});

function sumFailureDetails(target, source) {
  if (!record(source)) throw invalidReceipt();
  for (const [phase, codes] of Object.entries(source)) {
    if (!isCorpusFailurePhase(phase) || !record(codes)) throw invalidReceipt();
    for (const [code, value] of Object.entries(codes)) {
      if (!isCorpusFailureCode(phase, code) || !integer(value)) throw invalidReceipt();
      const bucket = target[phase] ??= {};
      const sum = (bucket[code] ?? 0) + value;
      if (!integer(sum)) throw invalidReceipt();
      bucket[code] = sum;
    }
  }
}

function safeFailureDetails(source) {
  if (!record(source)) return {};
  const copy = {};
  for (const [phase, codes] of Object.entries(source)) {
    if (!isCorpusFailurePhase(phase) || !record(codes)) return {};
    const bucket = {};
    for (const [code, value] of Object.entries(codes)) {
      if (!isCorpusFailureCode(phase, code) || !integer(value)) return {};
      bucket[code] = value;
    }
    copy[phase] = bucket;
  }
  return copy;
}

export const groupFileName = index => `group-${String(index + 1).padStart(4, '0')}.json`;
const failedFileName = index => `group-${String(index + 1).padStart(4, '0')}.failed.json`;

const validHash = value => typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);
const clientFamilies = new Set(['unknown', 'retail', 'classic-era', 'tbc-classic', 'wrath-classic', 'cataclysm-classic', 'mists-classic']);
function validRunProvenance(value) {
  if (!record(value) || Object.keys(value).length !== 5 ||
      !record(value.source) || Object.keys(value.source).length !== 2 ||
      !/^[0-9a-f]{40,64}$/u.test(value.source.commit) || !validHash(value.source.trackedDiffSha256) ||
      !record(value.runtime) || Object.keys(value.runtime).length !== 3 ||
      typeof value.runtime.node !== 'string' || !/^v\d+\.\d+\.\d+/u.test(value.runtime.node) ||
      typeof value.runtime.platform !== 'string' || !/^[a-z0-9_-]{1,32}$/u.test(value.runtime.platform) ||
      typeof value.runtime.arch !== 'string' || !/^[a-z0-9_-]{1,32}$/u.test(value.runtime.arch) ||
      !record(value.profileDigests) || Object.keys(value.profileDigests).length !== 4 ||
      !['graph', 'resolution', 'xmlProvider', 'xmlInlineLua'].every(key => validHash(value.profileDigests[key])) ||
      !['bounded', 'corpus-files'].includes(value.luaInputProfile)) return false;
  if (value.client === null) return true;
  return record(value.client) && Object.keys(value.client).length === 5 && clientFamilies.has(value.client.family) &&
    typeof value.client.version === 'string' && /^\d+(?:\.\d+){1,3}$/u.test(value.client.version) &&
    Number.isSafeInteger(value.client.build) && value.client.build > 0 &&
    Number.isSafeInteger(value.client.interfaceVersion) && value.client.interfaceVersion > 0 &&
    Number.isSafeInteger(value.client.project) && value.client.project >= 0;
}

/** Binds the receipt to the original request, run provenance, runtime label and installation identity. */
export function groupDigest(request, group, runtimeId = '', installation = null, provenance = null) {
  const identity = {runtimeId, installation, request: {...request, profile: {...request.profile, addons: [group]}}};
  if (provenance !== null) identity.provenance = provenance;
  return receiptDigest(identity);
}

function checkedDirectory(directory) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || directory.includes('\0') ||
    /^(?:[\\/]{2}|[A-Za-z]+:\/\/)/u.test(directory) ||
    (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/u.test(directory))) throw invalidReceipt();
  const normalized = path.resolve(directory);
  try {
    const stat = fs.lstatSync(normalized, {bigint: true});
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw invalidReceipt();
    return {canonical: fs.realpathSync.native(normalized), dev: stat.dev, ino: stat.ino};
  } catch {throw invalidReceipt();}
}

function outsideCorpus(root, target) {
  const relative = path.relative(root, target);
  return relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative);
}

const hasVcsPathSegment = value => typeof value === 'string' && value.split(/[\\/]/u).some(part =>
  ['.git', '.svn', '.hg'].includes(part.toLowerCase()));

function proofRetentionExhausted(error) {
  return error?.code === 'SGRAPH0005' && ['retainedRecords', 'retainedStringUnits'].includes(error.limit);
}

function canReuseProof(trace, group) {
  // An explicit TOC lookup can be negative, so its later creation must invalidate old evidence.
  if ((group.tocPaths ?? []).some(hasVcsPathSegment)) return false;
  const consultedVcs = [...trace.directories.keys()].some(hasVcsPathSegment);
  return !(consultedVcs && (trace.references ?? []).some(row => row.status === 'missing'));
}

function writeAtomic(directory, name, value) {
  const target = path.join(directory, name), temporary = path.join(directory, `${name}.${process.pid}.tmp`);
  const text = JSON.stringify(value) + '\n';
  if (Buffer.byteLength(text) > RECEIPT_LIMIT) throw invalidReceipt();
  try {
    fs.writeFileSync(temporary, text, {flag: 'wx'});
    fs.renameSync(temporary, target);
  } catch (error) {
    try {fs.rmSync(temporary, {force: true});} catch { /* Preserve the original write or rename failure. */ }
    throw error;
  }
}

/** Sums the producer's fields and preserves empty histograms in the batch report. */
export function mergeAggregates(aggregates) {
  if (!Array.isArray(aggregates) || aggregates.length === 0) throw invalidReceipt();
  const {schemaVersion: _version, status: _status, ...merged} = createSelectedSourceCounts();
  function add(target, source, first) {
    for (const [key, value] of Object.entries(source)) {
      if (record(value)) add(target[key], value, first);
      else if (typeof value === 'boolean') target[key] = first ? value : target[key] && value;
      else {
        const sum = (target[key] ?? 0) + value;
        if (!integer(sum)) throw invalidReceipt();
        target[key] = sum;
      }
    }
  }
  for (const [index, aggregate] of aggregates.entries()) {
    if (!validSelectedSourceCounts(aggregate)) throw invalidReceipt();
    const {schemaVersion: _schema, status: _state, failureDetailsByCode = {}, ...counts} = aggregate;
    add(merged, counts, index === 0);
    for (const [phase, codes] of Object.entries(failureDetailsByCode)) {
      for (const [code, value] of Object.entries(codes)) {
        const target = merged.failureDetailsByCode[phase] ??= {};
        const sum = (target[code] ?? 0) + value;
        if (!integer(sum)) throw invalidReceipt();
        target[code] = sum;
      }
    }
  }
  return merged;
}

function readReceipt(directory, index, digest, maximumSources, maximumDirectories) {
  const name = groupFileName(index);
  if (!fs.existsSync(path.join(directory, name))) return null;
  try {
    const receipt = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(readBoundedFile(path.join(directory, name), RECEIPT_LIMIT)));
    if (!record(receipt) || Object.keys(receipt).length !== 11 || receipt.schemaVersion !== GROUPED_SCHEMA_VERSION || receipt.kind !== 'selected-source-group' ||
      receipt.index !== index || receipt.digest !== digest || receipt.outcome !== 'completed' ||
      !integer(receipt.durationMilliseconds) || !integer(receipt.parentPeakRssKiB) ||
      !validSelectedSourceCounts(receipt.aggregate) || !validInputReceipt(receipt.inputs, maximumSources, maximumDirectories) ||
      !validIntegrity(receipt.integrity) ||
      receipt.integrity.hashUnavailable !== 0 || receipt.integrity.changedDuringGroup !== 0 ||
      receipt.integrity.directoriesUnavailable !== 0 || receipt.integrity.directoriesChangedDuringGroup !== 0 ||
      receipt.payloadDigest !== receiptDigest([receipt.inputs, receipt.aggregate, receipt.integrity, receipt.durationMilliseconds, receipt.parentPeakRssKiB])) return null;
    // A run that returned status failed may have hit a transient read or timing fault, so it is repeated.
    return receipt.aggregate.status === 'failed' ? null : receipt;
  } catch {return null;}
}

/**
 * Each group's output uses the native graph's final verified input proof. An incomplete
 * or passed receipt can resume only after a separate bounded native replay matches it.
 * Test seams are trusted internal parameters, never CLI data.
 */
export async function runGroupedSelectedSources({root, request, receiptDirectory, runtimeId = '', resume = true, provenance = null,
  prepare = prepareGraphContext, createHost = createSelectedSourceHost, analyze = analyzeSelectedSourceAggregate,
  verifyInputs = verifyReceiptInputs, now = () => performance.now()}) {
  if (provenance !== null && !validRunProvenance(provenance)) throw invalidReceipt();
  const corpus = checkedDirectory(root), receipts = checkedDirectory(receiptDirectory);
  if (!outsideCorpus(corpus.canonical, receipts.canonical)) throw invalidReceipt();
  const directory = receipts.canonical;
  const assertDestination = () => {
    const current = checkedDirectory(directory), currentRoot = checkedDirectory(root);
    if (current.canonical !== directory || current.dev !== receipts.dev || current.ino !== receipts.ino ||
      currentRoot.canonical !== corpus.canonical || currentRoot.dev !== corpus.dev || currentRoot.ino !== corpus.ino ||
      !outsideCorpus(currentRoot.canonical, current.canonical)) throw invalidReceipt();
  };
  prepare(request); // The complete request must pass preflight before any host or receipt exists.
  assertDestination();
  const lock = path.join(directory, '.selected-source-runner.lock');
  let lockFd;
  try {lockFd = fs.openSync(lock, 'wx');}
  catch (error) {
    if (error.code === 'EEXIST') throw Object.assign(new Error('Grouped receipt directory is in use.'), {code: 'grouped-receipt-busy'});
    throw error;
  }
  try {return await run();}
  finally {
    fs.closeSync(lockFd);
    assertDestination();
    fs.unlinkSync(lock);
  }

  async function run() {
    const groups = request.profile.addons, completed = [], integrities = [], timings = [], failedIndexes = [];
    const identity = [corpus.canonical, String(corpus.dev), String(corpus.ino), process.version, process.platform, process.arch];
    let resumed = 0;
    const groupFailuresByCode = {}, failedFailureDetailsByCode = {};
    for (let index = 0; index < groups.length; index++) {
      const single = {...request, profile: {...request.profile, addons: [groups[index]]}};
      const started = now();
      const digest = groupDigest(request, groups[index], runtimeId, identity, provenance);
      let aggregate = null, inputs = null, code = null, observer = null, integrity = null, integrityFinished = false;
      let failureDetailsByCode = {};
      let replayFailureDetailsByCode = {};
      let phase = 'prepareGroup', subcode = 'unknown';
      try {
        const context = prepare(single);
        const maximumSources = single.profile.limits?.sourceNodes ?? GRAPH_LIMITS.sourceNodes;
        const maximumDirectories = single.profile.limits?.directoryEntries ?? GRAPH_LIMITS.directoryEntries;
        assertDestination();
        const saved = resume && runtimeId ? readReceipt(directory, index, digest, maximumSources, maximumDirectories) : null;
        if (saved) {
          let matching = false;
          phase = 'initializeHost';
          const replay = await createHost(root, context, {now, began: started});
          try {
            matching = await verifyInputs(context, replay, saved.inputs);
            replayFailureDetailsByCode = safeFailureDetails(replay.nativeFailures);
          }
          catch (error) {
            replayFailureDetailsByCode = safeFailureDetails(error?.failureDetailsByCode ?? replay.nativeFailures);
            /* A verification miss requires fresh analysis under the original deadline. */
          }
          finally {phase = 'closeHost'; await replay.close();}
          if (matching && now() - started < (single.profile.limits?.operationMilliseconds ?? GRAPH_LIMITS.operationMilliseconds)) {
            resumed++; completed.push(saved.aggregate); integrities.push(saved.integrity);
            timings.push(Math.max(0, Math.round(now() - started)));
            continue;
          }
        }

        phase = 'initializeHost';
        const host = await createHost(root, context, {now, began: started});
        try {observer = observeGroupIntegrity(host, root, context);}
        catch (error) {
          try {await host.close();} catch (cleanupError) {
            const details = safeFailureDetails(error?.failureDetailsByCode);
            const causes = cleanupError instanceof AggregateError ? cleanupError.errors : [cleanupError];
            for (const cause of causes) {
              const nativeCode = attributeSubcode(cause);
              countFailure(details, 'closeHost', nativeCode === 'graph-attributes-unavailable' ? analysisSubcode(cause) : nativeCode);
            }
            if (error && typeof error === 'object') error.failureDetailsByCode = details;
            else error = Object.assign(Error('Group integrity observer initialization failed.'), {
              cause: error, failureDetailsByCode: details,
            });
          }
          throw error;
        }
        phase = 'analyzeGroup';
        aggregate = await analyze(single, observer.host, {
          onBeforeClose: async () => {integrity = await observer.finish(); integrityFinished = true;},
          onVerifiedInputs: trace => {
            if (!canReuseProof(trace, groups[index])) {inputs = null; return;}
            try {inputs = captureVerifiedInputs(trace);}
            catch (error) {if (proofRetentionExhausted(error)) {inputs = null; return;} throw error;}
          }});
        phase = 'aggregateGroup';
        if (!validSelectedSourceCounts(aggregate)) throw invalidReceipt();
        if (!validInputReceipt(inputs, maximumSources, maximumDirectories)) inputs = null;
      } catch (error) {
        aggregate = null;
        code = FAILURE_CODES.has(error?.code) ? error.code : null;
        phase = graphFailurePhase(error, phase);
        subcode = groupFailureSubcode(error);
        failureDetailsByCode = safeFailureDetails(error?.failureDetailsByCode);
        sumFailureDetails(failureDetailsByCode, replayFailureDetailsByCode);
      }
      if (observer && !integrityFinished) try {integrity = await observer.finish();} catch {integrity = null;}
      if (aggregate && !validIntegrity(integrity)) {
        failureDetailsByCode = safeFailureDetails(aggregate.failureDetailsByCode);
        sumFailureDetails(failureDetailsByCode, replayFailureDetailsByCode);
        aggregate = null; code = subcode = 'grouped-integrity'; phase = 'integrity';
      } else if (aggregate && (integrity.hashUnavailable > 0 || integrity.directoriesUnavailable > 0)) {
        failureDetailsByCode = safeFailureDetails(aggregate.failureDetailsByCode);
        sumFailureDetails(failureDetailsByCode, replayFailureDetailsByCode);
        aggregate = null; code = subcode = 'grouped-source-unavailable'; phase = 'integrity';
      } else if (aggregate && (integrity.changedDuringGroup > 0 || integrity.directoriesChangedDuringGroup > 0)) {
        failureDetailsByCode = safeFailureDetails(aggregate.failureDetailsByCode);
        sumFailureDetails(failureDetailsByCode, replayFailureDetailsByCode);
        aggregate = null; code = subcode = 'grouped-source-changed'; phase = 'integrity';
      }
      if (aggregate && Object.keys(replayFailureDetailsByCode).length > 0) {
        const details = safeFailureDetails(aggregate.failureDetailsByCode);
        sumFailureDetails(details, replayFailureDetailsByCode);
        aggregate.failureDetailsByCode = details;
      }
      const durationMilliseconds = Math.max(0, Math.round(now() - started));
      const parentPeakRssKiB = Math.max(0, Math.round(process.resourceUsage().maxRSS));
      timings.push(durationMilliseconds);
      assertDestination();
      if (aggregate) {
        const receipt = {schemaVersion: GROUPED_SCHEMA_VERSION, kind: 'selected-source-group',
          index, digest, outcome: 'completed', inputs, aggregate, integrity, durationMilliseconds, parentPeakRssKiB,
          payloadDigest: receiptDigest([inputs, aggregate, integrity, durationMilliseconds, parentPeakRssKiB])};
        if (inputs !== null && Buffer.byteLength(JSON.stringify(receipt) + '\n') > RECEIPT_LIMIT) {
          // Keep completed counts, but make this group deliberately non-resumable.
          receipt.inputs = null;
          receipt.payloadDigest = receiptDigest([null, aggregate, integrity, durationMilliseconds, parentPeakRssKiB]);
        }
        writeAtomic(directory, groupFileName(index), receipt);
        completed.push(aggregate); integrities.push(integrity);
      } else {
        failedIndexes.push(index);
        countFailure(groupFailuresByCode, phase, subcode);
        sumFailureDetails(failedFailureDetailsByCode, failureDetailsByCode);
        fs.rmSync(path.join(directory, groupFileName(index)), {force: true});
        if (validIntegrity(integrity)) integrities.push(integrity);
        writeAtomic(directory, failedFileName(index), {schemaVersion: GROUPED_SCHEMA_VERSION,
          kind: 'selected-source-group', index, digest, outcome: 'failed', code, failureDetailsByCode,
          ...(validIntegrity(integrity) ? {integrity} : {}), phase, subcode, durationMilliseconds, parentPeakRssKiB});
      }
    }
    assertDestination();
    // A group that later completes must not leave a stale failure record behind.
    for (let index = 0; index < groups.length; index++) {
      if (!failedIndexes.includes(index)) fs.rmSync(path.join(directory, failedFileName(index)), {force: true});
    }
    const counts = {total: groups.length, completed: completed.length, threw: failedIndexes.length, resumed,
      passed: 0, incomplete: 0, faulted: 0};
    for (const aggregate of completed) counts[{passed: 'passed', incomplete: 'incomplete', failed: 'faulted'}[aggregate.status]]++;
    const status = counts.threw > 0 || counts.faulted > 0 ? 'failed' : counts.incomplete > 0 ? 'incomplete' : 'passed';
    const batch = {schemaVersion: BATCH_SCHEMA_VERSION, kind: 'selected-source-batch', aggregation: 'sum-of-per-group-runs',
      provenance,
      status, groups: counts, timing: {totalGroupMilliseconds: timings.reduce((sum, value) => sum + value, 0),
        maximumGroupMilliseconds: Math.max(0, ...timings), perGroupMilliseconds: timings},
      groupFailuresByCode, failureDetailsByCode: failedFailureDetailsByCode,
      aggregate: completed.length > 0 ? mergeAggregates(completed) : null,
      integrity: integrities.length > 0 ? sumIntegrity(integrities) : null};
    writeAtomic(directory, BATCH_FILE, batch);
    return {report: batch, exitCode: status === 'passed' ? 0 : 1};
  }
}
