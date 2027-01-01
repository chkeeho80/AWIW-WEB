import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as L} from '../../../shared/i18n.js';
import {toClipboard} from '../../parts/clipboard.ts';
import {changePicture,listNow,type Shelves,type ImageDetail} from '../../data/library-media.ts';

type Status = {tags:string[]; ids:string[]; notes:string};
const clean=(tags?:string[])=>Array.isArray(tags)?tags.filter(t=>typeof t==='string'&&t.trim()).slice(0,50):[];
const key=(tag:string)=>tag.toLocaleLowerCase();

export class Notes {
  private line=Promise.resolve();
  private record:ImageDetail;
  private onChange:()=>void;
  private notify:(message:string,failed?:boolean)=>void;
  private state:Status;
  private given:string[];
  private saving=false;
  private draft?:string;
  full=false;
  editing=false;

  constructor(d:ImageDetail, onChange:()=>void, notify:(message:string,failed?:boolean)=>void){
    this.record=d;
    this.onChange=onChange;
    this.notify=notify;
    this.given=clean((d.originalMetadata||d.metadata)?.tags);
    this.state={
      tags:clean(d.annotation?.tags),notes:d.annotation?.notes||'',
      ids:(d.collections||[]).map(item=>typeof item==='string'?item:item?.id).filter(Boolean)
    };
  }

  private async saveForm(form:HTMLFormElement,original:boolean,reload:()=>void){
    if(this.saving)return;
    const data=new FormData(form),d=this.record;
    const body=original?{positive:d.originalMetadata?.positive||'',negative:d.originalMetadata?.negative||''}:
      {positive:data.get('positive'),negative:data.get('negative')};
    this.saving=true;
    this.onChange();
    try{
      await this.line;
      await changePicture(d.id,'annotation',body);
      this.notify(original?L('처음 글로 되돌렸어요','Back to the first wording'):L('프롬프트를 저장했어요','Prompt saved'));
      reload();
    }catch(e){this.fail(e);}
    finally{this.saving=false;this.onChange();}
  }

  get localEdits(){
    const {tags,notes}=this.state;
    return {...this.record.annotation,tags,notes};
  }
  get text(){return (this.record.annotation?.positive||this.record.metadata?.positive||'').trim();}
  /** Its wording for certain: written by the person, or read whole. Else it is the pieces found in its workflow. */
  get own(){return !!this.record.annotation?.positive||!this.record.metadata?.gathered;}
  get negative(){return (this.record.annotation?.negative||this.record.metadata?.negative||'').trim();}
  private fail(e:unknown){this.notify(L('저장하지 못했어요: ','Could not save: ')+(e as Error).message,true);}

  prompt(reload:()=>void,text:string){
    const d=this.record;
    const changed=(['positive','negative'] as const).some(k=>d.annotation?.[k]&&d.annotation[k]!==d.originalMetadata?.[k]);
    const copy=async()=>this.notify(await toClipboard(text)?L('프롬프트를 복사했어요','Prompt copied'):L('복사하지 못했어요','Could not copy'));
    const edit=()=>{this.editing=!this.editing;this.onChange();};
    return this.editing?html`<form class="lt-rewrite" @submit=${(e:SubmitEvent)=>{
      e.preventDefault();
      void this.saveForm(e.target as HTMLFormElement,e.submitter?.dataset.ltSay==='original',reload);
    }}>
      <label>${L('프롬프트','Prompt')}<textarea name="positive" rows="5" maxlength="32768" spellcheck="false"
        .value=${d.annotation?.positive||d.metadata?.positive||text}></textarea></label>
      <label>${L('빼는 것','Left out')}<textarea name="negative" rows="2" maxlength="32768" spellcheck="false"
        .value=${d.annotation?.negative||d.metadata?.negative||''}></textarea></label>
      <p><button class="is-go" data-lt-say="save" ?disabled=${this.saving}>${L('저장','Save')}</button>
        <button type="button" data-lt-say="cancel" ?disabled=${this.saving} @click=${edit}>${L('취소','Cancel')}</button>
        ${changed?html`<button data-lt-say="original" ?disabled=${this.saving}>${L('처음 글로 되돌리기','Back to the first wording')}</button>`:nothing}
        <small>${L('그림 파일은 바뀌지 않아요. 이 앱에 적어 두는 글이에요','The picture file is not changed. This wording is kept in the app')}</small></p>
    </form>`:html`<div class="lt-said-acts">
      ${text?html`<button type="button" data-lt-say="full" @click=${()=>{this.full=!this.full;this.onChange();}}>${this.full?L('줄여 보기','Show less'):L('전체 보기','Show all')}</button><button type="button" data-lt-say="copy" @click=${copy}>${L('복사','Copy')}</button>`:nothing}
      <button type="button" data-lt-say="edit" @click=${edit}>${text?L('고치기','Edit'):L('프롬프트 쓰기','Write a prompt')}</button>
    </div>`;
  }

