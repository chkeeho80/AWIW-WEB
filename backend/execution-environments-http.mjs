import { executionFailure as fail } from './execution-environments-contracts.mjs';

export function createExecutionEnvironmentsHttpHandler({ manager }) {
  return async ({ method, path, body = {} }) => {
    if (path === '/api/execution/environments') {
      if (method !== 'GET') throw fail(405, 'method_not_allowed', 'Method not allowed.');
      return { status: 200, data: await manager.list() };
    }
    if (path === '/api/execution/environments/default') {
      if (method === 'GET') { await manager.refresh(); return { status: 200, data: manager.selection() }; }
      if (method === 'PUT') return { status: 200, data: await manager.selectDefault(body) };
      throw fail(405, 'method_not_allowed', 'Method not allowed.');
    }
    const capabilities = path.match(/^\/api\/execution\/environments\/([^/]+)\/capabilities$/);
    if (capabilities) {
      if (!['GET', 'POST'].includes(method)) throw fail(405, 'method_not_allowed', 'Method not allowed.');
      return { status: 200, data: await manager.capabilities({ registryId: capabilities[1] }, { refresh: method === 'POST' }) };
    }
    if (path === '/api/execution/operations') {
      if (method !== 'GET') throw fail(405, 'method_not_allowed', 'Method not allowed.');
      return { status: 200, data: await manager.listOperations() };
    }
    const action = path.match(/^\/api\/execution\/operations\/([^/]+)\/(cancel|reconcile)$/);
    if (action) {
      if (method !== 'POST') throw fail(405, 'method_not_allowed', 'Method not allowed.');
      return { status: 200, data: action[2] === 'cancel' ? await manager.cancel(action[1]) : { items: await manager.reconcile(action[1]) } };
    }
    return null;
  };
}
