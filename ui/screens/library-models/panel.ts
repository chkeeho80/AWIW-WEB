import {html,svg,nothing} from 'lit';
import {join} from 'lit/directives/join.js';
import {koEn as L} from '../../../shared/i18n.js';
import {classification,classify,goesWith,note,readModel,saveNote,refreshModel,type Pairs,type Model,type Note,type Classification} from '../../data/library-models.ts';
import {canManage,isBase,precision,size,title,famName,matches,type arrange} from './catalog.ts';

type Edit={id:string;mode:string;purposes:string[];error?:string;data?:Classification;saving?:boolean};
type State=ReturnType<typeof arrange>;
  const MODES = [['auto', '앱이 정하게', 'Let the app decide'], ['creative', '생성 모델', 'Generating model'], ['auxiliary', '보조 모델', 'Auxiliary model'], ['unknown', '모름', 'Unknown']];
  const PURPOSES = [['image', '이미지', 'Image'], ['video', '영상', 'Video'], ['music', '음악', 'Music'], ['voice', '음성', 'Voice'], ['local-ai', '로컬 AI', 'Local AI']];
  function classBlock(m:Model,cls?:Edit) {
    if (cls?.id !== m.id) return '';
    if (!cls.data) return html`<div class="ld-class">
      <span class="ld-none">${cls.error ? (cls.error) : L('분류를 읽는 중…', 'Reading its classification…')}</span>
      </div>`;
    const now = cls.data.mode === 'auto' ? L(`지금은 앱이 정했어요 · ${cls.data.browseGroup === 'auxiliary' || cls.data.browseGroup === 'other' ? '보조 모델' : '생성 모델'}`, `Decided by the app now · ${cls.data.browseGroup === 'auxiliary' || cls.data.browseGroup === 'other' ? 'auxiliary' : 'generating'}`) : L('지금은 내가 정해 둔 분류예요', 'Set by you now');
    return html`<div class="ld-class">
      <small>${now}</small>
      <div class="ld-class-row">${MODES.map(([k, ko, en]) => html`<button type="button" data-ld-mode="${k}" data-id="${(m.id)}" class="${cls.mode === k ? 'is-on' : ''}">${L(ko, en)}</button>`)}</div>
      ${cls.mode === 'creative' ? html`<div class="ld-class-row is-sub">
      <span>${L('무엇을 만드는 데 쓰나요', 'What is it for')}</span>${PURPOSES.map(([k, ko, en]) => html`<button type="button" data-ld-purpose="${k}" data-id="${(m.id)}" class="${cls.purposes.includes(k) ? 'is-on' : ''}">${L(ko, en)}</button>`)}</div>` : ''}
      ${cls.error ? html`<span class="ld-class-err">${(cls.error)}</span>` : ''}
      <div class="ld-foot">
      <button type="button" data-ld-act="class-save" data-id="${(m.id)}" ?disabled=${cls.saving || (cls.mode === 'creative' && !cls.purposes.length)}>${cls.saving ? L('바꾸는 중…', 'Changing…') : L('이렇게 바꾸기', 'Change to this')}</button>
      <i>·</i>
      <button type="button" data-ld-act="class-close" data-id="${(m.id)}">${L('그만두기', 'Leave as is')}</button>
      </div>
      </div>`;
  }
function actions(m:Model,aux:boolean){
  const gone=m.availability==='missing';
    const foot = gone ? [['record', L('남은 기록 지우기', 'Remove the leftover record')]] : [['move', L('옮기기', 'Move')], ['delete', L('지우기', 'Delete')], m.hashStatus !== 'ready' && ['hash', L('해시 계산', 'Work out hash')], !aux && ['sync', L('Civitai와 맞추기', 'Sync with Civitai')], ['class', L('분류 고치기', 'Fix classification')]].filter((v):v is string[]=>Array.isArray(v));
  return join(foot.map(([act,label])=>html`<button type="button" data-ld-act=${act} data-id=${aux?m.id:nothing}>${label}</button>`),html`<i>·</i>`);
}
function worksBlock(m:Model,state:State,w?:Pairs){
  if(!w||!m.componentKind)return nothing;
    const bases = (w.models || []).filter(x => x.availability !== 'missing' && state.byId.has(x.id)).slice(0, 6); if (!bases.length && !w.families?.length) return '';
    return html`<div class="ld-works">
      <span>${L('함께 쓰는 모델', 'Goes with')}${w.families?.length ? ' · ' + w.families.map(f => (famName(f))).join(', ') : ''}</span>${bases.map(x => html`<button type="button" data-ld-open="${(x.id)}">${(title(state.byId.get(x.id)!))}</button>`)}</div>`;
  }
