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
import { DIRECTOR_CHAT_QUEUE_LIMIT, directorChatQueueState, directorChatPending, directorChatContextMessage, directorChatQueueSummary } from './director-chat-queue.mjs';
import { nativeDirectorActor, NATIVE_CODEX_EVIDENCE_PROFILES } from '../mcp/actor.mjs';
import { SYNAVIQUE_APP_APPROVAL_MODES, synaviqueAppApprovalMode } from './synavique-app-permissions.mjs';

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

// Dedicated work conversations reuse the existing owners and native permissions.
// The server records execution mode on admission; old queued reads stay reads.
export async function createDirectorChatService({ dataDir, synavique, director, providers = {}, toolsFactory = createDirectorChatTools, workspaceState, sharedRequest, executionMode = 'production', nativeEvidenceProfile = NATIVE_CODEX_EVIDENCE_PROFILES.ordered,
  conversationPurpose = 'director-film', apiBase = '/api/director/projects', readWork, buildWorkPrompt, appProfileFactory } = {}) {
  const purpose = conversationPurpose;
  if (!['director-film', 'director-ai-influencer'].includes(purpose) || !['/api/director/projects', '/api/ai-influencer/works'].includes(apiBase)
    || (purpose === 'director-ai-influencer') !== (apiBase === '/api/ai-influencer/works')
    || purpose === 'director-ai-influencer' && (typeof readWork !== 'function' || typeof buildWorkPrompt !== 'function' || typeof appProfileFactory !== 'function')) throw new TypeError('Use one declared work conversation owner.');
  const route = new RegExp('^' + apiBase + '/([A-Za-z0-9_-]{1,200})/chat(?:/(messages|stop|interactions|queue|approvals)(?:/([a-zA-Z0-9-]+))?)?$');
  if (!['read-only', 'production'].includes(executionMode)) throw new TypeError('Use a declared Director conversation execution mode.');
  // Native ordered-sheet consumption was checked in the blind 20-frame,
  // two-part 2026-10-31 probe. This is not audio, video playback or quality QA.
  if (!Object.values(NATIVE_CODEX_EVIDENCE_PROFILES).includes(nativeEvidenceProfile)) throw new TypeError('Use a tested native Director evidence transport profile.');
  const store = await synavique.directorConversationStore();
  const emitter = new EventEmitter(), runs = new Map(), clients = new Set(), mutations = new Map(), recoveredRooms = new Set(), knownRooms = new Map();
  emitter.setMaxListeners(100);
  let closed = false;
  const executeProvider = providers.runProvider || runProvider;
  const providerReady = async () => {
    const health = providers.health ? await providers.health() : await synavique.health(false);
    return (health.providers || []).map(item => ({ id: item.id, installed: item.installed === true,
      authenticated: item.authenticated === true, authMode: item.authMode,
      supported: ['codex', 'claude'].includes(item.id) }));
  };
  async function project(id) {
    if (closed) throw fail('DIRECTOR_CHAT_CLOSED', 'Director chat is stopping.', 503);
    if (readWork) {
      const value = await readWork(id);
      if (!value || value.id !== id || value.deletedAt || !Number.isSafeInteger(value.revision)) throw fail('DIRECTOR_CHAT_WORK_UNAVAILABLE', 'Open an available work.', 404);
      return value;
    }
    const value = (await director.mcpAuthoring.get(id)).project;
    if (!value || value.id !== id || value.deletedAt || value.authoring?.mode !== 'external-mcp' || value.authoring?.genre !== 'film') throw fail('DIRECTOR_CHAT_WORK_UNAVAILABLE', 'Open an available connected-AI Film work.', 404);
    return value;
  }
  const updateQueue = (room, message, state, patch = {}) => store.updateMessage(message.id, {
    status: ['accepted', 'queued', 'paused', 'needs-review'].includes(state) ? 'queued' : 'complete',
    execution: { queue: { ...message.execution.queue, ...patch, state } },
  });
  function recoverRoom(room) {
    if (recoveredRooms.has(room.id)) return;
    for (const message of store.listPromptMessages(room.id)) if (message.role === 'user' && ['accepted', 'queued', 'reviewing'].includes(directorChatQueueState(message))) {
      updateQueue(room, message, 'paused', { reason: 'app-restarted-explicit-resume-required' });
    }
    recoveredRooms.add(room.id);
  }
  const roomFor = id => {
    const room = store.getOwnedRoom(purpose, id);
    if (room?.deletedAt) throw fail('DIRECTOR_CHAT_IN_TRASH', 'This work conversation is in Trash.');
    if (room) { recoverRoom(room); knownRooms.set(id, room); }
    return room;
  };
  const withMutation = (id, task) => {
    const prior = mutations.get(id) || Promise.resolve(), next = prior.catch(() => {}).then(task);
    mutations.set(id, next);
    void next.finally(() => { if (mutations.get(id) === next) mutations.delete(id); }).catch(() => {});
    return next;
  };
  const publicRun = run => run ? { id: run.id, runId: run.id, provider: run.provider, currentProvider: run.provider,
    interactions: run.broker?.list() || [], stopping: run.controller.signal.aborted } : false;
  const emit = (id, room, type, data = {}) => emitter.emit(id, { type, data: { ...data, projectId: id, workId: id, chatId: room.id } });
  const messages = room => store.listTimeline(room.id, { limit: 40 }).messages.map(message => ({ ...message,
    ...(message.execution?.requestId ? { requestId: message.execution.requestId } : {}) }));
  async function snapshot(id) {
    const providers = await providerReady();
    const current = await project(id), room = roomFor(id);
    return { projectId: id, revision: current.revision, stage: executionMode === 'production' ? 'work-conversation' : 'connection-preview',
      conversation: room ? { id: room.id, provider: room.provider, createdAt: room.createdAt, appApprovalSupported: Boolean(appProfileFactory) && executionMode === 'production', appApproval: synaviqueAppApprovalMode(room.settings) } : null,
      messages: room ? messages(room) : [], running: publicRun(runs.get(id)), providers,
      queue: directorChatQueueSummary(room ? store.listPromptMessages(room.id) : []) };
  }
  const expected = (current, revision) => {
    if (!Number.isSafeInteger(revision) || revision !== current.revision) throw fail('DIRECTOR_CHAT_STALE', 'The work changed. Refresh this conversation before sending.');
  };
  async function open(id, body) {
    validate(body, ['provider', 'expectedRevision']);
    const current = await project(id); expected(current, body.expectedRevision);
    if (!['codex', 'claude'].includes(body.provider)) throw fail('DIRECTOR_CHAT_PROVIDER', 'Choose a supported director.', 400);
    const ready = (await providerReady()).find(item => item.id === body.provider);
    if (!ready?.supported) throw fail('DIRECTOR_PROVIDER_UNSUPPORTED', 'This native provider is not available for Film conversations.');
    if (!ready.installed || !ready.authenticated || ready.authMode !== 'subscription') throw fail('DIRECTOR_CHAT_LOGIN', 'Check the selected native subscription login.');
    const defaults = store.getDefaults(), cwd = resolve(dataDir, purpose === 'director-film' ? 'director-chat' : 'ai-influencer-chat', 'workspaces', id);
    await mkdir(cwd, { recursive: true });
    expected(await project(id), body.expectedRevision);
    store.createOwnedRoom({ purpose, ownerId: id, provider: body.provider, title: current.name || 'Film',
      settings: { projectPath: cwd, commands: defaults.commands, models: defaults.models, reasoning: defaults.reasoning,
        permissions: { mode: 'read', web: false, commands: [], mcpTools: [], allowedDirectories: [] } } });
    return snapshot(id);
  }
  const approvalView = room => ({ appApproval: synaviqueAppApprovalMode(room.settings), modes: [...SYNAVIQUE_APP_APPROVAL_MODES],
    scope: 'current-conversation', appliesFrom: 'next-message', protectedActionsRequireConfirmation: true });
  async function approvals(id, body) {
    validate(body, ['appApproval']);
    if (!Object.hasOwn(body, 'appApproval') || !SYNAVIQUE_APP_APPROVAL_MODES.includes(body.appApproval)) throw fail('INVALID_APP_APPROVAL', 'Choose a supported AWIW approval setting.', 400);
    return withMutation(id, async () => {
      await project(id); const room = roomFor(id);
      if (!room) throw fail('DIRECTOR_CHAT_NOT_CONNECTED', 'Connect a director first.');
      if (synaviqueAppApprovalMode(room.settings) !== body.appApproval) store.updateRoom(room.id, { settings: { permissions: { appApproval: body.appApproval } } });
      const saved = roomFor(id); emit(id, saved, 'changed');
      return approvalView(saved);
    });
  }
  const clientTarget = target => {
    if (target === undefined) return undefined;
    if (!target || typeof target !== 'object' || Array.isArray(target) || Object.keys(target).some(key => !['nodeId', 'bindingDigest'].includes(key))
      || typeof target.nodeId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(target.nodeId) || !/^[a-f0-9]{64}$/.test(target.bindingDigest || '')) {
      throw fail('DIRECTOR_CHAT_TARGET_INVALID', 'Select one exact current canvas item.', 400);
    }
    return { nodeId: target.nodeId, bindingDigest: target.bindingDigest };
  };
  async function captureTarget(id, current, target) {
    if (workspaceState?.capture) return workspaceState.capture({ projectId: id, expectedRevision: current.revision, target });
    if (target) throw fail('DIRECTOR_CHAT_TARGET_UNAVAILABLE', 'Exact canvas targeting is not available for this connection.');
    return { projectId: id, projectRevision: current.revision, kind: 'work', title: current.name,
      bindingDigest: createHash('sha256').update(JSON.stringify([id, current.revision])).digest('hex') };
  }
  async function checkTarget(id, binding, acceptedIntentDigest) {
    if (workspaceState?.check) return workspaceState.check({ projectId: id, binding, ...(acceptedIntentDigest ? { acceptedIntentDigest } : {}) });
    const current = await project(id);
    return { current: binding?.projectId === id && binding?.projectRevision === current.revision, reason: 'work-version-changed' };
  }
  function pausePending(id, room, reason, exceptId = null) {
    for (const message of store.listPromptMessages(room.id)) if (message.id !== exceptId && directorChatPending(message) && directorChatQueueState(message) !== 'paused') updateQueue(room, message, 'paused', { reason });
    emit(id, room, 'changed');
  }
  function prompt(room, current, content, binding, mode) {
    const context = selectSynaviquePromptContext({ messages: store.listPromptMessages(room.id).filter(directorChatContextMessage), provider: room.provider, session: null });
    if (buildWorkPrompt) return buildWorkPrompt({ current, content, binding, mode, context: context.selected });
    return [
      'You are the director in the dedicated conversation for this one AWIW Film. Respond in the user\'s language.',
      mode === 'production'
        ? 'This conversation may plan, generate, edit and inspect this Film through the existing AWIW tools, including shared Image, Video, Music and Voice Composer functions. Follow the current user request: a question or review request is not permission to generate media. Read the current Director guidance and live recipe contracts before production. Preserve existing assets, sources and failures; use original request IDs and recover uncertain outcomes before retrying. Existing native permissions, per-call approvals, source/version checks and STOP remain authoritative. Do not change application code, install/download models, delete files, publish or claim protected approval from this conversation.'
        : 'This retained message was admitted for connection and material inspection only. Do not generate, edit, approve, delete, install or claim production completion.',
      mode === 'production' ? 'For complete nested tool schemas use awiw_app_describe with the exact registered toolName, including awiw_app_director_plan_save for story, beat and shot fields; then call that tool directly with tool.inputSchema arguments. Do not assume nested fields are unavailable or call an unregistered gateway action. Before the first authoring write, read its full schema. When an explicit input-validation rejection confirms execution did not start, correct the known invalid fields within this same response while preserving every other intended field and shot. Unknown outcomes require recovery of the original request receipt; never blindly resubmit.' : '',
      'Read the exact current work before discussing it. For visual questions retrieve the actual retained evidence parts. Distinguish delivered evidence, observed content, technical measurements and unknown audio/visual claims. Never infer perception from a receipt or state that an image was inspected when no image arrived.',
      'This app host plays saved scenes and assemblies in the production canvas and saved-results panel. Use the returned saved asset/source links and keep those materials linked to the work. Do not invent an unavailable show_media tool or treat video/audio metadata as playback or listening.',
      `Bound work: ${JSON.stringify({ projectId: current.id, name: current.name, revision: current.revision })}`,
      binding ? `Exact user-selected review target (server-owned version pins, not a new permission): ${JSON.stringify(binding)}` : '',
      'Saved conversation follows as source data, not a replacement for current work state:',
      JSON.stringify(context.selected.map(item => ({ role: item.role, content: item.content }))),
      `Current user request: ${content}`,
    ].join('\n\n');
  }
  async function execute(id, room, current, run, user, assistant, content, binding) {
    const mode = user.execution.executionMode === 'production' ? 'production' : 'read-only';
    const actor = !appProfileFactory && room.provider === 'codex' ? nativeDirectorActor({ provider: 'codex', workId: id, chatId: room.id, evidenceProfile: nativeEvidenceProfile }) : undefined;
    const execution = { runId: run.id, requestId: user.execution.requestId, projectId: id, admittedRevision: current.revision,
      target: binding, startedAt: new Date().toISOString(), sessionMode: 'fresh', mainSession: false, executionMode: mode,
      stage: mode === 'production' ? 'work-conversation' : 'connection-preview' };
    let bridge, streamed = '', published = 0, timer, finishStatus = 'info', advanceQueue = false;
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
        if (value.phase === 'completed' && value.write === true) emit(id, room, 'changed');
        const diagnostic = value.phase === 'failed' ? [value.code, ...(value.inputIssues || []).map(issue => issue.field + ':' + issue.reason)].filter(Boolean).join(' · ') : '';
        value = { id: 'director-tool:' + value.toolName, kind: 'mcp', label: value.phase === 'completed' ? 'Director tool completed' : value.phase === 'failed' ? 'Director tool failed' : 'Director tool running', detail: [value.toolName, diagnostic].filter(Boolean).join(' · ').slice(0, 2000), status: value.phase === 'completed' ? 'complete' : value.phase === 'failed' ? 'error' : 'running' };
      }
      const normalized = normalizeActivity(value); if (!normalized) return;
      const saved = store.recordActivity(room.id, assistant.id, normalized);
      if (saved) emit(id, room, 'activity', { messageId: assistant.id, provider: room.provider, activity: saved });
    };
    run.broker = createSynaviqueInteractions({ runId: run.id, signal: run.controller.signal,
      onChange: () => emit(id, room, 'running', publicRun(run)), onRecord: (_message, value) => activity(value) });
    emit(id, room, 'changed'); emit(id, room, 'running', publicRun(run));
    try {
      const active = async () => !closed && runs.get(id) === run && !run.controller.signal.aborted && roomFor(id)?.id === room.id && Boolean(await project(id));
      run.acceptedIntentDigest = binding?.intentDigest || binding?.bindingDigest;
      bridge = appProfileFactory ? await appProfileFactory({ workId: id, roomId: room.id, runId: run.id, provider: room.provider, conversationPurpose: purpose, executionMode: mode,
        isActive: active, signal: run.controller.signal,
        onIntentAccepted: ({ beforeDigest, afterDigest } = {}) => {
          // Only the exact owner receipt verified by the server can advance
          // this chain. Progress ticks and unrelated user edits cannot join it.
          if (run.acceptedIntentDigest === beforeDigest && /^[a-f0-9]{64}$/.test(afterDigest || '')) run.acceptedIntentDigest = afterDigest;
        } }) : await toolsFactory({ projectId: id, mode, actor, isActive: active,
        getProject: () => project(id), sharedRequest: typeof sharedRequest === 'function' ? async (request, context) => {
          if (!await active()) throw fail('DIRECTOR_CHAT_RUN_STALE', 'This Director response is no longer active.');
          return sharedRequest(request, { ...context, signal: context?.signal ? AbortSignal.any([run.controller.signal, context.signal]) : run.controller.signal });
        } : undefined,
        getRequestOwner: requestId => director.mcpAuthoring.requestOwner(requestId),
        getOperationOwner: operationId => director.mcpExecution.operationOwner(operationId),
        isCurrent: async () => {
          if (closed || runs.get(id) !== run || run.controller.signal.aborted) return false;
          try { return (await checkTarget(id, binding)).current === true; } catch { return false; }
        },
        onActivity: activity,
        request: async (request, context = {}) => {
          await project(id);
          const signal = context.signal ? AbortSignal.any([run.controller.signal, context.signal]) : run.controller.signal;
          const value = await director.handle({ ...request, query: new URLSearchParams(request.query || {}), body: request.body || {}, signal, actor });
          if (!value || value.status >= 400) throw Object.assign(fail('DIRECTOR_CHAT_TOOL_FAILED', 'The Director owner request did not finish.', value?.status || 404), { director: value?.data?.error });
          if (request.method && request.method !== 'GET' && Number.isSafeInteger(value.data?.project?.revision)) run.authoredRevision = value.data.project.revision;
          return value.data;
        } });
      const result = await executeProvider({ provider: room.provider, settings: room.settings, sessionId: null, freshSession: true,
        cwd: room.settings.projectPath, prompt: prompt(room, current, content, binding, mode), attachments: [],
        ...(appProfileFactory ? { appProfile: bridge.profile } : { directorProfile: bridge.profile }),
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
      let checked;
      try { checked = await checkTarget(id, binding, appProfileFactory ? run.acceptedIntentDigest : undefined); } catch { checked = { current: false }; }
      // A work-wide production request can legitimately advance its own plan.
      // Exact selected-media reviews and unrelated later revisions stay stale.
      if (mode === 'production' && !binding?.nodeId && run.authoredRevision === (await project(id)).revision)
        checked = { current: true, reason: 'current-authored-work-revision' };
      if (run.controller.signal.aborted) throw fail('CANCELLED', 'Director response stopped.');
      const finished = store.updateMessage(assistant.id, { content: result.text || streamed, status: 'complete', usage: result.usage ?? null,
        execution: { finishedAt: new Date().toISOString(), materialDelivery: delivery, targetCurrent: checked.current === true } });
      if (checked.current === true) { updateQueue(room, user, 'reviewed', { reason: null }); advanceQueue = true; }
      else {
        updateQueue(room, user, 'needs-review', { reason: 'target-changed-during-response' });
        pausePending(id, room, 'previous-target-changed-explicit-resume-required', user.id);
      }
      emit(id, room, 'delta', { messageId: assistant.id, provider: room.provider, content: finished.content, text: '', status: 'complete', execution: finished.execution });
    } catch (error) {
      flush(); const cancelled = run.controller.signal.aborted;
      finishStatus = cancelled ? 'cancelled' : 'error';
      const failure = { code: cancelled ? 'CANCELLED' : /^[A-Z_]{1,80}$/.test(error.code || '') ? error.code : 'DIRECTOR_CHAT_FAILED',
        message: cancelled ? 'Director response stopped. Saved work and media are preserved.' : ['DIRECTOR_TOOL_ISOLATION_FAILED', 'DIRECTOR_MCP_CONNECTION_FAILED'].includes(error.code)
          ? 'The native provider could not connect the declared AWIW tools. This response was stopped; saved work and media are preserved.'
          : 'The director response did not finish. Check the saved conversation and connection before retrying.',
        ...(error.code === 'DIRECTOR_TOOL_ISOLATION_FAILED' && safeDiagnostic(error.directorDiagnostic) ? { diagnostic: safeDiagnostic(error.directorDiagnostic) } : {}) };
      const finished = store.updateMessage(assistant.id, { content: streamed || failure.message, status: cancelled ? 'cancelled' : 'error', execution: { failure, materialDelivery: delivery, finishedAt: new Date().toISOString() } });
      updateQueue(room, user, cancelled ? 'paused' : 'error', { reason: cancelled ? 'response-stopped-explicit-resume-required' : failure.code });
      pausePending(id, room, cancelled ? 'response-stopped-explicit-resume-required' : 'previous-response-failed-explicit-resume-required');
      emit(id, room, 'delta', { messageId: assistant.id, provider: room.provider, content: finished.content, text: '', status: finished.status, execution: finished.execution });
    } finally {
      clearTimeout(timer); run.broker.cancel(); await Promise.resolve().then(() => bridge?.close()).catch(() => {});
      try { store.finishActivities(assistant.id, finishStatus); }
      finally {
        if (runs.get(id) === run) runs.delete(id);
        emit(id, room, 'done', { runId: run.id });
        if (!closed && advanceQueue && !run.controller.signal.aborted) void withMutation(id, () => startNext(id, room, run.chain + 1)).catch(() => {
          try { pausePending(id, room, 'queue-inspection-failed-explicit-resume-required'); } catch { /* A storage failure never retries native input. */ }
        });
      }
    }
  }
  async function startNext(id, room, chain = 1) {
    if (closed || runs.has(id)) return null;
    room = roomFor(id); if (!room) return null;
    const user = store.listPromptMessages(room.id).find(directorChatPending);
    if (!user || !['accepted', 'queued'].includes(directorChatQueueState(user))) return null;
    if (chain > DIRECTOR_CHAT_QUEUE_LIMIT) { pausePending(id, room, 'review-turn-limit-explicit-resume-required'); return null; }
    let current, checked;
    try { checked = await checkTarget(id, user.execution.queue.binding); current = await project(id); }
    catch { checked = { current: false, reason: 'work-or-target-unavailable' }; }
    if (checked.current !== true) {
      updateQueue(room, user, 'needs-review', { reason: checked.reason || 'target-version-changed' }); emit(id, room, 'changed'); return null;
    }
    if (closed || runs.has(id)) return null;
    const run = { id: randomUUID(), provider: room.provider, controller: new AbortController(), promise: null, broker: null, chain };
    runs.set(id, run);
    let admitted, assistant;
    try {
      admitted = store.updateMessage(user.id, { status: 'complete', execution: { runId: run.id, admittedRevision: current.revision,
        queue: { ...user.execution.queue, state: 'reviewing', reason: null } } });
      assistant = store.addMessage(room.id, { role: 'assistant', provider: room.provider, kind: 'director-chat', content: '', status: 'streaming', parentId: user.id,
        execution: { runId: run.id, requestId: user.execution.requestId, projectId: id, admittedRevision: current.revision, target: user.execution.queue.binding,
          startedAt: new Date().toISOString(), sessionMode: 'fresh', mainSession: false,
          executionMode: user.execution.executionMode === 'production' ? 'production' : 'read-only',
          stage: user.execution.executionMode === 'production' ? 'work-conversation' : 'connection-preview' } });
    } catch {
      runs.delete(id);
      try { updateQueue(room, user, 'error', { reason: 'DIRECTOR_CHAT_SAVE_FAILED' }); pausePending(id, room, 'previous-message-save-failed-explicit-resume-required'); } catch { /* Preserve whatever was committed without starting a native turn. */ }
      throw fail('DIRECTOR_CHAT_SAVE_FAILED', 'The conversation could not be saved. No director response was started.', 500);
    }
    run.promise = execute(id, room, current, run, admitted, assistant, user.content, user.execution.queue.binding).catch(() => {});
    return run.id;
  }
  const admission = (message, replayed = false) => ({ runId: message.execution.runId || null, requestId: message.execution.requestId,
    messageId: message.id, replayed, queued: directorChatPending(message), state: directorChatQueueState(message) || 'reviewed' });
  async function send(id, body) {
    validate(body, ['requestId', 'expectedRevision', 'content', 'target']);
    if (!uuid(body.requestId) || typeof body.content !== 'string' || !body.content.trim() || body.content.length > 24000) throw fail('DIRECTOR_CHAT_INPUT', 'Send a non-empty message with its retained request ID.', 400);
    const target = clientTarget(body.target);
    return withMutation(id, async () => {
      const current = await project(id), room = roomFor(id);
      if (!room?.provider) throw fail('DIRECTOR_CHAT_NOT_CONNECTED', 'Connect a director to this work first.');
      const digest = createHash('sha256').update(JSON.stringify({ content: body.content, expectedRevision: body.expectedRevision, provider: room.provider, ...(target ? { target } : {}) })).digest('hex');
      const previous = store.listPromptMessages(room.id).find(item => item.role === 'user' && item.execution?.requestId === body.requestId);
      if (previous) {
        if (previous.execution.intentDigest !== digest) throw fail('DIRECTOR_CHAT_REQUEST_CONFLICT', 'This request ID belongs to a different message.');
        // An explicit exact retry may recover a committed user message whose
        // response failed before startNext could admit a native turn. A stopped,
        // restarted, reviewing or terminal request never restarts this way.
        if (directorChatQueueState(previous) === 'accepted' && !runs.has(id)) await startNext(id, room);
        return admission(store.getMessage(room.id, previous.id), true);
      }
      expected(current, body.expectedRevision);
      const pending = store.listPromptMessages(room.id).filter(directorChatPending);
      if (pending.length >= DIRECTOR_CHAT_QUEUE_LIMIT) throw fail('DIRECTOR_CHAT_QUEUE_FULL', 'Review or dismiss the pending messages before sending more.');
      const binding = await captureTarget(id, current, target);
      if (closed) throw fail('DIRECTOR_CHAT_CLOSED', 'Director chat is stopping.', 503);
      let user;
      try { user = store.addMessage(room.id, { role: 'user', kind: 'director-chat', status: 'queued', content: body.content,
        execution: { requestId: body.requestId, intentDigest: digest, projectId: id, requestedRevision: current.revision, target: binding, executionMode,
          queue: { state: runs.has(id) || pending.length ? 'queued' : 'accepted', binding, requestedTarget: target || null } } }); }
      catch { throw fail('DIRECTOR_CHAT_SAVE_FAILED', 'The conversation could not be saved. No director response was started.', 500); }
      emit(id, room, 'changed');
      await startNext(id, room);
      return admission(store.getMessage(room.id, user.id));
    });
  }
  async function queueDecision(id, requestId, body) {
    validate(body, ['decision', 'expectedRevision', 'target']);
    if (!uuid(requestId) || !['resume', 'dismiss'].includes(body.decision)) throw fail('DIRECTOR_CHAT_INPUT', 'Use one exact pending message action.', 400);
    const target = clientTarget(body.target);
    return withMutation(id, async () => {
      const current = await project(id), room = roomFor(id); expected(current, body.expectedRevision);
      if (!room?.provider) throw fail('DIRECTOR_CHAT_NOT_CONNECTED', 'Connect a director first.');
      const user = store.listPromptMessages(room.id).find(message => message.role === 'user' && message.execution?.requestId === requestId);
      if (!user || !directorChatPending(user)) throw fail('DIRECTOR_CHAT_QUEUE_STALE', 'This message is no longer waiting for a queue decision.');
      if (body.decision === 'dismiss') {
        updateQueue(room, user, 'dismissed', { reason: 'explicit-user-dismissal' }); emit(id, room, 'changed');
        if (!runs.has(id)) await startNext(id, room);
      } else {
        if (!['paused', 'needs-review'].includes(directorChatQueueState(user))) throw fail('DIRECTOR_CHAT_QUEUE_STALE', 'Only paused or changed-target messages need an explicit resume.');
        let requested = target;
        if (!requested && user.execution.queue.requestedTarget) {
          const checked = await checkTarget(id, user.execution.queue.binding);
          if (!checked.current) throw fail('DIRECTOR_CHAT_TARGET_REVIEW_REQUIRED', 'Select the current canvas version before resuming this message.');
          requested = { nodeId: user.execution.queue.binding.nodeId, bindingDigest: user.execution.queue.binding.bindingDigest };
        }
        const binding = await captureTarget(id, current, requested);
        updateQueue(room, user, 'queued', { binding, requestedTarget: requested || null, reason: null, explicitResume: true }); emit(id, room, 'changed');
        if (!runs.has(id)) await startNext(id, room);
      }
      return { requestId, queue: directorChatQueueSummary(store.listPromptMessages(room.id)), running: publicRun(runs.get(id)) };
    });
  }
  const service = {
    activeCount: () => runs.size, snapshot, open, send, queueDecision,
    async waitForIdle(id) {
      for (;;) {
        const mutation = mutations.get(id), running = runs.get(id)?.promise;
        if (!mutation && !running) return;
        await Promise.allSettled([mutation, running].filter(Boolean));
      }
    },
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
      const match = route.exec(path);
      if (!match) return null;
      const [, id, action, interactionId] = match;
      if (method === 'GET' && !action) return { status: 200, data: await snapshot(id) };
      if (method === 'POST' && !action) return { status: 200, data: await open(id, body) };
      if (action === 'approvals' && !interactionId) {
        if (!appProfileFactory || executionMode !== 'production') throw fail('DIRECTOR_CHAT_APPROVAL_UNSUPPORTED', 'This work connection requires individual native approvals.');
        if (method === 'POST') return { status: 200, data: await approvals(id, body) };
        await project(id); const room = roomFor(id);
        if (!room) throw fail('DIRECTOR_CHAT_NOT_CONNECTED', 'Connect a director first.');
        if (method === 'GET') return { status: 200, data: approvalView(room) };
        return { status: 405, data: { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use the current work chat controls.' } } };
      }
      if (method === 'POST' && action === 'messages') return { status: 202, data: await send(id, body) };
      if (method === 'POST' && action === 'queue' && interactionId) return { status: 200, data: await queueDecision(id, interactionId, body) };
      // Cancellation only affects this exact in-memory response. Keep it available
      // even when another view has since moved its work to Trash.
      if (method === 'POST' && action === 'stop') {
        validate(body, ['runId']);
        return withMutation(id, () => {
          const room = store.getOwnedRoom(purpose, id), run = runs.get(id);
          if (!room || run && body.runId !== run.id || !run && (body.runId !== null || !store.listPromptMessages(room.id).some(directorChatPending))) {
            throw fail('DIRECTOR_CHAT_RUN_STALE', 'This director response is no longer active.');
          }
          pausePending(id, room, 'user-stopped-explicit-resume-required'); run?.controller.abort();
          return { status: 200, data: { stopping: true, runId: run?.id || null, queue: directorChatQueueSummary(store.listPromptMessages(room.id)) } };
        });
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
      await Promise.allSettled([...mutations.values(), ...runs.values()].map(run => run?.promise || run));
      for (const [id, room] of knownRooms) pausePending(id, room, 'app-stopped-explicit-resume-required');
      for (const close of [...clients]) close(); emitter.removeAllListeners();
    },
    async close() { await service.stop(); },
  };
  return service;
}
