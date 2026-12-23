import { memoryData } from '../ui/data/reminique.js';
import { createFlashbackPlayer } from './reminique-flashback.js';
import { getLocale, koEn as L } from '../shared/i18n.js';
import { isMotionReduced, observeMotion } from './motion.js';
import { openReminique, artwork, term, memoryIcon } from './reminique.js';
import { arrangeMemories, group, tones } from './reminique-layout.js';
import { createHistoryPanel } from './reminique-history.js';
import { createPatternsPanel } from './reminique-patterns.js';
import { createField } from './reminique-field.js';

const label = type => type==='work' ? L('작업','Works') : type==='talk' ? L('대화','Chats') : term(type);
const category = p => p.hub && p.type ? term(p.type)+' · '+L('작업','Work') : label(p.kind);
const title = p => p.name || L('제목 없음','Untitled');
const number = n => n.toLocaleString(getLocale());
const paths = {
  logo:memoryIcon,
  assets:'<rect x="3" y="4" width="15" height="14" rx="3"/><circle cx="8" cy="9" r="1.4"/><path d="m4 16 5-4 3 2 3-4 3 3m-4 6 5 3m2-8a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z"/>',
  patterns:'<path d="m3 15 6-7 6 7 6-9"/><circle cx="3" cy="15" r="1.7"/><circle cx="9" cy="8" r="1.7"/><circle cx="15" cy="15" r="1.7"/><circle cx="21" cy="6" r="1.7"/>',
  flashback:'<path d="M4 5v14M19 5 8 12l11 7z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v5m10-5v5M3 11h18"/>',
  prev:'<path d="m15 6-6 6 6 6"/>',
  history:'<path d="M3 5v5h5M3.5 10A9 9 0 1 1 4 16M12 7v5l3 2"/>',
  find:'<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/>',
  browse:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5"/>',
  refresh:'<path d="M20 10a8 8 0 1 0-.8 6M20 4v6h-6"/>',
  reset:'<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/><circle cx="12" cy="12" r="3"/>',
  pause:'<path stroke-width="3" d="M8 5v14m8-14v14"/>',
  resume:'<path d="M6 4l13 8-13 8Z"/>',
  plus:'<path d="M5 12h14M12 5v14"/>', minus:'<path d="M5 12h14"/>',
  back:'<path d="M20 12H4l7-7m-7 7 7 7"/>', close:'<path d="M6 6l12 12M18 6 6 18"/>',
  next:'<path d="m9 6 6 6-6 6"/>', open:'<path d="M5 19 19 5M6 5h13v13"/>',
};
const symbol = key => `<svg aria-hidden="true" viewBox="0 0 24 24">${paths[key]}</svg>`;
const button = (key,text,glyph=key) =>
  `<button type="button" data-do="${key}" aria-label="${text}" title="${text}">${symbol(glyph)}</button>`;
const color = p => `<i style="--light:${p.tone}"></i>`;

