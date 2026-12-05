/** Opt-in read-only selected-source CLI that runs one group at a time and can resume.
 * Receipts under --receipt-directory hold derived counts only. Only the batch receipt is serialized.
 */
import path from 'node:path';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readBoundedFile} from './read-bounded-file.mjs';
import {prepareGraphContext} from './selected-source-context.mjs';
import {validateXmlProviderProfile} from './xml-provider-validation.mjs';
import {validateXmlInlineProfile} from './xml-inline-lua-validation.mjs';
import {runGroupedSelectedSources} from './selected-source-grouped.mjs';

const required = ['--graph-profile', '--resolution-profile', '--xml-provider-profile', '--xml-inline-lua-profile', '--receipt-directory'];
const optional = ['--lua-input-profile', '--runtime-id', '--client-family', '--client-version', '--client-build',
  '--client-interface', '--client-project', '--no-resume'];
const CLIENT_FAMILIES = new Set(['unknown', 'retail', 'classic-era', 'tbc-classic', 'wrath-classic', 'cataclysm-classic', 'mists-classic']);
const invalid = () => {throw Error('Invalid selected-source CLI input.');};
const digest = value => createHash('sha256').update(value).digest('hex');
function profile(filename) {
  const bytes = readBoundedFile(filename, 1024 * 1024);
  return {value: JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)), digest: digest(bytes)};
}
function clientIdentity(flags) {
  const keys = ['--client-family', '--client-version', '--client-build', '--client-interface', '--client-project'];
  const supplied = keys.filter(key => flags.has(key)).length;
  if (supplied === 0) return null;
  if (supplied !== keys.length) invalid();
  const family = flags.get('--client-family'), version = flags.get('--client-version'), buildText = flags.get('--client-build'),
    interfaceText = flags.get('--client-interface'), projectText = flags.get('--client-project');
  if (!/^\d+$/u.test(buildText) || !/^\d+$/u.test(interfaceText) || !/^\d+$/u.test(projectText)) invalid();
  const build = Number(buildText), interfaceVersion = Number(interfaceText), project = Number(projectText);
  if (!CLIENT_FAMILIES.has(family) || !/^\d+(?:\.\d+){1,3}$/u.test(version) ||
      !Number.isSafeInteger(build) || build < 1 || !Number.isSafeInteger(interfaceVersion) || interfaceVersion < 1 ||
      !Number.isSafeInteger(project) || project < 0) invalid();
  return {family, version, build, interfaceVersion, project};
}
function sourceIdentity() {
  const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const sourceCommit = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {cwd: repository, encoding: 'utf8'}).trim();
  if (!/^[0-9a-f]{40,64}$/u.test(sourceCommit)) invalid();
  const trackedDiff = execFileSync('git', ['diff', '--binary', 'HEAD', '--'], {cwd: repository, maxBuffer: 16 * 1024 * 1024});
  return {commit: sourceCommit, trackedDiffSha256: digest(trackedDiff)};
}
let root, request, receiptDirectory, runtimeId = '', resume = true, provenance;
try {
  const args = process.argv.slice(2), flags = new Map();
  root = args.shift();
  if (typeof root !== 'string' || !path.isAbsolute(root) || root.includes('\0') ||
    /^(?:[\\/]{2}|[A-Za-z]+:\/\/)/u.test(root) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/u.test(root))) invalid();
  for (let index = 0; index < args.length;) {
    const flag = args[index];
    if (flag === '--no-resume') {
      if (flags.has(flag)) invalid();
      flags.set(flag, true); index += 1; continue;
    }
    const value = args[index + 1];
    if ((!required.includes(flag) && !optional.includes(flag)) || flags.has(flag) ||
      typeof value !== 'string' || value.length === 0 || value.startsWith('--')) invalid();
    flags.set(flag, value); index += 2;
  }
  if (required.some(flag => !flags.has(flag)) || (flags.has('--lua-input-profile') && flags.get('--lua-input-profile') !== 'corpus-files')) invalid();
  if (flags.has('--runtime-id') && !/^[A-Za-z0-9._-]{1,64}$/u.test(flags.get('--runtime-id'))) invalid();
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) invalid();
  receiptDirectory = flags.get('--receipt-directory');
  const graphInput = profile(flags.get('--graph-profile')), resolutionInput = profile(flags.get('--resolution-profile')),
    xmlInput = profile(flags.get('--xml-provider-profile')), inlineInput = profile(flags.get('--xml-inline-lua-profile'));
  const graph = graphInput.value, resolution = resolutionInput.value,
    xmlPolicy = validateXmlProviderProfile(xmlInput.value), inlineProfile = validateXmlInlineProfile(inlineInput.value);
  request = {profile: graph, environment: resolution.environment, selectionPolicy: resolution.selectionPolicy,
    conditionPolicy: resolution.conditionPolicy, xmlPolicy, inlineProfile, luaInputProfile: flags.get('--lua-input-profile') ?? 'bounded'};
  runtimeId = flags.get('--runtime-id') ?? '';
  resume = !flags.has('--no-resume');
  provenance = {source: sourceIdentity(), runtime: {node: process.version, platform: process.platform, arch: process.arch},
    client: clientIdentity(flags), profileDigests: {graph: graphInput.digest, resolution: resolutionInput.digest,
      xmlProvider: xmlInput.digest, xmlInlineLua: inlineInput.digest}, luaInputProfile: request.luaInputProfile};
  prepareGraphContext(request); // Preflight before any host or receipt exists.
} catch {
  process.stderr.write('Invalid selected-source graph input.\n'); process.exitCode = 2; request = undefined;
}
if (request) {
  try {
    const {report, exitCode} = await runGroupedSelectedSources({root, request, receiptDirectory, runtimeId, resume, provenance});
    process.stdout.write(JSON.stringify(report) + '\n');
    process.exitCode = exitCode;
  } catch {
    process.stderr.write('Selected-source grouped analysis failed.\n'); process.exitCode = 1;
  }
}
