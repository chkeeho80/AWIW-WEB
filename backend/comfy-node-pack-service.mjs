import { createConnection } from 'node:net';
import { resolve } from 'node:path';

const failure = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const workflowNodes = ['ModelStudio', 'LoRAStudio', 'PromptEncoder', 'EmptyLatentStudio', 'SamplerStudio', 'VAEDecodeStudio', 'ImagePreview', 'GenerationArchive', 'SeedMemory'].map(name => `Anythingwhatiwant_${name}`);
const rootKey = root => process.platform === 'win32' ? resolve(root).toLowerCase() : resolve(root);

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
  const locks = new Set(), pending = new Set();
  let closing = false;
  function local(environment) {
    const url = new URL(environment.url);
    return Boolean(environment.root && url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.pathname === '/' && !environment.token);
  }
  function busy(id) { const item = getEnvironment(id); return Boolean(item.root && locks.has(rootKey(item.root))); }
  const peers = environment => {
    const root = rootKey(environment.root);
    return [environment,...(getEnvironments?.()||[])].filter((item,index,all)=>item.root&&rootKey(item.root)===root&&all.findIndex(other=>other.id===item.id)===index);
  };
  const peersBusy = environment => peers(environment).some(item=>runtimeActive(item.id)||isBusy(item.id)||busy(item.id));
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
    if (!local(environment)) return {state: 'unavailable', loaded: null, runtime: 'unknown', canInstall: false, reason: 'Register a local ComfyUI installation in Launcher first.'};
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
    const blocked = peersBusy(environment);
    return {...disk, runtime, loaded, canInstall: disk.canInstall && rootState === 'stopped' && !blocked,
      canUpdate: Boolean(disk.canUpdate && rootState === 'stopped' && !blocked),
      ...(rootState !== 'stopped' && runtime === 'stopped' ? {reason:'Another registration of this ComfyUI folder is running or its state could not be verified. Stop it before changing AWIW nodes.'} : {}),
      ...(['missing','update-available'].includes(disk.state) && blocked && runtime === 'stopped' ? {reason: 'Finish other installation, update or console actions in this environment, then check again.'} : {}),
      restartRequired: ['installed', 'existing', 'update-available'].includes(disk.state) && loaded === false};
  }
  async function install(environment) {
    if (closing) throw failure(503, 'AWIW is shutting down. Try again after it starts.');
    if (!local(environment)) throw failure(400, 'Register a local ComfyUI installation in Launcher first.');
    if (peersBusy(environment)) throw failure(409, 'Stop ComfyUI and finish other environment actions before installing AWIW nodes.');
    const key = rootKey(environment.root); locks.add(key);
    try {
      // Recheck at apply time. A status previously shown in a browser is not authorization to write while Comfy runs.
      if (await rootRuntime(environment) !== 'stopped') throw failure(409, 'Stop every ComfyUI registration of this folder in Launcher before installing AWIW nodes.');
      const result = await pack.install(environment.root);
      if (result.installedNow) {
        try { onActivity({kind: 'change', data: {domain: 'comfy', action: 'node-pack-installed', titleEn: 'Installed AWIW nodes', titleKo: 'AWIW 전용 노드 설치', target: 'AWIW nodes', environmentId: environment.id, route: '#comfy/workspace', detail: {facts: [{labelEn: 'Version', labelKo: '버전', value: result.bundleVersion}, {labelEn: 'Folder', labelKo: '폴더', value: result.targetPath}], errors: []}}}); }
        catch { /* A logging observer must not turn a completed install into a failure. */ }
      }
      return {...result, runtime: 'stopped', loaded: false, canInstall: false, restartRequired: true};
    } finally { locks.delete(key); }
  }
  async function update(environment, body, preview) {
    if (closing) throw failure(503, 'AWIW is shutting down. Try again after it starts.');
    if (!local(environment)) throw failure(400, 'Register a local ComfyUI installation in Launcher first.');
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !(!preview && key === 'reviewId'))
        || !preview && (typeof body.reviewId !== 'string' || body.reviewId.length > 100)) throw failure(400, 'Use the review ID from the node update review.');
    if (peersBusy(environment)) throw failure(409, 'Stop ComfyUI and finish other environment actions before updating AWIW nodes.');
    const key = rootKey(environment.root), expectedUrl = environment.url, expectedToken = environment.token; locks.add(key);
    try {
      const stopped = async () => {
        const current = getEnvironment(environment.id);
        if (!local(current) || rootKey(current.root) !== key || current.url !== expectedUrl || current.token !== expectedToken) throw failure(409, 'The ComfyUI registration changed. Review the node update again.');
        if (await rootRuntime(current) !== 'stopped') throw failure(409, 'Stop every ComfyUI registration of this folder in Launcher before updating AWIW nodes.');
      };
      await stopped();
      if (preview) return await pack.previewUpdate(environment.root);
      const result = await pack.update(environment.root,{reviewId:body.reviewId,beforeCommit:stopped});
      if (result.updatedNow) {
        try { onActivity({kind:'change',data:{domain:'comfy',action:'node-pack-updated',titleEn:'Updated AWIW nodes',titleKo:'AWIW 전용 노드 업데이트',target:'AWIW nodes',environmentId:environment.id,route:'#comfy/workspace',detail:{facts:[
          {labelEn:'Version',labelKo:'버전',value:`${result.previousVersion} → ${result.bundleVersion}`},
          {labelEn:'Recovery backup',labelKo:'복구용 백업',value:result.backupPath}],errors:[]}}}); } catch { /* An observer cannot turn a completed update into a failure. */ }
      }
      return {...result,runtime:'stopped',loaded:false,canInstall:false,canUpdate:false,restartRequired:true};
    } finally { locks.delete(key); }
  }
  return {
    busy,
    async handle({method, path, body = {}}) {
      const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/node-pack(\/install|\/update|\/update\/preview)?$/);
      if (!match) return null;
      const environment = getEnvironment(match[1]);
      if (method === 'GET' && !match[2]) return {data: await inspect(environment)};
      if (method !== 'POST' || !match[2]) throw failure(405, 'Use GET for status or POST for a node install, update review or update.');
      const task = match[2] === '/install' ? install(environment) : update(environment,body,match[2] === '/update/preview'); pending.add(task);
      try { const data = await task; return {status: data.installedNow ? 201 : 200, data}; }
      finally { pending.delete(task); }
    },
    async close() { closing = true; await Promise.allSettled([...pending]); },
  };
}
