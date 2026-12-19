// The address of the ComfyUI model hub (#comfy/model-hub?environmentId&bundle&components&returnTo): written by the make
// screens that send a person there, read by the ComfyUI screens. Only safe identifiers and known return pages pass.
const hubAliases = Object.freeze({'krea2-turbo':'krea2','sd15-checkpoint':'sd15','sdxl-checkpoint':'sdxl',seedvr2:'seedvr2-core'});
const hubIdentifier = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,120}$/.test(value);
const hubReturns = new Set(['assets/models','composer/image','edit/image','edit/video','composer/video','composer/motion','composer/music','composer/voice','comfy/workspace','comfy/launcher']);
export function modelHubBundleId(value) { return hubIdentifier(value) ? hubAliases[value] || value : ''; }
export function modelHubTarget({environmentId='',bundleId='',returnTo='',componentIds}={}) {
  const params=new URLSearchParams();
  if(hubIdentifier(environmentId))params.set('environmentId',environmentId);
  if(modelHubBundleId(bundleId))params.set('bundle',modelHubBundleId(bundleId));
  if(hubReturns.has(returnTo))params.set('returnTo',returnTo);
  const components=Array.isArray(componentIds)?[...new Set(componentIds.filter(hubIdentifier))].slice(0,16):[];
  if(componentIds!==undefined)params.set('components',components.join(','));
  return 'model-hub'+(params.size?'?'+params.toString():'');
}
/** @typedef {{ environmentId: string, bundleId: string, returnTo: string, componentIds?: string[] }} ModelHubTarget */
/** @param {string} [value] @returns {ModelHubTarget} */
export function readModelHubTarget(value='') {
  const query=typeof value==='string'?value.split('?')[1]||'':'';
  const params=new URLSearchParams(query),environmentId=params.get('environmentId')||'',bundleId=params.get('bundle')||'',returnTo=params.get('returnTo')||'';
  const components=[...new Set((params.get('components')||'').split(',').filter(hubIdentifier))].slice(0,16);
  return {environmentId:hubIdentifier(environmentId)?environmentId:'',bundleId:modelHubBundleId(bundleId),returnTo:hubReturns.has(returnTo)?returnTo:'',...(params.has('components')?{componentIds:components}:{})};
}
