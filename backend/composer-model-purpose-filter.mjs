import { promises as fs } from 'node:fs';
import path from 'node:path';
import { MODEL_HUB_CATALOG } from './comfy-model-hub-catalog.mjs';
import { modelBundlePurposes, createModelPurposeCatalog } from './model-purpose-catalog.mjs';
import { resolveHubModelPaths } from './comfy-model-hub-paths.mjs';
import { createDownloadDirectoryInspector, pathKey } from './download-routing.mjs';

const signature = stat => [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : '';
const relativeName = value => {
  if (typeof value !== 'string' || !value || /[\x00-\x1f\x7f]/.test(value) || path.isAbsolute(value) || /^[A-Za-z]:/.test(value)) return null;
  const parts=value.split(/[\\/]/);
  return parts.some(part=>!part||part==='.'||part==='..') ? null : parts;
};
const local = environment => {
  if (!environment?.root || !path.isAbsolute(environment.root)) return false;
  try { const url=new URL(environment.url);return url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname); } catch { return false; }
};
function readInspection(fileSystem) {
  const inspectDirectory=createDownloadDirectoryInspector({fileSystem}),waiting=[];let active=0;
  function drain(){while(active<4&&waiting.length){const {operation,resolve,reject}=waiting.shift();active++;Promise.resolve().then(operation).then(resolve,reject).finally(()=>{active--;drain();});}}
  return {inspectDirectory,verify:operation=>new Promise((resolve,reject)=>{waiting.push({operation,resolve,reject});drain();})};
}

// Only current indexed evidence can exclude an installed file: a published
// SHA establishes supported operations, while the shared Assets classifier
// establishes an imported model's purpose. Never infer from its filename,
// size or extension, and never open model weights in this read projection.
export function createComposerModelPurposeFilter({ getContext, getLocalModels=async()=>[], getPurposeCandidates=async()=>[], resolvePaths=resolveHubModelPaths, catalog=MODEL_HUB_CATALOG, fileSystem=fs }={}) {
  const bundles=Array.isArray(catalog)?catalog:catalog.bundles||[], identities=new Map(),purposeCatalog=createModelPurposeCatalog({catalog});
  for (const bundle of bundles) for (const component of bundle.components||[]) for (const variant of component.variants||[]) {
    const sha256=hash(variant.sha256);if(!sha256)continue;
    const uses=identities.get(sha256)||[];
    uses.push({purposes:modelBundlePurposes(bundle),bundleRole:bundle.role,componentRole:component.role,sizeBytes:variant.sizeBytes});identities.set(sha256,uses);
  }
  async function filter(environmentId,{purpose,role,names=[],bundleRoles=[]}={},inspection=readInspection(fileSystem)) {
    if (!Array.isArray(names)) return [];
    const unchanged=()=>[...names];
    if (typeof getContext!=='function'||typeof purpose!=='string'||typeof role!=='string'||!Array.isArray(bundleRoles)||!bundleRoles.length||!names.length) return unchanged();
    try {
      const context=await getContext(environmentId);
      if (!local(context?.environment)||context.environment.id!==environmentId) return unchanged();
      const resolved=await resolvePaths(context);
      const folders=resolved?.folders?.[role];
      if (!Array.isArray(folders)||!folders.length||folders.some(folder=>!folder?.path||!path.isAbsolute(folder.path))) return unchanged();
      const lookups=await Promise.allSettled([getLocalModels({sha256s:[...identities.keys()]}),getPurposeCandidates({names})]);
      const [proofs,familyProofs]=lookups.map(result=>result.status==='fulfilled'&&Array.isArray(result.value)?result.value:[]);
      const byPath=new Map();
      for (const proof of [...proofs,...familyProofs]) {
        if (typeof proof.path!=='string'||!path.isAbsolute(proof.path)||typeof proof.signature!=='string'||proof.availability&&proof.availability!=='available') continue;
        const uses=(!proof.hashStatus||proof.hashStatus==='ready')?identities.get(hash(proof.sha256||proof.hash)):null;
        let exclude=false;
        // A shared file remains offered if any published use matches. Unknown
        // catalog use is not evidence for excluding an imported model.
        if(uses)exclude=!uses.some(use=>!use.purposes.length||!use.bundleRole||!use.componentRole||use.purposes.includes(purpose)&&bundleRoles.includes(use.bundleRole)&&use.componentRole===role);
        else {
          const classified=purposeCatalog.classify(proof);
          const nonGenerationUsage=['image-processing','upscale','selection'].includes(classified.modelUsage)&&['image','video'].includes(purpose)&&bundleRoles.some(value=>['generation','videoGeneration'].includes(value));
          exclude=nonGenerationUsage||!classified.purposes.includes('unknown')&&!classified.purposes.includes(purpose);
        }
        const key=pathKey(proof.path),previous=byPath.get(key);
        if(!previous||uses&&!previous.uses)byPath.set(key,{proof,uses,exclude});
      }
      if (![...byPath.values()].some(item=>item.exclude)) return unchanged();
      const decisions=new Map(), parents=new Map(), stats=new Map();
      const current=async filename=>{
        const key=pathKey(filename);if(stats.has(key))return stats.get(key);
        const pending=(async()=>{
          try {
            const directory=path.dirname(filename),directoryKey=pathKey(directory);
            if(!parents.has(directoryKey)) parents.set(directoryKey,inspection.inspectDirectory(directory));
            const inspected=await parents.get(directoryKey);if(inspected.absent.length)return null;
            const info=await fileSystem.lstat(filename,{bigint:true});
            if(!info.isFile()||info.isSymbolicLink())return {uncertain:true};
            return {info,signature:signature(info)};
          }catch(error){return ['ENOENT','ENOTDIR'].includes(error.code)?null:{uncertain:true};}
        })();stats.set(key,pending);return pending;
      };
      const pendingNames=[...new Set(names)];let nextName=0;
      async function verify(name) {
        const parts=relativeName(name);if(!parts)return;
        const paths=[...new Set(folders.map(folder=>pathKey(path.join(folder.path,...parts))))];
        if(!paths.some(filename=>byPath.get(filename)?.exclude))return;
        const found=(await Promise.all(paths.map(async filename=>({filename,state:await current(filename)})))).filter(item=>item.state);
        // Comfy searches several roots. Multiple physical matches, linked
        // folders or inaccessible paths cannot establish which bytes it loads.
        if(found.length!==1||found[0].state.uncertain)return;
        const {filename,state}=found[0],candidate=byPath.get(filename),proof=candidate?.proof;
        if(!candidate?.exclude||!proof||proof.signature!==state.signature||Number(state.info.size)!==proof.sizeBytes)return;
        const uses=candidate.uses;
        if(uses&&!uses.some(use=>!Number.isSafeInteger(use.sizeBytes)||use.sizeBytes===Number(state.info.size)))return;
        decisions.set(name,false);
      }
      // Independent names need not wait for every preceding disk lookup. Keep
      // the pool small so a large model folder cannot flood the server fs pool.
      async function worker(){while(nextName<pendingNames.length){const name=pendingNames[nextName++];await inspection.verify(()=>verify(name));}}
      await Promise.all(Array.from({length:Math.min(4,pendingNames.length)},worker));
      return names.filter(name=>decisions.get(name)!==false);
    } catch { return unchanged(); }
  }
  return {filter,inspection(){
    const inspection=readInspection(fileSystem);
    return {filter:(environmentId,input)=>filter(environmentId,input,inspection)};
  }};
}
