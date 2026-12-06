import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
const safeFailure = () => new Error('Unable to capture selected-source provenance.');

export function createSourceIdentity(repository, runGit = execFileSync) {
  try {
    const sourceCommit = runGit('git', ['rev-parse', '--verify', 'HEAD'], {
      cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    if (!/^[0-9a-f]{40,64}$/u.test(sourceCommit)) throw safeFailure();
    const trackedDiff = runGit('git', ['diff', '--binary', '--no-ext-diff', '--no-textconv', '--no-color', sourceCommit, '--'], {
      cwd: repository, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return {commit: sourceCommit, trackedDiffSha256: digest(trackedDiff)};
  } catch {
    throw safeFailure();
  }
}
