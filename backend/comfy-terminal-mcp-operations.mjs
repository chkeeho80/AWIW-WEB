import { comfyEnvironmentIdentity } from './comfy-environment-identity.mjs';
import { redactSensitiveEntries } from './sensitive-text.mjs';
import { fail } from './app-error.mjs';
import { terminalRecordIdentifier, terminalRecordRevision, terminalRecordInput, terminalRecordDigest,
  terminalRecordText, terminalSessionSummary, terminalSavedCommandSummary, terminalRecordPage, terminalTextPage, terminalRecordMcpError } from './comfy-terminal-mcp-projections.mjs';

// Bounded record access shares the terminal's state and transaction queue.
// It never obtains a shell, evaluates a saved command, or copies UI transcripts.
export function createComfyTerminalMcpOperations({sessions, savedCommands, getEnv, environmentOperation, commitChange,
  readRecords, changeRecord, reserveRecords, permissions}) {
  const revision = (kind, environment, record) => terminalRecordDigest(kind, comfyEnvironmentIdentity(environment), record);
  const verify = (expected, current) => {
    if (expected !== undefined && expected !== current) throw fail(409, 'The console record changed. Read its current revision.');
  };
  const currentEnvironment = async environment => {
    let current; try { current = await getEnv(environment.id); } catch { throw fail(409, 'The ComfyUI registration changed. Read the console records again.'); }
    if (!current || comfyEnvironmentIdentity(current) !== comfyEnvironmentIdentity(environment))
      throw fail(409, 'The ComfyUI registration changed. Read the console records again.');
    return current;
  };
  const selected = (rows, environment, id) => {
    const record = rows.find(item => item.environmentId === environment.id && item.id === id);
    if (!record) throw fail(404, 'Console record not found.');
    return record;
  };
  const sessionSummary = (record, environment) => terminalSessionSummary(record, environment, revision('session',environment,record), permissions(record));
  const commandSummary = (record, environment, content = false) => terminalSavedCommandSummary(record, environment,
    revision('saved-command',environment,record), {content});
  const call = (fields, operation, {mutation = false} = {}) => (environmentId, value = {}) => {
    try {
      if (!terminalRecordIdentifier(environmentId)) throw fail(400, 'Choose a registered ComfyUI environment.');
      const input = terminalRecordInput(value, fields);
      for (const key of ['sessionId','commandId']) if (fields.includes(key) && !terminalRecordIdentifier(input[key])) throw fail(400,'Choose a console record identifier.');
      if (mutation && !terminalRecordRevision(input.expectedRevision)) throw fail(400,'Read the current console record revision.');
      const release = mutation ? reserveRecords(environmentId) : () => {};
      const admitted = environmentOperation(async (_id, environment, body) => {
        if (mutation) return operation(environment,body);
        return readRecords(async () => { await currentEnvironment(environment); return operation(environment,body); });
      });
      return admitted(environmentId,input).catch(error => { throw terminalRecordMcpError(error); }).finally(release);
    } catch (error) { return Promise.reject(terminalRecordMcpError(error)); }
  };
  function list(rows, kind, environment, input, project) {
    const {offset,limit} = terminalRecordPage(input), digest = terminalRecordDigest(kind, comfyEnvironmentIdentity(environment),
      rows.map(row => revision(kind === 'sessions' ? 'session' : 'saved-command',environment,row)));
    verify(input.revision,digest);
    if (offset > rows.length) throw fail(400,'The console page offset exceeds its current records.');
    return {environmentId:environment.id,revision:digest,offset,limit,total:rows.length,hasMore:offset+limit<rows.length,
      [kind === 'sessions' ? 'sessions' : 'commands']:rows.slice(offset,offset+limit).map(row => project(row,environment))};
  }
  async function mutation(kind, environment, input, key) {
    return commitChange(async () => {
      await currentEnvironment(environment);
      const record = selected(kind === 'remove-command' ? savedCommands : sessions,environment,input[key]);
      verify(input.expectedRevision,revision(kind === 'remove-command' ? 'saved-command' : 'session',environment,record));
      const change = changeRecord(kind,environment.id,record.id);
      const guard = () => currentEnvironment(environment);
      return {...change,guard,value:record};
    }).then(record => kind === 'remove-command' ? {environmentId:environment.id,commandId:record.id,removed:true,
      revision:terminalRecordDigest('removed-saved-command',comfyEnvironmentIdentity(environment),record)} : sessionSummary(record,environment));
  }
  return Object.freeze({
    listSessions:call(['includeRemoved','offset','limit','revision'],(environment,input) => {
      if (input.includeRemoved !== undefined && typeof input.includeRemoved !== 'boolean') throw fail(400,'Choose whether to include removed console records.');
      const includeRemoved = input.includeRemoved === true;
      return {...list(sessions.filter(row => row.environmentId === environment.id && (includeRemoved || !row.removedAt)),
        'sessions',environment,input,sessionSummary),includeRemoved};
    }),
    getSession:call(['sessionId'],(environment,input) => sessionSummary(selected(sessions,environment,input.sessionId),environment)),
    readOutput:call(['sessionId','offset','limit','revision'],(environment,input) => {
      const {offset,limit} = terminalRecordPage(input,{maximumOffset:131072,maximumLimit:16000,defaultLimit:8000});
      const record = selected(sessions,environment,input.sessionId), digest = revision('session',environment,record); verify(input.revision,digest);
      let retained = String(record.output || ''), orphan = /^[\uDC00-\uDFFF]/u.test(retained);
      if (orphan) retained = retained.slice(1);
      const content = terminalRecordText(retained,environment,131072,{tail:true}), page = terminalTextPage(content.text,offset,limit);
      return {environmentId:environment.id,sessionId:record.id,revision:digest,offset,limit,totalLength:content.text.length,
        ...page,hasMore:page.nextOffset<content.text.length,retainedTruncated:Boolean(record.outputTruncated || orphan || content.truncated),complete:record.status==='ended'};
    }),
    readHistory:call(['sessionId','offset','limit','revision'],(environment,input) => {
      const {offset,limit} = terminalRecordPage(input,{maximumOffset:100,maximumLimit:20,defaultLimit:20});
      const record = selected(sessions,environment,input.sessionId), digest = revision('session',environment,record); verify(input.revision,digest);
      const history = (record.history || []).slice(-100), scrubbed = redactSensitiveEntries(history.map(text => ({stream:'history',text:String(text)+'\n'})));
      if (offset > history.length) throw fail(400,'The console history offset exceeds its retained entries.');
      return {environmentId:environment.id,sessionId:record.id,revision:digest,offset,limit,total:history.length,hasMore:offset+limit<history.length,
        entries:scrubbed.slice(offset,offset+limit).map((item,index) => {
          const text = terminalRecordText(item.text.replace(/\n$/,''),environment,8192);
          return {index:offset+index,text:text.text,textTruncated:text.truncated};
        })};
    }),
    listSavedCommands:call(['offset','limit','revision'],(environment,input) => list(savedCommands.filter(row => row.environmentId === environment.id),
      'saved-commands',environment,input,commandSummary)),
    getSavedCommand:call(['commandId'],(environment,input) => commandSummary(selected(savedCommands,environment,input.commandId),environment,true)),
    removeSession:call(['sessionId','expectedRevision'],(environment,input) => mutation('remove-session',environment,input,'sessionId'),{mutation:true}),
    restoreSession:call(['sessionId','expectedRevision'],(environment,input) => mutation('restore-session',environment,input,'sessionId'),{mutation:true}),
    removeSavedCommand:call(['commandId','expectedRevision'],(environment,input) => mutation('remove-command',environment,input,'commandId'),{mutation:true}),
  });
}
