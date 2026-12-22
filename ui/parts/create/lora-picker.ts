import {css,html,nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {styleMap} from 'lit/directives/style-map.js';
import {koEn} from '../../../shared/i18n.js';
import {loraKey,normalizeName,validName} from '../../../shared/composer-lora-assets.js';
import type {createLoraSource} from '../../data/create-loras.ts';

type Source=ReturnType<typeof createLoraSource>;
export type LoraDetails=Awaited<ReturnType<Source['baseModel']>>;
type Results=Awaited<ReturnType<Source['loraPage']>>;
type Add=(name:string,model:LoraDetails)=>boolean;

export class LoraPicker {
  private model:LoraDetails;
  private assets=new Map<string,LoraDetails|null>();
  private looking=false;
  reset(){this.close();this.assets=new Map();this.looking=false}
  details(env:string,name:string){return this.assets.get(loraKey(env,name))}
  remember(env:string,name:string,model:LoraDetails){if(model)this.assets.set(loraKey(env,name),model)}
  hydrate(source:Source,rows:{name:string}[]){
    const env=source.environment();
    if(!env||this.looking||source.signal.aborted)return;
    const next=rows.find(l=>!this.assets.has(loraKey(env,l.name)));
    if(next)void this.lookup(source,next.name);
  }
  async lookup(source:Source,name:string){
    if(this.looking)return;
    const entries=this.assets,env=source.environment(),key=loraKey(env,name);
    this.looking=true;
    try{entries.set(key,await source.resolve(name))}
    catch{entries.set(key,null)} // An unavailable asset still has a usable file name.
    finally{
      if(this.assets===entries){this.looking=false;if(!source.signal.aborted)this.update()}
    }
  }
  private dialog?:HTMLDialogElement;
  private index=0;
  private page?:Results;
  private query='';
  private filter='';
  private timer?:number;
  private serial=0;
  private pending?:AbortController;
  private error='';
  private adding=false;
  private update:()=>void;
  constructor(update:()=>void){this.update=update}
  close(){
    this.serial++;clearTimeout(this.timer);this.pending?.abort();this.dialog?.close();
    this.dialog=undefined;this.page=undefined;this.model=undefined;this.adding=false;
  }
  private async load(s:Source,offset=0){
    const own=++this.serial;
    this.pending?.abort();clearTimeout(this.timer);
    const {signal}=this.pending=new AbortController();
    if(!offset){this.page=undefined;this.index=0}
    this.error='';this.update();
    try{
      const result=await s.loraPage(this.query.trim(),this.filter,offset,signal);
      if(own!==this.serial||s.signal.aborted)return;
      if(offset&&this.page)result.items.unshift(...this.page.items);
      this.page=result;
    }catch(e){if(own===this.serial){this.error=String(e);this.page??={items:[],next:0}}}
    finally{if(own===this.serial){this.pending=undefined;this.update()}}
  }
  private async open(s:Source,dialog:HTMLDialogElement){
    this.close();this.error='';this.query='';this.filter='';
    this.dialog=dialog;dialog.showModal();this.update();
    const own=this.serial;
    const model=await s.baseModel().catch(()=>undefined);
    if(own!==this.serial||s.signal.aborted)return;
    this.model=model;this.filter=model?.base||'';
    await this.load(s);
  }
  private async choose(s:Source,item:Results['items'][number],add:Add){
    if(this.adding||!this.page?.items.includes(item))return;
    const own=this.serial;
    this.adding=true;this.error='';this.update();
    try{
      const {name,details}=await s.transferLora(item.asset);
      if(own!==this.serial||s.signal.aborted)return;
      if(add(name,details))this.close();
      else this.error=koEn('선택한 파일과 현재 작업을 확인하세요','Check the selected file and current work');
    }catch(e){if(own===this.serial)this.error=String(e)}
    finally{if(own===this.serial)this.adding=false;this.update()}
  }
  view(s:Source,files:string[],add:Add,caption='＋'){
    const title=koEn('LoRA 찾기','Find LoRAs');
    const seen=new Set(this.page?.items.map(row=>normalizeName(row.asset.file)));
    const plain=!this.page||this.filter?[]:files.filter(name=>validName(name)&&!seen.has(normalizeName(name))&&
      name.toLowerCase().includes(this.query.trim().toLowerCase()));
    const rows=[...this.page?.items||[],...plain];
    const current=Math.min(this.index,rows.length-1);
    const turn=(delta:number)=>{
      if(this.adding||!rows.length)return;
      this.index=Math.max(0,Math.min(current+delta,rows.length-1));this.update();
    };
    const choose=(index:number)=>{
      if(index!==current){turn(index-current);return}
      const row=rows[current];
      if(typeof row==='string'){if(add(row,undefined))this.close()}
      else if(row)void this.choose(s,row,add);
    };
    const start=Math.max(0,current-4);
    return html`<button data-find-lora aria-label=${title} title=${title} @click=${(e:Event)=>this.open(s,(e.currentTarget as HTMLElement).nextElementSibling as HTMLDialogElement)}>${caption}</button>
      <dialog class="lora-picker" aria-label=${title} @close=${()=>{if(!this.dialog?.open)this.close()}}>
        <div class="picker-search">
          ${this.model?.previewUrl?html`<img src=${this.model.previewUrl} width="44" height="44" alt="">`:nothing}
          <strong>${this.model?.displayName||title}</strong>
          ${this.model?.base?[this.model.base,''].map(base=>html`<button ?disabled=${this.adding} aria-pressed=${this.filter===base}
            @click=${()=>{if(base!==this.filter){this.filter=base;void this.load(s)}}}>${base||koEn('전체','All')}</button>`):nothing}
          <input autofocus type="search" placeholder=${title} aria-label=${title} .value=${this.query} ?disabled=${this.adding}
            @input=${(e:Event)=>{
              this.query=(e.target as HTMLInputElement).value;
              this.serial++;this.pending?.abort();clearTimeout(this.timer);this.page=undefined;this.update();
              this.timer=window.setTimeout(()=>this.load(s),220);
            }}>
          <button aria-label=${koEn('닫기','Close')} @click=${()=>this.close()}>×</button>
        </div>
        ${this.error?html`<p role="alert">${this.error}</p>`:nothing}
        ${!this.page&&!this.error?html`<progress></progress>`:nothing}
        <div class="picker-list" tabindex="0" aria-label=${title}
          @keydown=${(event:KeyboardEvent)=>{
            if(event.key==='ArrowLeft')turn(-1);
            else if(event.key==='ArrowRight')turn(1);
            else if(event.key==='Enter'&&!event.repeat)choose(current);
            else return;
            event.preventDefault();
          }}
          @wheel=${(event:WheelEvent)=>{
            if(event.ctrlKey)return;
            event.preventDefault();turn(Math.sign(event.deltaY||event.deltaX));
          }}>
          ${repeat(rows.slice(start,current+5),row=>typeof row==='string'?'file:'+row:row.asset.id,(row,i)=>{
            const offset=start+i-current;
            const name=typeof row==='string'?row:row.asset.file;
            return html`<button title=${name} aria-current=${offset===0} tabindex=${offset===0?0:-1} ?disabled=${this.adding}
              style=${styleMap({'--offset':String(offset),'--drop':offset**2+'%'})} @click=${()=>choose(start+i)}>
              ${typeof row==='string'?name:html`
                ${row.previewUrl?html`<img loading="lazy" alt="" src=${row.previewUrl}>`:nothing}
                <strong>${row.displayName}</strong><small>${[row.base,row.version].filter(Boolean).join(' · ')}</small>`}
            </button>`;
          })}
        </div>
        <div class="picker-actions">
          <button ?disabled=${current<=0} @click=${()=>turn(-1)}>‹</button>
          <span aria-live="polite">${current+1} / ${rows.length}</span>
          <button ?disabled=${current+1>=rows.length} @click=${()=>turn(1)}>›</button>
          ${this.page?.next?html`<button ?disabled=${!!this.pending||this.adding} @click=${()=>this.load(s,this.page?.next)}>${koEn('더 보기','More')}</button>`:nothing}
        </div>
        ${this.page&&!this.page.items.length&&!plain.length?koEn('조건에 맞는 파일이 없어요','No matching files'):nothing}
      </dialog>`;
  }
}

export const pickerStyles=css`
  .lora-picker {padding:22px;background:var(--create-panel);border:1px solid var(--create-line);border-radius:var(--radius-create-dock);color:var(--create-paper);width:min(880px,90vw)}
  .lora-picker::backdrop {background:color-mix(in srgb,var(--color-on-accent) 70%,transparent);backdrop-filter:blur(8px)}
  .picker-search {display:flex;align-items:center;flex-wrap:wrap;gap:12px}
  .picker-search strong {max-width:36%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .picker-search input {flex:1;min-width:100px}
  .picker-search button {padding:6px 9px;font-size:var(--font-size-14)}
  .picker-search [aria-pressed=true] {color:var(--color-accent)}
  .picker-list {position:relative;overflow:clip;height:clamp(240px,42vh,390px)}
  .picker-list button {position:absolute;top:12%;left:50%;width:clamp(126px,20%,200px);height:74%;display:flex;flex-direction:column;justify-content:center;gap:6px;overflow-wrap:anywhere;overflow:hidden;text-align:left;background:var(--create-surface);padding:10px;border:1px solid var(--create-line);border-radius:var(--radius-12);transform:translate(calc(-50% + var(--offset)*116%),calc(var(--drop)*5)) rotate(calc(var(--offset)*7deg))}
  .picker-list button[aria-current=true] {scale:1.09;transform-origin:left;border-color:var(--color-accent)}
  .picker-list img {width:100%;min-height:0;object-fit:cover;flex:1;border-radius:var(--radius-8)}
  .picker-actions {display:flex;justify-content:center;align-items:center;gap:14px}
  .picker-actions button {min-width:32px;min-height:32px;border:1px solid var(--create-line);border-radius:var(--radius-pill)}
  @media(prefers-reduced-motion:no-preference){.picker-list button {transition:transform .22s,scale .22s}}
`;
