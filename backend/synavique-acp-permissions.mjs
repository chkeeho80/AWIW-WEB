import fs from 'node:fs';
import path from 'node:path';
import { isClaudeEditRequestWithinScope } from './synavique-claude-interactive.mjs';
import { sanitizeCommandText } from './synavique-activity.mjs';
import { inspectCommandRule } from '../src/synavique-command-policy.js';

// Native ACP permissions are not durable grants. Only the room's existing
// project-edit grant or exact command rules may avoid a one-call confirmation.
export function createSynaviqueAcpPermissions({ provider, settings, cwd, readOnly = false, onInteraction, signal }) {
  const work = !readOnly && settings.permissions?.mode === 'work';
  const folders = work ? settings.permissions?.allowedDirectories ?? [] : [];
  if (!Array.isArray(folders) || folders.length > 20 || folders.some(folder => typeof folder !== 'string' || !path.isAbsolute(folder) || /[\0\r\n]/.test(folder))) throw new Error('Invalid additional folders.');
  const roots = [cwd, ...folders].map(folder => fs.realpathSync.native(path.resolve(cwd, folder)));
  if (roots.some(root => !fs.statSync(root).isDirectory())) throw new Error('Invalid work folder.');
  const rules = work ? settings.permissions?.commands ?? [] : [];
  if (!Array.isArray(rules) || rules.length > 40) throw new Error('Invalid command rules.');
  const exact = new Set(rules.map(rule => {
    const parsed = inspectCommandRule(rule);
    if (!parsed.valid) throw new Error('Invalid command rule.');
    return parsed.kind === 'exact' ? parsed.command : null;
  }).filter(Boolean));
  const within = target => {
    // Antigravity sends POSIX-style drive paths in locations on Windows.
    if (process.platform === 'win32') target = target.replace(/^\/(?=[A-Za-z]:[/\\])/, '');
    return isClaudeEditRequestWithinScope({ tool_name: 'Edit', input: { file_path: target } }, roots, cwd);
  };
  return async call => {
    if (!work || signal?.aborted) return false;
    const input = call.rawInput || {}, name = provider === 'grok' ? call._meta?.['x.ai/tool']?.name : call.name;
    if (call.kind === 'edit' && ['write', 'write_file', 'search_replace', 'write_to_file', 'edit_file', 'replace_file_content', 'multi_replace_file_content'].includes(name)) {
      const targets = [input.file_path, input.Path, input.TargetFile, input.path,
        ...(call.locations || []).map(location => location.path),
        ...(call.content || []).filter(content => content.type === 'diff').map(content => content.path)].filter(value => value != null);
      return targets.length > 0 && targets.every(target => typeof target === 'string' && within(target));
    }
    if (call.kind !== 'execute' || !['run_terminal_command', 'run_command'].includes(name)) return false;
    const command = input.command ?? input.CommandLine;
    if (typeof command !== 'string' || !command.trim() || command.length > 1500 || command.includes('\0')) return false;
    const commandDirectory = input.cwd ?? input.Cwd;
    if (commandDirectory != null && (typeof commandDirectory !== 'string' || !within(commandDirectory))) return false;
    // Pattern grants retain their legacy Claude meaning. Never reinterpret
    // wildcard rules or shell operators as an ACP preapproval.
    if (inspectCommandRule(command, { exact: true }).valid && exact.has(command.trim())) return true;
    if (typeof onInteraction !== 'function') return false;
    const decision = await onInteraction({ kind: 'permission', toolName: name,
      title: 'Run command', detail: sanitizeCommandText(command, 2000) + '\n' + sanitizeCommandText(commandDirectory || cwd, 500) }, { signal });
    return decision?.decision === 'allow' && !signal?.aborted && (commandDirectory == null || within(commandDirectory));
  };
}