export class ModelPanel{
  private signal:AbortSignal;
  private redraw:()=>void;
  private reload:()=>Promise<void>;
  private notify:(s:string,o?:{kind:string})=>void;
  private busy=new Map<string,string>();
  private pairs=new Map<string,Pairs>();
  private edit?:Edit;
  private record?:{m:Model;draft?:Note;saved?:boolean;/** A strength outside the limit, as typed: not kept. */over?:string;hint?:Model['civitaiStrength']};
  private timer=0;
  auxOpen='';
  q='';
  constructor(signal:AbortSignal,redraw:()=>void,reload:()=>Promise<void>,notify:(s:string,o?:{kind:string})=>void){
    this.signal=signal;this.redraw=redraw;this.reload=reload;this.notify=notify;
  }
  private error=(e:unknown)=>{if(!this.signal.aborted)this.notify((e as Error).message,{kind:'error'});};
  reset(){this.flush();this.record=undefined;this.edit=undefined;}
  open(m:Model){
    this.reset();
    const entry:NonNullable<typeof this.record>={m};this.record=entry;
    if(!isBase(m))void readModel(m.id,this.signal).then(r=>{
      if(entry===this.record){entry.hint=r.civitaiStrength;this.redraw();}
    },()=>{});
    void note(m.id,this.signal).then(n=>{if(entry===this.record){entry.draft={memo:n.memo||'',strength:n.strength};this.redraw();}},()=>{});
  }
  private change=(e:Event)=>{
    const input=e.target as HTMLInputElement,d=this.record?.draft;
    if(!d)return;
    if(input.hasAttribute('data-ld-memo'))d.memo=input.value.slice(0,2000);
    else if(input.hasAttribute('data-ld-strength')){
      const over=Math.abs(+input.value)>10?input.value:undefined;
      if(over!==this.record!.over){this.record!.over=over;this.redraw();}
      if(input.validity.badInput||over)delete d.strength;
      else d.strength=input.value.trim()===''?null:Number(input.value);
    }else return;
    this.schedule();
  };
  private schedule(){
    clearTimeout(this.timer);this.timer=window.setTimeout(this.flush,800);
    if(this.record?.saved){this.record.saved=false;this.redraw();}
  }
  flush=()=>{
    const entry=this.record;if(!this.timer||!entry?.draft)return;
    clearTimeout(this.timer);this.timer=0;
    const body={...entry.draft};if(isBase(entry.m))delete body.strength;
    void saveNote(entry.m.id,body).then(()=>{
      if(entry===this.record&&!this.timer&&!this.signal.aborted){entry.saved=true;this.redraw();}
    },this.error);
  };
  expand(m:Model){
    this.auxOpen=this.auxOpen===m.id?'':m.id;
    if(this.auxOpen&&m.componentKind&&!this.pairs.has(m.id)){
      this.pairs.set(m.id,{});
      void goesWith(m.id,this.signal).then(r=>{this.pairs.set(m.id,r);this.redraw();},()=>this.pairs.delete(m.id));
    }
    this.redraw();
  }
  choice(b:HTMLElement){
    const c=this.edit;if(!c?.data||c.saving)return;
    const {ldMode:mode,ldPurpose:k}=b.dataset;
    if(mode)c.mode=mode;
    if(k)c.purposes=c.purposes.includes(k)?c.purposes.filter(x=>x!==k):[...c.purposes,k];
    c.error='';this.redraw();
  }
  async action(act:string,m:Model){
    const id=m.id;
    if(act==='sync'||act==='hash'){
      if(this.busy.has(id))return;
      const sync=act==='sync';
      this.busy.set(id,sync?L('Civitai와 맞추는 중…','Syncing with Civitai…'):L('해시 계산 중…','Working out the hash…'));this.redraw();
      try{
        await refreshModel(m,act,this.signal);
        if(!this.signal.aborted)this.notify(sync?m.civitai?.status === 'matched' ? L('Civitai 정보와 맞췄어요', 'Synced with Civitai') : L('Civitai에서 이 파일을 찾지 못했어요', 'Civitai does not know this file'):m.hashStatus === 'ready' ? L('해시를 계산했어요', 'Hash worked out') : L('해시를 계산하지 못했어요', 'The hash could not be worked out'));
      }catch(e){this.error(e);}
      this.busy.delete(id);
    }else if(act==='strength-civitai'){
      const r=this.record;if(!r?.draft||!r.hint)return;
      r.draft.strength=r.hint.value;this.schedule();this.flush();
    }else if(act==='class'){
      const entry:Edit={id,mode:'',purposes:[]};this.edit=entry;this.redraw();
      try{
        const d=await classification(id,this.signal);
        entry.data=d;entry.mode=d.mode;
        entry.purposes=(d.selectedPurposes?.length?d.selectedPurposes:d.purposes||[]).filter(k=>PURPOSES.some(([p])=>p===k));
      }catch(e){entry.error=(e as Error).message;}
    }else if(act==='class-save'){
      const c=this.edit;if(!c?.data||c.id!==id||c.saving)return;
      c.saving=true;c.error='';this.redraw();
      try{
        await classify(id,{mode:c.mode,...(c.mode==='creative'?{purposes:c.purposes}:{}),revision:c.data.revision});
        if(this.signal.aborted)return;
        if(this.edit===c)this.edit=undefined;
        this.notify(L('분류를 바꿨어요','Classification changed'),{kind:'success'});await this.reload();
      }catch(e){c.saving=false;c.error=(e as Error).message;}
    }else if(act==='class-close')this.edit=undefined;
    this.redraw();
  }
  aux(state:State){
    const {q,auxOpen,busy,pairs,edit:cls}=this,n=state.aux.length;
    const auxList=()=>{
      const groups=new Map<string,Model[]>();
      for(const m of state.aux)if(matches(q,m)){
        const k=m.kind||L('그 밖','Other');if(!groups.has(k))groups.set(k,[]);groups.get(k)!.push(m);
      }
      const rows=[...groups].sort((a,b)=>b[1].length-a[1].length);
    const row = (m:Model) => {
      const gone = m.availability === 'missing', open = auxOpen === m.id, doing = busy.get(m.id);
      return html`<button type="button" class="ld-aux${gone ? ' is-gone' : ''}${open ? ' is-open' : ''}" data-ld-aux="${(m.id)}" aria-expanded="${open}">
      <b>${(m.file || m.name)}</b>
      <span>${[gone ? L('파일 없음', 'File gone') : '', precision(m), m.sizeBytes ? size(m.sizeBytes) : ''].filter(Boolean).join(' · ')}</span>
      </button>${open ? html`<div class="ld-aux-more">
      <small>${(m.path || m.file || '')}</small>${worksBlock(m,state,pairs.get(m.id))}<div class="ld-foot">${!canManage(m)?html`<span>${L('앱이 묶어서 관리하는 모델이에요','Managed by the app as a package')}</span>`:doing?html`<span class="ld-busy">${doing}</span>`:actions(m,true)}</div>${classBlock(m,cls)}</div>` : ''}`;
    };
    return rows.length ? rows.map(([k, list]) => html`<h4>${(k)} <i>${list.length}</i>
      </h4>${list.sort((a, b) => a.name.localeCompare(b.name)).map(row)}`) : html`<p class="ld-none">${L('이 이름의 보조 모델은 없어요', 'No auxiliary model of this name')}</p>`;
    };
    return html`<header>
      <div>
      <small>${L('생성에 직접 고르지 않는 파일', 'Files you do not pick for generating')}</small>
      <h3>${L('보조 모델', 'Auxiliary models')} <i>${n}</i>
      </h3>
      </div>
      <button type="button" data-ld-act="sheet-close" aria-label="${L('닫기', 'Close')}">
      <svg viewBox="0 0 24 24" width="18" height="18">
      <path d="M6 6l12 12M18 6 6 18"/>
      </svg>
      </button>
      </header>
      <label class="ld-sheet-find">
      <input type="search" value="${(q)}" placeholder="${L('이름으로 있는지 보기', 'See whether a name is here')}" autocomplete="off" spellcheck="false" data-ld-aux-find @input=${(e:Event)=>{this.q=(e.target as HTMLInputElement).value;this.redraw();}}>
      </label>
      <div class="ld-sheet-list" data-ld-aux-list>${auxList()}</div>`;
  }
  view(m:Model){
    const {busy,change:edit,flush,edit:cls}=this,{draft,saved,over,hint:suggestion}=this.record||{};
    const hint=Number.isFinite(suggestion?.value)?String(suggestion?.value):'';
    const tip=suggestion?L(`Civitai 예시 그림 ${suggestion.samples}장에 쓰인 강도의 가운데 값 · 누르면 이 강도로 적어 둬요`,`The middle strength of ${suggestion.samples} Civitai example pictures · click to use it`):'';
    const base = isBase(m), gone = m.availability === 'missing', manage = canManage(m), state_ = busy.get(m.id) || '';
    const words = (m.triggerWords || []).filter(w => typeof w === 'string').flatMap(w => w.split(',')).map(w => w.trim()).filter(Boolean);
    const page = m.civitai?.version ? `https://civitai.com/models/${m.civitai.version.modelId}?modelVersionId=${m.civitai.version.id}` : '';
    const facts = [[size(m.sizeBytes), L('용량', 'Size')], precision(m) && [precision(m), L('정밀도', 'Precision')], [m.civitai?.version?.baseModel || (m.base !== 'Unknown' && m.base) || '—', L('베이스', 'Base')], [m.civitai?.status === 'matched' ? 'Civitai' : L('내 파일만', 'My file only'), L('확인된 곳', 'Confirmed by')]].filter((v):v is string[]=>Array.isArray(v));
    return html`<div class="ld-have${gone ? ' is-gone' : ''}" style="--k:0">
      <svg viewBox="0 0 24 24">${gone ? svg`<circle cx="12" cy="12" r="9"/>
      <path d="M12 8v5M12 16.5v.1"/>` : svg`<path d="m5 12.5 4.5 4.5L19 7.5"/>`}</svg>${gone ? L('기록만 남고 파일이 없어요', 'Only the record is left; the file is gone') : L('내 라이브러리에 있어요', 'In your library')}</div>
      <div class="ld-facts" style="--k:1">${facts.map(([v, k]) => html`<div>
      <b>${(v)}</b>${k}</div>`)}</div>
      ${m.path || m.file ? html`<button type="button" class="ld-file" style="--k:1" data-ld-path="${(m.path || m.file)}" title="${L('누르면 경로 복사', 'Click to copy the path')}">
      <small>${L('파일 · 저장된 곳', 'File · where it is kept')}</small>
      <b>${(m.file || m.name || '')}</b>${m.path ? html`<span>${(String(m.path).slice(0, Math.max(0, String(m.path).length - String(m.file || '').length)).replace(/[\\/]$/, ''))}</span>` : ''}</button>` : ''}
      ${base ? '' : html`<div class="ld-h" style="--k:2">${L('트리거 단어 · 누르면 복사', 'Trigger words · click to copy')}</div>
      <div style="--k:2">${words.length ? html`<div class="ld-words">${words.slice(0, 12).map(w => html`<button type="button" data-ld-word="${(w)}" title="${(w)}">${(w)}</button>`)}</div>` : html`<div class="ld-none">${L('적힌 단어가 없어요', 'No trigger words recorded')}</div>`}</div>`}
      <div class="ld-note" style="--k:3" @input=${edit} @focusout=${flush}>${base ? '' : html`<div class="ld-str">
      <label>
      <span>${L('내가 쓰는 강도', 'My strength')}</span>
      <input type="number" step="0.05" min="-10" max="10" inputmode="decimal" data-ld-strength placeholder=${hint||"—"} .value=${over??String(draft?.strength??"")}>
      </label>
      <button type="button" class="ld-str-hint" data-ld-act="strength-civitai" ?hidden=${!hint} data-value=${hint} title=${tip} aria-label=${tip}>${hint?"Civitai "+hint:""}
      </button>
      </div>`}<label class="ld-memo">
      <span>${L('메모', 'Memo')} <i data-ld-saved>${over?L("· 강도는 -10에서 10까지예요","· strength goes from -10 to 10"):saved?L("· 적어 뒀어요","· saved"):""}
      </i>
      </span>
      <textarea rows="1" maxlength="2000" spellcheck="false" placeholder="${L('어디에 잘 맞는지, 같이 쓰는 모델…', 'What it suits, what you pair it with…')}" data-ld-memo .value=${draft?.memo||""}></textarea>
      </label>
      </div>
      <div class="ld-acts" style="--k:4">${words.length ? html`<button type="button" class="is-main" data-ld-act="prompt">${L('만들기에서 쓰기', 'Use in Create')}</button>` : ''}${base || gone ? '' : html`<button type="button" data-ld-act="lora">${L('ComfyUI로 보내기', 'Send to ComfyUI')}</button>`}${page ? html`<a href="${page}" target="_blank" rel="noreferrer">${L('Civitai에서 보기 ↗', 'View on Civitai ↗')}</a>` : ''}</div>
      ${manage ? html`<div class="ld-foot" style="--k:5">${state_ ? html`<span class="ld-busy">${(state_)}</span>` : actions(m,false)}</div>${classBlock(m,cls)}` : ''}`;
  }
}
