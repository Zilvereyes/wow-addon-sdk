/** Opt-in read-only Stage 7 acceptance CLI: one full selected-source run checked against a private known-deviation list.
 * Only the verdict, fixed reason codes and the public count projection are serialized.
 */
import path from 'node:path';
import fs from 'node:fs';
import {readBoundedFile} from './read-bounded-file.mjs';
import {getGraphRequest, prepareGraphContext} from './selected-source-context.mjs';
import {validateXmlProviderProfile} from './xml-provider-validation.mjs';
import {validateXmlInlineProfile} from './xml-inline-lua-validation.mjs';
import {createSelectedSourceHost} from './selected-source-host.mjs';
import {analyzeSelectedSourceEvidence} from './selected-source-graph.mjs';
import {assessKnownDeviations, recordSourceEvidence, validateKnownDeviations} from './selected-source-deviations.mjs';
import {graphFailurePhase, groupFailureSubcode} from './selected-source-failures.mjs';

const required = ['--graph-profile', '--resolution-profile', '--xml-provider-profile', '--xml-inline-lua-profile', '--known-deviations'];
const invalid = () => {throw Error('Invalid selected-source CLI input.');};
const json = filename => JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(readBoundedFile(filename, 1024 * 1024)));
let root, request, context, deviations;
try {
  const args = process.argv.slice(2), flags = new Map();
  root = args.shift();
  if (typeof root !== 'string' || !path.isAbsolute(root) || root.includes('\0') ||
    /^(?:[\\/]{2}|[A-Za-z]+:\/\/)/u.test(root) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/u.test(root))) invalid();
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index], value = args[index + 1];
    if ((!required.includes(flag) && flag !== '--lua-input-profile') || flags.has(flag) ||
      typeof value !== 'string' || value.length === 0 || value.startsWith('--')) invalid();
    flags.set(flag, value);
  }
  if (required.some(flag => !flags.has(flag)) || (flags.has('--lua-input-profile') && flags.get('--lua-input-profile') !== 'corpus-files')) invalid();
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) invalid();
  const resolution = json(flags.get('--resolution-profile'));
  request = {profile: json(flags.get('--graph-profile')), environment: resolution.environment, selectionPolicy: resolution.selectionPolicy,
    conditionPolicy: resolution.conditionPolicy, xmlPolicy: validateXmlProviderProfile(json(flags.get('--xml-provider-profile'))),
    inlineProfile: validateXmlInlineProfile(json(flags.get('--xml-inline-lua-profile'))), luaInputProfile: flags.get('--lua-input-profile') ?? 'bounded'};
  deviations = validateKnownDeviations(json(flags.get('--known-deviations')));
  context = prepareGraphContext(request);
} catch {
  process.stderr.write('Invalid selected-source acceptance input.\n'); process.exitCode = 2;
}
if (context) {
  let phase = 'initializeHost';
  try {
    const host = await createSelectedSourceHost(root, context), sources = recordSourceEvidence(host);
    phase = 'analyzeGroup';
    const evidence = await analyzeSelectedSourceEvidence(request, host, {onBeforeClose: sources.verifyOversized});
    const result = assessKnownDeviations({...evidence, profile: getGraphRequest(context).profile, sources, deviations});
    process.stdout.write(JSON.stringify(result) + '\n');
    process.exitCode = result.verdict === 'accepted-with-known-deviations' ? 0 : 1;
  } catch (error) {
    const detail = {phase: graphFailurePhase(error, phase), subcode: groupFailureSubcode(error)};
    process.stderr.write('Selected-source acceptance failed.\n' + JSON.stringify(detail) + '\n');
    process.exitCode = 1;
  }
}
