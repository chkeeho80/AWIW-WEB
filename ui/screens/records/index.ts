import { LitElement, html, nothing } from 'lit';
import { enKo as tr } from '../../../shared/i18n.js';
import type { WorkSource } from '../../data/records.ts';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { days, located, now, reading, warning } from './entries.ts';
import { Session } from './session.ts';
import { hm, type View } from './timeline.ts';
import { styles } from './styles.ts';

function toolbar(s: Session, onInput: (e: Event)=>void) {
  const tabs: [View,string][]=[
    ['all',tr('Everything','전부')],['mine',tr('What I made','내가 만든 것')],
    ['ai',tr('What an outside AI did','외부 AI가 한 일')],['bad',tr('Problems','문제')]
  ];
  const find=tr('Find — a name, file or folder','찾기 — 이름, 파일, 폴더');
  return html`<header class="top"><h1>${tr('RECORDS','RECORDS · 기록')}</h1>
    <div class="words">${tabs.map(([key,label])=>html`<button data-rd-filter=${key} aria-pressed=${s.view===key}
      class=${s.view===key?'is-on':''} @click=${()=>s.choose(key)}>${label}${key==='bad' && s.list.problems?
        html`<i title=${tr('In the loaded records','불러온 기록 중')}>${s.list.problems}</i>`:nothing}</button>`)}</div>
    <input class="find" data-rd-find aria-label=${find} maxlength="120" placeholder=${find}
      title=${tr('Search records, messages and film titles','기록과 오류 메시지, 영화 이름 검색')}
      .value=${s.text} @input=${onInput} @compositionend=${onInput}></header>`;
}

function boundary(s: Session) {
  if (!s.params.size) return nothing;
  const labels: Record<string,string>={
    'comfy-model-downloads':tr('ComfyUI model downloads','ComfyUI 모델 받기'),
    'comfy-updates':tr('ComfyUI updates','ComfyUI 업데이트'),
    'comfy-nodes':tr('ComfyUI custom nodes','ComfyUI 커스텀 노드'),
    'comfy-runtime':tr('ComfyUI start and stop','ComfyUI 실행'),
    'folder-scans':tr('Folder scans','폴더 확인'), 'model-files':tr('Model files','모델 파일 정리'),
    'prompt-ai':tr('Prompt AI','프롬프트 AI'), 'music-ai':tr('Music AI','음악 AI'), 'civitai-downloads':tr('Civitai downloads','Civitai 받기'),
    'folder-sync-failures':tr('Folder sync issues','폴더 동기화 실패'),
    'mcp-calls':tr('AI connections','AI 연결 실행'),
    assets:tr('Assets','자산'), comfy:'ComfyUI', civitai:'Civitai', prompts:tr('Prompts','프롬프트'), mcp:tr('AI connections','AI 연결 실행')
  };
  // A scope already names its category.
  const filters=[...s.params].filter(([key])=>key!=='id'&&key!=='q'&&!(key==='domain'&&s.params.has('scope'))).map(([,v])=>labels[v]||v);
  return html`<div class="scope">${filters.length?html`<span>${tr('Showing','조회 범위')} · ${filters.join(' · ')}</span>`:nothing}
    <a href=${s.tasks?'#tasks/all':'#activity/all'}>${tr('All records','전체 기록 보기')}</a></div>`;
}

