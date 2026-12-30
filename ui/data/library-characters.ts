import {appRequest} from '../../shared/app-request.js';
import {characterDeletion} from '../../shared/character-deletion.js';
import {enKo as L} from '../../shared/i18n.js';
export type Kept={assetId:string;name:string;thumbnailUrl?:string;reason:string;users:{deleted?:boolean;kind:string;route?:string;title?:string}[]};
export type Setup={stage?:string;ready?:boolean;why?:string;message?:string;error?:string;bytes?:number;downloadedBytes?:number;installing?:boolean;canInstall?:boolean};
type Walk={characterId:string;top:number;bottom:number;width:number;height:number;centre:number;version:string};
type Walks={items?:Walk[];making?:{characterId:string;stage:string}[];failed?:{characterId:string;message:string}[]};
type Photo={assetId:string;role:string;available?:boolean;thumbnailUrl:string;mediaUrl:string;file?:string;detailUrl?:string};
type Row={id:string;name:string;preview?:Photo;canonical?:Photo;appearance?:{height?:number;age?:number;heritage?:string;bodyType?:string};voice?:{text:string;savedAt:string};approvedCount:number;composerUrl?:string;canPermanentlyDelete?:boolean;purgedAt?:string;canRestore?:boolean};
type Detail={character?:Row;revision?:number;approved?:Photo[];history?:{items:Photo[];total:number}};
export const VIEWS=['fullbody','front','portrait','fullbodyBack'];
const WORDS:Record<string,Record<string,[string,string]>> = {
  heritage: { korean: ['Korean', '한국인'], eastAsian: ['East Asian', '동아시아인'], southAsian: ['South Asian', '남아시아인'], black: ['Black', '흑인'], white: ['White', '백인'], latino: ['Latino', '라틴계'], middleEastern: ['Middle Eastern', '중동계'] },
  body: { athletic: ['athletic', '탄탄한 체형'], slim: ['slim', '마른 체형'], muscular: ['muscular', '근육질'], average: ['average build', '보통 체형'], lean: ['lean', '슬림한 체형'], stocky: ['stocky', '다부진 체형'] },
  view: { fullbody: ['Full body', '전신'], front: ['Upper body', '상반신'], portrait: ['Face', '얼굴'], fullbodyBack: ['Back', '뒤'] },
};
export function word(group:string,key=''){const w=WORDS[group]?.[key];return w?L(...w):'';}
const path='/api/character-studio/cutout/';
export const cutout=(id:string)=>path+encodeURIComponent(id);
export const walkUrl=(id:string)=>path+'walk/'+encodeURIComponent(id);
export const voiceUrl=(id:string,at:string)=>'/api/canvas/voices/'+encodeURIComponent(id)+'?v='+encodeURIComponent(at);
export const walks=(signal:AbortSignal):Promise<Walks>=>appRequest(path+'walk',{signal});
export const setup=(signal:AbortSignal):Promise<Setup>=>appRequest(path+'walk-setup',{signal});
export const install=async():Promise<Setup>=>{const r=await appRequest(path+'walk-setup',{body:{}});return r.data||r;};
export const changeWalk=(id:string,remove=false)=>appRequest(walkUrl(id),{method:remove?'DELETE':'POST',body:{}});
export const deletePerson=characterDeletion();
/** The characters' revision as it is now: another window or an AI may have changed them since they came on stage. */
export const revisionOf=async(id:string,trash:boolean,signal:AbortSignal):Promise<number>=>(await appRequest('/api/character-assets/'+encodeURIComponent(id)+'?'+new URLSearchParams({limit:'1',view:trash?'trash':'active'}),{signal})).revision;
export const renamePerson=(id:string,name:string)=>appRequest('/api/mcp-characters/characters/'+encodeURIComponent(id)+'/update',{body:{name}});
export async function people(trash:boolean,signal:AbortSignal){
  const view=trash?'trash':'active',rows:Row[]=[],walkById=new Map<string,Walk>();
  let total=Infinity,revision=0;
  while(rows.length<total&&rows.length<600){
    const page=await appRequest('/api/character-assets?'+new URLSearchParams({offset:String(rows.length),limit:'60',view}),{signal});
    total=page.total??0;revision=page.revision;
    if(!page.items?.length)break;
    rows.push(...page.items);
  }
  const details:Detail[]=[],kept:Kept[][]=[];
  let next=0;
  await Promise.all(Array.from({length:Math.min(6,rows.length)},async()=>{
    while(next<rows.length){
      signal.throwIfAborted();
      const i=next++,id=encodeURIComponent(rows[i].id);
      try{
        const d:Detail=await appRequest('/api/character-assets/'+id+'?'+new URLSearchParams({offset:'0',limit:'24',view}),{signal});
        details[i]=d;
        if(trash&&d.character?.purgedAt)kept[i]=(await appRequest('/api/character-studio/characters/'+id+'/permanent-delete/kept',{signal})).items||[];
      }catch{signal.throwIfAborted();}
    }
  }));
  const made=await walks(signal).catch(()=>null);signal.throwIfAborted();
  for(const walk of made?.items||[])walkById.set(walk.characterId,walk);
  const making=new Map((made?.making||[]).map(v=>[v.characterId,v.stage]));
  const cast=rows.map((row,i)=>{
        const d = details[i], c = d?.character || row, a = c.appearance || {}, roles:Record<string,string> = {}, thumbs:Record<string,string> = {};
        for (const item of d?.approved || []) if (item.role && item.available !== false) { roles[item.role] = item.assetId; thumbs[item.role] = item.thumbnailUrl; }
        if (!roles.fullbodyBack && roles.back) roles.fullbodyBack = roles.back;
        const first = VIEWS.find(role => roles[role]) || '', spare = !first && (row.preview?.available ? row.preview.assetId : row.canonical?.available ? row.canonical.assetId : '');
        if (spare) roles.portrait = spare;
        return { id: row.id, face: thumbs.portrait || thumbs.front || thumbs.fullbody || row.preview?.thumbnailUrl || '', walk: walkById.get(row.id) || null, name: row.name || L('No name', '이름 없음'), revision: d?.revision ?? revision, cm: Number(a.height) || 175, age: a.age || '', heritage: word('heritage', a.heritage), body: word('body', a.bodyType), voice: c.voice?.text || '', voiceAt: c.voice?.savedAt || '',
          roles, approved: (d?.approved || []).length, ready: row.approvedCount >= 5, made: (d?.history?.items || []).filter(m => m.available !== false), madeTotal: Math.max(0, (d?.history?.total || 0) - (d?.history?.items || []).filter(m => m.available === false).length), composerUrl: c.composerUrl || '#composer/character-studio?characterId=' + encodeURIComponent(row.id), canDelete: Boolean(c.canPermanentlyDelete) && !c.purgedAt, canRestore: Boolean(c.canRestore), kept: kept[i] || null };
      });
  return {cast,making};
}
export type Person=Awaited<ReturnType<typeof people>>['cast'][number];
