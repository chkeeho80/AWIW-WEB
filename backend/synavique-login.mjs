import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { SYNAVIQUE_PROVIDERS } from '../shared/synavique-provider-ids.js';
import { resolveProviderCommand, subscriptionEnvironment, terminateProviderProcess } from './synavique-providers.mjs';

/** Local UI starts only a fixed native account-login command, never caller args. */
export function createSynaviqueLogin({ appRoot, isBusy = () => false, launch = spawn }) {
  const jobs = new Map();
  const view = job => job ? { id: job.id, provider: job.provider, status: job.status, startedAt: job.startedAt }
    : { status: 'idle' };
  return {
    status(provider) { return view(jobs.get(provider)); },
    async start(provider, { command } = {}) {
      if (!SYNAVIQUE_PROVIDERS.includes(provider)) throw Object.assign(new Error('Unknown AI provider.'), { statusCode: 400 });
      if (process.platform !== 'win32') throw Object.assign(new Error('Use the native CLI to sign in on this operating system.'), { statusCode: 409 });
      if (isBusy()) throw Object.assign(new Error('Finish or stop the current AI conversation before signing in.'), { statusCode: 409, code: 'LOGIN_BUSY' });
      const previous = jobs.get(provider);
      if (previous?.status === 'waiting') return view(previous);
      const spec = resolveProviderCommand(provider, command);
      const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const job = { id: randomUUID(), provider, status: 'waiting', startedAt: new Date().toISOString() };
      const child = launch(powershell, ['-NoLogo', '-NoProfile', '-File', path.join(appRoot, 'scripts', 'synavique-cli-login.ps1'), '-LaunchWindow',
        '-Provider', provider, '-Executable', spec.executable, ...(spec.prefix.length ? ['-EntryPoint', spec.prefix[0]] : [])], {
        cwd: appRoot, shell: false, windowsHide: true, env: subscriptionEnvironment(), stdio: 'ignore',
      });
      job.child = child; jobs.set(provider, job);
      const timer = setTimeout(() => { if (job.status === 'waiting') { job.status = 'expired'; terminateProviderProcess(child); } }, 15 * 60 * 1000);
      timer.unref?.(); job.timer = timer;
      child.once('error', () => { job.status = 'failed'; clearTimeout(timer); });
      child.once('close', code => { if (job.status === 'waiting') job.status = code === 0 ? 'finished' : 'closed'; clearTimeout(timer); });
      return view(job);
    },
    close() { for (const job of jobs.values()) { clearTimeout(job.timer); if (job.status === 'waiting') terminateProviderProcess(job.child); } },
  };
}
