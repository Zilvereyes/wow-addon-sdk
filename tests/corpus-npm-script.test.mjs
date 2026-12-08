import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('..', import.meta.url));
const scripts = JSON.parse(fs.readFileSync(path.join(repository, 'package.json'), 'utf8')).scripts;
const nodeDirectory = path.dirname(process.execPath);
const npmCli = [
  process.env.npm_execpath,
  path.join(nodeDirectory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  path.join(nodeDirectory, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
].find(candidate => candidate && path.basename(candidate) === 'npm-cli.js' && fs.existsSync(candidate));

test('test:corpus still builds first', () => {
  assert.equal(scripts['pretest:corpus'], 'npm run build');
});

test('npm run test:corpus accepts a directory with spaces', { skip: npmCli ? false : 'npm CLI not found' }, () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'wow-sdk-npm-script-'));
  try {
    const root = path.join(workspace, 'World of Warcraft', 'AddOns');
    fs.mkdirSync(path.join(root, 'Authored'), { recursive: true });
    fs.writeFileSync(path.join(root, 'Authored', 'Authored.toc'), '## Interface: 11509\n## Title: Authored\n');
    // --ignore-scripts skips only pretest:corpus, so dist is not rebuilt while other tests use it.
    const result = spawnSync(process.execPath, [npmCli, 'run', '--silent', '--ignore-scripts', 'test:corpus', '--', root],
      { cwd: repository, encoding: 'utf8', timeout: 60_000 });
    assert.equal(result.error, undefined);
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.failures, []);
    assert.equal(report.parsed.toc, 1);
    assert.equal(result.status, 0);
  } finally { fs.rmSync(workspace, { recursive: true, force: true }); }
});
