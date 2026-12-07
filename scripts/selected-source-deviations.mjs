/** Stage 7 acceptance with an exact private list of known deviations. The aggregate and its status never change.
 * The list names local files, so only fixed reason codes and counts may leave this module.
 */
import {createHash} from 'node:crypto';
import {normalizeGraphPath} from './selected-source-profile.mjs';

const CODE_BY_LANGUAGE = {toc: 'TOC0001', lua: 'LUA0002', xml: 'XML0002'};
const SIZE = 'toc-size-limit', CAUSES = [...Object.values(CODE_BY_LANGUAGE), SIZE];
const TOC_BYTES = 8 * 1024 * 1024; // The engine's fixed TOC read limit.
const portable = value => value.replaceAll('\\', '/');
const fold = value => value.replace(/[A-Z]/gu, letter => letter.toLowerCase());
const exact = (value, fields) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));

export function validateKnownDeviations(input) {
  const invalid = () => {throw Error('Invalid known-deviation list.');};
  if (!exact(input, ['schemaVersion', 'deviations']) || input.schemaVersion !== 1 || !Array.isArray(input.deviations) || input.deviations.length === 0) invalid();
  const rows = new Map();
  for (const row of input.deviations) {
    if (!exact(row, ['sourcePath', 'sha256', 'cause', 'diagnostics']) || typeof row.sourcePath !== 'string' || row.sourcePath === '' ||
        typeof row.sha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(row.sha256) || !CAUSES.includes(row.cause) ||
        !Number.isSafeInteger(row.diagnostics) || (row.cause === SIZE ? row.diagnostics !== 0 : row.diagnostics < 1)) invalid();
    const key = portable(row.sourcePath);
    if (rows.has(key)) invalid();
    rows.set(key, {sha256: row.sha256, cause: row.cause, diagnostics: row.diagnostics});
  }
  return rows;
}

/** Hash the bytes the engine actually analyzes. The run's own final verification proves they did not change.
 * A TOC rejected by the fixed read limit is identified through the guarded host at that moment, so a later
 * assessment cannot confuse it with a quota failure. verifyOversized repeats the identification and must run
 * before the host closes.
 */
export function recordSourceEvidence(host) {
  const digests = new Map(), oversized = new Map(), read = host.readSource;
  host.readSource = async (sourcePath, maximum) => {
    let result;
    try {result = await read(sourcePath, maximum);}
    catch (error) {
      if (error?.code === 'graph-native-input' && maximum === TOC_BYTES) {
        try {
          const found = await host.inspectOversizedToc(sourcePath);
          if (found.byteLength > TOC_BYTES) oversized.set(sourcePath, {...found, rejections: (oversized.get(sourcePath)?.rejections ?? 0) + 1, verified: false});
        } catch { /* Without an identity the original failure stays technical. */ }
      }
      throw error;
    }
    digests.set(sourcePath, createHash('sha256').update(result.bytes).digest('hex'));
    return result;
  };
  async function verifyOversized() {
    for (const [sourcePath, row] of oversized) {
      try {
        const current = await host.inspectOversizedToc(sourcePath);
        row.verified = current.fingerprint === row.fingerprint && current.sha256 === row.sha256;
      } catch {row.verified = false;}
    }
  }
  return {digests, oversized, verifyOversized};
}

function errorCodes(result) {
  // Diagnostics of inline bodies and the XML provider are never one of the approved causes.
  const own = result.language === 'toc' ? result.parsed.diagnostics : result.language === 'lua' ? result.result.diagnostics : result.syntax.diagnostics;
  const nested = result.language !== 'xml' ? [] : [...(result.provider?.diagnostics ?? []),
    ...result.inline.flatMap(body => [...(body.analysis?.diagnostics ?? []), ...(body.mapping?.diagnostics ?? [])])];
  const errors = rows => rows.filter(row => row.severity === 'error');
  const listable = errors(own).filter(row => row.code === CODE_BY_LANGUAGE[result.language]).length;
  return {listable, unsupported: errors(own).length - listable + errors(nested).length};
}

