import {attachmentLimits,inspectAttachmentFile} from '../../../shared/synavique-materials-ui.js';
import {thumbnail} from '../../data/reminique.js';
import {enKo as tr} from '../../../shared/i18n.js';

const base='#synavique/chat';
export function destination(hash:string){
  const [path,query]=hash.split('?'), p=new URLSearchParams(query);
  if(path!==base)return null;
  for(const field of ['room','message']){
    const ids=p.getAll(field);
    if(ids.length>1||ids.length&&!/^[\w-]{1,160}$/.test(ids[0]))return null;
  }
  const room=p.get('room')||'',message=p.get('message')||'';
  return message&&!room?null:{room,message};
}
export function writeAddress(id:string,fresh:string,replace=false){
  const hash=base+(id?'?room='+encodeURIComponent(id):'');
  const state={...history.state,synaviqueDraft:id?null:fresh};
  if(replace)history.replaceState(state,'',hash);
  else if(hash!==location.hash||fresh!==history.state?.synaviqueDraft)history.pushState(state,'',hash);
}

type Material={assetId?:string;name:string;file?:File;thumb?:string;progress?:number};
type Seed={assetId:string;name:string;mediaType:string;width?:number;height?:number};
type Settings={permissions?:Record<string,unknown>;models?:Record<string,string>;reasoning?:Record<string,string>};
class Draft {
  text='';
  items:Material[]=[];
  passed=new Map<string,{id:string;declined:boolean}>();
  comparison?:{key:string;review:Promise<boolean>};
  seed?:Seed;
  automatic?:{id:string;text:string};
  settings:Settings={};
  revision=0;
  pending?:AbortController;
  submitted=false;
  creating?:Promise<string>;
  constructor(publicKey:string){this.key=publicKey}
  key:string;
  get room(){return this.key.startsWith('room:')?this.key.slice(5):''}
  get hasContent(){return !!(this.text.trim()||this.items.length)}
  change(text:string){
    if(text!==this.text){this.text=text;this.automatic=undefined;this.revision++}
  }
  add(item:Material){
    if(item.assetId&&this.items.some(v=>v.assetId===item.assetId))return;
    if(this.items.length>=attachmentLimits.count)throw new Error(tr('Up to six attachments.','첨부는 여섯 개까지 가능해요.'));
    if(item.file){
      const check=inspectAttachmentFile(item.file);
      if(check.error)throw new Error(item.name+' · '+(check.error==='size'?tr('File too large','파일이 너무 커요'):check.error==='type'?tr('Unsupported type','붙일 수 없는 종류예요'):tr('Invalid name','파일 이름을 확인해 주세요.')));
      if(this.items.reduce((n,v)=>n+(v.file?.size||0),item.file.size)>attachmentLimits.totalBytes)
        throw new Error(tr('Attachments exceed the total limit.','첨부 용량 합계를 초과했어요.'));
      if(check.kind==='image')item.thumb=URL.createObjectURL(item.file);
    }else if(item.assetId)item.thumb=thumbnail(item.assetId);
    else return;
    this.items.push(item);this.revision++;
  }
  prepareVideo(id:string,name:string){
    this.add({assetId:id,name});
    if(this.text.trim())return;
    this.change(tr('Make this picture into a video.','이 그림을 영상으로 만들어 줘.'));
    this.automatic={id,text:this.text};
  }
  remove(index:number){
    const item=this.items[index];
    if(!item)return;
    if(item.file&&item.thumb)URL.revokeObjectURL(item.thumb);
    if(item.assetId&&item.assetId===this.seed?.assetId)this.seed=undefined;
    if(item.assetId&&this.automatic?.id===item.assetId&&this.automatic.text===this.text)this.change('');
    this.items.splice(index,1);this.revision++;
  }
  clear(keepText=false){
    while(this.items.length)this.remove(this.items.length-1);
    if(!keepText)this.change('');
    this.settings={};
  }
  cancelPreparation(){if(!this.submitted)this.pending?.abort()}
}

// A browser tab owns unsent drafts, even while another category is mounted.
// A history entry contains only the opaque draft key, never a message or file.
export class Drafts {
  pending(){return new Draft('')}
  private items=new Map<string,Draft>();
  private created=new Map<string,string>();
  get(room:string,fresh=''){
    const key=room?'room:'+room:'new:'+(fresh||crypto.randomUUID());
    const resolved=this.created.get(key)||key;
    let draft=this.items.get(resolved);
    if(!draft){draft=new Draft(resolved);this.items.set(resolved,draft)}
    for(const item of draft.items)if(item.file&&item.thumb==='')item.thumb=URL.createObjectURL(item.file);
    return draft;
  }
  releasePreviews(){
    for(const draft of this.items.values())for(const item of draft.items){
      if(item.file&&item.thumb){URL.revokeObjectURL(item.thumb);item.thumb=''}
    }
  }
  ensure(draft:Draft,create:()=>Promise<string>){
    if(draft.room)return Promise.resolve(draft.room);
    draft.creating??=create().then(id=>{
      const key='room:'+id;
      if(!id||this.items.has(key))throw new Error(tr('Check the new conversation.','새 대화를 확인해 주세요.'));
      this.created.set(draft.key,key);
      this.items.delete(draft.key);
      draft.key=key;draft.settings={};
      this.items.set(key,draft);
      return id;
    }).finally(()=>{draft.creating=undefined});
    return draft.creating;
  }
  discard(room:string){
    const key='room:'+room,draft=this.items.get(key);
    draft?.cancelPreparation();draft?.clear();this.items.delete(key);
    for(const [from,to] of this.created)if(to===key)this.created.delete(from);
  }
}

type Question={id:string;allowFreeText?:boolean;options?:{label:string}[]};
export function collectAnswers(questions:Question[],values:Map<string,string>){
  const answers:Record<string,string>=Object.create(null);
  for(const q of questions){
    const v=values.get(q.id)||'';
    if(!v.trim()||v.length>4000||v.includes('\0')||(q.allowFreeText===false&&!q.options?.some(o=>o.label===v)))return null;
    answers[q.id]=q.allowFreeText===false?v:v.trim();
  }
  return answers;
}
