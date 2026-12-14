import * as z from 'zod/v4';
import { createHttpTool, readonlyHints } from './tool-support.mjs';

// What a person can do with talks on the Synavique page, an AI can do here.
const base = '/api/synavique';
const talk = { talkId: z.uuid().describe('The id of the talk, from awiw_synavique_talk_list.') };
const route = input => `${base}/rooms/${encodeURIComponent(input.talkId)}`;
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const final = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const effect = (action, summary, confirmation = 'none') => ({ domain: 'synavique', action, confirmation, summary });
const row = item => ({ talkId: item.id, title: item.title, createdAt: item.createdAt, updatedAt: item.updatedAt,
  ...(item.deletedAt ? { movedToTrashAt: item.deletedAt } : {}), ...(item.running ? { answering: true } : {}) });
const rows = data => ({ talks: (data?.rooms || []).map(row) });
// Managing the talks (not talking in them: the caller is an AI already): read what was said, and which AI model and reasoning
// level a talk, or every new talk, uses. Folders, CLI paths and permissions stay on the screen.
const PROVIDERS = ['codex', 'claude', 'grok', 'gemini'];
const pick = z.strictObject(Object.fromEntries(PROVIDERS.map(id => [id, z.string().max(150).regex(/^(?:[A-Za-z0-9][A-Za-z0-9._:/@-]*)?$/).optional()])));
const choice = { models: pick.optional().describe('The model each AI uses, by AI (codex, claude, grok, gemini); empty uses that AI\'s own default.'),
  reasoning: pick.optional().describe('The reasoning level each AI uses (for example low, medium, high), by AI; empty uses its default.') };
const chosen = settings => ({ models: settings?.models || {}, reasoning: settings?.reasoning || {} });
const said = item => ({ id: item.id, seq: item.seq, role: item.role, ...(item.provider ? { ai: item.provider } : {}), ...(item.kind && item.kind !== 'text' ? { kind: item.kind } : {}),
  ...(item.status && item.status !== 'done' && item.status !== 'complete' ? { status: item.status } : {}), text: String(item.content ?? '').slice(0, 6000),
  ...(String(item.content ?? '').length > 6000 ? { cut: true } : {}), ...(item.attachments?.length ? { attachments: item.attachments.length } : {}),
  ...(item.mediaPreviews?.length ? { media: item.mediaPreviews.length } : {}), at: item.createdAt });
const one = data => ({ talk: data?.room ? row(data.room) : null, ...(data?.purged ? { deletedForGood: true } : {}) });

