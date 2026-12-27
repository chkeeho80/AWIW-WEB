import {html,nothing} from 'lit';
import {koEn,t} from '../../../shared/i18n.js';
import {askCharacterDelete} from '../../parts/character-delete/window.ts';
import {st} from '../../../shared/character-words.js';
import {WorkMenu} from '../../parts/create/work-menu.ts';
import type {CharacterSession} from '../../data/create-character.ts';
import type {Box} from './words.ts';

type Draft=CharacterSession['draft'];
const row=(d:Draft)=>({id:d.id,title:d.name||koEn('새 캐릭터','New character'),savedAt:d.savedAt,updatedAt:d.updatedAt,saveKind:d.saveKind});

export class Characters{
  private s:CharacterSession;
  private menu:WorkMenu;
  private root:ShadowRoot;
  constructor(s:CharacterSession,root:ShadowRoot){
    this.s=s;this.root=root;
    this.menu=new WorkMenu(s.redraw,{
      fresh:()=>koEn('새 사람','New person'),
      sentence:work=>{const d=this.find(work.id);return d?.name||d?.candidatePrompt||koEn('고르는 중인 모습','A look being chosen')},
      known:work=>{
        const d=this.find(work.id),rows=d?[this.face(d),...d.candidates].filter((row,i,all)=>row?.assetId&&all.findIndex(one=>one?.assetId===row.assetId)===i):[];
        return {count:rows.length,faces:rows.slice(0,6).map(row=>({id:row!.assetId,media:'image',url:s.p.thumbUrl(row)}))};
      }
    });
  }
  private find=(id:string)=>this.s.live.find(d=>d.id===id);
  private face=(d:Draft)=>this.s.p.displayRow(d)||d.references.portrait||d.candidates.find(row=>row.assetId===d.canonicalId);
  private async download(pack:boolean){
    const file=await this.s.export(pack);if(!file)return;
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([file.text],{type:file.mime}));link.download=file.filename;
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
  }
  private async deleteForever(item:Draft){
    const {s}=this,{id}=item,answer=await askCharacterDelete({deletion:s.deletion,id,name:s.p.named(item),withFiles:false,signal:s.signal,
      revision:()=>s.trashRevision(id),current:revision=>s.trashIsCurrent(id,revision)});
    if(answer==='deleted')s.ctx.toast?.(t('characterDelete.done'));
    if(answer!=='cancel')await s.trashDeleted();
  }
  /** The people already chosen, beside the stage; all of them are in the list at the top. */
  rail(box:Box){
    const s=this.s,{p,draft:now}=s;
    const people=(p.savedWorks() as Draft[]).filter(d=>d.canonicalId).slice(0,5);
    return html`<nav class="people" aria-label=${koEn('캐릭터','Characters')} ?data-away=${!!box.open}>
      <button data-new-person ?data-idle=${p.transientIds.has(now.id)} aria-pressed=${!now.canonicalId} ?disabled=${s.blocked} @click=${this.menu.fresh}><span>+</span>${koEn('새 사람','New')}</button>
      ${people.map(d=>html`<button data-person=${d.id} aria-pressed=${d.id===now.id} title=${p.named(d)} ?disabled=${s.blocked} @click=${()=>s.run(()=>s.activate(d.id))}>
        <span><img src=${p.thumbUrl(this.face(d))} alt=""></span><b>${p.named(d)}</b></button>`)}
      ${this.menu.allButton()}</nav>`;
  }
  leave(){this.menu.leave()}
  view(){
    const s=this.s,{cs,p,draft:d}=s;
    const action=(fn:()=>unknown)=>(e:Event)=>{
      (e.currentTarget as Element).closest<HTMLElement>('[popover]')?.hidePopover();void s.run(fn);
    };
    const quick=(title:string,path:string,disabled:boolean,fn:()=>unknown)=>html`<button aria-label=${title} title=${title} ?disabled=${disabled} @click=${action(fn)}>
      <svg style="flex:none" height="16" width="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><path d=${path}/></svg></button>`;
    return html`${this.menu.view({
      list:q=>p.savedWorks(q).map(row),bringBack:id=>s.run(()=>p.lifecycle('restore',id,s.trash.find(item=>item.id===id)?.lifecycleVersion)),
      isMade:({id})=>{const one=this.find(id);return !!one&&(!!one.canonicalId||!!this.face(one)||one.candidates.length>0||one.saveKind==='manual')},
      current:()=>d?row(d):undefined,getActiveId:()=>d?.id||'',blocked:()=>s.blocked,
      getSaveStatus:()=>({phase:cs.sharedStatus.phase==='saved'&&!d?.saveKind?'':cs.sharedStatus.phase,message:cs.storageError||p.sync.getStatus().cacheWarning,canRetry:!!cs.storageError}),listing:false,
      fail:s.fail,rename:async (title,id=d?.id)=>{
        const one=id&&this.find(id);if(!one||s.blocked||!title.trim())return false;
        one.name=title.trim();await s.manual(one.id);s.redraw();return true},
      shortcuts:()=>html`${quick(p.tr('saveCharacter'),'M3 3h11l3 3v11H3ZM6 3v5h7V3M6 17v-6h8v6',s.blocked||!d,()=>s.manual())}
        ${quick(p.tr('importCharacter'),'M10 13V3M6 7l4-4 4 4M3 12v5h14v-5',s.blocked,()=>this.root.querySelector<HTMLInputElement>('#import-person')?.click())}
        ${quick(p.ex('exportSettings'),'M10 3v10M6 9l4 4 4-4M3 12v5h14v-5',!d||s.blocked,()=>this.download(false))}
        ${quick(p.ex('exportPack'),'m2 6 8-4 8 4-8 4ZM2 10l8 4 8-4M2 14l8 4 8-4',!d||s.blocked,()=>this.download(true))}`,
      tools:()=>html`<button ?disabled=${s.blocked} @click=${action(()=>this.root.querySelector<HTMLDialogElement>('#trash')?.showModal())}>${koEn('휴지통','Trash')} (${s.trash.length})</button>`,
      action:async (cmd,id='')=>{
        if(cmd==='retry')return s.retry();
        if(cmd==='open')return s.reload();
        if(s.blocked)return false;
        const target=this.find(id);
        switch(cmd){
          case 'new':return p.addDraft();
          case 'choose':return s.activate(id);
          case 'save':return s.manual();
          case 'delete':if(target)await p.lifecycle('trash',id,target.lifecycleVersion);break;
        }
        return true;
      }
    },false,`${d?.candidates.length} ${d?.canonicalId}`)}
    <input hidden id="import-person" type="file" accept=".json,.awiw-character-pack" @change=${(e:Event)=>{
      const input=e.target as HTMLInputElement,file=input.files?.[0];input.value='';
      if(file&&!s.blocked)void s.run(()=>p.importFile(file))
    }}>
    <dialog class="sheet" id="trash">
      <form method="dialog"><button>${st('close')}</button></form><h2>${koEn('휴지통','Trash')}</h2>
      ${!s.trash.length?koEn('휴지통이 비었어요','Trash is empty'):s.trash.map(item=>html`<section><h3>${p.named(item)}</h3>
        <button ?disabled=${s.blocked} @click=${()=>s.run(()=>p.lifecycle('restore',item.id,item.lifecycleVersion))}>${koEn('복원','Restore')}</button>
        <button data-delete-forever ?disabled=${s.blocked} @click=${()=>s.run(()=>this.deleteForever(item))}>${koEn('영구 삭제 범위 확인','Review permanent deletion')}</button>
      </section>`)}
      ${s.error?html`<p role="alert">${s.error}</p>`:nothing}
    </dialog>`
  }
}
