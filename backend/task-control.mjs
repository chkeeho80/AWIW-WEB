const fail = (code, message) => Object.assign(new Error(message), { statusCode: code });
const identifier = value => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(value)) throw fail(409, 'The task target is invalid.');
  return value;
};

// Activity stores display controls, but it is not a general HTTP proxy. Only
// known task owners may receive a reconstructed action and target identifier.
export function createTaskController({ library, gallery, civitai, components, modelHub, comfy,
  promptReferences, radioAi, musicAi, voice, promptAi, videoIdeas, imageRemix, director, influencerAssembly, directorCanvas = null }) {
  async function legacy(service, path, body, signal) {
    const result = await service.handle({ method: 'POST', path, body, query: new URLSearchParams(), signal });
    if (!result) throw fail(409, 'This task owner is no longer available.');
    if (result.status >= 400) throw fail(result.status, result.data?.error?.message || 'The task action failed.');
    return result.data ?? {};
  }
  return async ({ action, currentControl: control, activity, signal }) => {
    if (signal?.aborted) throw fail(499, 'The task action was cancelled.');
    if (control?.method !== 'POST' || control.action !== action) throw fail(409, 'This task action is no longer available.');
    const path = control.url, body = control.body || {};
    let match;
    if((match=/^\/api\/(model-sources|gallery\/sources)\/([^/]+)\/scan$/.exec(path))&&action==='retry'){
      const sourceKind=match[1]==='model-sources'?'models':'gallery',sourceId=identifier(match[2]);
      if(activity?.domain!=='assets'||activity.action!=='scan'||!['complete','canceled','failed','partial','interrupted'].includes(activity.status)
        ||activity.detail?.sourceKind!==sourceKind||activity.detail?.sourceId!==sourceId)throw fail(409,'The saved scan does not identify this exact folder.');
      const owner=sourceKind==='models'?library:gallery;
      if(typeof owner?.listSources!=='function')throw fail(409,'This folder owner is unavailable.');
      const sources=owner.listSources(),source=Array.isArray(sources)?sources.find(item=>item.id===sourceId):null;
      if(!source)throw fail(404,'This folder is no longer registered.');
      if(source.status==='scanning'||['running','queued'].includes(source.progress?.status)||sourceKind==='models'&&owner.isSourceBusy?.(sourceId))throw fail(409,'This folder already has active preparation. Wait for it to finish.');
      // Gallery's existing /scan owner also retries failed preparation and
      // clears a paused source. Ignore every argument from the stored control.
      return sourceKind==='models'?owner.scanSource(sourceId):owner.resumeSource(sourceId);
    }
    // A drama scene production stops after the cut it is making (scene-production.mjs).
    if((match=/^\/api\/canvas\/productions\/([^/]+)\/stop$/.exec(path))&&action==='cancel'){
      return legacy(directorCanvas,'/api/canvas/productions/'+identifier(match[1])+'/stop',{},signal);
    }
    if((match=/^\/api\/ai-influencer\/works\/([^/]+)\/assembly\/stop$/.exec(path))&&action==='cancel'){
      return legacy(influencerAssembly,'/api/ai-influencer/works/'+identifier(match[1])+'/assembly/stop',{requestId:identifier(body.requestId)},signal);
    }
    if ((match = /^\/api\/voice\/runs\/([^/]+)\/cancel$/.exec(path)) && action === 'cancel') {
      const result=await voice.handle({method:'DELETE',path:'/api/voice/runs/'+identifier(match[1]),signal});
      return result?.data||{};
    }
    if ((match = /^\/api\/director\/projects\/([^/]+)\/cancel-ai$/.exec(path)) && action === 'cancel') {
      return legacy(director, '/api/director/projects/' + identifier(match[1]) + '/cancel-ai', {}, signal);
    }
    if ((match = /^\/api\/model-sources\/([^/]+)\/(pause|resume)$/.exec(path)) && action === match[2]) {
      return library[action === 'pause' ? 'pauseScan' : 'resumeScan'](identifier(match[1]));
    }
    if ((match = /^\/api\/gallery\/sources\/([^/]+)\/(pause|resume)$/.exec(path)) && action === match[2]) {
      return gallery[action === 'pause' ? 'pauseSource' : 'resumeSource'](identifier(match[1]));
    }
    if ((match = /^\/api\/civitai\/source-sync\/([^/]+)$/.exec(path)) &&
      (body.action === action && ['pause', 'resume'].includes(action) || action === 'resume' && body.action === 'retry')) {
      return civitai.operations.changeSourceSync({ sourceIds: [identifier(match[1])], action: body.action }, { signal });
    }
    if ((match = /^\/api\/civitai\/jobs\/([^/]+)\/(cancel|retry)$/.exec(path)) && action === match[2]) {
      return civitai.operations[action === 'cancel' ? 'cancelJob' : 'retryJob']({ jobId: identifier(match[1]) }, { signal });
    }
    if (path === '/api/components/hashes' && ['pause', 'resume'].includes(action) && body.action === action) {
      return legacy(components, path, { action, jobId: identifier(body.jobId) }, signal);
    }
    if ((match = /^\/api\/comfy\/model-hub\/jobs\/([^/]+)\/(cancel|retry)$/.exec(path)) && action === match[2]) {
      return modelHub.operations[action === 'cancel' ? 'cancelDownload' : 'retryDownload'](identifier(match[1]), { signal });
    }
    if ((match = /^\/api\/comfy\/environments\/([^/]+)\/video\/projects\/([^/]+)\/stop$/.exec(path)) && action === 'cancel') {
      return legacy(comfy, `/api/comfy/environments/${identifier(match[1])}/video/projects/${identifier(match[2])}/stop`, {}, signal);
    }
    if ((match = /^\/api\/comfy\/environments\/([^/]+)\/cancel$/.exec(path)) && action === 'cancel') {
      return comfy.execution.cancel(identifier(match[1]), { promptId: identifier(body.promptId) });
    }
    if ((match = /^\/api\/comfy\/environments\/([^/]+)\/cancel-job$/.exec(path)) && action === 'cancel') {
      return comfy.management.cancelJob(identifier(match[1]), { jobId: identifier(body.jobId) });
    }
    for (const [prefix, service] of [['prompts/references/jobs', promptReferences], ['radio/ai/runs', radioAi],
      ['music/ai/runs', musicAi], ['prompts/ai/runs', promptAi], ['video/ideas/runs', videoIdeas], ['image/remix/runs', imageRemix]]) {
      const start = '/api/' + prefix + '/';
      if (typeof path === 'string' && path.startsWith(start) && path.endsWith('/cancel') && action === 'cancel') {
        const id = identifier(path.slice(start.length, -'/cancel'.length));
        return legacy(service, start + id + '/cancel', {}, signal);
      }
    }
    throw fail(409, 'This task action is not supported by its owner. Refresh the task.');
  };
}
