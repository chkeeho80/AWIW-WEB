import { registerHooks } from 'node:module';

const worker = new URL('../../scripts/app-server-worker.mjs', import.meta.url).href;
const fixture = new URL('./app-server-worker-fixture.mjs', import.meta.url).href;
// Test-only dependency substitution. The production IPC worker and its
// supervisor startup/restoration code execute unchanged in a real child.
registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL === worker && specifier === '../server.mjs') return { url: fixture, shortCircuit: true };
  return nextResolve(specifier, context);
} });
