import {synaviqueAppApprovalMode} from './synavique-app-permissions.mjs';
// These four existing shared tools predate appEffect metadata. Everything
// added later needs its published confirmation contract instead of a wildcard.
const legacyShared=new Set(['awiw_image_generate','awiw_image_save','awiw_music_generate','awiw_music_save']);
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);

// Derive the permission class from the original owner's published contract.
// Owner-confirmed actions and unclassified additions never acquire a grant.
export function directorRememberedApproval(tool){
  if(tool?.appEffect?.confirmation!==undefined&&tool.appEffect.confirmation!=='none')return null;
  if(tool?.annotations?.readOnlyHint===true&&tool.annotations.destructiveHint!==true)return 'read';
  if(tool?.annotations?.readOnlyHint!==false)return null;
  if(tool.appEffect?.confirmation==='none')return 'actions';
  return legacyShared.has(tool.name)&&tool.annotations.destructiveHint===false?'actions':null;
}
function choices(profile,settings){
  const declared=Array.isArray(profile?.toolNames)?profile.toolNames:[],names=declared.filter(identifier),access=Array.isArray(profile?.toolAccess)?profile.toolAccess:[];
  const mode=synaviqueAppApprovalMode(settings),records=new Map(access.filter(row=>row&&typeof row==='object').map(row=>[row.name,row]));
  const exact=names.length===declared.length&&new Set(names).size===names.length&&records.size===names.length&&access.length===names.length
    &&names.every(name=>{const row=records.get(name);return row&&typeof row.readOnly==='boolean'&&[undefined,null,'read','actions'].includes(row.rememberedApproval);});
  const enabled=exact&&profile?.mode==='production'&&profile.serverName==='awiw_director';
  return names.map(name=>{const row=records.get(name);return {name,approved:enabled&&mode!=='ask'&&(row?.rememberedApproval==='read'&&row.readOnly===true||mode==='actions'&&row?.rememberedApproval==='actions'&&row.readOnly===false)};});
}
export function directorCodexApprovalTools(profile,settings){return Object.fromEntries(choices(profile,settings).map(({name,approved})=>[name,{approval_mode:approved?'approve':'prompt'}]));}
export function directorClaudeApprovedTools(profile,settings){return choices(profile,settings).filter(row=>row.approved).map(row=>`mcp__${profile.serverName}__${row.name}`);}
export function directorClaudeAskTools(profile,settings){return choices(profile,settings).filter(row=>!row.approved).map(row=>`mcp__${profile.serverName}__${row.name}`);}
