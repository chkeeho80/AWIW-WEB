import {html,nothing} from 'lit';
import {join} from 'lit/directives/join.js';
import {koEn as L} from '../../../shared/i18n.js';
import {sources,inside,exclude,sourceAction,registerSource,registerFound,discover,type Source,type Inside,type Found} from '../../data/library-model-sources.ts';
import {clamp} from './catalog.ts';
import type {ChooseFolder} from '../../parts/folder-field/folder-field.ts';
type InsideView={id:string;under:string;loading:boolean;busy?:boolean;folders?:Inside[];fresh:string;error?:string};
type Search={loading:boolean;busy?:boolean;folders:Found[];error?:string};
type Shed={sources?:Source[];busy:Set<string>;asking:string;adding?:boolean;inner?:InsideView;error?:string};
  function shedState(source:Source) {
    const p = source.progress;
    if (source.userPaused || p?.status === 'paused') return { kind: 'paused', text: L('읽기를 멈춰 뒀어요', 'Reading is paused') };
    if (['running', 'queued'].includes(p?.status||"") || source.status === 'scanning') return { kind: 'running', text: p?.total ? L(`읽는 중 · ${p.indexed || 0} / ${p.total}`, `Reading · ${p.indexed || 0} / ${p.total}`) : L('파일 찾는 중…', 'Finding files…'), ratio: p?.total ? clamp((p.indexed || 0) / p.total, 0, 1) : 0 };
    if (source.error || source.status === 'error') return { kind: 'error', text: source.error || L('읽지 못했어요', 'Could not be read') };
    if (source.watchError) return { kind: 'error', text: L('새 파일을 지켜보지 못하고 있어요', 'Not watching for new files') };
    return { kind: 'ok', text: source.watching ? L('새 파일이 생기면 알아서 올라와요', 'New files come up on their own') : L('직접 다시 읽어야 새 파일이 올라와요', 'Read again by hand for new files') };
  }
function drawInner(source:Source,shed:Shed){
    const inner = shed.inner!, trail = inner.under ? inner.under.split('/') : [], fresh = inner.fresh;
    const crumbs = join([html`<button type="button" data-ld-inner-go="">${(source.name)}</button>`, ...trail.map((part, i) => html`<button type="button" data-ld-inner-go="${(trail.slice(0, i + 1).join('/'))}">${(part)}</button>`)],html`<i>›</i>`);
    const rows = inner.loading && !inner.folders ? html`<p class="ld-inner-note">${L('폴더를 살펴보는 중…', 'Looking inside…')}</p>` : inner.error ? html`<p class="ld-inner-note">${(inner.error)}</p>`
      : !inner.folders?.length ? html`<p class="ld-inner-note">${L('이 안에는 폴더가 없어요.', 'No folders in here.')}</p>`
      : inner.folders.map((f, i) => { const parentOut = f.excluded && !source.excluded?.includes(f.path);
        return html`<div class="ld-inner-row${f.excluded ? ' is-out' : ''}" style="--i:${Math.min(i, 14)}">
      <button type="button" class="ld-inner-name" data-ld-inner-go="${(f.path)}" title="${L('안으로 들어가기', 'Step inside')}">${(f.name)}</button>
      <em>${f.excluded ? L('빠짐', 'left out') : `${f.count.toLocaleString()}${L('개', '')}`}</em>${parentOut ? '' : html`<button type="button" class="ld-inner-flip" data-ld-inner-flip="${(f.path)}" ?disabled=${inner.busy}>${f.excluded ? L('다시 넣기', 'Take back') : L('빼기', 'Leave out')}</button>`}</div>`; });
    return html`<div class="ld-inner${inner.loading ? ' is-loading' : ''}${fresh ? ' is-' + fresh : ''}">
      <nav>${crumbs}</nav>
      <div class="ld-inner-rows">${rows}</div>
      <p class="ld-inner-hint">${L('빼면 그 폴더의 모델이 다이얼에서 빠지고 다시 읽지 않아요 · 파일은 그대로예요', 'Leaving a folder out takes its models off the dial and stops reading it · the files stay')}</p>
      </div>`;
  }
