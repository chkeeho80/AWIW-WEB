// The Custom nodes screen's addresses: what is there, one press carried through, the search for what breaks something,
// the versions of one pack, what a dropped workflow lacks, and what a pack does in the person's words.
import { fail } from './app-error.mjs';

const field = (value, length = 400) => typeof value === 'string' && value.length > 0 && value.length <= length && !/[\0\r\n]/.test(value);
const FIELDS = ['id', 'nodeId', 'version', 'revision', 'repository', 'source', 'jobId', 'name'];
function item(value) {
  const entries = Object.entries(value || {}).filter(([, part]) => part !== undefined && part !== null);
  if (!entries.length || entries.some(([name, part]) => !FIELDS.includes(name) || !field(part, 4000))) throw fail(400, 'Choose what to change on the custom nodes.');
  return Object.fromEntries(entries);
}
export function createComfyNodeBoardHttpHandler({ getEnvironment, board, care, management, inKorean }) {
  return async function handle({ method, path, query, body = {} }) {
    const match = /^\/api\/comfy\/environments\/([^/]+)\/node-board(?:\/(change|search|search-stop|close|care|look|versions|words))?$/.exec(path); if (!match) return null;
    const env = getEnvironment(decodeURIComponent(match[1])), action = match[2];
    if (!action) { if (method !== 'GET') throw fail(405, 'Use GET to read the custom nodes.'); return { data: { ...await board.read(env), care: care.state(env.id) } }; }
    if (action === 'care') { if (method !== 'GET') throw fail(405, 'Use GET to follow the change.'); return { data: { care: care.state(env.id) } }; }
    if (action === 'versions') { const name = query?.get ? query.get('name') : query?.name; if (method !== 'GET' || !field(name, 300)) throw fail(400, 'Choose an installed package.'); return { data: await management.getPackVersions(env.id, { name }) }; }
    if (method !== 'POST') throw fail(405, 'Use POST to change the custom nodes.');
    if (action === 'change') return { status: 202, data: await care.act(env, { action: body.action, items: Array.isArray(body.items) ? body.items.map(item) : [] }) };
    if (action === 'search') return { status: 202, data: await care.search(env, { flow: field(body.flow, 1000) ? body.flow : null }) };
    if (action === 'search-stop') return { data: care.stop(env.id) };
    if (action === 'close') return { data: care.close(env.id) };
    if (action === 'words') return { data: { words: await inKorean(body.texts) } };
    return { data: await board.look(env, body.workflow) };
  };
}
