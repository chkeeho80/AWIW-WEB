import { fail } from './app-error.mjs';
import { terminalRecordIdentifier, terminalRecordInput, terminalRecordMcpError } from './comfy-terminal-mcp-projections.mjs';

function queryInput(query, fields) {
  const entries = query instanceof URLSearchParams ? [...query] : Object.entries(terminalRecordInput(query || {},fields)), seen = new Set(), result = {};
  for (const [key,value] of entries) {
    if (!fields.includes(key) || seen.has(key)) throw fail(400,'Use supported console query fields once.');
    seen.add(key);
    if (key === 'includeRemoved') {
      if (![true,false,'true','false'].includes(value)) throw fail(400,'Choose whether to include removed console records.');
      result[key] = value === true || value === 'true';
    } else if (['offset','limit'].includes(key)) {
      if (typeof value === 'number' ? !Number.isInteger(value) : typeof value !== 'string' || !/^(?:0|[1-9]\d*)$/.test(value))
        throw fail(400,'Use integer console offsets and limits.');
      result[key] = Number(value);
    } else result[key] = value;
  }
  return result;
}
function canceledRead(task,signal) {
  if (!signal) return task;
  if (signal.aborted) { task.catch(() => {}); return Promise.reject(fail(499,'Console record read was canceled.')); }
  return new Promise((resolve,reject) => {
    const aborted = () => { cleanup(); reject(fail(499,'Console record read was canceled.')); };
    const cleanup = () => signal.removeEventListener('abort',aborted);
    signal.addEventListener('abort',aborted,{once:true});
    task.then(value => {cleanup();resolve(value);},error => {cleanup();reject(error);});
  });
}
export function createComfyTerminalMcpHttpHandler({operations}) {
  return async function handle({method,path,query,body = {},signal}) {
    const match = /^\/api\/comfy\/environments\/([^/]+)\/terminal\/mcp\/(sessions|saved-commands)(?:\/([^/]+)(?:\/(output|history|remove|restore))?)?$/.exec(path);
    if (!match) return null;
    try {
      let environmentId, recordId;
      try { environmentId = decodeURIComponent(match[1]); recordId = match[3] === undefined ? undefined : decodeURIComponent(match[3]); }
      catch { throw fail(400,'Choose valid console record identifiers.'); }
      if (!terminalRecordIdentifier(environmentId) || recordId !== undefined && !terminalRecordIdentifier(recordId)) throw fail(400,'Choose valid console record identifiers.');
      const sessions = match[2] === 'sessions', action = match[4];
      if (!sessions && action && action !== 'remove') throw fail(405,'Use supported saved-command operations.');
      let operation, input;
      if (method === 'GET' && !['remove','restore'].includes(action)) {
        terminalRecordInput(body,[]);
        const fields = !recordId ? [...(sessions ? ['includeRemoved'] : []),'offset','limit','revision'] : action ? ['offset','limit','revision'] : [];
        input = queryInput(query,fields);
        if (recordId) input[sessions ? 'sessionId' : 'commandId'] = recordId;
        operation = !recordId ? sessions ? 'listSessions' : 'listSavedCommands'
          : action === 'output' ? 'readOutput' : action === 'history' ? 'readHistory' : sessions ? 'getSession' : 'getSavedCommand';
      } else if (method === 'POST' && recordId && ['remove','restore'].includes(action)) {
        queryInput(query,[]); input = terminalRecordInput(body,['expectedRevision']); input[sessions ? 'sessionId' : 'commandId'] = recordId;
        operation = sessions ? action === 'restore' ? 'restoreSession' : 'removeSession' : 'removeSavedCommand';
      } else throw fail(405,'Use GET for console record reads or POST for record changes.');
      const task = operations[operation](environmentId,input);
      return {data:await (method === 'GET' ? canceledRead(task,signal) : task)};
    } catch (error) { throw terminalRecordMcpError(error); }
  };
}