export function createSynaviqueTalkTools(http) {
  return [
    createHttpTool(http, { name: 'synavique_talk_read', title: 'Read a Synavique talk',
      description: 'Read what was said in one Synavique talk, oldest to newest within a page: who said it (user or which AI), the words (long ones are cut at 6000 characters), how many files and media came with it, and when. Without beforeSeq it reads the latest messages; to go further back give beforeSeq = page.firstSeq. Also returns the talk\'s AI model and reasoning choices. Nothing is sent.',
      inputSchema: z.strictObject({ ...talk, limit: z.number().int().min(1).max(100).default(30), beforeSeq: z.number().int().positive().optional() }),
      request: input => ({ method: 'GET', path: route(input), query: { view: 'timeline', limit: String(input.limit), ...(input.beforeSeq ? { beforeSeq: String(input.beforeSeq) } : {}) } }),
      project: data => ({ talk: data?.room ? row(data.room) : null, choices: chosen(data?.room?.settings), answering: Boolean(data?.running),
        messages: (data?.messages || []).map(said), page: { firstSeq: data?.page?.firstSeq ?? null, lastSeq: data?.page?.lastSeq ?? null, olderLeft: data?.page?.hasMoreBefore === true, total: data?.page?.totalCount ?? null } }),
      annotations: readonlyHints, appEffect: effect('read-talk', 'Read the messages of one Synavique talk.') }),
    createHttpTool(http, { name: 'synavique_talk_models', title: 'Choose the AI models of a Synavique talk',
      description: 'Change which model and reasoning level each AI uses in one talk, as its settings on the screen do. Only the AIs named change. Refused while that talk is answering. The talk keeps its messages; its next answer starts a fresh AI session from them. Pick models from awiw_synavique_defaults_read.',
      inputSchema: z.strictObject({ ...talk, ...choice }).refine(value => value.models || value.reasoning, 'Choose models or reasoning.'),
      request: input => ({ method: 'PUT', path: route(input), body: { settings: { ...(input.models ? { models: input.models } : {}), ...(input.reasoning ? { reasoning: input.reasoning } : {}) } } }),
      project: data => ({ talk: data?.room ? row(data.room) : null, choices: chosen(data?.room?.settings) }),
      annotations: write, appEffect: effect('talk-models', 'Change the AI models of one Synavique talk.') }),
    createHttpTool(http, { name: 'synavique_defaults_read', title: 'Synavique default AI models',
      description: 'Read the models and reasoning levels every new Synavique talk starts with, and the models each signed-in AI offers.',
      inputSchema: z.strictObject({}), request: () => ({ method: 'GET', path: `${base}/config` }),
      project: data => ({ defaults: chosen(data?.defaults), offered: (Array.isArray(data?.providers) ? data.providers : []).map(item => ({ ai: item.id, ...(item.error ? { error: String(item.error).slice(0, 300) } : {}), models: (item.models || []).slice(0, 60).map(model => ({ id: model.id, name: model.name, reasoning: (model.reasoningEfforts || []).map(level => level.id) })) })) }),
      annotations: readonlyHints, appEffect: effect('read-defaults', 'Read the default AI models of new Synavique talks.') }),
    createHttpTool(http, { name: 'synavique_defaults_models', title: 'Choose the default AI models of new Synavique talks',
      description: 'Change the model and reasoning level each AI uses in new Synavique talks. Talks that exist keep their own choices.',
      inputSchema: z.strictObject(choice).refine(value => value.models || value.reasoning, 'Choose models or reasoning.'),
      request: input => ({ method: 'PUT', path: `${base}/defaults`, body: { settings: { ...(input.models ? { models: input.models } : {}), ...(input.reasoning ? { reasoning: input.reasoning } : {}) } } }),
      project: data => ({ defaults: chosen(data?.defaults) }),
      annotations: write, appEffect: effect('default-models', 'Change the default AI models of new Synavique talks.') }),
    createHttpTool(http, { name: 'synavique_talk_list', title: 'List Synavique talks',
      description: 'List the talks on the Synavique page, newest first, or the talks in its trash. Each has an id, a name and when it was last used. Messages are not returned.',
      inputSchema: z.strictObject({ where: z.enum(['talks', 'trash']).default('talks') }),
      request: input => ({ method: 'GET', path: input.where === 'trash' ? `${base}/trash` : `${base}/rooms` }), project: rows,
      annotations: readonlyHints, appEffect: effect('list-talks', 'List Synavique talks or its trash.') }),
    createHttpTool(http, { name: 'synavique_talk_rename', title: 'Rename a Synavique talk',
      description: 'Give one Synavique talk a new name. Works while that talk is being answered, so a talk can rename itself. Nothing else about the talk changes.',
      inputSchema: z.strictObject({ ...talk, title: z.string().trim().min(1).max(120) }),
      request: input => ({ method: 'PUT', path: route(input), body: { title: input.title } }), project: one,
      annotations: write, appEffect: effect('rename-talk', 'Rename one Synavique talk.') }),
    createHttpTool(http, { name: 'synavique_talk_trash', title: 'Move a Synavique talk to the trash',
      description: 'Move one Synavique talk to the trash. It can be brought back with awiw_synavique_talk_restore. A talk that is being answered right now (including the talk this request came from) cannot be moved until the answer ends.',
      inputSchema: z.strictObject(talk), request: input => ({ method: 'DELETE', path: route(input) }), project: one,
      annotations: write, appEffect: effect('trash-talk', 'Move one Synavique talk to the trash.') }),
    createHttpTool(http, { name: 'synavique_talk_restore', title: 'Bring a Synavique talk back from the trash',
      description: 'Bring one talk back from the Synavique trash with its messages.',
      inputSchema: z.strictObject(talk), request: input => ({ method: 'POST', path: `${route(input)}/restore`, body: {} }), project: one,
      annotations: write, appEffect: effect('restore-talk', 'Bring one Synavique talk back from the trash.') }),
    createHttpTool(http, { name: 'synavique_talk_delete_forever', title: 'Delete a trashed Synavique talk for good',
      description: 'Delete one talk that is already in the Synavique trash, for good: its messages and the files kept only for it. It cannot be brought back. Pictures and videos saved in the Library stay.',
      inputSchema: z.strictObject(talk), request: input => ({ method: 'POST', path: `${route(input)}/purge`, body: {} }), project: one,
      annotations: final, appEffect: effect('delete-talk', 'Delete one trashed Synavique talk for good. It cannot be brought back.', 'required') }),
    createHttpTool(http, { name: 'synavique_trash_empty', title: 'Empty the Synavique trash',
      description: 'Delete every talk in the Synavique trash for good. None can be brought back. Pictures and videos saved in the Library stay.',
      inputSchema: z.strictObject({}), request: () => ({ method: 'POST', path: `${base}/trash/empty`, body: {} }),
      project: data => ({ deletedForGood: (data?.purged || []).length, leftovers: data?.leftovers || [] }),
      annotations: final, appEffect: effect('empty-trash', 'Delete every talk in the Synavique trash for good.', 'required') }),
    createHttpTool(http, { name: 'synavique_usage', title: 'Read how much of each AI subscription is left',
      description: 'Read the subscription limits left for each AI Synavique uses (codex, claude, grok, gemini), as the Connected AIs panel shows: each limit window with the percent left and when it resets. Account-wide, including use outside Synavique. Grok reports no usage outside its own /usage panel, so it has no windows.',
      inputSchema: z.strictObject({}),
      request: () => ({ method: 'GET', path: `${base}/usage`, timeoutMs: 120000 }),
      project: data => ({ ais: (data?.providers || []).map(item => ({ ai: item.provider, status: item.status,
        limits: (item.windows || []).map(window => ({ name: window.label, percentLeft: Math.round(window.remainingPercent ?? 100 - (window.usedPercent || 0)),
          ...(window.resetsAt ? { resetsAt: new Date(window.resetsAt < 1e12 ? window.resetsAt * 1000 : window.resetsAt).toISOString() } : {}) })),
        ...(item.status === 'ready' ? {} : { note: item.message }), checkedAt: item.checkedAt })) }),
      annotations: readonlyHints, appEffect: effect('usage', 'Read how much of each AI subscription is left.') }),
    createHttpTool(http, { name: 'synavique_cli_updates', title: 'Check the AI CLIs for new versions',
      description: 'Check whether a newer version of each AI CLI that Synavique uses (codex, claude, grok, gemini) exists, as the Connected AIs panel shows. Each CLI is compared with the place it was installed from (npm, winget or its own updater). An old CLI can offer an old model list. refresh: true checks again now instead of using the check from the last 12 hours.',
      inputSchema: z.strictObject({ refresh: z.boolean().default(false) }),
      request: input => ({ method: 'GET', path: `${base}/cli-updates`, query: input.refresh ? { refresh: '1' } : {}, timeoutMs: 120000 }),
      project: data => ({ clis: (data?.providers || []).map(item => ({ ai: item.provider, current: item.current, latest: item.latest, updateAvailable: item.updateAvailable,
        installedWith: item.method, ...(item.unknownLatest ? { latestUnknown: true } : {}), ...(item.error ? { checkFailed: true } : {}), checkedAt: item.checkedAt })) }),
      annotations: readonlyHints, appEffect: effect('cli-updates', 'Check the AI CLIs for new versions.') }),
    createHttpTool(http, { name: 'synavique_cli_update', title: 'Update one AI CLI',
      description: 'Update one AI CLI (codex, claude, grok or gemini) to its newest version the way it was installed, as the Update button in the Connected AIs panel does. Refused while an AI is answering in Synavique or another update runs. It can take a few minutes. If this call times out the update keeps running: check again later with awiw_synavique_cli_updates. Returns the version before and after; updated false with status already_latest when nothing newer was available from that source.',
      inputSchema: z.strictObject({ ai: z.enum(PROVIDERS) }),
      request: input => ({ method: 'POST', path: `${base}/providers/${input.ai}/update`, body: {}, timeoutMs: 300000 }),
      project: data => ({ ai: data?.provider, installedWith: data?.method, before: data?.before, after: data?.after, updated: Boolean(data?.updated), status: data?.status, ...(data?.detail ? { detail: data.detail } : {}) }),
      annotations: write, appEffect: effect('cli-update', 'Install a newer version of one AI CLI on this computer.', 'required') }),
  ];
}