function history(s: Session) {
  const page=s.page, films=s.withFilms, waiting=!s.ready;
  const empty=page&&!s.list.groups.length&&!s.pinned&&!s.finding&&!s.stale&&!waiting&&!(films&&s.films.error);
  const total=page?.total?.toLocaleString();
  const count=s.text.trim()?tr(total+' matching records','일치하는 기록 '+total+'건'):tr(total+' records in all','전체 '+total+'건');
  return html`${boundary(s)}
    ${s.notice?warning(s.notice):nothing}
    ${s.historyError?warning((page?tr('Last updated ','마지막 확인 ')+hm(s.lastHistory)+' · ':tr('Cannot read records. ','기록을 읽지 못했어요. '))+s.historyError,()=>s.retry()):nothing}
    ${s.gap?warning(tr('History has changed. Reload from the start.','기록 순서가 달라졌어요. 처음부터 다시 불러와 주세요.'),()=>s.retry()):nothing}
    ${films&&s.films.error?warning(tr('Cannot refresh films.','영화 목록을 갱신하지 못했어요.')+(s.lastFilms?' '+hm(s.lastFilms):''),()=>s.retry()):nothing}
    ${s.linkError?warning(s.linkError,()=>s.find(s.linkId)):nothing}
    ${s.showNow?now(s):nothing}
    ${s.finding||waiting?reading():nothing}
    ${located(s)}
    ${waiting?nothing:days(s)}
    ${empty?html`<p class="none">${page.nextCursor?tr('No matches on these days.','불러온 기간에는 일치하는 기록이 없어요.'):
      s.text.trim()?tr('Nothing matches your search.','찾는 말과 맞는 기록이 없어요.'):
      s.view==='bad'?tr('No problems.','문제가 없어요.'):tr('Nothing here yet.','아직 아무것도 없어요.')}</p>`:nothing}
    ${s.moreError?warning(s.moreError,()=>s.more()):nothing}
    <p class="end">${page?.nextCursor?html`<button data-rd-more ?disabled=${s.adding||s.stale} @click=${()=>s.more()}>
      ${s.adding?tr('Reading…','읽는 중…'):tr('Earlier days','더 지난 날 보기')}</button>`:nothing}
      ${page?.total?html`<span>${count}</span>`:nothing}</p>`;
}

class Records extends LitElement {
  static styles=[base,controls,styles];
  private state!: Session;
  private timer?: number;
  private debounce?: number;
  private risen?: number;

  open(params: URLSearchParams, tasks: boolean, source: WorkSource) {
    this.state=new Session(params,tasks,source,()=>this.requestUpdate());
    this.state.start();
  }
  disconnectedCallback() {
    window.clearInterval(this.timer);
    window.clearTimeout(this.debounce);
    window.clearTimeout(this.risen);
    this.state.dispose();
    super.disconnectedCallback();
  }
  private input=(e: Event)=>{
    window.clearTimeout(this.debounce);
    if ((e as InputEvent).isComposing) return;
    const text=(e.target as HTMLInputElement).value;
    if (text!==this.state.text) this.debounce=window.setTimeout(()=>this.state.search(text),180);
  };
  protected updated() {
    const s=this.state, root=this.renderRoot;
    const clock=root.querySelector('[data-rd-clock]');
    if (clock && this.timer===undefined) {
      this.timer=window.setInterval(()=>{if(!document.hidden)this.requestUpdate();},1000);
    } else if(!clock && this.timer!==undefined){window.clearInterval(this.timer);this.timer=undefined;}
    const flow=root.querySelector<HTMLElement>('.flow')!;
    if(s.rise && s.ready) {flow.scrollTop=0;s.rise=false;this.rise(flow);}
    if(s.focus) {
      const node=root.querySelector<HTMLElement>('[data-id="'+CSS.escape(s.focus)+'"]');
      if(node){s.focus='';node.focus({preventScroll:true});node.scrollIntoView({block:'center'});}
    }
  }
  /** Entering or changing the view lifts the rows in turn. A row that joins later just appears. */
  private rise(flow: HTMLElement) {
    window.clearTimeout(this.risen);
    flow.classList.remove('is-rising');
    void flow.offsetHeight;
    flow.classList.add('is-rising');
    this.risen=window.setTimeout(()=>flow.classList.remove('is-rising'),1500);
  }
  protected render() {
    return html`<div class="flow"><div class="glow"></div><div class="wrap">${toolbar(this.state,this.input)}
      <div class="body">${history(this.state)}</div></div></div>`;
  }
}
customElements.define('awiw-records',Records);

export function createRecordsWorkspace(source: WorkSource) {
  let screen: Records | undefined;
  return {
    mount(target: HTMLElement, mode: 'history'|'tasks', params: URLSearchParams) {
      screen=new Records();
      screen.open(params,mode==='tasks',source);
      target.replaceChildren(screen);
    },
    unmount(){screen?.remove();screen=undefined;}
  };
}
