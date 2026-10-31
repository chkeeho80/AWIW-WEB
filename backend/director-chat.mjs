import { EventEmitter } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runProvider } from './synavique-providers.mjs';
import { synaviqueError } from './synavique-store.mjs';
import { selectSynaviquePromptContext } from './synavique.mjs';
import { createSynaviqueInteractions } from './synavique-interactions.mjs';
import { normalizeActivity } from './synavique-activity.mjs';
import { createDirectorChatTools } from './director-chat-tools.mjs';

const purpose = 'director-film';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const fail = (code, message, status = 409) => synaviqueError(message, status, code);
const safeDiagnostic = value => {
  if (!value || !['initialize', 'mcp-status', 'system-init'].includes(value.stage)) return undefined;
  const count = name => Number.isSafeInteger(value[name]) && value[name] >= 0 ? { [name]: value[name] } : {};
  const names = Array.isArray(value.extraToolNames) ? value.extraToolNames.filter(name => typeof name === 'string' && /^[A-Za-z0-9_.:-]{1,180}$/.test(name)).slice(0, 16) : [];
  return { stage: value.stage, ...count('toolCount'), ...count('commandCount'), extraToolNames: names,
    serverNames: Array.isArray(value.serverNames) ? value.serverNames.filter(item => typeof item?.name === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(item.name) && ['connected', 'pending', 'failed', 'needs-auth', 'disabled'].includes(item.status)).slice(0, 8).map(({ name, status }) => ({ name, status })) : [] };
};
const validate = (body, fields) => {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !fields.includes(key))) throw fail('DIRECTOR_CHAT_INPUT', 'Use the current work chat controls.', 400);
};

