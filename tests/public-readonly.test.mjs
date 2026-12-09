/** Rules approved in issue #103. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { verifyTypeScriptContract } from './test-node.mjs';

const stable = ['diagnostics', 'addon-metadata', 'toc-parser', 'global-registry', 'toc-metadata-adapter', 'lua-analysis', 'xml-parser', 'xml-analysis'];
const beta = ['file-references', 'luals-globals', 'game-api-names'];
const tags = name => {
  const text = fs.readFileSync(`api/baselines/${name}.d.ts`, 'utf8');
  return { public: (text.match(/@public\b/gu) ?? []).length, beta: (text.match(/@beta\b/gu) ?? []).length };
};

test('the 8 stable packages are public and the 3 newer packages stay in beta', () => {
  const counts = Object.fromEntries([...stable, ...beta].map(name => [name, tags(name)]));
  assert.equal(stable.reduce((sum, name) => sum + counts[name].public, 0), 80);
  assert.equal(beta.reduce((sum, name) => sum + counts[name].beta, 0), 16);
  for (const name of stable) assert.equal(counts[name].beta, 0, name);
  for (const name of beta) assert.equal(counts[name].public, 0, name);
});

test('no field in the stable packages can be assigned to', () => {
  for (const name of stable) {
    const text = fs.readFileSync(`api/baselines/${name}.d.ts`, 'utf8');
    assert.deepEqual(text.split('\n').filter(line => /^\s+[A-Za-z_$][\w$]*\??:\s/u.test(line)), [], name);
  }
});

test('readonly fields can be read but not assigned', () => {
  verifyTypeScriptContract('tests/contracts/public-readonly.ts');
});
