/** Read-only observer for one selected-source group run. Private tooling, never changes host results.
 *
 * Observations are collected only through the guarded native host. The observer never opens corpus paths
 * itself, so integrity reads share native containment checks, byte limits, and the original operation budget.
 */
import {createHash} from 'node:crypto';
import {graphHostBudget, bindGraphHostBudget} from './selected-source-budget.mjs';
import {nativeChangeMatchesSnapshot} from './selected-source-native.mjs';

export const INTEGRITY_PHASES = ['listDirectory', 'readSource', 'verifySource', 'verifyDirectory'];
const NATIVE_CODES = new Set(['ambiguous', 'attributes', 'blocked', 'budget', 'busy', 'changed', 'closed', 'containment', 'directory',
  'encoding', 'identity', 'input', 'io', 'link', 'missing', 'read', 'root', 'unsupported'].map(value => `graph-native-${value}`));
const sha = value => createHash('sha256').update(value).digest('hex');
const unavailableDigest = sha('integrity-final-observation-unavailable');
const integer = value => Number.isSafeInteger(value) && value >= 0;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const emptyPhase = verifies => ({calls: 0, rejected: 0, ...(verifies ? {falseResults: 0, falseWithoutChange: 0} : {}), nativeCodes: {}});

export const emptyIntegrity = () => ({filesObserved: 0, hashUnavailable: 0, changedDuringGroup: 0,
  directoriesObserved: 0, directoriesUnavailable: 0, directoriesChangedDuringGroup: 0,
  contentDigestBefore: sha(''), contentDigestAfter: sha(''), phases: Object.fromEntries(INTEGRITY_PHASES.map(name =>
    [name, emptyPhase(name.startsWith('verify'))]))});

const bound = (key, fingerprint) => sha(key + '\0' + (fingerprint ?? 'unavailable'));

/** Wraps `host`; await finish() once after analysis to take guarded, bounded post-run observations. */
export function observeGroupIntegrity(host, _root, context = null) {
  const files = new Map(), directories = new Map(), phases = emptyIntegrity().phases;
  const budget = context ? graphHostBudget(host, context) : null;
  let retainedRecords = 0, retainedUnits = 0;
  if (budget) {budget.retain(2, 0); retainedRecords = 2;}
  function remember(map, key, fingerprint, value) {
    if (map.has(key)) return;
    const records = 2, units = key.length + fingerprint.length;
    budget?.retain(records, units);
    try {map.set(key, value); retainedRecords += records; retainedUnits += units;}
    catch (error) {budget?.release('retainedRecords', records); budget?.release('retainedStringUnits', units); throw error;}
  }
  const noteFailure = (phase, error) => {
    phases[phase].rejected++;
    const code = NATIVE_CODES.has(error?.code) ? error.code : 'other';
    phases[phase].nativeCodes[code] = (phases[phase].nativeCodes[code] ?? 0) + 1;
  };
  const call = (phase, method, args, remember) => async () => {
    phases[phase].calls++;
    try {
      const result = await method.apply(host, args);
      try {remember?.(result); return result;}
      catch (error) {host.releaseHandoff?.(result); throw error;}
    }
    catch (error) {noteFailure(phase, error); throw error;}
  };
  const wrapped = Object.create(host);
  for (const name of Object.keys(host)) if (typeof host[name] === 'function') wrapped[name] = host[name].bind(host);
  if (typeof host.listDirectory === 'function') wrapped.listDirectory = (key, ...rest) =>
    call('listDirectory', host.listDirectory, [key, ...rest], result => {
      if (typeof result?.fingerprint === 'string') remember(directories, key, result.fingerprint, result.fingerprint);
    })();
  if (typeof host.readSource === 'function') wrapped.readSource = (key, ...rest) =>
    call('readSource', host.readSource, [key, ...rest], result => {
      if (typeof result?.fingerprint === 'string') remember(files, key, result.fingerprint,
        {fingerprint: result.fingerprint, maximumBytes: rest[0]});
    })();
  if (typeof host.verifySource === 'function') wrapped.verifySource = async (key, ...rest) => {
    const result = await call('verifySource', host.verifySource, [key, ...rest])();
    if (result !== true) {
      phases.verifySource.falseResults++;
      const proof = files.get(key);
      if (proof) {
        let probe;
        try {probe = await wrapped.readSource(key, proof.maximumBytes);
          if (probe?.fingerprint === proof.fingerprint) phases.verifySource.falseWithoutChange++;}
        catch { /* A denied guarded reread cannot establish that the source stayed unchanged. */ }
        finally {if (probe) host.releaseHandoff?.(probe);}
      }
    }
    return result;
  };
  if (typeof host.verifyDirectory === 'function') wrapped.verifyDirectory = async (key, ...rest) => {
    const result = await call('verifyDirectory', host.verifyDirectory, [key, ...rest])();
    if (result !== true) {
      phases.verifyDirectory.falseResults++;
      const fingerprint = directories.get(key);
      if (fingerprint !== undefined) {
        let probe;
        try {probe = await wrapped.listDirectory(key);
          if (probe?.fingerprint === fingerprint) phases.verifyDirectory.falseWithoutChange++;}
        catch { /* A denied guarded relist cannot establish that the directory stayed unchanged. */ }
        finally {if (probe) host.releaseHandoff?.(probe);}
      }
    }
    return result;
  };
  if (budget) bindGraphHostBudget(wrapped, budget, context);
  let finished = false;
  return {host: wrapped, async finish() {
    if (finished) throw Error('Integrity observer already finished.');
    finished = true;
    let digestRecords = 0, digestUnits = 0;
    try {
      const before = [], after = [];
      const count = files.size;
      // Bound the digest arrays, their strings and the joined input strings before allocation.
      const requestedRecords = 2 + 2 * count, requestedUnits = 258 * count;
      try {budget?.retain(requestedRecords, requestedUnits);}
      catch {
        // Keep a fixed-size failure summary when no room remains for final observations.
        // The outstanding values are explicitly unavailable; do not retry finish() or drop phase counts.
        return {filesObserved: files.size, hashUnavailable: files.size, changedDuringGroup: 0,
          directoriesObserved: directories.size, directoriesUnavailable: directories.size, directoriesChangedDuringGroup: 0,
          contentDigestBefore: unavailableDigest, contentDigestAfter: unavailableDigest, phases};
      }
      digestRecords = requestedRecords; digestUnits = requestedUnits;
      let unavailable = 0, changed = 0, directoriesUnavailable = 0, directoriesChanged = 0;
      for (const [key, proof] of files) {
        let later = null, changedEvidence = false, result;
        try {
          result = await wrapped.readSource(key, proof.maximumBytes);
          if (typeof result?.fingerprint === 'string') later = result.fingerprint;
        } catch (error) {changedEvidence = nativeChangeMatchesSnapshot(error, 'source', key);}
        finally {if (result) host.releaseHandoff?.(result);}
        if (changedEvidence) changed++;
        else if (later === null) unavailable++;
        else if (proof.fingerprint !== later) changed++;
        before.push(bound(key, proof.fingerprint)); after.push(bound(key, later));
      }
      for (const [key, fingerprint] of directories) {
        let later = null, changedEvidence = false, result;
        try {
          result = await wrapped.listDirectory(key);
          if (typeof result?.fingerprint === 'string') later = result.fingerprint;
        } catch (error) {changedEvidence = nativeChangeMatchesSnapshot(error, 'directory', key);}
        finally {if (result) host.releaseHandoff?.(result);}
        if (changedEvidence) directoriesChanged++;
        else if (later === null) directoriesUnavailable++;
        else if (fingerprint !== later) directoriesChanged++;
      }
      return {filesObserved: files.size, hashUnavailable: unavailable, changedDuringGroup: changed,
        directoriesObserved: directories.size, directoriesUnavailable, directoriesChangedDuringGroup: directoriesChanged,
        contentDigestBefore: sha(before.sort().join('\n')), contentDigestAfter: sha(after.sort().join('\n')), phases};
    } finally {
      if (budget && digestRecords) {budget.release('retainedRecords', digestRecords); budget.release('retainedStringUnits', digestUnits);}
      files.clear(); directories.clear();
      if (budget && retainedRecords) {budget.release('retainedRecords', retainedRecords); budget.release('retainedStringUnits', retainedUnits);}
      retainedRecords = 0; retainedUnits = 0;
    }
  }};
}