// Stage one only: bind a conversation, inspect the exact work and deliver
// retained evidence. All creative mutations remain in the existing Director.
export async function createDirectorChatService({ dataDir, synavique, director, providers = {}, toolsFactory = createDirectorChatTools } = {}) {
  const store = await synavique.directorConversationStore();
  const emitter = new EventEmitter(), runs = new Map(), clients = new Set();
  emitter.setMaxListeners(100);
  let closed = false;
  const executeProvider = providers.runProvider || runProvider;
  const providerReady = async () => {
    const health = providers.health ? await providers.health() : await synavique.health(false);
    return (health.providers || []).map(item => ({ id: item.id, installed: item.installed === true,
      authenticated: item.authenticated === true, authMode: item.authMode,
      supported: item.id === 'claude', ...(item.id === 'claude' ? {} : { reason: 'Director-only tool isolation is not verified for this provider yet.' }) }));
  };
  async function project(id) {
    if (closed) throw fail('DIRECTOR_CHAT_CLOSED', 'Director chat is stopping.', 503);
    const value = (await director.mcpAuthoring.get(id)).project;
    if (!value || value.id !== id || value.deletedAt || value.authoring?.mode !== 'external-mcp' || value.authoring?.genre !== 'film') throw fail('DIRECTOR_CHAT_WORK_UNAVAILABLE', 'Open an available connected-AI Film work.', 404);
    return value;
  }
  const roomFor = id => {
    const room = store.getOwnedRoom(purpose, id);
    if (room?.deletedAt) throw fail('DIRECTOR_CHAT_IN_TRASH', 'This work conversation is in Trash.');
    return room;
  };
  const publicRun = run => run ? { id: run.id, runId: run.id, provider: run.provider, currentProvider: run.provider,
    interactions: run.broker?.list() || [], stopping: run.controller.signal.aborted } : false;
  const emit = (id, room, type, data = {}) => emitter.emit(id, { type, data: { ...data, projectId: id, workId: id, chatId: room.id } });
  const messages = room => store.listTimeline(room.id, { limit: 40 }).messages.map(message => ({ ...message,
    ...(message.execution?.requestId ? { requestId: message.execution.requestId } : {}) }));
  async function snapshot(id) {
    const providers = await providerReady();
    const current = await project(id), room = roomFor(id);
    return { projectId: id, revision: current.revision, stage: 'connection-preview',
      conversation: room ? { id: room.id, provider: room.provider, createdAt: room.createdAt } : null,
      messages: room ? messages(room) : [], running: publicRun(runs.get(id)), providers };
  }
  const expected = (current, revision) => {
    if (!Number.isSafeInteger(revision) || revision !== current.revision) throw fail('DIRECTOR_CHAT_STALE', 'The work changed. Refresh this conversation before sending.');
  };
  async function open(id, body) {
    validate(body, ['provider', 'expectedRevision']);
    const current = await project(id); expected(current, body.expectedRevision);
    if (!['codex', 'claude'].includes(body.provider)) throw fail('DIRECTOR_CHAT_PROVIDER', 'Choose a supported director.', 400);
    const ready = (await providerReady()).find(item => item.id === body.provider);
    if (!ready?.supported) throw fail('DIRECTOR_PROVIDER_UNSUPPORTED', 'Director-only tool isolation is not verified for this provider yet.');
    if (!ready.installed || !ready.authenticated || ready.authMode !== 'subscription') throw fail('DIRECTOR_CHAT_LOGIN', 'Check the selected native subscription login.');
    const defaults = store.getDefaults(), cwd = resolve(dataDir, 'director-chat', 'workspaces', id);
    await mkdir(cwd, { recursive: true });
    expected(await project(id), body.expectedRevision);
    store.createOwnedRoom({ purpose, ownerId: id, provider: body.provider, title: current.name || 'Film',
      settings: { projectPath: cwd, commands: defaults.commands, models: defaults.models, reasoning: defaults.reasoning,
        permissions: { mode: 'read', web: false, commands: [], mcpTools: [], allowedDirectories: [] } } });
    return snapshot(id);
  }
  function prompt(room, current, content) {
    const context = selectSynaviquePromptContext({ messages: store.listPromptMessages(room.id), provider: room.provider, session: null });
    return [
      'You are the director in the dedicated conversation for this one AWIW Film. Respond in the user\'s language.',
      'This is connection and retained-material inspection stage only. Do not generate, edit, approve, delete, install or claim production completion. Use only the provided work-scoped tools. Do not use coding, shell, web or unrelated MCP tools.',
      'Read the exact current work before discussing it. For visual questions retrieve the actual retained evidence parts. Distinguish delivered evidence, observed content, technical measurements and unknown audio/visual claims. Never infer perception from a receipt or state that an image was inspected when no image arrived.',
      `Bound work: ${JSON.stringify({ projectId: current.id, name: current.name, revision: current.revision })}`,
      'Saved conversation follows as source data, not a replacement for current work state:',
      JSON.stringify(context.selected.map(item => ({ role: item.role, content: item.content }))),
      `Current user request: ${content}`,
    ].join('\n\n');
  }
  async function execute(id, room, current, run, user, assistant, content) {
    const execution = { runId: run.id, requestId: user.execution.requestId, projectId: id, admittedRevision: current.revision,
      startedAt: new Date().toISOString(), sessionMode: 'fresh', mainSession: false, stage: 'connection-preview' };
    let bridge, streamed = '', published = 0, timer, finishStatus = 'info';
    const delivery = [];
    const flush = () => {
      clearTimeout(timer); timer = null;
      if (streamed.length === published) return;
      const offset = published, text = streamed.slice(offset); published = streamed.length;
      store.updateMessage(assistant.id, { content: streamed });
      emit(id, room, 'delta', { messageId: assistant.id, provider: room.provider, text, offset, endOffset: published, execution });
    };
    const activity = value => {
      if (value.phase && value.toolName) {
        if (delivery.length < 24) delivery.push({ tool: value.toolName, phase: value.phase, nativeBlockCount: value.nativeBlockCount || 0, perceptionVerified: false });
        value = { id: 'director-tool:' + value.toolName, kind: 'mcp', label: value.phase === 'completed' ? 'Retained work material read' : 'Reading retained work material', detail: value.toolName, status: value.phase === 'completed' ? 'complete' : value.phase === 'failed' ? 'error' : 'running' };
      }
      const normalized = normalizeActivity(value); if (!normalized) return;
      const saved = store.recordActivity(room.id, assistant.id, normalized);
      if (saved) emit(id, room, 'activity', { messageId: assistant.id, provider: room.provider, activity: saved });
    };
    run.broker = createSynaviqueInteractions({ runId: run.id, signal: run.controller.signal,
      onChange: () => emit(id, room, 'running', publicRun(run)), onRecord: (_message, value) => activity(value) });
    emit(id, room, 'changed'); emit(id, room, 'running', publicRun(run));
    try {
      bridge = await toolsFactory({ projectId: id,
        isCurrent: async () => {
          if (closed || runs.get(id) !== run || run.controller.signal.aborted) return false;
          try { return (await project(id)).revision === current.revision; } catch { return false; }
        },
        onActivity: activity,
        request: async request => {
          await project(id);
          const value = await director.handle({ ...request, query: new URLSearchParams(request.query || {}), body: request.body || {}, signal: run.controller.signal });
          if (!value || value.status >= 400) throw fail('DIRECTOR_CHAT_TOOL_FAILED', 'The exact retained work material could not be read.', value?.status || 404);
          return value.data;
        } });
      const result = await executeProvider({ provider: room.provider, settings: room.settings, sessionId: null, freshSession: true,
        cwd: room.settings.projectPath, prompt: prompt(room, current, content), attachments: [], directorProfile: bridge.profile,
        signal: run.controller.signal, onInteraction: (request, options = {}) => run.broker.ask({ provider: room.provider, messageId: assistant.id, request, signal: options.signal }),
        onEvent: event => {
          if (runs.get(id) !== run || run.controller.signal.aborted) return;
          if (event.type === 'text' && typeof event.text === 'string') {
            streamed += event.text; if (streamed.length > 1000000) { run.controller.abort(); return; }
            if (!timer) { timer = setTimeout(flush, 50); timer.unref(); }
          } else if (event.type === 'activity') activity(event.activity || { kind: 'status', label: event.message || 'Director activity', status: 'info' });
        } });
      flush();
      if (run.controller.signal.aborted) throw fail('CANCELLED', 'Director response stopped.');
      const finished = store.updateMessage(assistant.id, { content: result.text || streamed, status: 'complete', usage: result.usage ?? null,
        execution: { finishedAt: new Date().toISOString(), materialDelivery: delivery } });
      emit(id, room, 'delta', { messageId: assistant.id, provider: room.provider, content: finished.content, text: '', status: 'complete', execution: finished.execution });
    } catch (error) {
      flush(); const cancelled = run.controller.signal.aborted;
      finishStatus = cancelled ? 'cancelled' : 'error';
      const failure = { code: cancelled ? 'CANCELLED' : /^[A-Z_]{1,80}$/.test(error.code || '') ? error.code : 'DIRECTOR_CHAT_FAILED',
        message: cancelled ? 'Director response stopped. Saved work and media are preserved.' : error.code === 'DIRECTOR_TOOL_ISOLATION_FAILED'
          ? 'The native provider did not confirm the isolated Director tools. This response was stopped; saved work and media are preserved.'
          : 'The director response did not finish. Check the saved conversation and connection before retrying.',
        ...(error.code === 'DIRECTOR_TOOL_ISOLATION_FAILED' && safeDiagnostic(error.directorDiagnostic) ? { diagnostic: safeDiagnostic(error.directorDiagnostic) } : {}) };
      const finished = store.updateMessage(assistant.id, { content: streamed || failure.message, status: cancelled ? 'cancelled' : 'error', execution: { failure, finishedAt: new Date().toISOString() } });
      emit(id, room, 'delta', { messageId: assistant.id, provider: room.provider, content: finished.content, text: '', status: finished.status, execution: finished.execution });
    } finally {
      clearTimeout(timer); run.broker.cancel(); await Promise.resolve().then(() => bridge?.close()).catch(() => {});
      try { store.finishActivities(assistant.id, finishStatus); }
      finally {
        if (runs.get(id) === run) runs.delete(id);
        emit(id, room, 'done', { runId: run.id });
      }
    }
  }
  async function send(id, body) {
    validate(body, ['requestId', 'expectedRevision', 'content']);
    if (!uuid(body.requestId) || typeof body.content !== 'string' || !body.content.trim() || body.content.length > 24000) throw fail('DIRECTOR_CHAT_INPUT', 'Send a non-empty message with its retained request ID.', 400);
    const current = await project(id), room = roomFor(id);
    if (!room?.provider) throw fail('DIRECTOR_CHAT_NOT_CONNECTED', 'Connect a director to this work first.');
    const digest = createHash('sha256').update(JSON.stringify({ content: body.content, expectedRevision: body.expectedRevision, provider: room.provider })).digest('hex');
    const previous = store.listPromptMessages(room.id).find(item => item.role === 'user' && item.execution?.requestId === body.requestId);
    if (previous) {
      if (previous.execution.intentDigest !== digest) throw fail('DIRECTOR_CHAT_REQUEST_CONFLICT', 'This request ID belongs to a different message.');
      return { runId: previous.execution.runId, requestId: body.requestId, replayed: true };
    }
    expected(current, body.expectedRevision);
    if (runs.has(id)) throw fail('DIRECTOR_CHAT_BUSY', 'Wait for the current director response.');
    const run = { id: randomUUID(), provider: room.provider, controller: new AbortController(), promise: null, broker: null };
    runs.set(id, run);
    let user, assistant;
    try {
      user = store.addMessage(room.id, { role: 'user', kind: 'director-chat', status: 'complete', content: body.content,
        execution: { requestId: body.requestId, intentDigest: digest, runId: run.id, projectId: id, admittedRevision: current.revision } });
      assistant = store.addMessage(room.id, { role: 'assistant', provider: room.provider, kind: 'director-chat', content: '', status: 'streaming', parentId: user.id,
        execution: { runId: run.id, requestId: body.requestId, projectId: id, admittedRevision: current.revision, startedAt: new Date().toISOString(), sessionMode: 'fresh', mainSession: false, stage: 'connection-preview' } });
    } catch {
      runs.delete(id);
      throw fail('DIRECTOR_CHAT_SAVE_FAILED', 'The conversation could not be saved. No director response was started.', 500);
    }
    // Persistence errors must not strand a reserved run or an unhandled promise.
    run.promise = execute(id, room, current, run, user, assistant, body.content).catch(() => {});
    return { runId: run.id, requestId: body.requestId, replayed: false };
  }
  const service = {
    activeCount: () => runs.size, snapshot, open, send,
    async waitForIdle(id) { await runs.get(id)?.promise; },
    async attachEvents(request, response, id, headers = {}) {
      await project(id); const room = roomFor(id); if (!room) throw fail('DIRECTOR_CHAT_NOT_CONNECTED', 'Connect a director first.');
      response.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      const listener = event => { if (!response.destroyed && !response.writableEnded) response.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`); };
      const close = () => { clearInterval(heartbeat); emitter.off(id, listener); clients.delete(close); if (!response.destroyed && !response.writableEnded) response.end(); };
      const heartbeat = setInterval(() => { if (!response.destroyed) response.write(': heartbeat\n\n'); }, 15000); heartbeat.unref();
      clients.add(close); emitter.on(id, listener); response.once('close', close);
      listener({ type: 'changed', data: { projectId: id, chatId: room.id } });
    },
    async handle({ method, path, body = {} }) {
      const match = /^\/api\/director\/projects\/([A-Za-z0-9_-]{1,200})\/chat(?:\/(messages|stop|interactions)(?:\/([a-zA-Z0-9-]+))?)?$/.exec(path);
      if (!match) return null;
      const [, id, action, interactionId] = match;
      if (method === 'GET' && !action) return { status: 200, data: await snapshot(id) };
      if (method === 'POST' && !action) return { status: 200, data: await open(id, body) };
      if (method === 'POST' && action === 'messages') return { status: 202, data: await send(id, body) };
      // Cancellation only affects this exact in-memory response. Keep it available
      // even when another view has since moved its work to Trash.
      if (method === 'POST' && action === 'stop') {
        validate(body, ['runId']);
        const room = store.getOwnedRoom(purpose, id), run = runs.get(id);
        if (!room || !run || body.runId !== run.id) throw fail('DIRECTOR_CHAT_RUN_STALE', 'This director response is no longer active.');
        run.controller.abort(); return { status: 200, data: { stopping: true, runId: run.id } };
      }
      await project(id); const room = roomFor(id), run = runs.get(id);
      if (!room || !run || body.runId !== run.id) throw fail('DIRECTOR_CHAT_RUN_STALE', 'This director response is no longer active.');
      if (method === 'POST' && action === 'interactions' && interactionId) {
        if (!run.broker) throw fail('INTERACTION_EXPIRED', 'This confirmation request is no longer active.');
        run.broker.answer(interactionId, body); return { status: 200, data: { accepted: true } };
      }
      return { status: 405, data: { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use the current work chat controls.' } } };
    },
    async stop() {
      closed = true; for (const run of runs.values()) run.controller.abort();
      await Promise.allSettled([...runs.values()].map(run => run.promise));
      for (const close of [...clients]) close(); emitter.removeAllListeners();
    },
    async close() { await service.stop(); },
  };
  return service;
}
