import { getLocale, t } from './i18n.js';
import { composerHintMessages } from './locales/composer-hints.js';

const known = code => Object.hasOwn(composerHintMessages.en, code);

const hubAliases = Object.freeze({'krea2-turbo':'krea2','sd15-checkpoint':'sd15','sdxl-checkpoint':'sdxl',seedvr2:'seedvr2-core'});
const hubIdentifier = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,120}$/.test(value);
const hubReturns = new Set(['assets/models','composer/image','edit/image','edit/video','composer/video','composer/motion','composer/music','composer/voice','composer/music-video','director/music-video','composer/radio','director/radio','composer/prompt','comfy/workspace','comfy/launcher']);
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
export function readModelHubTarget(value='') {
  const query=typeof value==='string'?value.split('?')[1]||'':'';
  const params=new URLSearchParams(query),environmentId=params.get('environmentId')||'',bundleId=params.get('bundle')||'',returnTo=params.get('returnTo')||'';
  const components=[...new Set((params.get('components')||'').split(',').filter(hubIdentifier))].slice(0,16);
  return {environmentId:hubIdentifier(environmentId)?environmentId:'',bundleId:modelHubBundleId(bundleId),returnTo:hubReturns.has(returnTo)?returnTo:'',...(params.has('components')?{componentIds:components}:{})};
}

export function composerHint(source, field = 'reason') {
  const raw = typeof source === 'string' ? source : typeof source?.[field] === 'string' ? source[field] : '';
  if (getLocale() === 'en' && raw) return raw;
  const code = source?.[field + 'TextCode'] || source?.[field + 'Code'];
  if (!known(code)) return raw;
  const values = { ...source?.[field + 'Values'] };
  if (Array.isArray(values.nodes)) values.nodes = values.nodes.join(', ');
  if (Array.isArray(values.fields)) values.fields = values.fields.map(field =>
    known('field_' + field) ? t('composerHints.field_' + field) : String(field)).join(', ');
  const template = composerHintMessages.en[code];
  // Incomplete/unknown future metadata must not hide the original diagnostic.
  if ([...template.matchAll(/\{(\w+)\}/g)].some(([, name]) => !Object.hasOwn(values, name))) return raw;
  return t('composerHints.' + code, values);
}