/** Accepts only fixed fields and native error codes, never paths or arbitrary private labels. */
export function validIntegrity(value) {
  if (!record(value) || !['filesObserved', 'hashUnavailable', 'changedDuringGroup', 'directoriesObserved',
    'directoriesUnavailable', 'directoriesChangedDuringGroup'].every(key => integer(value[key])) ||
    !/^[0-9a-f]{64}$/u.test(value.contentDigestBefore) || !/^[0-9a-f]{64}$/u.test(value.contentDigestAfter) || !record(value.phases)) return false;
  if (Object.keys(value).length !== 9 || Object.keys(value.phases).join() !== INTEGRITY_PHASES.join()) return false;
  return INTEGRITY_PHASES.every(name => {
    const phase = value.phases[name], keys = name.startsWith('verify') ? ['calls', 'rejected', 'falseResults', 'falseWithoutChange', 'nativeCodes'] : ['calls', 'rejected', 'nativeCodes'];
    return record(phase) && Object.keys(phase).join() === keys.join() && keys.slice(0, -1).every(key => integer(phase[key])) &&
      record(phase.nativeCodes) && Object.entries(phase.nativeCodes).every(([code, count]) => (code === 'other' || NATIVE_CODES.has(code)) && integer(count));
  });
}

/** Sums counts across groups. Digests are per group and are not merged. */
export function sumIntegrity(summaries) {
  const total = emptyIntegrity();
  delete total.contentDigestBefore; delete total.contentDigestAfter;
  let groupsWithChange = 0;
  const add = (left, right) => {
    if (!integer(left) || !integer(right) || right > Number.MAX_SAFE_INTEGER - left) {
      throw Object.assign(Error('Invalid integrity totals.'), {code: 'grouped-integrity'});
    }
    return left + right;
  };
  for (const summary of summaries) {
    for (const key of ['filesObserved', 'hashUnavailable', 'changedDuringGroup', 'directoriesObserved',
      'directoriesUnavailable', 'directoriesChangedDuringGroup']) total[key] = add(total[key], summary[key]);
    if (summary.changedDuringGroup > 0 || summary.directoriesChangedDuringGroup > 0) groupsWithChange = add(groupsWithChange, 1);
    for (const name of INTEGRITY_PHASES) {
      for (const [key, item] of Object.entries(summary.phases[name])) {
        if (key === 'nativeCodes') for (const [code, count] of Object.entries(item)) total.phases[name].nativeCodes[code] = add(total.phases[name].nativeCodes[code] ?? 0, count);
        else total.phases[name][key] = add(total.phases[name][key], item);
      }
    }
  }
  return {...total, groupsWithChange};
}

