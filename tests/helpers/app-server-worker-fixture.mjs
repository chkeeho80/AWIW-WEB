import { EventEmitter } from 'node:events';
import { appendFileSync } from 'node:fs';

const path = process.env.AWIW_WORKER_BOOTSTRAP_EVENTS;
if (!path || !process.send) throw new Error('This fixture requires the worker bootstrap test.');
const originalSend = process.send.bind(process);
const record = (phase, data = {}) => {
  appendFileSync(path, JSON.stringify({ phase, ...data }) + '\n');
  originalSend({ type: 'fixture:event', phase, ...data });
};
process.send = (message, ...args) => {
  if (message?.type === 'awiw:ready') record('ready');
  return originalSend(message, ...args);
};
export async function createApp() {
  record('app-created'); const server = new EventEmitter();
  server.listen = () => queueMicrotask(() => server.emit('listening'));
  return { server,
    aiConnections: { restore: async () => {
      record('openai-restored');
      if (process.env.AWIW_WORKER_BOOTSTRAP_OPENAI_FAIL === '1') throw new Error('private-fixture-openai-failure');
    } },
    remoteAiConnections: { restore: async () => record('remote-ai-restored') },
    comfy: { runtime: { startRuntime: async input => record('restored-runtime', input) },
      prepareDefault: async () => {
        record('prepare-default');
        if (process.env.AWIW_WORKER_BOOTSTRAP_FAIL === '1') throw new Error('fixture-preparation-failure');
        return { id: 'first-builtin', status: 'preparing' };
      } },
    executionEnvironments: { refresh: async () => record('registry-refreshed') },
    close: async () => record('app-closed'),
  };
}