function folders(shed:Shed,gone:{id:string}[]){
    return !shed.sources ? html`<p class="ld-none">${shed.error ? (shed.error) : L('폴더를 읽는 중…', 'Reading folders…')}</p>`
      : [gone.length ? html`<div class="ld-src-gone">
      <span>${L(`파일이 없어진 모델 ${gone.length}개의 기록이 남아 있어요.`, `Records remain for ${gone.length} models whose files are gone.`)}</span>
      <button type="button" data-ld-act="gone-records">${L('기록 지우기…', 'Remove records…')}</button>
      </div>` : '', shed.sources.length?shed.sources.map(source => {
        const st = shedState(source), doing = shed.busy.has(source.id), asking = shed.asking === source.id, n = source.totalCount ?? source.modelCount ?? 0;
        const auto = !!(source.civitaiAutoSync ?? source.civitaiSync?.enabled), cs = source.civitaiSync || {}, syncing = auto && ['running', 'queued'].includes(cs.status||'');
        const autoText = !auto ? '' : syncing ? L(` · Civitai와 맞추는 중 ${cs.completed || 0} / ${cs.total || 0}`, ` · syncing with Civitai ${cs.completed || 0} / ${cs.total || 0}`) : cs.status === 'paused' ? L(' · Civitai 맞추기 멈춤', ' · Civitai sync paused') : cs.error ? L(' · Civitai 맞추기 실패', ' · Civitai sync failed') : '';
        const tool = (name:string, label:string, risky=false) => html`<button type="button" data-ld-shed-do="${name}" data-id="${(source.id)}" ?disabled=${doing} class=${risky?"is-risky":nothing}>${label}</button>`;
        return html`<article class="ld-src is-${st.kind}${asking ? ' is-asking' : ''}">
      <div class="ld-src-head">
      <b>${(source.name)}</b>${auto ? html`<i title="${L('이 폴더의 모델은 Civitai 정보와 자동으로 맞춰요', 'Models here are synced with Civitai automatically')}">${L('Civitai 자동', 'Civitai auto')}</i>` : ''}<em>${n.toLocaleString()}${L('개', '')}</em>
      <button type="button" class="ld-src-open${shed.inner?.id === source.id ? ' is-on' : ''}" data-ld-shed-do="inner" data-id="${(source.id)}" aria-expanded="${shed.inner?.id === source.id}">${L('안쪽 폴더', 'Inside')}<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
      <path d="m9 6 6 6-6 6"/>
      </svg>
      </button>
      </div>
      <small title="${(source.path)}">${(source.path)}</small>${source.excluded?.length ? html`<p class="ld-src-out">${L('빼 둔 폴더', 'Left out')} <b>${source.excluded.join(' · ')}</b>
      </p>` : ''}<p title="${(st.text)}">${(st.text)}${autoText ? html`<b>${(autoText)}</b>` : ''}</p>${st.kind === 'running' ? html`<u>
      <s style="width:${((st.ratio||0) * 100).toFixed(1)}%">
      </s>
      </u>` : ''}
          <div class="ld-foot">${asking ? html`<span>${L('등록을 풀까요? 다이얼에서만 사라지고 파일은 그대로 있어요.', 'Unregister? It only leaves the dial; the files stay.')}</span>${tool('remove-yes', L('등록 풀기', 'Unregister'), true)}<i>·</i>${tool('remove-no', L('그만두기', 'Keep'))}`
            : html`${st.kind === 'running' ? tool('pause', L('멈추기', 'Pause')) : st.kind === 'paused' ? tool('resume', L('이어서 읽기', 'Resume')) : tool('scan', L('다시 읽기', 'Read again'))}<i>·</i>${tool(auto ? 'auto-off' : 'auto-on', auto ? L('Civitai 자동 끄기', 'Civitai auto off') : L('Civitai 자동 켜기', 'Civitai auto on'))}${st.kind === 'running' ? '' : html`<i>·</i>${tool('remove', L('등록 풀기…', 'Unregister…'), true)}`}`}</div>${shed.inner?.id === source.id ? drawInner(source,shed) : ''}</article>`;
      }) : html`<p class="ld-none">${L('아직 등록한 폴더가 없어요. 모델이 든 폴더를 추가하면 다이얼에 놓여요.', 'No folders yet. Add a folder of models and they stand on the dial.')}</p>`];
}
function results(found:Search){
    return found.loading ? html`<p>${L('ComfyUI의 모델 폴더를 살펴보는 중…', 'Looking through the ComfyUI model folders…')}</p>` : found.error ? html`<p>${(found.error)}</p>`
      : !found.folders.length ? html`<p>${L('ComfyUI의 모델 폴더는 이미 모두 등록돼 있어요.', 'Every ComfyUI model folder is already registered.')}</p>`
      : html`<p>${L(`아직 등록하지 않은 폴더 ${found.folders.length}개`, `${found.folders.length} folders not registered yet`)}</p>${found.folders.map((f, i) => html`<div class="ld-found-row">
      <div>
      <b>${(f.label || f.path)}</b>
      <small title="${(f.path)}">${(f.path)}</small>
      </div>
      <button type="button" data-ld-found-add="${i}" ?disabled=${found.busy}>${L('등록', 'Register')}</button>
      </div>`)}`;
}
export class ModelFolders{
  private data:Shed={busy:new Set(),asking:''};
  private found?:Search;
  private task=0;
  private timer=0;
  private stale=false;
  private mark?:string;
  private signal:AbortSignal;
  private redraw:()=>void;
  private reload:()=>Promise<void>;
  private toast:(s:string,o?:{kind:string})=>void;
  private choose:ChooseFolder;
  shown=false;
  constructor(signal:AbortSignal,redraw:()=>void,reload:()=>Promise<void>,toast:(s:string,o?:{kind:string})=>void,choose:ChooseFolder){
    this.signal=signal;this.redraw=redraw;this.reload=reload;this.toast=toast;this.choose=choose;
    signal.addEventListener('abort',()=>clearTimeout(this.timer),{once:true});
  }
  open(){this.shown=true;this.redraw();void this.read();}
  close(){this.shown=false;this.data.asking='';this.data.inner=undefined;this.found=undefined;this.redraw();}
  private async read(){
    if(this.signal.aborted)return;
    clearTimeout(this.timer);const n=++this.task,d=this.data;
    let running=false;
    try{
      const list=await sources(this.signal);if(n!==this.task)return;
      d.sources=list;d.error='';
      running=list.some(s=>shedState(s).kind==='running'||(s.civitaiAutoSync&&['running','queued'].includes(s.civitaiSync?.status||'')));
      const mark=list.map(s=>s.id+':'+(s.totalCount||0)).join('|');
      if(this.mark!==undefined&&this.mark!==mark)this.stale=true;
      this.mark=mark;
      if(this.stale&&!running){this.stale=false;await this.reload();}
    }catch(e){d.error=(e as Error).message;}
    if(n!==this.task||this.signal.aborted)return;
    this.redraw();
    if(this.shown||running)this.timer=window.setTimeout(()=>void this.read(),running?1200:6000);
  }
  private async drill(id:string,under=''){
    const old=this.data.inner;
    const entry:InsideView={id,under,loading:true,folders:old?.id===id?old.folders:undefined,fresh:old?.id===id?'':'open'};
    this.data.inner=entry;this.redraw();
    try{entry.folders=(await inside(id,under,this.signal)).folders||[];entry.fresh='fresh';}
    catch(e){entry.error=(e as Error).message;}
    entry.loading=false;this.redraw();
  }
  private async search(){
    if(this.found?.loading)return;
    if(this.found){this.found=undefined;this.redraw();return;}
    const view:Search={loading:true,folders:[]};this.found=view;this.redraw();
    try{
      const r=await discover(this.signal);view.folders=r.folders;
      if(!r.connected)view.error=L('연결된 ComfyUI가 없어요.','No ComfyUI is connected.');
    }catch(e){view.error=(e as Error).message;}
    view.loading=false;this.redraw();
  }
  async action(b:HTMLElement){
    const {ldAct:a,ldFoundAdd:index,ldShedDo:name,ldInnerGo:go,ldInnerFlip:folder,id}=b.dataset;
    const d=this.data,inner=d.inner,found=this.found;
    if(a==='folder-find')return this.search();
    if(go!==undefined&&inner)return this.drill(inner.id,go);
    if(name==='remove'||name==='remove-no'){d.asking=name==='remove'?id||'':'';this.redraw();return;}
    if(name==='inner'&&id){
      if(inner?.id!==id)return this.drill(id);
      d.inner=undefined;this.redraw();return;
    }
    try{
      if(folder&&inner&&!inner.busy){
        const source=d.sources?.find(s=>s.id===inner.id);if(!source)return;
            const now = source.excluded || [], out = now.includes(folder), next = out ? now.filter(f => f !== folder) : [...now, folder];
        inner.busy=true;this.redraw();
        Object.assign(source,await exclude(source.id,next));this.stale=true;
        this.toast(out ? L(`${folder} 폴더를 다시 넣었어요 · 다시 읽는 중이에요`, `${folder} is back · reading it again`) : L(`${folder} 폴더를 뺐어요 · 파일은 그대로예요`, `${folder} is left out · the files stay`));
        if(d.inner===inner)await this.drill(inner.id,inner.under);
      }else if(a==='folder-add'&&!d.adding){
        d.adding=true;this.redraw();
        const path=await this.choose({title:L('모델이 든 폴더 고르기','Choose a folder of models'),initialPath:'',signal:this.signal});
        if(!path||this.signal.aborted||!this.shown)return;
        const r=(await registerSource(path)).items?.[0];
        if(r?.status==='error')throw new Error((typeof r.error==='string'?r.error:r.error?.message)||L('폴더를 등록하지 못했어요','The folder could not be registered'));
        this.stale=true;this.toast(L('폴더를 등록했어요 · 모델을 읽고 Civitai와 자동으로 맞춰요','Folder registered · reading its models and syncing them with Civitai'),{kind:'success'});
      }else if(index!==undefined&&found&&!found.busy&&found.folders[+index]){
        found.busy=true;this.redraw();
        await registerFound(found.folders[+index]);found.folders.splice(+index,1);this.stale=true;
        this.toast(L('폴더를 등록했어요 · 파일을 읽는 중이에요','Folder registered · reading its files'),{kind:'success'});
      }else if(name&&id&&d.sources?.some(s=>s.id===id)&&!d.busy.has(id)){
        d.busy.add(id);this.redraw();await sourceAction(id,name);
        if(name==='remove-yes'){this.stale=true;d.asking='';}
        if(name==='auto-on'||name==='auto-off')this.toast(name === 'auto-on' ? L('이 폴더의 모델을 Civitai와 자동으로 맞춰요', 'Models in this folder are synced with Civitai automatically') : L('이 폴더는 Civitai와 자동으로 맞추지 않아요', 'This folder is no longer synced automatically'));
      }
    }catch(e){if(!this.signal.aborted)this.toast((e as Error).message,{kind:'error'});}
    finally{
      if(id)d.busy.delete(id);
      if(inner&&folder)inner.busy=false;
      if(index!==undefined&&found)found.busy=false;
      if(a==='folder-add')d.adding=false;
      this.redraw();void this.read();
    }
  }
  view(gone:{id:string}[]){
    return html`<header>
      <div>
      <small>${L('여기 등록한 폴더의 모델이 다이얼에 놓여요 · 파일은 건드리지 않아요', 'Models in these folders stand on the dial · the files are never touched')}</small>
      <h3>${L('모델이 든 폴더', 'Folders of models')}</h3>
      </div>
      <button type="button" data-ld-act="sheet-close" aria-label="${L('닫기', 'Close')}">
      <svg viewBox="0 0 24 24" width="18" height="18">
      <path d="M6 6l12 12M18 6 6 18"/>
      </svg>
      </button>
      </header>
      <div class="ld-sheet-bar">
      <button type="button" class="ld-add" data-ld-act="folder-add" ?disabled=${this.data.adding}>
      <svg viewBox="0 0 24 24" width="16" height="16">
      <path d="M12 5v14M5 12h14"/>
      </svg>${L('폴더 추가', 'Add a folder')}</button>
      <button type="button" data-ld-act="folder-find">${L('ComfyUI 폴더에서 찾기', 'Find in ComfyUI folders')}</button>
      </div>
      <div class="ld-found" data-ld-found-folders ?hidden=${!this.found}>${this.found?results(this.found):nothing}
      </div>
      <div class="ld-sheet-list" data-ld-shed-list>${folders(this.data,gone)}
      </div>`;
  }
}
