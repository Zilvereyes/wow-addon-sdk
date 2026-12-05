/** Read-only observer for one selected-source group run. Private tooling, never changes host results.
 *
 * Observations are collected only through the guarded native host. The observer never opens corpus paths
 * itself, so integrity reads share native containment checks, byte limits, and the original operation budget.
 */
import {createHash} from 'node:crypto';
import {graphHostBudget, bindGraphHostBudget} from './selected-source-budget.mjs';

export const INTEGRITY_PHASES = ['listDirectory', 'readSource', 'verifySource', 'verifyDirectory'];
const NATIVE_CODES = new Set(['attributes', 'budget', 'busy', 'changed', 'closed', 'containment', 'directory',
  'encoding', 'input', 'io', 'link', 'read', 'root'].map(value => `graph-native-${value}`));
const sha = value => createHash('sha256').update(value).digest('hex');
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
  const noteFailure = (phase, error) => {
    phases[phase].rejected++;
    const code = NATIVE_CODES.has(error?.code) ? error.code : 'other';
    phases[phase].nativeCodes[code] = (phases[phase].nativeCodes[code] ?? 0) + 1;
  };
  const call = (phase, method, args, remember) => async () => {
    phases[phase].calls++;
    try {const result = await method.apply(host, args); remember?.(result); return result;}
    catch (error) {noteFailure(phase, error); throw error;}
  };
  const wrapped = Object.create(host);
  for (const name of Object.keys(host)) if (typeof host[name] === 'function') wrapped[name] = host[name].bind(host);
  if (typeof host.listDirectory === 'function') wrapped.listDirectory = (key, ...rest) =>
    call('listDirectory', host.listDirectory, [key, ...rest], result => {
      if (!directories.has(key) && typeof result?.fingerprint === 'string') directories.set(key, result.fingerprint);
    })();
  if (typeof host.readSource === 'function') wrapped.readSource = (key, ...rest) =>
    call('readSource', host.readSource, [key, ...rest], result => {
      if (!files.has(key) && typeof result?.fingerprint === 'string') files.set(key, {fingerprint: result.fingerprint, maximumBytes: rest[0]});
    })();
  if (typeof host.verifySource === 'function') wrapped.verifySource = async (key, ...rest) => {
    const result = await call('verifySource', host.verifySource, [key, ...rest])();
    if (result !== true) {
      phases.verifySource.falseResults++;
      const proof = files.get(key);
      if (proof) {
        try {if ((await wrapped.readSource(key, proof.maximumBytes))?.fingerprint === proof.fingerprint) phases.verifySource.falseWithoutChange++;}
        catch { /* A denied guarded reread cannot establish that the source stayed unchanged. */ }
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
        try {if ((await wrapped.listDirectory(key))?.fingerprint === fingerprint) phases.verifyDirectory.falseWithoutChange++;}
        catch { /* A denied guarded relist cannot establish that the directory stayed unchanged. */ }
      }
    }
    return result;
  };
  if (context) {
    const budget = graphHostBudget(host, context);
    if (budget) bindGraphHostBudget(wrapped, budget, context);
  }
  let finished = false;
  return {host: wrapped, async finish() {
    if (finished) throw Error('Integrity observer already finished.');
    finished = true;
    const before = [], after = [];
    let unavailable = 0, changed = 0, directoriesUnavailable = 0, directoriesChanged = 0;
    for (const [key, proof] of files) {
      let later = null;
      try {
        const result = await wrapped.readSource(key, proof.maximumBytes);
        if (typeof result?.fingerprint === 'string') later = result.fingerprint;
        host.releaseHandoff?.(result);
      } catch { /* The guarded native host denied or could not complete its bounded re-read. */ }
      if (later === null) unavailable++;
      else if (proof.fingerprint !== later) changed++;
      before.push(bound(key, proof.fingerprint)); after.push(bound(key, later));
    }
    for (const [key, fingerprint] of directories) {
      let later = null;
      try {
        const result = await wrapped.listDirectory(key);
        if (typeof result?.fingerprint === 'string') later = result.fingerprint;
        host.releaseHandoff?.(result);
      } catch { /* The guarded native host denied or could not complete its bounded re-list. */ }
      if (later === null) directoriesUnavailable++;
      else if (fingerprint !== later) directoriesChanged++;
    }
    return {filesObserved: files.size, hashUnavailable: unavailable, changedDuringGroup: changed,
      directoriesObserved: directories.size, directoriesUnavailable, directoriesChangedDuringGroup: directoriesChanged,
      contentDigestBefore: sha(before.sort().join('\n')), contentDigestAfter: sha(after.sort().join('\n')), phases};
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
  for (const summary of summaries) {
    for (const key of ['filesObserved', 'hashUnavailable', 'changedDuringGroup', 'directoriesObserved',
      'directoriesUnavailable', 'directoriesChangedDuringGroup']) total[key] += summary[key];
    if (summary.changedDuringGroup > 0 || summary.directoriesChangedDuringGroup > 0) groupsWithChange++;
    for (const name of INTEGRITY_PHASES) {
      for (const [key, item] of Object.entries(summary.phases[name])) {
        if (key === 'nativeCodes') for (const [code, count] of Object.entries(item)) total.phases[name].nativeCodes[code] = (total.phases[name].nativeCodes[code] ?? 0) + count;
        else total.phases[name][key] += item;
      }
    }
  }
  return {...total, groupsWithChange};
}
