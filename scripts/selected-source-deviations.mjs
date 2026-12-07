/** Stage 7 acceptance with an exact private list of known deviations. The aggregate and its status never change.
 * The list names local files, so only fixed reason codes and counts may leave this module.
 */
import {createHash} from 'node:crypto';

const CODE_BY_LANGUAGE = {toc: 'TOC0001', lua: 'LUA0002', xml: 'XML0002'};
const SIZE = 'toc-size-limit', CAUSES = [...Object.values(CODE_BY_LANGUAGE), SIZE];
const TOC_BYTES = 8 * 1024 * 1024; // The engine's fixed TOC read limit.
const portable = value => value.replaceAll('\\', '/');
const fold = value => portable(value).replace(/[A-Z]/gu, letter => letter.toLowerCase());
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

/** Hash the bytes the engine actually analyzes. The run's own final verification proves they did not change. */
export function recordSourceDigests(host) {
  const digests = new Map(), read = host.readSource;
  host.readSource = async (sourcePath, maximum) => {
    const result = await read(sourcePath, maximum);
    digests.set(sourcePath, createHash('sha256').update(result.bytes).digest('hex'));
    return result;
  };
  return digests;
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

export function assessKnownDeviations({trace, composition, aggregate, digests, deviations, inspectOversized}) {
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

  const oversized = new Set();
  for (const [sourcePath, file] of trace.files) {
    if (sum(file.failureCounts) === 0) continue;
    let found = null;
    if (file.language === 'toc' && file.fingerprint === null && file.failureCounts.resource === sum(file.failureCounts)) {
      try {found = inspectOversized(sourcePath);} catch { /* An unreadable file stays a technical failure. */ }
    }
    if (found === null || !(found.byteLength > TOC_BYTES)) {reject('technical-failure'); continue;}
    digests.set(sourcePath, found.sha256); oversized.add(fold(sourcePath)); observe(sourcePath, {cause: SIZE, diagnostics: 0});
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
  for (const group of trace.groups) {
    if (group.selection === null && (group.candidates.length === 0 ||
        group.candidates.some(row => row.loaded === null && !oversized.has(fold(row.tocPath))))) reject('unexplained-selection');
  }
  reject('no-selected-group', selection.selected > 0 ? 0 : 1);

  const knownDeviations = Object.fromEntries(CAUSES.map(cause => [cause, {files: 0, diagnostics: 0}])), matched = new Set();
  for (const [sourcePath, row] of observed) {
    const key = portable(sourcePath), entry = deviations.get(key);
    if (!entry) {reject('unlisted-deviation'); continue;}
    matched.add(key);
    if (entry.sha256 !== digests.get(sourcePath)) reject('changed-file');
    else if (entry.cause !== row.cause || entry.diagnostics !== row.diagnostics) reject('different-deviation');
    else {knownDeviations[row.cause].files++; knownDeviations[row.cause].diagnostics += row.diagnostics;}
  }
  reject('stale-entry', deviations.size - matched.size);
  return {schemaVersion: 1, verdict: Object.keys(reasons).length === 0 ? 'accepted-with-known-deviations' : 'rejected',
    reasons, knownDeviations, aggregate};
}