export function createMemorySpace({escapeHtml:esc}) {
  let life;
  function unmount() { life?.abort(); life=null; }
  function mount(host) {
    unmount();
    life=new AbortController();
    const {signal}=life;
    const searchText=L('이름으로 찾기','Find by name');
    const mapTitle=L('기억 지도','Memory map');
    const guide=L('드래그로 회전 · 휠로 확대 · 점을 눌러 탐색','Drag to rotate · Scroll to zoom · Select a point');
    host.innerHTML=`<section class="rms" aria-label="${mapTitle}">
      <canvas class="rms-field" tabindex="0" role="img" aria-label="${mapTitle} · ${guide}"></canvas>
      <canvas class="rms-light" aria-hidden="true"></canvas>
      <div class="rms-hint" hidden></div>
      <header>
        <div class="rms-heading"><h1>${L('레미니크','Reminique')}</h1><span>${mapTitle}</span></div>
        <div class="rms-count" aria-live="polite"></div>
        <div class="rms-notice" role="status"></div>
      </header>
      <div class="rms-tools">
        <button type="button" data-do="assets" title="${L('자산 지식 · 그림 찾기','Asset knowledge · Find pictures')}" aria-label="${L('자산 지식','Asset knowledge')}">${symbol('assets')}<span>${L('자산 지식','Asset knowledge')}</span></button>
        <button type="button" data-do="patterns" aria-expanded="false" title="${L('창작 흐름','Creative patterns')}" aria-label="${L('창작 흐름','Creative patterns')}" disabled>${symbol('patterns')}<span>${L('창작 흐름','Patterns')}</span></button>
        <button type="button" data-do="flashback" title="${L('플래시백','Flashback')}" aria-label="${L('플래시백','Flashback')}" disabled>${symbol('flashback')}<span>${L('플래시백','Flashback')}</span></button>
        <label>${symbol('find')}<input type="search" maxlength="120" placeholder="${searchText}" aria-label="${searchText}"><kbd>/</kbd></label>
        ${button('history',L('경험 기록','History'))}${button('browse',L('목록 보기','Browse list'))}${button('refresh',L('새로고침','Refresh'))}
      </div>
      <aside hidden></aside>
      <div class="rms-status" role="status"></div>
      <footer><div class="rms-types"></div>
        <div class="rms-controls">
          <span class="rms-guide">${guide}</span>
          <span class="rms-motion"></span>
          <div>${button('minus',L('축소','Zoom out'))}${button('reset',L('전체 보기','Reset view'))}${button('plus',L('확대','Zoom in'))}</div>
        </div>
      </footer>
    </section>`;
    const $=s=>host.querySelector(s);
    const root=$('.rms'), canvas=$('.rms-field'), panel=$('aside'), search=$('input');
    const status=$('.rms-status'), notice=$('.rms-notice'), refresh=$('[data-do="refresh"]');
    const args=new URLSearchParams(location.hash.split('?')[1]||'');
    let target=args.has('work')?'w:'+args.get('work'):args.has('asset')?'a:'+args.get('asset'):'';
    let stopped=false, graph, selected, listing=false, type='', results=[], limit=40, modal;
    let trail=[], fetched=0;
    const paused=()=>stopped || isMotionReduced();
    const field=createField({canvas, light:$('.rms-light'), hint:$('.rms-hint'),
      choose:p=>player.active?player.choose(p):choose(p),signal,paused:paused()});
    const flashback=$('[data-do="flashback"]');
    const player=createFlashbackPlayer({root,field,trigger:flashback,signal,button,symbol,esc,title,reduced:paused,
      restore(){
        if (graph) {field.update(graph,selected);filter();show();}
        void load();
      }});
    let byId=new Map();
    const patternButton=$('[data-do="patterns"]');
    const patterns=createPatternsPanel({panel,trigger:patternButton,signal,esc,button,symbol,title,
      back(){show();patternButton.focus({preventScroll:true});},
      highlight(records){
        if (!graph || signal.aborted) return [];
        if (!records) {filter();field.select(selected);return [];}
        const found=records.map(r=>({point:byId.get(r.id),value:r.value})).filter(r=>r.point);
        field.spotlight(found.map(r=>r.point));
        return found;
      }});
    const journal=createHistoryPanel({panel,trigger:$('[data-do="history"]'),signal,esc,button,symbol,category,title,
      back:()=>{show();},follow(point,asset,check) {
        const related=byId.get(asset?.id);
        const target=(selected?.id===point.id && related)||byId.get(point.id)||related;
        if (check) return Boolean(target) || point.id.startsWith('a:');
        if (target) choose(target);
        else if (point.id.startsWith('a:')) openDetails(point);
      }});
    function motion() {
      const reduced=isMotionReduced();
      const label=reduced ? L('설정에서 움직임 줄이기가 켜져 있어요','Reduce motion is on in Settings')
        : stopped ? L('빛의 흐름 재생','Play motion') : L('빛의 흐름 정지','Pause motion');
      $('.rms-motion').innerHTML=button('motion',label,paused()?'resume':'pause');
      $('[data-do="motion"]').disabled=reduced;
    }
    motion();
    observeMotion(()=>{
      if (player.active) player.syncMotion();
      else field.pause(paused());
      motion();
    },signal);
    function filter() {
      const q=search.value.trim().normalize().toLowerCase();
      results=graph.ordered.filter(p=>(!type || group(p)===type) && title(p).normalize().toLowerCase().includes(q));
      for (const el of host.querySelectorAll('[data-type]')) el.setAttribute('aria-pressed',String(el.dataset.type===type));
      field.filter(type,q?new Set(results):null);
    }
    function legend() {
      const counts=new Map();
      for (const p of graph.points) counts.set(group(p),(counts.get(group(p))||0)+1);
      $('.rms-types').innerHTML=['work','image','video','audio','talk'].filter(k=>counts.has(k)).map(k=>
        `<button type="button" data-type="${k}">${color({tone:tones[k]})}${label(k)}<small>${number(counts.get(k))}</small></button>`).join('');
      if (!counts.has(type)) type='';
      const n=number(graph.points.length), edges=number(graph.edges.length);
      $('.rms-count').textContent=graph.points.length?L('기억 '+n+'개  ·  연결 '+edges+'개',n+' memories  ·  '+edges+' links'):'';
    }
    function row(p) {
      return `<button type="button" data-point="${p.index}">${color(p)}
        <span>${esc(title(p))}<small>${category(p)}</small></span>${symbol('next')}</button>`;
    }
    function details(p) {
      const id=p.id.slice(2);
      const art=p.kind==='talk' ? symbol('logo') : artwork({id:p.cover||id,media:p.media||p.kind});
      const link=p.kind==='talk'
        ? `<a href="#synavique/chat?${esc(new URLSearchParams({room:id,message:p.message}).toString())}">${L('대화 열기','Open chat')} ${symbol('open')}</a>`
        : `<button type="button" data-do="details">${L('연결 자세히 보기','View details')} ${symbol('open')}</button>`;
      return `<div class="rms-piece">${art}<div><h3>${esc(title(p))}</h3>${link}
        <button type="button" data-do="pointHistory">${symbol('history')}${L('변경 이력','History for this point')}</button></div></div>
        <p>${L('직접 연결','Direct links')} <b>${number(p.adjacent.size)}</b></p>`;
    }
    function show() {
      patterns.hide();
      if (journal.active) journal.hide();
      panel.hidden=!listing && !selected;
      $('[data-do="browse"]').setAttribute('aria-expanded',String(listing));
      if (panel.hidden) { panel.replaceChildren(); return; }
      const items=listing ? results : [...selected.adjacent].sort((a,b)=>b.hub-a.hub||b.adjacent.size-a.adjacent.size);
      const caption=listing ? (type?label(type):term('all'))+' · '+number(results.length) : color(selected)+category(selected);
      const empty=listing ? L('일치하는 이름이 없어요.','No names matched.') : L('저장된 결과예요. 함께 기록된 자료가 없어요.','Saved output without linked inputs.');
      const more=items.length>limit?`<button type="button" data-do="more">${L('더 보기','Show more')}</button>`:'';
      panel.innerHTML=`<div class="rms-head">${trail.length ? button('back',L('뒤로','Back')) : ''}
        <h2>${caption}</h2>${button('close',L('닫기','Close'))}</div>${listing?'':details(selected)}
        <div class="rms-rows">${items.length?items.slice(0,limit).map(row).join('')+more:`<p>${empty}</p>`}</div>`;
    }
    function choose(p,remember=true) {
      if (!graph) return;
      if (p && remember && patterns.active) {
        trail.push({patterns:patterns.snapshot(),id:selected?.id});
        if (trail.length>48) trail.shift();
      } else if (p && remember && (listing || (selected && selected!==p))) {
        trail.push(listing ? {type,q:search.value,limit,scroll:$('.rms-rows')?.scrollTop||0} : {id:selected.id});
        if (trail.length>48) trail.shift();
      }
      if (!p) trail=[];
      limit=40;
      listing=false; selected=p;
      search.value=''; type='';
      filter(); show(); field.select(p);
    }
    function browse() {
      if (!graph) return;
      if (selected) field.select(null);
      trail=[]; selected=null; listing=true; limit=40;
      filter(); show();
    }
    function back() {
      const last=trail.pop();
      if (!last) choose(null);
      else if (last.patterns) {
        selected=byId.get(last.id);listing=false;patterns.open(last.patterns);
      } else if (last.id) choose(graph.points.find(p=>p.id===last.id),false);
      else {
        search.value=last.q; type=last.type;
        browse(); limit=last.limit; show();
        $('.rms-rows').scrollTop=last.scroll;
      }
    }

    async function load() {
      if (refresh.disabled || signal.aborted || modal || player.active) return;
      flashback.disabled=true;
      refresh.disabled=true;
      const detailsButton=$('[data-do="details"]');
      if (detailsButton) detailsButton.disabled=true;
      root.setAttribute('aria-busy','true');
      if (!graph) status.textContent=L('기억을 연결하는 중…','Finding connections…');
      try {
        const data=await memoryData.space(signal);
        if (signal.aborted) return;
        fetched=Date.now();
        graph=arrangeMemories(data);
        byId=new Map(graph.points.map(p=>[p.id,p]));
        const id=target || selected?.id;
        selected=id && graph.points.find(p=>p.id===id);
        if (!selected) trail=[];
        legend();
        field.update(graph,selected);
        notice.textContent=data.partial ? L('일부 작업을 읽지 못해 확인된 연결만 보여줘요.','Some workspaces were unavailable.')
          : target && !selected ? L('지도에서 이 기억을 찾지 못했어요.','Memory unavailable.') : '';
        target='';
        status.innerHTML=graph.points.length?'':`<p>${L('아직 지도에 표시할 기억이 없어요.','No memories to show yet.')}</p>
          <a href="#assets/images">${L('라이브러리 열기','Open Library')} ↗</a>`;
        if (!graph.points.length) listing=false;
        filter();
        if (patterns.active) patterns.refresh();
        else if (journal.active) journal.refresh();
        else show();
      } catch {
        if (signal.aborted) return;
        const message=graph ? L('새로고침에 실패해 이전 지도를 표시해요.','Refresh failed. Showing the previous map.') :
          L('기억을 불러오지 못했어요.','Unable to load memories.');
        (graph?notice:status).innerHTML=`<p>${message}</p><button type="button" data-do="retry">${L('다시 시도','Retry')}</button>`;
      } finally {
        refresh.disabled=false;
        flashback.disabled=false;
        patternButton.disabled=!graph;
        if (detailsButton) detailsButton.disabled=false;
        root.setAttribute('aria-busy','false');
      }
    }
    function openDetails(point=selected,assets=false) {
      if (modal || (!assets && (!point || refresh.disabled))) return;
      let changed=false;
      const key=point?.kind==='work'?'work':'id';
      field.suspend(true);
      modal=openReminique({[key]:point?.id.slice(2),assets,esc,signal,onChange:()=>{changed=true;}});
      modal.addEventListener('close',()=>{
        modal=null;
        field.suspend(false);
        if (changed) {
          // An exclusion must stay hidden even when the next request fails.
          graph=null; byId.clear(); selected=null; trail=[]; listing=false;
          field.update(arrangeMemories({nodes:[],links:[]}),null);
          show(); $('.rms-types').replaceChildren(); $('.rms-count').replaceChildren();
          void load();
        }
      },{once:true,signal});
    }
    root.addEventListener('click',event=>{
      const el=event.target.closest('button');
      if (!el) return;
      if (player.active) return;
      const action=el.dataset.do;
      if (action==='assets') { openDetails(null,true); return; }
      if (action==='patterns') {
        if (patterns.active) show();
        else {journal.hide();patterns.open();}
        return;
      }
      if (action==='flashback') {
        if (patterns.active) show();
        if (journal.active) journal.hide();
        void player.open();
        return;
      }
      if (el.hasAttribute('data-point')) {
        choose(graph.points[Number(el.dataset.point)]);
        $('aside [data-do="details"],aside a')?.focus({preventScroll:true});
      } else if (el.hasAttribute('data-type')) {
        if (type===el.dataset.type && listing) choose(null);
        else { type=el.dataset.type; browse(); }
      } else if (action==='history') {
        patterns.hide();
        if (journal.active) show();
        else journal.open(null);
      } else if (action==='pointHistory') journal.open(selected);
      else if (action==='browse') {
        if (listing) choose(null);
        else { browse(); search.focus(); }
      } else if (action==='more') {
        const old=$('.rms-rows').scrollTop, count=limit;
        limit+=40; show();
        $('.rms-rows').scrollTop=old;
        $('.rms-rows').children[count]?.focus({preventScroll:true});
      } else if (action==='details') openDetails();
      else if (action==='back') back();
      else if (action==='reset' || action==='close') choose(null);
      else if (action==='refresh' || action==='retry') void load();
      else if (action==='plus' || action==='minus') field.zoom(action==='plus'?1.25:.8);
      else if (action==='motion' && !isMotionReduced()) {
        stopped=!stopped;
        field.pause(paused());
        motion(); $('[data-do="motion"]').focus({preventScroll:true});
      }
    },{signal});
    search.addEventListener('input',browse,{signal});
    document.addEventListener('keydown',event=>{
      if (modal || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
          event.target.closest('dialog,[contenteditable],textarea,input') && event.target!==search && !event.target.closest('.rmf')) return;
      if (player.active) {player.keydown(event);return;}
      if (event.key==='Escape' && patterns.active) {
        event.preventDefault();show();patternButton.focus({preventScroll:true});
      } else if (event.key==='Escape' && journal.active) {
        event.preventDefault(); show(); canvas.focus({preventScroll:true});
      } else if (event.key==='Escape' && (selected||listing)) {
        event.preventDefault();
        back(); canvas.focus({preventScroll:true});
      } else if (event.target===search) {
        if (event.key==='Enter' && results.length) { choose(results[0]); search.blur(); }
        if (event.key==='ArrowDown') {event.preventDefault(); $('.rms-rows button')?.focus();}
      } else if (event.key==='/') {
        event.preventDefault();
        search.focus(); search.select(); browse();
      } else if (event.target===canvas && event.key.startsWith('Arrow')) {
        event.preventDefault();
        field.rotate(event.key==='ArrowRight'?25:event.key==='ArrowLeft'?-25:0,event.key==='ArrowUp'?-25:event.key==='ArrowDown'?25:0);
      }
    },{signal});
    const revisit=()=>{ if (!document.hidden && Date.now()-fetched>30000) void load(); };
    window.addEventListener('focus',revisit,{signal});
    document.addEventListener('visibilitychange',revisit,{signal});
    void load();
  }
  return { mount,unmount };
}
