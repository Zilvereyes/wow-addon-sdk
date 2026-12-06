import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseToc } from '@wow-addon/toc-parser';
import { analyzeLua } from '@wow-addon/lua-analysis';
import { parseXml } from '@wow-addon/xml-parser';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const addonRoot = path.join(root, 'examples', 'classic-era-loader-probe', 'WoWAddonSDKLoaderProbe');

function filesBelow(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? filesBelow(fullPath) : entry.isFile() ? [fullPath] : [];
  });
}

test('Classic Era loader probe fixtures parse with the SDK and retain distinct path candidates', () => {
  const files = filesBelow(addonRoot);
  const relative = (file) => path.relative(addonRoot, file).replaceAll('\\', '/');
  const byPath = new Map(files.map((file) => [relative(file).toLowerCase(), file]));
  const tocFile = byPath.get('wowaddonsdkloaderprobe.toc');
  assert.ok(tocFile, 'probe TOC exists');

  const toc = parseToc(fs.readFileSync(tocFile, 'utf8'), relative(tocFile));
  assert.equal(toc.diagnostics.some((diagnostic) => diagnostic.severity === 'error'), false);
  const manifestEntries = toc.metadata.fileEntries.map((entry) => entry.path);
  for (const expected of [
    'Probe.lua', 'Direct\\Probe.xml', 'Sub\\NestedProbe.xml', 'Sub\\LuaIncludeProbe.xml',
    '[Family]\\FamilyProbe.lua', '[Game]\\GameProbe.lua',
  ]) assert.ok(manifestEntries.includes(expected), `TOC includes ${expected}`);

  for (const [template, candidate] of [
    ['[Family]\\FamilyProbe.lua', 'Classic\\FamilyProbe.lua'],
    ['[Game]\\GameProbe.lua', 'Vanilla\\GameProbe.lua'],
  ]) {
    assert.ok(manifestEntries.includes(template));
    assert.ok(byPath.has(candidate.replaceAll('\\', '/').toLowerCase()), `hypothesis candidate exists: ${candidate}`);
  }

  const markerNames = [];
  let luaCount = 0;
  let xmlCount = 0;
  for (const file of files) {
    const sourcePath = relative(file);
    const source = fs.readFileSync(file, 'utf8');
    if (file.toLowerCase().endsWith('.lua')) {
      const result = analyzeLua(source, sourcePath, { addonId: 'WoWAddonSDKLoaderProbe' });
      assert.equal(result.complete, true, `${sourcePath} has a complete Lua parse`);
      assert.deepEqual(result.diagnostics, [], `${sourcePath} has no Lua diagnostics`);
      markerNames.push(...[...source.matchAll(/WoWAddonSDKLoaderProbeMark\("([^"]+)"\)/gu)].map((match) => match[1]));
      luaCount++;
    } else if (file.toLowerCase().endsWith('.xml')) {
      const result = parseXml(source, sourcePath, { namespaceAware: true });
      assert.equal(result.complete, true, `${sourcePath} has a complete XML parse`);
      assert.deepEqual(result.diagnostics, [], `${sourcePath} has no XML diagnostics`);
      markerNames.push(...[...source.matchAll(/<OnLoad>\s*WoWAddonSDKLoaderProbeMark\("([^"]+)"\)\s*<\/OnLoad>/gu)].map((match) => match[1]));
      xmlCount++;
    }
  }

  assert.equal(luaCount, 11);
  assert.equal(xmlCount, 5);
  assert.equal(markerNames.length, 13);
  assert.equal(new Set(markerNames).size, markerNames.length, 'every reported marker is unique');

  const readme = fs.readFileSync(path.join(root, 'examples', 'classic-era-loader-probe', 'README.md'), 'utf8');
  for (const marker of markerNames) {
    assert.ok(readme.includes(`\`${marker}\``), `README documents the exact printed marker ${marker}`);
  }

  for (const [first, second] of [
    ['Direct/ProbePath.lua', 'ProbePath.lua'],
    ['Sub/NestedPathProbe.lua', 'NestedPathProbe.lua'],
    ['Sub/LuaIncludeProbe.lua', 'LuaIncludeProbe.lua'],
    ['Sub/NestedIncludeProbe.xml', 'NestedIncludeProbe.xml'],
    ['Sub/NestedIncludeScript.lua', 'NestedIncludeScript.lua'],
  ]) {
    assert.ok(byPath.has(first.toLowerCase()), `XML-directory candidate exists: ${first}`);
    assert.ok(byPath.has(second.toLowerCase()), `root candidate exists: ${second}`);
  }
});
