import { lstat, stat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { parseGitStatus } from './comfy-git-state.mjs';
import { redactSensitiveText } from './sensitive-text.mjs';

// Remote identity remains an unabridged URL. Only credential-bearing parts are
// replaced; unrelated query parameters and a long repository path stay exact.
export function comfyGitRemoteDisplay(value) {
  return String(value ?? '')
    .replace(/(https?:\/\/)[^/@\s]+@/gi, '$1[redacted]@')
    .replace(/([?&](?:token|api[_-]?key|key|secret|access[_-]?token|private[_-]?token|oauth[_-]?token|auth[_-]?token|pat)=)[^&\s#]+/gi, '$1[redacted]')
    .replace(/\b(?:github_pat_[A-Za-z0-9_]+|gh[pousr]_[A-Za-z0-9]{8,})\b/g, '[redacted]');
}

export function comfyGitDiagnosticDetail(value) {
  return redactSensitiveText(comfyGitRemoteDisplay(value)
    .replace(/(\bauthorization\s*:\s*)(?:Basic|Bearer)\s+[^\s,;]+/gi, '$1[redacted]'))
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Cf}]/gu, '')
    .trim().slice(0, 800);
}

const failure = (reasonCode, operation, detail) => ({ git: false,
  gitInspection: { state: reasonCode === 'not_git' ? 'missing' : reasonCode === 'git_metadata_invalid' ? 'invalid' : 'failed',
    reasonCode, operation, detail: comfyGitDiagnosticDetail(detail) } });

// Inspection only: never create metadata, fetch, change branches or repair a
// checkout. A neighboring/parent repository is not this installation's source.
export async function inspectComfyGitSource(root, git) {
  let metadata;
  try { metadata = await lstat(join(root, '.git')); }
  catch (error) {
    return failure(error.code === 'ENOENT' ? 'not_git' : 'git_inspection_failed', 'metadata', error.message);
  }
  // A .git file is a normal linked-worktree checkout. Git validates its target;
  // do not require a directory or a branch for an official Core tag checkout.
  if (metadata.isDirectory()) {
    for (const [name, kind] of [['HEAD', 'file'], ['objects', 'directory'], ['refs', 'directory']]) {
      try {
        const entry = await stat(join(root, '.git', name));
        if (kind === 'file' ? !entry.isFile() : !entry.isDirectory())
          return failure('git_metadata_invalid', 'metadata', `The Git ${name} ${kind} is invalid.`);
      } catch (error) {
        return failure(error.code === 'ENOENT' ? 'git_metadata_invalid' : 'git_inspection_failed', 'metadata',
          error.code === 'ENOENT' ? `The Git ${name} ${kind} is missing.` : error.message);
      }
    }
  }
  let operation = 'repository-root';
  try {
    if (await realpath(await git(root, ['rev-parse', '--show-toplevel'])) !== await realpath(root))
      return failure('git_metadata_invalid', operation, 'Git identified a different repository instead of this installation.');
    // Retain the failing command while independent reads keep their existing
    // concurrency. This does not fetch or start any installation operation.
    const inspect = async (name, args) => {
      try { return await git(root, args); }
      catch (error) { error.gitOperation = name; throw error; }
    };
    const [head, branch, status, remote] = await Promise.all([
      inspect('head', ['rev-parse', 'HEAD']), inspect('branch', ['branch', '--show-current']),
      inspect('source-changes', ['status', '--porcelain=v1', '-z', '--untracked-files=normal']),
      inspect('origin', ['remote', 'get-url', 'origin']).catch(error => {
        if (/No such remote/i.test(error.gitStderr || error.stderr || error.message)) return '';
        throw error;
      }),
    ]);
    return { git: true, head, branch, ...parseGitStatus(status),
      remote: comfyGitRemoteDisplay(remote), gitInspection: { state: 'verified' } };
  } catch (error) {
    return failure((error.gitErrorCode || error.code) === 'ENOENT' ? 'git_unavailable' : 'git_inspection_failed',
      error.gitOperation || operation, error.gitStderr || error.stderr || error.message);
  }
}
