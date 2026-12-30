import { pathKey as rootKey } from './file-paths.mjs';
import { createConnection } from 'node:net';
import { isAbsolute } from 'node:path';
import { comfyEnvironmentIdentity } from './comfy-environment-identity.mjs';
import { nodePackInput, nodePackReviewId, nodePackStatusSummary, nodePackReviewSummary, nodePackMcpError } from './comfy-node-pack-mcp-projections.mjs';
import { fail as failure } from './app-error.mjs';

const workflowNodes = ['ModelStudio', 'LoRAStudio', 'PromptEncoder', 'EmptyLatentStudio', 'SamplerStudio', 'VAEDecodeStudio', 'ImagePreview', 'GenerationArchive', 'SeedMemory'].map(name => `Anythingwhatiwant_${name}`);

// A refused local connection proves stopped; timeouts and other errors do not.
export function probeNodePackRuntime(environment) {
  const url = new URL(environment.url);
  return new Promise(resolveProbe => {
    let settled = false;
    const socket = createConnection({host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 80)});
    const done = state => { if (settled) return; settled = true; socket.destroy(); resolveProbe(state); };
    socket.setTimeout(1500);
    socket.once('connect', () => done('running'));
    socket.once('error', error => done(error.code === 'ECONNREFUSED' ? 'stopped' : 'unknown'));
    socket.once('timeout', () => done('unknown'));
  });
}