/** profile is the prepared graph profile of the same run. */
export function assessKnownDeviations({trace, composition, aggregate, profile, sources, deviations}) {
  const reasons = {}, reject = (reason, count = 1) => {if (count > 0) reasons[reason] = (reasons[reason] ?? 0) + count;};
  const sum = counts => Object.values(counts).reduce((total, count) => total + count, 0);
  const observed = new Map(), observe = (sourcePath, row) => {
    const previous = observed.get(sourcePath);
    // One file can be analyzed for several groups. Its outcome must be the same each time.
    if (previous && (previous.cause !== row.cause || previous.diagnostics !== row.diagnostics)) reject('unsupported-error');
    else observed.set(sourcePath, row);
  };

  reject('fatal-run', trace.fatal === null ? 0 : 1);
  reject('incomplete-discovery', aggregate.discovery.complete === true ? 0 : 1);
  for (const [code, count] of Object.entries(aggregate.issuesByCode)) if (code !== 'SGRAPH0008') reject('graph-issue', count);
  reject('resolver-issue', sum(aggregate.resolution.issuesByCode) + composition.resolved.diagnostics.filter(row => row.severity === 'error').length);
  for (const {sourceIntegrity} of Object.values(aggregate.languages)) {
    reject('source-integrity', sourceIntegrity.changed + sourceIntegrity.verificationFailures + sourceIntegrity.checked - sourceIntegrity.matching);
  }

  const compare = profile.pathPolicy.caseComparison === 'exact' ? value => value : fold, oversized = new Set();
  const digest = sourcePath => sources.oversized.get(sourcePath)?.sha256 ?? sources.digests.get(sourcePath);
  for (const [sourcePath, file] of trace.files) {
    const failures = sum(file.failureCounts), found = sources.oversized.get(sourcePath);
    if (failures === 0) continue;
    // Every failure of the file must be a recorded read-limit rejection of the same verified bytes.
    if (!found || !found.verified || file.fingerprint !== null || file.failureCounts.resource !== failures || found.rejections !== failures) {
      reject('technical-failure'); continue;
    }
    oversized.add(compare(portable(sourcePath))); observe(sourcePath, {cause: SIZE, diagnostics: 0});
  }
  for (const {sourcePath, result} of trace.analyses) {
    const {listable, unsupported} = errorCodes(result);
    reject('unsupported-error', unsupported);
    if (listable > 0) observe(sourcePath, {cause: CODE_BY_LANGUAGE[result.language], diagnostics: listable});
  }

  // SGRAPH0008 also covers a candidate TOC that is missing on disk, which leaves no file record or failure.
  // Only a size deviation may explain a candidate that was not loaded.
  const {selection} = aggregate;
  reject('unexplained-selection', selection.unresolved + selection.ambiguous + selection.invalid);
  const explained = tocPath => {
    const normalized = normalizeGraphPath(tocPath, [], {maximumUnits: profile.limits.pathUnits});
    return normalized.status === 'ready' && oversized.has(compare(normalized.components.join('/')));
  };
  for (const group of trace.groups) {
    if (group.selection === null && (group.candidates.length === 0 ||
        group.candidates.some(row => row.loaded === null && !explained(row.tocPath)))) reject('unexplained-selection');
  }
  reject('no-selected-group', selection.selected > 0 ? 0 : 1);

  const knownDeviations = Object.fromEntries(CAUSES.map(cause => [cause, {files: 0, diagnostics: 0}])), matched = new Set();
  for (const [sourcePath, row] of observed) {
    const key = portable(sourcePath), entry = deviations.get(key);
    if (!entry) {reject('unlisted-deviation'); continue;}
    matched.add(key);
    if (entry.sha256 !== digest(sourcePath)) reject('changed-file');
    else if (entry.cause !== row.cause || entry.diagnostics !== row.diagnostics) reject('different-deviation');
    else {knownDeviations[row.cause].files++; knownDeviations[row.cause].diagnostics += row.diagnostics;}
  }
  reject('stale-entry', deviations.size - matched.size);
  return {schemaVersion: 1, verdict: Object.keys(reasons).length === 0 ? 'accepted-with-known-deviations' : 'rejected',
    reasons, knownDeviations, aggregate};
}