  // Compute each change from the last accepted state, so a failed write never undoes the next edit.
  private queue(change:(previous:Status)=>Partial<Status>|undefined|Promise<Partial<Status>|undefined>){
    this.line=this.line.then(async()=>{
      const before=this.state;
      try{
        const patch=await change(before);
        if(!patch)return;
        this.state={...before,...patch};
        this.onChange();
        if(patch.tags)patch.tags=await listNow(this.record.id,'tags',before.tags,patch.tags);
        if(patch.ids)patch.ids=await listNow(this.record.id,'collections',before.ids,patch.ids);
        this.state={...before,...patch};
        this.onChange();
        await changePicture(this.record.id,patch.ids?'collections':'annotation',patch);
        if(patch.notes!==undefined)this.notify(L('메모를 저장했어요','Note saved'));
      }catch(e){this.state=before;this.fail(e);this.onChange();}
    });
  }

  private newTag(tag:string){
    this.queue(({tags})=>{
      if(tags.some(t=>key(t)===key(tag)))return;
      if(tags.length===50){this.notify(L('태그는 50개까지 붙일 수 있어요','A picture takes up to 50 tags'));return;}
      return {tags:[...tags,tag]};
    });
  }

  private field(label:string,tag:boolean,enter:(value:string)=>void){
    return html`<input type="text" ?data-lt-tag-in=${tag} ?data-lt-shelf-in=${!tag} maxlength=${tag?80:120}
      placeholder=${label} autocomplete="off" spellcheck="false" @keydown=${(e:KeyboardEvent)=>{
        if(e.key!=='Enter'||e.isComposing)return;
        e.preventDefault();
        const field=e.target as HTMLInputElement,value=(tag?field.value.normalize('NFKC'):field.value).trim();
        if(value){field.value='';enter(value);}
      }}>`;
  }

  private toggle(id:string){
    this.queue(({ids})=>({ids:ids.includes(id)?ids.filter(i=>i!==id):[...ids,id]}));
  }
  private tag(tag:string,fromFile:boolean,find:(value:string)=>void){
    return html`<span class=${fromFile?'lt-mytag is-given':'lt-mytag'}><button class="lt-tagfind" type="button"
      title=${fromFile?L('그림 파일에 들어 있던 태그 · 눌러서 같은 태그 찾기','A tag stored in the picture file · click to find the same tag'):L('이 태그가 붙은 그림 찾기','Find pictures with this tag')}
      @click=${()=>find('#'+tag)}>${tag}</button>${fromFile?nothing:html`<button type="button" aria-label=${L('태그 빼기','Remove tag')}
        @click=${()=>this.queue(({tags})=>({tags:tags.filter(t=>tag!==t)}))}>×</button>`}</span>`;
  }

  mine(library:Shelves,find:(value:string)=>void){
    const {tags,notes,ids}=this.state;
    const see=L('이 컬렉션에 든 그림 모아 보기','See the pictures in this collection');
    const shelves=library.items||[];
    const add=(name:string)=>this.queue(async before=>{
      const id=await library.add(name);
      return {ids:[...new Set([...before.ids,id])]};
    });
    return html`<section data-lt-mine style="--d:.16s" @keydown=${(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.stopPropagation();(e.target as HTMLElement).blur();}
    }}>
      <h2><em>${L('내가 붙인 것','Added by me')}</em></h2>
      <div class="lt-mine-row"><b>${L('태그','Tags')}</b>${tags.map(t=>this.tag(t,false,find))}
        ${this.given.filter(t=>!tags.some(a=>key(a)===key(t))).map(t=>this.tag(t,true,find))}
        ${this.field(L('+ 태그 쓰고 Enter','+ tag, then Enter'),true,t=>this.newTag(t))}</div>
      <div class="lt-mine-row"><b>${L('컬렉션','Collections')}</b>
        ${shelves.map(s=>html`<button type="button" class=${ids.includes(s.id)?'lt-shelf is-on':'lt-shelf'} @click=${()=>this.toggle(s.id)}>${s.name}</button>${
           ids.includes(s.id)?html`<button type="button" class="lt-shelf-see" title=${see} aria-label=${see} @click=${()=>find('@'+s.name)}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg></button>`:nothing}`)}
        ${this.field(L('+ 새 컬렉션 쓰고 Enter','+ new collection, then Enter'),false,add)}</div>
      <div class="lt-mine-row"><b>${L('메모','Note')}</b><textarea data-lt-note rows="1" maxlength="4000"
        placeholder=${L('메모 쓰기','Write a note')} spellcheck="false" .value=${live(this.draft??notes)}
        @keydown=${(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();(e.target as HTMLTextAreaElement).blur();}}}
        @input=${(e:Event)=>{const field=e.target as HTMLTextAreaElement;this.draft=field.value;sizeNote(field);}}
        @change=${(e:Event)=>{const value=(e.target as HTMLTextAreaElement).value;this.draft=undefined;this.queue(prev=>value!==prev.notes?{notes:value}:undefined);}}></textarea></div>
    </section>`;
  }
}

export function sizeNote(note:HTMLTextAreaElement){
  note.style.height='auto';
  note.style.height=note.scrollHeight+'px';
}
