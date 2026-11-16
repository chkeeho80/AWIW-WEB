import { createHash } from 'node:crypto';
import path from 'node:path';
import { FAMILY_ORDER, classifyModelFamily } from '../src/model-families.js';
import { containsPath, pathKey, validateDownloadPath, validateDownloadRouting } from './download-routing.mjs';

// These are catalog identities, not guesses from a downloaded filename. Several
// bundles intentionally share a broad marketing family while needing a precise
// navigation family for destination selection.
const catalogFamilies = Object.freeze({
  'moss-image-sft':'MOSS','moss-image-edit':'MOSS',kromoss:'MOSS','kromoss-dmd':'MOSS','kromoss-dmd2':'MOSS','kromoss-acceleration':'MOSS',
  'qwen-image-2.1-fun-union':'QWEN21','flux3-image-klein':'F3K',krea2:'KR2','qwen-image-2.1':'QWEN21',
  'flux1-dev':'F1D','flux1-dev-checkpoint':'F1D','anima-base-v1':'ANI','z-image-base':'ZIB','z-image-turbo':'ZIT',
  'qwen-image':'QWEN',ideogram4:'ID4','seedvr2-core':'SEEDVR2',sd15:'SD15',sdxl:'XL',
  'minimax-h3':'H3','minimax-h3-fl2va-turbo':'H3','fasth3-omni':'H3','wan22-i2v':'WAN','scail-2':'WAN','h3-character-swap':'H3',ltx23:'LTX',
  'ace-step-1.5':'ACE',yue2:'YUE2','sam3-selection':'SAM3',
});
const roleGroups = Object.freeze({checkpoints:'checkpoints',diffusion_models:'diffusion',loras:'loras'});
const digest = value => createHash('sha256').update(value).digest('hex');

export function normalizeHubRouting(value = {}) {
  const routing = validateDownloadRouting(value);
  return { kinds:routing.kinds, categories:routing.categories, hub:routing.hub || {} };
}

export function bindHubRouting(context, routing) {
  const normalized = normalizeHubRouting(routing);
  // Preserve the legacy fingerprint when no Hub-affecting override exists, so
  // retained jobs do not become stale merely because this feature was added.
  const changed = Object.values(normalized).some(map => Object.keys(map).length);
  return { ...context, downloadRouting:normalized,
    fingerprint:changed ? digest(context.fingerprint + '\0' + JSON.stringify(normalized)) : context.fingerprint };
}

export function hubFamilyCode(bundle, role) {
  const group = roleGroups[role];
  if (!group) return 'OTHER';
  const declared = catalogFamilies[bundle.id] || classifyModelFamily({group,path:'catalog',base:bundle.family}).family;
  return FAMILY_ORDER[group]?.includes(declared) ? declared : 'OTHER';
}

export function hubOneTimeDestination(context, bundle, component, destinationPath) {
  const directory=validateDownloadPath(destinationPath),configured=context.folders[component.role]||[];
  return {id:digest(component.role+'\0'+pathKey(directory)).slice(0,24),path:directory,loaderRoot:directory,
    configured:configured.some(folder=>containsPath(folder.path,directory)),label:'One-time download folder',routingRule:'one-time',family:hubFamilyCode(bundle,component.role)};
}

export function hubDestinations(context, bundle, component) {
  const configured = context.folders[component.role] || [], routing = context.downloadRouting || {kinds:{},categories:{},hub:{}};
  const group = roleGroups[component.role], family = hubFamilyCode(bundle,component.role);
  const exact = group && family !== 'OTHER' && routing.categories[`${group}:${family}`];
  const kind = group && routing.kinds[group];
  const role = routing.hub[component.role];
  const override = exact || (kind && (family === 'OTHER' ? kind : path.join(kind,family))) || role;
  const values = [];
  const add = value => { if (!values.some(item => pathKey(item.path) === pathKey(value.path))) values.push({...value,id:digest(component.role+'\0'+pathKey(value.path)).slice(0,24)}); };
  if (override) add({id:digest(component.role+'\0'+pathKey(override)).slice(0,24),path:override,
    loaderRoot:override,configured:configured.some(folder=>containsPath(folder.path,override)),
    label:'Download settings',routingRule:exact?'category':kind?'kind':'hub',family});
  for (const folder of configured) {
    const organized=group&&family!=='OTHER'?path.join(folder.path,family):folder.path;
    add({...folder,path:organized,loaderRoot:folder.path,configured:true,routingRule:'comfy',family});
    // Keep the original loader root as an explicit alternative. Its path-derived
    // ID also lets retained incomplete jobs re-review their original destination.
    if(organized!==folder.path)add({...folder,label:folder.label+' · original folder',loaderRoot:folder.path,configured:true,routingRule:'comfy',family});
  }
  return values;
}
