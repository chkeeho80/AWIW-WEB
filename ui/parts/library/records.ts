import {html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import type {Missing} from '../../data/library-folders.ts';
import {removeMissing} from '../../data/library-media.ts';
import {ref} from 'lit/directives/ref.js';
import {show} from './modal.ts';

export class Records {
  private kind:'model'|'image';
  private items:Missing[];
  private chosen:Set<string>;
  private errors=new Map<string,string>();
  private busy=false;
  private signal:AbortSignal;
  private update:()=>void;
  private done:(ids:Set<string>,close:boolean)=>void;

  constructor(items:Missing[],signal:AbortSignal,update:()=>void,done:(ids:Set<string>,close:boolean)=>void,kind:'model'|'image'='image'){
    this.kind=kind;
    this.signal=signal;this.update=update;this.done=done;
    this.items=[...new Map(items.filter(i=>i.id&&(!i.availability||i.availability==='missing')).map(i=>[i.id,i])).values()];
    this.chosen=new Set(this.items.map(i=>i.id));
  }
  private async confirm(){
    if(this.busy||!this.chosen.size)return;
    this.busy=true;this.errors.clear();this.update();
    const ids=new Set<string>();
    for(const {id} of this.items){
      if(this.signal.aborted)return;
      if(!this.chosen.has(id))continue;
      try{await removeMissing(id,this.kind);ids.add(id);}
      catch(e){this.errors.set(id,(e as Error).message);}
    }
    if(this.signal.aborted)return;
    this.items=this.items.filter(i=>!ids.has(i.id));
    this.chosen=new Set(this.errors.keys());
    this.busy=false;
    this.done(ids,!this.errors.size);
  }
  private toggle(items:Missing[]){
    const all=items.every(i=>this.chosen.has(i.id));
    for(const {id} of items)if(all)this.chosen.delete(id);else this.chosen.add(id);
    this.update();
  }
  private check(items:Missing[],name:string,folder=false){
    const n=items.filter(i=>this.chosen.has(i.id)).length,all=n===items.length;
    return html`<button type="button" class=${(folder?'rr-folder':'rr-row')+(all?' is-on':n?' is-some':'')}
      role="checkbox" ?disabled=${this.busy} aria-checked=${all?'true':n?'mixed':'false'} @click=${()=>this.toggle(items)}>
      <i class="rr-tick" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m4 8.4 2.6 2.6L12 5.4"/></svg></i>
      <span>${name}</span>${folder?html`<em>${n} / ${items.length}</em>`:nothing}</button>`;
  }
  private targets(){
    const items=this.items,n=this.chosen.size;
    if(items.length<2)return html`<p class="file-count">${items.length} ${L('개 기록','record')}</p>
      <ul>${items.map(i=>html`<li><strong>${i.file||i.id}</strong><small>${i.relativePath||i.path||i.folder}</small></li>`)}</ul>`;
    const groups=new Map<string,Missing[]>();
    for(const i of items){
      const path=i.relativePath||i.path||'';
      const folder=path.slice(0,Math.max(path.lastIndexOf('/'),path.lastIndexOf('\\'),0))||i.folder||L('기타','Other');
      if(!groups.has(folder))groups.set(folder,[]);
      groups.get(folder)!.push(i);
    }
    return html`<div class="rr-head"><p class="file-count">${L(items.length+'개 중 '+n+'개 고름',n+' of '+items.length+' chosen')}</p>
      <button class="rr-all" ?disabled=${this.busy} @click=${()=>this.toggle(items)}>${n===items.length?L('전부 풀기','Unchoose all'):L('전부 고르기','Choose all')}</button></div>
      <div class="rr-list">${[...groups].map(([folder,list])=>html`<div class="rr-group">${this.check(list,folder,true)}
        ${list.map(i=>this.check([i],i.file||i.id))}</div>`)}</div>`;
  }
  view(){
    const close=()=>{if(!this.busy)this.done(new Set(),true);};
    const cancel=html`<button ?disabled=${this.busy} @click=${close}>${L('취소','Cancel')}</button>`;
    const n=this.chosen.size;
    return html`<dialog class="file-action missing-files" data-move ${ref(show)} aria-labelledby="missing-title" @cancel=${(e:Event)=>{e.preventDefault();close();}}>
      <header><div><span>${L('없는 파일의 기록','MISSING FILE RECORDS')}</span><h2 id="missing-title">${L('이 자산 기록을 삭제할까요?','Remove these library records?')}</h2></div>${cancel}</header>
      <section><p class="file-summary">${L('아래 없는 파일의 자산 기록과 연결된 저장 정보만 삭제합니다. 실제 파일은 삭제하지 않습니다. 삭제한 기록은 복원할 수 없습니다.','Only the listed missing-file records and their saved library data are removed. No files are deleted. This record removal cannot be undone.')}</p>
        ${this.targets()}
        <small>${L('나중에 파일이 다시 생기면 폴더 스캔 시 새 항목으로 등록됩니다.','If a file returns later, a folder scan will index it as a new entry.')}</small>
        ${this.errors.size?html`<div role="alert">${L('일부 기록을 삭제하지 못했습니다. 실패한 항목은 선택을 유지합니다.','Some records could not be removed. They remain selected.')}
        <ul>${this.items.map(i=>html`<li><strong>${i.file}</strong><small>${this.errors.get(i.id)}</small></li>`)}</ul></div>`:nothing}
      </section>
      <footer>${cancel}<button class="record-confirm" ?disabled=${this.busy||!n} @click=${()=>this.confirm()}>${this.busy?L('기록 삭제 중…','Removing records…'):this.items.length<2?L('기록 삭제','Remove records'):L('기록 '+n+'개 삭제','Remove '+n+' records')}</button></footer></dialog>`;
  }
}
