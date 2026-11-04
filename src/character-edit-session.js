import { CHARACTER_REFERENCE_ROLES } from './character-studio-state.js';

const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const clone=value=>structuredClone(value);
const issue=()=>Object.assign(new Error('The Character editing return target is invalid.'),{code:'CHARACTER_EDIT_INVALID'});

export function createCharacterEditContext(value,{token=globalThis.crypto.randomUUID()}={}){
  if(!value||!identifier(token)||!['characterId','canonicalId','sourceAssetId'].every(key=>identifier(value[key]))||!['canonical',...CHARACTER_REFERENCE_ROLES].includes(value.role))throw issue();
  if(value.role==='canonical'&&(!identifier(value.variantOf)||value.variantOf===value.characterId||value.sourceAssetId!==value.canonicalId))throw issue();
  if(value.environmentId&&!identifier(value.environmentId)||value.variantOf&&!identifier(value.variantOf))throw issue();
  const lifecycle=value.expectedLifecycleVersion;
  if(!Number.isSafeInteger(lifecycle)||lifecycle<0)throw issue();
  if(value.editPrompt!==undefined&&(typeof value.editPrompt!=='string'||value.editPrompt.length>4000||value.editPrompt.includes('\0')))throw issue();
  return {version:1,token,characterId:value.characterId,canonicalId:value.canonicalId,role:value.role,sourceAssetId:value.sourceAssetId,environmentId:value.environmentId||'',characterName:typeof value.characterName==='string'?value.characterName.slice(0,160):'',expectedLifecycleVersion:lifecycle,...(value.variantOf?{variantOf:value.variantOf}:{}),...(value.editPrompt?.trim()?{editPrompt:value.editPrompt}:{})};
}

export function restoreCharacterEditSession(value){
  if(!value||value.version!==1||value.context?.version!==1)return null;
  try{
    const context=createCharacterEditContext(value.context,{token:value.context?.token}),savedAsset=value.savedAsset?imageReceipt(value.savedAsset):null;
    return {version:1,context,savedAsset,canceled:value.canceled===true,appliedAssetId:identifier(value.appliedAssetId)?value.appliedAssetId:''};
  }catch{return null;}
}
export function createCharacterEditSession(value){return {version:1,context:createCharacterEditContext(value),savedAsset:null,canceled:false,appliedAssetId:''};}
function imageReceipt(value){
  if(!identifier(value?.assetId)||!['width','height'].every(key=>Number.isSafeInteger(value[key])&&value[key]>0&&value[key]<=65536)||value.sourceId&&!identifier(value.sourceId))throw issue();
  return {assetId:value.assetId,sourceId:value.sourceId||'',width:value.width,height:value.height,name:typeof value.name==='string'?value.name.slice(0,1024):''};
}
export function characterEditSaveBinding(session,workId){return session&&!session.canceled&&!session.appliedAssetId&&identifier(workId)?{workId,token:session.context.token}:null;}
export function characterEditOutputContext(session) {
  if (!session || session.canceled || session.appliedAssetId) return null;
  const { characterId, canonicalId, role, sourceAssetId, expectedLifecycleVersion } = session.context;
  return { characterId, canonicalId, role, sourceAssetId, expectedLifecycleVersion, purpose: 'edit' };
}
export function recordCharacterEditSaved(session,asset,binding,workId){
  const state=restoreCharacterEditSession(session);
  if(!state||state.canceled||state.appliedAssetId||binding?.token!==state.context.token||binding?.workId!==workId)return null;
  try{return {...state,savedAsset:imageReceipt(asset)};}catch{return null;}
}
export async function applyCharacterEditSaved(session,{receiveEditedAsset,isCurrent=()=>true}={}){
  const state=restoreCharacterEditSession(session);
  if(!state||state.canceled||state.appliedAssetId||!state.savedAsset||typeof receiveEditedAsset!=='function'||!isCurrent(state.context.token))throw issue();
  const result=await receiveEditedAsset({context:clone(state.context),asset:clone(state.savedAsset)});
  if(result!==true&&result?.applied!==true)throw Object.assign(new Error('The Character target changed. The saved image remains in Assets.'),{code:'CHARACTER_EDIT_TARGET_CHANGED'});
  return {...state,appliedAssetId:state.savedAsset.assetId};
}
