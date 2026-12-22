import {html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {searchModels} from '../../data/civitai-search.ts';
import type {SearchVersion} from '../../data/civitai-types.ts';
import type {LinkEdit} from '../../data/library-media.ts';
import {libraryDialog} from './modal.ts';

type ChooseModel={
  key:string; name:string; close:()=>void; open?:(id:string)=>void; preview:(url:unknown)=>string;
  update:()=>void; submit:(edit:LinkEdit)=>Promise<void>;
};

export class ModelSearch {
  private request?:AbortController;
  private items:SearchVersion[]=[];
  private cursor?:number|string|null;
  private version?:SearchVersion;
  private fileId?:number;
  private initial:string;
  private query='';
  private options:ChooseModel;
  private error='';
  private saving=false;
  private loading=false;
  private searched=false;

  constructor(options:ChooseModel){
    this.options=options;
    this.initial=(options.name.split(/[\\/]/).pop()||'').replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf)$/i,'').replace(/_+/g,' ').replace(/\s+/g,' ').trim().slice(0,1024);
    void this.search(this.initial);
  }
  stop(){this.request?.abort();}
  private async search(text:string,more=false){
    if(this.saving||(more&&this.loading))return;
    const query=text.trim();
    this.stop();
    if(!query){this.loading=false;this.error=L('모델명이나 Civitai 주소를 입력하세요.','Enter a model name or Civitai URL.');this.options.update();return;}
    const {signal}=this.request=new AbortController();
    if(!more){this.version=undefined;this.fileId=undefined;this.items=[];this.query=query;this.cursor=null;}
    this.error='';this.loading=true;this.options.update();
    try{
      const answer=await searchModels({q:query},this.cursor??null,signal,L('검색하지 못했어요','Search failed'));
      if(signal.aborted)return;
      const rows=answer.versions||answer.items?.flatMap(item=>item.versions||[])||[];
      this.items=[...new Map([...this.items,...rows].filter(v=>Number.isSafeInteger(v?.id)&&v.id>0).map(v=>[v.id,v])).values()];
      this.cursor=answer.nextCursor;
      this.searched=true;
    }catch(e){if(!signal.aborted)this.error=(e as Error).message;}
    finally{if(!signal.aborted){this.loading=false;this.options.update();}}
  }
  private async save(){
    const v=this.version;
    if(this.saving||this.loading||!v||!this.items.includes(v))return;
    this.saving=true;this.error='';this.options.update();
    try{
      await this.options.submit({action:'link',referenceKey:this.options.key,versionId:v.id,...(this.fileId?{fileId:this.fileId}:{})});
      this.options.close();
    }catch(e){this.error=(e as Error).message;}
    finally{this.saving=false;this.options.update();}
  }
  view(){
    const {name,close,open,preview,update}=this.options,v=this.version;
    const choose=(item:SearchVersion)=>{this.version=item;this.fileId=undefined;update();};
    return libraryDialog('link-search',L('참조 모델 찾기','Find the referenced model'),close,html`
      <div class="link-content">
        <p>${L('Civitai에서 모델과 버전을 확인한 뒤 연결하세요. 이름이 일치해도 원본 모델 파일이 같다는 뜻은 아닙니다.','Search Civitai, check the version and link your selection. A name match alone does not verify the original model file.')}</p>
        <form @submit=${(e:SubmitEvent)=>{e.preventDefault();void this.search(String(new FormData(e.target as HTMLFormElement).get('q')||''));}}>
          <label>${L('모델명, AIR 또는 Civitai URL','Model name, AIR or Civitai URL')}
            <input name="q" aria-label=${L('Civitai 검색','Search Civitai')} .value=${this.initial} maxlength="1024" ?disabled=${this.saving}></label>
          <button class="main-action" ?disabled=${this.saving||this.loading}>${L('검색','Search')}</button>
        </form>
        ${this.error?html`<p role="alert">${this.error}</p>`:nothing}
        <div role="status">${this.loading?L('Civitai 검색 중…','Searching Civitai…'):this.searched?L(this.items.length+'개 버전 후보',this.items.length+' candidate versions'):''}</div>
        <div class="link-results">
          ${this.items.map(item=>{
            const cover=preview(item.images?.find(i=>i.type==='image')?.previewUrl);
            const info=[item.type,item.baseModel,item.creator].filter(Boolean).join(' · ');
            return html`<button type="button" aria-pressed=${v===item} ?disabled=${this.saving} @click=${()=>choose(item)}>
              ${cover?html`<img src=${cover} alt="" loading="lazy">`:html`<span>—</span>`}
              <span><strong>${item.modelName||item.name}</strong><small>${item.name}</small><small>${info}</small></span></button>`;
          })}
          ${this.searched&&!this.loading&&!this.items.length&&!this.error?html`<p>${L('검색 결과가 없습니다. 모델명을 줄이거나 Civitai 주소를 입력하세요. 삭제되거나 비공개인 모델은 찾지 못할 수 있습니다.','No results. Try a shorter model name or paste its Civitai URL. Deleted or private models may not be available.')}</p>`:nothing}
          ${this.cursor?html`<button ?disabled=${this.loading||this.saving} @click=${()=>this.search(this.query,true)}>${L('더 보기','Load more')}</button>`:nothing}
        </div>
        <footer>${v?html`<div><strong>${v.modelName||v.name} · ${v.name}</strong>
          <label>${L('파일 (선택 사항)','File (optional)')}
            <select ?disabled=${this.saving} @change=${(e:Event)=>{this.fileId=Number((e.target as HTMLSelectElement).value)||undefined;}}>
              <option value="">${L('이 버전 연결 · 다운로드할 때 파일 선택','Link this version · choose a file when downloading')}</option>
              ${v.files?.map(f=>html`<option value=${f.id} .selected=${f.id===this.fileId}>${f.name}${f.format?' · '+f.format:''}</option>`)}
            </select></label></div>`:html`<p>${L('사용했던 버전을 선택하세요. 원본 이미지는 변경하지 않습니다.','Select the version you used. Your original image will remain unchanged.')}</p>`}
        <div class="link-buttons">${v&&open?html`<button ?disabled=${this.saving} @click=${()=>{close();open('civitai:'+v.id);}}>${L('모델 상세정보','View model details')}</button>`:nothing}
          <button @click=${close}>${L('취소','Cancel')}</button>
          <button ?disabled=${!v||this.loading||this.saving} @click=${()=>this.save()}>${this.saving?L('저장 중…','Saving…'):L('선택 버전 연결','Link selected version')}</button>
          </div>
        </footer>
      </div>
    `,false,name);
  }
}
