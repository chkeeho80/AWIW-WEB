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
const one = data => ({ talk: data?.room ? row(data.room) : null, ...(data?.purged ? { deletedForGood: true } : {}) });

export function createSynaviqueTalkTools(http) {
  return [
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
  ];
}
