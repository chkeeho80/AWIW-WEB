const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const queryValue = (query, key) => query?.get ? query.get(key) : query?.[key];
const actions = Object.freeze({
  create: 'createSession', command: 'sendCommand', input: 'sendInput', interrupt: 'interruptSession', end: 'endSession',
  'save-command': 'saveCommand', 'delete-command': 'removeCommand', 'delete-session': 'removeSession', 'restore-session': 'restoreSession',
});

export function createComfyTerminalHttpHandler({ operations, assertAvailable, assertEnvironment }) {
  return async function handle({ method, path, query, body = {} }) {
    const match = /^\/api\/comfy\/environments\/([^/]+)\/terminal$/.exec(path);
    if (!match) return null;
    assertAvailable();
    const id = decodeURIComponent(match[1]);
    if (method === 'GET') return { data: await operations.read(id, { sessionId: queryValue(query, 'sessionId'), after: queryValue(query, 'after') }) };
    if (method !== 'POST') { await assertEnvironment(id); throw fail(405, 'Use GET or POST for this console.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) { await assertEnvironment(id); throw fail(400, 'Provide a console action.'); }
    const operation = Object.hasOwn(actions, body.action) ? actions[body.action] : null;
    if (!operation) { await assertEnvironment(id); throw fail(400, 'Unknown console action.'); }
    return { data: await operations[operation](id, body) };
  };
}