export function createComfyNodePackService({pack, getEnvironment, getEnvironments, request, isBusy, runtimeActive, onActivity = () => {}, probe = probeNodePackRuntime}) {
  const locks = new Set(), pending = new Set(), reviews = new Map();
  let closing = false, closePromise;
  function local(environment) {
    let url; try { url = new URL(environment.url); } catch { return false; }
    const root = environment.root;
    const localRoot = typeof root === 'string' && root.isWellFormed()
      && (process.platform === 'win32' ? /^[A-Za-z]:[\\/]/.test(root) : isAbsolute(root))
      && !/^[\\/]{2}/.test(root) && !/[\p{Cc}\p{Cf}]/u.test(root);
    return Boolean(localRoot && url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      && url.pathname === '/' && !url.username && !url.password && !url.search && !url.hash && !environment.token);
  }
  function busy(id) { const item = getEnvironment(id); return Boolean(item.root && locks.has(rootKey(item.root))); }
  const peers = environment => {
    const root = rootKey(environment.root);
    return [environment,...(getEnvironments?.()||[])].filter((item,index,all)=>item.root&&rootKey(item.root)===root&&all.findIndex(other=>other.id===item.id)===index);
  };
  const peersBusy = environment => peers(environment).some(item=>runtimeActive(item.id)||isBusy(item.id)||busy(item.id));
  const peerRevision = environment => JSON.stringify(peers(environment).map(comfyEnvironmentIdentity).sort());
  // isBusy excludes this owner's reservation. Other owners still see busy().
  const externalBusy = environment => peers(environment).some(item => runtimeActive(item.id) || isBusy(item.id));
  function stoppedGuard(environment) {
    const identity = comfyEnvironmentIdentity(environment), revision = peerRevision(environment);
    const current = () => {
      let value; try { value = getEnvironment(environment.id); } catch { throw failure(409, 'The ComfyUI registration changed. Check AWIW nodes again.'); }
      if (!local(value) || comfyEnvironmentIdentity(value) !== identity || peerRevision(value) !== revision)
        throw failure(409, 'The ComfyUI registration changed. Check AWIW nodes again.');
      if (externalBusy(value)) throw failure(409, 'Finish other actions in every registration of this ComfyUI folder before changing AWIW nodes.');
      return value;
    };
    const stopped = async () => {
      const value = current();
      if (await rootRuntime(value) !== 'stopped') throw failure(409, 'Stop every ComfyUI registration of this folder in Launcher before changing AWIW nodes.');
      current();
    };
    // File hashes can await after a network probe. This synchronous catalog
    // guard runs immediately before the filesystem owner's publication call.
    stopped.beforePublish = current;
    return stopped;
  }
  function admitted(operation) {
    if (closing) throw failure(503, 'AWIW is shutting down. Try again after it starts.');
    const task = Promise.resolve().then(operation); pending.add(task);
    task.then(() => pending.delete(task), () => pending.delete(task));
    return task;
  }
  async function rootRuntime(environment) {
    let unknown = false;
    for (const item of peers(environment)) {
      if (runtimeActive(item.id)) return 'running';
      if (!local(item)) { unknown=true; continue; }
      const state=await probe(item);
      if(state==='running')return state;
      if(state!=='stopped')unknown=true;
    }
    return unknown?'unknown':'stopped';
  }
  async function inspect(environment) {
    const identity = comfyEnvironmentIdentity(environment), revision = environment.root ? peerRevision(environment) : null;
    if (!local(environment)) return {state: 'unavailable', loaded: null, runtime: 'unknown', canInstall: false, canUpdate: false,
      restartRequired: false, issueCodes: ['local-installation-required'], reason: 'Register a local ComfyUI installation in Launcher first.'};
    const disk = await pack.inspect(environment.root);
    const runtime = runtimeActive(environment.id) ? 'running' : await probe(environment);
    let loaded = runtime === 'stopped' ? false : null;
    if (runtime === 'running') {
      try {
        const schemas = await Promise.all(workflowNodes.map(name => request(environment, `object_info/${name}`)));
        loaded = schemas.every((schema, index) => Boolean(schema?.[workflowNodes[index]]));
      } catch { loaded = null; }
    }
    const rootState = runtime === 'running' ? runtime : await rootRuntime(environment);
    if (comfyEnvironmentIdentity(getEnvironment(environment.id)) !== identity || peerRevision(environment) !== revision)
      throw failure(409, 'The ComfyUI registration changed. Check AWIW nodes again.');
    const blocked = peersBusy(environment);
    const restartRequired = ['installed', 'existing', 'update-available'].includes(disk.state) && loaded === false;
    const issueCodes = [
      ...(disk.state === 'missing' ? ['nodes-missing'] : []), ...(disk.state === 'update-available' ? ['update-available'] : []),
      ...(disk.state === 'existing' ? [disk.disabledPath ? 'disabled-pack' : 'manual-review-required'] : []),
      ...(runtime === 'running' ? ['runtime-running'] : runtime === 'unknown' ? ['runtime-unknown'] : []),
      ...(runtime === 'stopped' && rootState !== 'stopped' ? ['peer-runtime-active'] : []),
      ...(blocked ? ['environment-busy'] : []), ...(restartRequired ? ['restart-required'] : []),
    ];
    return {...disk, runtime, loaded, canInstall: disk.canInstall && rootState === 'stopped' && !blocked,
      canUpdate: Boolean(disk.canUpdate && rootState === 'stopped' && !blocked),
      ...(rootState !== 'stopped' && runtime === 'stopped' ? {reason:'Another registration of this ComfyUI folder is running or its state could not be verified. Stop it before changing AWIW nodes.'} : {}),
      ...(['missing','update-available'].includes(disk.state) && blocked && runtime === 'stopped' ? {reason: 'Finish other installation, update or console actions in this environment, then check again.'} : {}),
      restartRequired, issueCodes};
  }
  async function install(environment) {
    if (closing) throw failure(503, 'AWIW is shutting down. Try again after it starts.');
    if (!local(environment)) throw failure(400, 'Register a local ComfyUI installation in Launcher first.');
    if (peersBusy(environment)) throw failure(409, 'Stop ComfyUI and finish other environment actions before installing AWIW nodes.');
    const key = rootKey(environment.root), stopped = stoppedGuard(environment); locks.add(key);
    try {
      // Recheck at apply time. A status previously shown in a browser is not authorization to write while Comfy runs.
      await stopped();
      const result = await pack.install(environment.root, {beforeCommit: stopped, beforePublish: stopped.beforePublish});
      if (result.installedNow) {
        try { onActivity({kind: 'change', data: {domain: 'comfy', action: 'node-pack-installed', titleEn: 'Installed AWIW nodes', titleKo: 'AWIW 전용 노드 설치', target: 'AWIW nodes', environmentId: environment.id, route: '#comfy/workspace', detail: {facts: [{labelEn: 'Version', labelKo: '버전', value: result.bundleVersion}, {labelEn: 'Folder', labelKo: '폴더', value: result.targetPath}], errors: []}}}); }
        catch { /* A logging observer must not turn a completed install into a failure. */ }
      }
      return {...result, runtime: 'stopped', loaded: false, canInstall: false, canUpdate: false,
        restartRequired: Boolean(result.restartRequired), issueCodes: result.restartRequired ? ['restart-required'] : []};
    } finally { locks.delete(key); }
  }
  async function update(environment, body, preview) {
    if (closing) throw failure(503, 'AWIW is shutting down. Try again after it starts.');
    body = nodePackInput(body, preview ? [] : ['reviewId']);
    if (!preview && (typeof body.reviewId !== 'string' || !body.reviewId || body.reviewId.length > 100)) throw failure(400, 'Use the review ID from the node update review.');
    const priorReview = !preview && reviews.get(body.reviewId);
    if (priorReview && (priorReview.environmentId !== environment.id || priorReview.identity !== comfyEnvironmentIdentity(environment)))
      throw failure(409, 'The ComfyUI registration changed. Review the AWIW node update again.');
    if (!local(environment)) throw failure(400, 'Register a local ComfyUI installation in Launcher first.');
    if (peersBusy(environment)) throw failure(409, 'Stop ComfyUI and finish other environment actions before updating AWIW nodes.');
    const key = rootKey(environment.root), stopped = stoppedGuard(environment);
    const identity = comfyEnvironmentIdentity(environment), revision = peerRevision(environment);
    for (const [id, review] of reviews) if (review.expires <= Date.now()) reviews.delete(id);
    if (!preview) {
      const review = reviews.get(body.reviewId);
      if (!review || review.environmentId !== environment.id || review.identity !== identity || review.revision !== revision)
        throw failure(409, 'The AWIW node update review expired or its environment changed. Review it again.');
    }
    locks.add(key);
    try {
      await stopped();
      if (preview) {
        const result = await pack.previewUpdate(environment.root); await stopped();
        while (reviews.size >= 32) reviews.delete(reviews.keys().next().value);
        const expires = Date.parse(result.expiresAt);
        reviews.set(result.reviewId, {environmentId: environment.id, identity, revision,
          expires: Number.isFinite(expires) ? Math.min(expires, Date.now() + 10 * 60 * 1000) : Date.now() + 10 * 60 * 1000});
        return result;
      }
      const result = await pack.update(environment.root,{reviewId:body.reviewId,beforeCommit:stopped,beforePublish:stopped.beforePublish});
      reviews.delete(body.reviewId);
      if (result.updatedNow) {
        try { onActivity({kind:'change',data:{domain:'comfy',action:'node-pack-updated',titleEn:'Updated AWIW nodes',titleKo:'AWIW 전용 노드 업데이트',target:'AWIW nodes',environmentId:environment.id,route:'#comfy/workspace',detail:{facts:[
          {labelEn:'Version',labelKo:'버전',value:`${result.previousVersion} → ${result.bundleVersion}`},
          {labelEn:'Recovery backup',labelKo:'복구용 백업',value:result.backupPath}],errors:[]}}}); } catch { /* An observer cannot turn a completed update into a failure. */ }
      }
      return {...result,runtime:'stopped',loaded:false,canInstall:false,canUpdate:false,restartRequired:true,issueCodes:['restart-required']};
    } finally { locks.delete(key); }
  }
  return {
    busy,
    /** The version AWIW brings for its own nodes when it is newer than the one in this ComfyUI, else ''. Reads only the folder. */
    async offered(environment) {
      const disk = local(environment) ? await pack.inspect(environment.root) : null;
      return disk?.state === 'update-available' && disk.canUpdate ? disk.bundleVersion : '';
    },
    /** One press carried through (comfy-node-care.mjs), with ComfyUI already stopped by it. */
    bring: environment => admitted(async () => update(environment, { reviewId: (await update(environment, {}, true)).reviewId }, false)),
    async handle({method, path, body = {}, query}) {
      const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/node-pack(\/mcp)?(\/install|\/update|\/update\/preview)?$/);
      if (!match) return null;
      const mcp = Boolean(match[2]), suffix = match[3];
      try {
        if (mcp) {
          if ((query instanceof URLSearchParams ? [...query] : Reflect.ownKeys(query || {})).length)
            throw failure(400, 'AWIW node-pack requests do not accept query fields.');
          if (method === 'GET') nodePackInput(body, []);
        }
        let id; try { id = decodeURIComponent(match[1]); } catch { throw failure(400, 'Choose a registered ComfyUI environment.'); }
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id)) throw failure(400, 'Choose a registered ComfyUI environment.');
        const environment = structuredClone(getEnvironment(id));
        if (method === 'GET' && !suffix) {
          const data = await admitted(() => inspect(environment));
          return {data: mcp ? nodePackStatusSummary(data, id) : data};
        }
        if (method !== 'POST' || !suffix) throw failure(405, 'Use GET for status or POST for a node install, update review or update.');
        const input = nodePackInput(body, suffix === '/update' ? ['reviewId'] : []);
        if (mcp && suffix === '/update' && !nodePackReviewId(input.reviewId)) throw failure(400, 'Use the review ID from the node update review.');
        const data = await admitted(() => suffix === '/install' ? install(environment) : update(environment, input, suffix === '/update/preview'));
        return {status: data.installedNow ? 201 : 200, data: mcp ? suffix === '/update/preview' ? nodePackReviewSummary(data, id) : nodePackStatusSummary(data, id) : data};
      } catch (error) { throw mcp ? nodePackMcpError(error) : error; }
    },
    close() {
      if (!closePromise) { closing = true; closePromise = Promise.allSettled([...pending]).then(() => { reviews.clear(); }); }
      return closePromise;
    },
  };
}
