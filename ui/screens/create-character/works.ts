import {html,nothing} from 'lit';
import {kept,deletionReason,deletionRole} from '../../../shared/director-work-trash.js';
import {characterKeepReasons} from '../../../shared/character-deletion.js';
import {getLocale,t,koEn} from '../../../shared/i18n.js';
import {st} from '../../../shared/character-words.js';
import {WorkMenu} from '../../parts/create/work-menu.ts';
import type {CharacterSession} from '../../data/create-character.ts';

type Draft=CharacterSession['draft'];
const row=(d:Draft)=>({id:d.id,title:d.name||koEn('새 캐릭터','New character'),savedAt:d.savedAt,updatedAt:d.updatedAt,saveKind:d.saveKind});

const message=(key:string,values={})=>t('characterDelete.'+key,values);
function reviewFiles(items:NonNullable<CharacterSession['review']>['deleting'],preserve=false){
  const files:typeof items=preserve?kept(items):items;
  return html`<h4>${message(preserve?'preserved':'deleting',{count:files.length})}</h4>
    ${files.length?files.map(file=>html`<p>${file.name} · ${message(deletionRole(file.role))}
      ${file.reason?' · '+message(deletionReason(file.reason,characterKeepReasons)):nothing}
      ${file.path?html`<br>${file.path}`:nothing}</p>`):message(preserve?'emptyKeep':'emptyDelete')}`;
}
export class Characters{
  private s:CharacterSession;
  private menu:WorkMenu;
  private root:ShadowRoot;
  constructor(s:CharacterSession,root:ShadowRoot){
    this.s=s;this.root=root;
    this.menu=new WorkMenu(s.redraw,work=>{
      const d=s.live.find(r=>r.id===work.id);
      return {metadata:d?s.p.tr(d.canonicalId?'identitySelected':'draft'):'',summary:d?.candidatePrompt||d?.candidateRecipeId||''}
    });
  }
  private async download(pack:boolean){
    const file=await this.s.export(pack);if(!file)return;
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([file.text],{type:file.mime}));link.download=file.filename;
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
  }
  view(){
    const s=this.s,{cs,p,draft:d}=s;
    const tab=(id:string)=>s.live.find(r=>r.id===id);
    const action=(fn:()=>unknown)=>(e:Event)=>{
      (e.currentTarget as Element).closest<HTMLElement>('[popover]')?.hidePopover();void s.run(fn);
    };
    const quick=(title:string,path:string,disabled:boolean,fn:()=>unknown)=>html`<button aria-label=${title} title=${title} ?disabled=${disabled} @click=${action(fn)}>
      <svg style="flex:none" height="16" width="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><path d=${path}/></svg></button>`;
    return html`${this.menu.view({
      tabs:()=>cs.collection.openIds.flatMap(id=>{const item=tab(id);return item?[row(item)]:[]}),
      list:q=>p.savedWorks(q).map(row),
      current:()=>d?row(d):undefined,getActiveId:()=>d?.id||'',blocked:()=>s.blocked,
      getSaveStatus:()=>({phase:cs.sharedStatus.phase==='saved'&&!d?.saveKind?'':cs.sharedStatus.phase,message:cs.storageError||p.sync.getStatus().cacheWarning,canRetry:!!cs.storageError}),listing:false,
      fail:s.fail,rename:async title=>{if(!d||s.blocked)return false;d.name=title.trim();await s.manual();s.redraw();return true},
      shortcuts:()=>html`${p.pending().length?quick(p.tr('checkRequest'),'M17 7V3m0 4h-4M17 7a7 7 0 1 0 0 6',cs.polling,p.poll):nothing}
        ${quick(p.tr('saveCharacter'),'M3 3h11l3 3v11H3ZM6 3v5h7V3M6 17v-6h8v6',s.blocked||!d,()=>s.manual())}
        ${quick(p.tr('importCharacter'),'M10 13V3M6 7l4-4 4 4M3 12v5h14v-5',s.blocked,()=>this.root.querySelector<HTMLInputElement>('#import-person')?.click())}
        ${quick(p.ex('exportSettings'),'M10 3v10M6 9l4 4 4-4M3 12v5h14v-5',!d||s.blocked,()=>this.download(false))}
        ${quick(p.ex('exportPack'),'m2 6 8-4 8 4-8 4ZM2 10l8 4 8-4M2 14l8 4 8-4',!d||s.blocked,()=>this.download(true))}`,
      tools:()=>html`<button ?disabled=${s.blocked} @click=${action(()=>this.root.querySelector<HTMLDialogElement>('#trash')?.showModal())}>${koEn('휴지통','Trash')} (${s.trash.length})</button>`,
      action:async (cmd,id='')=>{
        if(cmd==='retry')return s.retry();
        if(cmd==='open')return s.reload();
        if(s.blocked)return false;
        const target=tab(id);
        switch(cmd){
          case 'new':return p.addDraft();
          case 'choose':case 'activate':return s.activate(id);
          case 'save':return s.manual();
          case 'close':return s.close(id);
          case 'delete':if(target)await p.lifecycle('trash',id,target.lifecycleVersion);break;
        }
        return true;
      }
    },true,false,'character')}
    <input hidden id="import-person" type="file" accept=".json,.awiw-character-pack" @change=${(e:Event)=>{
      const input=e.target as HTMLInputElement,file=input.files?.[0];input.value='';
      if(file&&!s.blocked)void s.run(()=>p.importFile(file))
    }}>
    <dialog class="sheet" id="trash" @close=${()=>{s.clearReview();s.redraw()}}>
      <form method="dialog"><button>${st('close')}</button></form><h2>${koEn('휴지통','Trash')}</h2>
      ${!s.trash.length?koEn('휴지통이 비었어요','Trash is empty'):s.trash.map(item=>{
        const review=s.review?.characterId===item.id?s.review:null;
        return html`<section><h3>${p.named(item)}</h3>
          <button ?disabled=${s.blocked} @click=${()=>s.run(()=>{s.clearReview();return p.lifecycle('restore',item.id,item.lifecycleVersion)})}>${koEn('복원','Restore')}</button>
          <button ?disabled=${s.blocked||s.reviewingId===item.id} @click=${()=>s.run(()=>s.reviewTrash(item.id,review?.deleteGeneratedFiles))}>
            ${review?message('reviewAgain'):koEn('영구 삭제 범위 확인','Review permanent deletion')}</button>
          ${s.reviewingId===item.id?html`<p role="status">${message('reviewLoading')}</p>`:nothing}
          ${review?html`<div><p>${message('warning')}</p><label><input type="checkbox" .checked=${review.deleteGeneratedFiles}
            @change=${(e:Event)=>s.run(()=>s.reviewTrash(item.id,(e.target as HTMLInputElement).checked))}>${message('option')}</label>
            <p>${message('optionHelp')}</p>
            ${reviewFiles(review.deleting)}${reviewFiles(review.preserved,true)}
            <p role="status">${s.expired?message('expired'):message('expires',{time:new Date(review.expiresAt).toLocaleTimeString(getLocale())})}</p>
            <p>${message('nothingDeleted')}</p>
            <button @click=${()=>{s.clearReview();s.redraw()}}>${message('cancel')}</button>
            <button data-confirm-delete ?disabled=${s.blocked||s.expired} @click=${()=>{
              if(s.review===review&&confirm(message('title')+' '+p.named(item)))void s.run(()=>s.purge())
            }}>${message('confirm')}</button></div>`:nothing}
          </section>`
      })}
      ${s.deleting?html`<p role="status">${message('confirming')}</p>`:nothing}
      ${s.error?html`<p role="alert">${s.error}</p>`:nothing}
    </dialog>`
  }
}
