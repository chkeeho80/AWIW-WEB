import { registerMessages, t, getLocale } from './i18n.js';
import { renderIcon } from './icons.js';
import { createHomeDeck } from './home-deck.js';
import { createHomeDashboardData, homeDashboardWorkRows, homeDashboardTimestamp } from './home-dashboard-data.js';
import { createHomeDashboardActions } from './home-dashboard-actions.js';
import { homeAppUpdateState } from './home-readiness.js';
import { createHomeFirstRun, readFirstRun } from './home-first-run.js';

registerMessages('home', {
 en: {image:'Image',video:'Video',character:'Character',sound:'Sound',direct:'Direct',civitai:'Civitai',recent:'Recent results',library:'Library',loading:'Loading…',unavailable:'Could not load this section',empty:'Your results will appear here.',newWork:'Start something new',saved:'Saved works',approved:'approved references',auto:'Auto preview · Click a card to pause',paused:'Paused · Move away to continue',selected:'Selected · Click again to open',reduced:'Motion reduced · Recent workspace',openImage:'Open Image studio',openVideo:'Open Video studio',openCharacter:'Open Character studio',openSound:'Open Music studio',openVoice:'Open Voice studio',openDirect:'Open Film',openCivitai:'Open Curate',openWork:'Continue work',synavique:'SYNAVIQUE',ask:'Ask your AI…',both:'Both',chatDraft:'Open draft in SYNAVIQUE',connected:'Connected',notConnected:'Not connected',unknown:'Not checked',usage:'Remaining subscription · Account-wide',usageUnknown:'Usage unavailable',environment:'Execution environment',manage:'Launcher',start:'Start',restart:'Restart',stop:'Stop',running:'Running',stopped:'Stopped',featured:'Civitai featured',curate:'Curate',cachedFeatured:'Featured images',noFeatured:'Open Curate to load featured images.',queue:'Queue',tasks:'Tasks',waiting:'Queued',refresh:'Refresh Home',audio:'Audio',update:'AWIW update available',allAreas:'All areas',views:'references',lastWork:'Latest work',errorAction:'The action could not be completed.'},
 ko: {image:'이미지',video:'영상',character:'캐릭터',sound:'음악·음성',direct:'연출',civitai:'Civitai',recent:'최근 결과',library:'라이브러리',loading:'불러오는 중…',unavailable:'이 영역을 불러오지 못했어요',empty:'저장한 결과가 여기에 나타납니다.',newWork:'새 작업을 시작해 보세요',saved:'저장한 작업',approved:'승인된 참조',auto:'자동으로 넘겨 보는 중 · 카드를 누르면 멈춰요',paused:'잠시 멈춤 · 마우스를 치우면 이어서 넘겨요',selected:'선택됨 · 한 번 더 누르면 열어요',reduced:'움직임 줄이기 · 최근 영역',openImage:'이미지 스튜디오 열기',openVideo:'영상 스튜디오 열기',openCharacter:'캐릭터 스튜디오 열기',openSound:'음악 스튜디오 열기',openVoice:'음성 스튜디오 열기',openDirect:'필름 열기',openCivitai:'큐레이션 열기',openWork:'이어서 작업',synavique:'SYNAVIQUE',ask:'AI에게 물어보기…',both:'함께',chatDraft:'SYNAVIQUE에서 초안 열기',connected:'연결됨',notConnected:'연결 안 됨',unknown:'확인 전',usage:'남은 구독 사용량 · 계정 전체 기준',usageUnknown:'사용량 확인 불가',environment:'실행 환경',manage:'실행 환경',start:'시작',restart:'재시작',stop:'중지',running:'실행 중',stopped:'중지됨',featured:'Civitai 피처드',curate:'큐레이션',cachedFeatured:'캐시된 추천 이미지',noFeatured:'큐레이션에서 피처드 이미지를 불러오세요.',queue:'대기열',tasks:'작업',waiting:'대기',refresh:'홈 새로고침',audio:'오디오',update:'새 AWIW 버전이 있어요',allAreas:'모든 영역',views:'참조',lastWork:'최근 작업',errorAction:'작업을 완료하지 못했습니다.'}
});
const tr=key=>t('home.'+key);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const domains=['image','video','character','sound','direct','civitai'];
const routes={image:'#composer/image',video:'#composer/video',character:'#composer/character-studio',sound:'#composer/music',direct:'#director/film',civitai:'#civitai/curate'};
const labels={image:'openImage',video:'openVideo',character:'openCharacter',sound:'openSound',direct:'openDirect',civitai:'openCivitai'};
const stamp=homeDashboardTimestamp;
const link=(href,label,cls='')=>`<a class="${cls}" href="${esc(href)}">${esc(label)}</a>`;
const pct=job=>{const p=job?.progress;if(!p||p.completed==null||!(Number(p.total)>0))return null;return Math.min(100,Math.max(0,Number(p.completed)/Number(p.total)*100));};
const duration=value=>Number.isFinite(Number(value))&&Number(value)>0?`${Math.floor(Number(value)/60)}:${String(Math.floor(Number(value)%60)).padStart(2,'0')}`:'';
const thumbnail=row=>{
 const path='/api/gallery/images/'+encodeURIComponent(row.id)+'/thumbnail';
 if(typeof row.thumbnailUrl!=='string')return path;
 try{const url=new URL(row.thumbnailUrl,'http://localhost');return url.origin==='http://localhost'&&url.pathname===path&&!url.hash&&[...url.searchParams.keys()].every(key=>key==='v')?url.pathname+url.search:path;}catch{return path;}
};
const when=value=>value&&stamp({updatedAt:value})?new Date(value).toLocaleDateString(getLocale(),{month:'short',day:'numeric'}):'';
// Kept as a small compatibility projection for existing dashboard consumers.
export function homeWorkRows({video=[],director=[],cached=[]}={}){return homeDashboardWorkRows({video,director,cached}).slice(0,5);}

export function createHomeWorkspace({navigate=(category,leaf)=>{globalThis.location.hash=category+'/'+leaf;},openMedia,fetcher=(...args)=>fetch(...args),storage}={}) {
 if(storage===undefined)try{storage=globalThis.localStorage;}catch{storage=null;}
 let root=null,data=null,actions=null,deck=null,snapshot=null,refreshTimer=null,busy=false,deckTouched=false,firstRun=null,mountToken=0;
 const rendered=new Map();
 const html=(selector,value)=>{const node=root?.querySelector(selector);if(node&&rendered.get(selector)!==value){node.innerHTML=value;rendered.set(selector,value);}};
 const empty=(key,message)=>`<p class="home-empty">${esc(tr((snapshot?.loading?.includes(key)||key==='featured'&&snapshot?.loading?.includes('featuredQuery'))?'loading':snapshot?.errors?.[key]?'unavailable':message))}</p>`;
 function render(){
  const date=new Date().toLocaleDateString(getLocale(),{month:'long',day:'numeric',weekday:'long'});
  return `<div class="home-workspace"><div class="home-main" data-home-main><header class="home-top"><h1>${esc(date)}</h1><span class="home-top-note" data-home-today></span><div class="home-cycle"><span class="home-cycle-hint" data-home-cycle-hint>${tr('auto')}</span><div class="home-dots" aria-label="${esc(tr('lastWork'))}">${domains.map((key,i)=>`<button type="button" class="home-dot" data-home-dot="${i}" aria-label="${esc(tr(key))}" aria-pressed="${i===0}"></button>`).join('')}</div><button type="button" class="home-refresh" data-home-refresh title="${tr('refresh')}" aria-label="${tr('refresh')}">${renderIcon('refresh-cw',{size:15})}</button></div></header><div class="home-deck" data-home-deck>${domains.map((key,i)=>`<article class="home-domain${i===0?' is-active':''}" data-home-card="${key}" tabindex="0" role="button" aria-label="${esc(tr(key))}" aria-expanded="${i===0}">${key==='character'?'<div class="home-character-art" data-home-character-art aria-hidden="true"></div>':`<img class="home-domain-art" src="/public/home/home-bg-${key}.svg?v=1a" alt="" loading="eager" fetchpriority="high">`}<div class="home-domain-vertical" aria-hidden="true"><small>${String(i+1).padStart(2,'0')}</small><b>${esc(tr(key))}</b></div><div class="home-domain-mini" aria-hidden="true"><b data-home-mini="${key}">${tr('newWork')}</b><span data-home-mini-meta="${key}"></span></div><div class="home-domain-full"><small>${String(i+1).padStart(2,'0')}</small><h2>${esc(tr(key))}</h2><div class="home-domain-summary" data-home-summary="${key}">${tr('newWork')}</div><div class="home-domain-meta" data-home-meta="${key}"></div><button class="home-domain-open" type="button" data-home-open="${key}" tabindex="${i===0?0:-1}"><span data-home-open-label="${key}">${tr(labels[key])}</span>${renderIcon('move-right',{size:15})}</button></div><div class="home-domain-timer" aria-hidden="true"></div><div class="home-domain-progress" data-home-card-progress="${key}" hidden></div></article>`).join('')}</div><section class="home-results"><header class="home-section-header"><h2>${tr('recent')}</h2><span class="home-results-count">${tr('allAreas')}</span>${link('#assets/images',tr('library')+' →')}</header><div class="home-result-grid" data-home-results></div></section></div><aside class="home-aside"><div data-home-notice hidden></div><section class="home-chat-section"><header class="home-section-header"><h2>SYNAVIQUE</h2><a href="#synavique/chat" data-home-room></a></header><form class="home-quick-chat" data-home-chat><input type="text" maxlength="2000" aria-label="${tr('ask')}" placeholder="${tr('ask')}"><select aria-label="AI" data-home-chat-target><option value="both">@${tr('both')}</option><option value="codex">@Codex</option><option value="claude">@Claude</option></select><button type="submit" title="${tr('chatDraft')}" aria-label="${tr('chatDraft')}">${renderIcon('arrow-up-right',{size:16})}</button></form><div class="home-provider-list" data-home-providers></div><p class="home-caption">${tr('usage')}</p></section><section><header class="home-section-header"><h2>${tr('environment')}</h2>${link('#comfy/launcher',tr('manage')+' →')}</header><div data-home-environment></div><p class="home-caption home-error" data-home-action-error role="status" hidden></p></section><section><header class="home-section-header"><h2>${tr('featured')}</h2><span class="home-featured-count" data-home-featured-count hidden></span>${link('#civitai/curate',tr('curate')+' →')}</header><p class="home-caption" data-home-featured-caption>${tr('cachedFeatured')}</p><div data-home-featured></div></section><section class="home-queue-section" data-home-queue hidden><header class="home-section-header"><h2>${tr('queue')}</h2><span class="home-caption" data-home-job-count></span>${link('#tasks/all',tr('tasks')+' →')}</header><div data-home-jobs></div></section></aside></div>`;
 }
 function routeFor(key){const work=snapshot?.domains?.[key]?.latestWork;return work?.href||routes[key];}
 function openDomain(key){const href=routeFor(key);if(!href)return;const [category,...tail]=href.replace(/^#/,'').split('/');navigate(category,tail.join('/'));}
 function paintDeck(state){
  if(!root)return;
  root.dataset.homeDeckMode=state.mode;root.dataset.homeActive=state.key;
  for(const [i,card] of [...root.querySelectorAll('[data-home-card]')].entries()){
   const active=i===state.index;
   card.classList.toggle('is-active',active);card.classList.toggle('is-selected',active&&state.mode==='selected');card.classList.toggle('is-auto',active&&state.mode==='auto'&&!state.reducedMotion);card.classList.toggle('is-paused',state.paused);card.setAttribute('aria-expanded',String(active));
   card.querySelector('[data-home-open]').tabIndex=active?0:-1;card.querySelector('.home-domain-full').setAttribute('aria-hidden',String(!active));
   if(active){const bar=card.querySelector('.home-domain-timer');bar.style.animation='none';card.style.setProperty('--home-remaining',state.remaining+'ms');card.style.setProperty('--home-timer-from',String(state.progress));void bar.offsetWidth;bar.style.animation='';}
  }
  for(const [i,dot] of [...root.querySelectorAll('[data-home-dot]')].entries())dot.setAttribute('aria-pressed',String(i===state.index));
  root.querySelector('[data-home-cycle-hint]').textContent=tr(state.reducedMotion?'reduced':state.mode==='selected'?'selected':state.paused?'paused':'auto');
 }
 function paintCards(){
  for(const key of domains){
   const domain=snapshot.domains?.[key]||{},work=domain.latestWork;
   const title=key==='civitai'?(snapshot.featured.items.length?snapshot.featured.items.length+' · '+tr('featured'):tr('curate')):work?.title||tr('newWork');
   html(`[data-home-mini="${key}"]`,esc(title));html(`[data-home-summary="${key}"]`,esc(title));
   const meta=[];
   if(work?.updatedAt&&stamp(work))meta.push(when(work.updatedAt));
   if(domain.count!==null&&domain.count!==undefined)meta.push(`${domain.count} ${tr('saved')}`);
   if(key==='character'&&domain.approvedCount!=null)meta.push(`${domain.approvedCount} ${tr('approved')}`);
   if(work?.model&&!/^[a-z0-9-]{30,}$/i.test(work.model))meta.push(work.model.replace(/^.*[\\/]/,'').replace(/\.safetensors$/,''));
   html(`[data-home-mini-meta="${key}"]`,esc(meta[0]||''));html(`[data-home-meta="${key}"]`,meta.slice(0,3).map(value=>`<span>${esc(value)}</span>`).join(''));
   html(`[data-home-open-label="${key}"]`,esc(work?tr('openWork'):key==='sound'&&work?.kind==='voice'?tr('openVoice'):tr(labels[key])));
   const job=snapshot.jobs.find(row=>{const type=String(row.route||row.action||row.type||row.kind||row.domain||'');return key==='sound'?/music|voice|audio/i.test(type):key==='direct'?/director|influencer|film/i.test(type):new RegExp(key,'i').test(type);});
   const progress=root.querySelector(`[data-home-card-progress="${key}"]`),value=pct(job);progress.hidden=value===null;progress.style.setProperty('--home-progress',String((value||0)/100));
  }
  const character=snapshot.domains?.character||{},total=7,filled=Math.min(6,character.approvedCount||0);
  html('[data-home-character-art]',Array.from({length:total},(_,i)=>`<span class="${i<filled?'is-approved':''}">${i<filled?'<img class="home-reference-avatar" src="/public/home/home-reference-person.svg" alt="">':''}</span>`).join(''));
 }
 function paintMedia(){html('[data-home-results]',snapshot.assets.length?snapshot.assets.slice(0,8).map(row=>`<button type="button" class="home-result-card" data-home-asset="${esc(row.id)}" data-home-media="${esc(row.mediaType)}" title="${esc(row.name||row.file)}" aria-label="${esc(row.name||row.file)}">${row.mediaType==='audio'?renderIcon('music',{size:32}):`<img src="${esc(thumbnail(row))}" alt="" loading="lazy" decoding="async">`}${row.mediaType==='video'?`<span class="home-result-badge">▶ ${esc(duration(row.durationSeconds||row.duration))}</span>`:row.mediaType==='audio'?`<span class="home-result-badge">${tr('audio')}</span>`:''}<span class="home-result-title">${esc(row.name||row.file)}</span></button>`).join(''):empty('assets','empty'));}
 function paintProviders(){
  html('[data-home-providers]',snapshot.synavique.providers.map(provider=>`<a class="home-provider" data-provider="${provider.id}" href="#settings/ai-connections" title="${esc(provider.usageLabel||tr('usageUnknown'))}"><span class="home-provider-avatar">${provider.id==='codex'?'Cx':'Cl'}</span><span class="home-provider-name">${provider.label}</span><span class="home-provider-status">${tr(provider.connected===true?'connected':provider.connected===false?'notConnected':'unknown')}</span><span class="home-usage-bar"><i style="width:${provider.remainingPercent??0}%"></i></span><span class="home-usage-value">${provider.remainingPercent===null?'—':Math.round(provider.remainingPercent)+'%'}</span></a>`).join(''));
  const room=root.querySelector('[data-home-room]');room.textContent=snapshot.synavique.latestRoom?.title||tr('openWork');room.title=room.textContent;room.href=snapshot.synavique.latestRoom?'#synavique/chat?'+new URLSearchParams({room:snapshot.synavique.latestRoom.id}):'#synavique/chat';
 }
 function paintEnvironment(){
  const env=snapshot.environment,resource=snapshot.resource,nativeStopped=env?.runtimeChecked===true&&(!env.runtime||env.runtime.state==='stopped'),online=env?.status==='running'||env?.connected&&!(nativeStopped&&env.ownership==='internal'),confirmedStopped=nativeStopped&&!online,used=resource?.vramUsedGB,total=resource?.vramTotalGB;
  const memory=used!=null&&total>0?`VRAM ${used.toFixed(1)} / ${total.toFixed(1)} GiB`:'VRAM —';
  const elapsed=env?.startedAt?Math.max(0,Math.floor((Date.now()-Date.parse(env.startedAt))/60000)):0;
  html('[data-home-environment]',env?`<div class="home-environment-box"><div class="home-environment-title"><span class="home-status-dot${online?' is-online':''}"></span><strong title="${esc(env.name)}">${esc(env.name)}</strong><small>${tr(online?'running':confirmedStopped?'stopped':'unknown')}${online&&elapsed?' · '+(elapsed>=60?Math.floor(elapsed/60)+'h ':'')+elapsed%60+'m':''}</small></div><div class="home-vram-bar" aria-label="${esc(memory)}"><i style="width:${total>0?Math.min(100,used/total*100):0}%"></i></div><div class="home-environment-footer"><span>${memory}</span>${['remote','external'].includes(env.type)?link('#comfy/launcher',tr('manage')):online?env.owned?`<button type="button" data-home-env="restart"${busy?' disabled':''}>${tr('restart')}</button><button type="button" data-home-env="stop"${busy?' disabled':''}>${tr('stop')}</button>`:link('#comfy/launcher',tr('manage')):confirmedStopped?`<button type="button" data-home-env="start"${busy?' disabled':''}>${tr('start')}</button>`:link('#comfy/launcher',tr('manage'))}</div></div>`:empty('environments','unknown'));
 }
 function paintFeatured(){
  const items=snapshot.featured.items.filter(item=>item.previewUrl);
  html('[data-home-featured]',items.length?`<div class="home-featured-grid">${items.map(item=>`<a class="home-featured" href="#civitai/curate?image=${item.id}" title="${esc(item.username)}" aria-label="Civitai · ${esc(item.username||item.id)}"><img src="${esc(item.previewUrl)}" alt="" loading="lazy" decoding="async"></a>`).join('')}</div>`:empty('featured','noFeatured'));
  const count=root.querySelector('[data-home-featured-count]');count.hidden=!items.length;count.textContent=String(items.length);
  root.querySelector('[data-home-featured-caption]').textContent=tr('cachedFeatured')+(snapshot.featured.updatedAt?' · '+when(snapshot.featured.updatedAt):'');
 }
 function paintJobs(){
  const queue=root.querySelector('[data-home-queue]');queue.hidden=!snapshot.jobs.length;
  root.querySelector('[data-home-job-count]').textContent=String(snapshot.jobs.length);
  html('[data-home-jobs]',snapshot.jobs.map(job=>{const value=pct(job);return `<a class="home-job" href="#tasks/all?id=${encodeURIComponent(job.id)}"><span class="home-status-dot"></span><span class="home-job-title">${esc(job[getLocale()==='ko'?'titleKo':'titleEn']||job.titleEn||job.titleKo||job.target||job.id)}</span><small>${value!==null?Math.floor(value)+'%':job.status==='queued'?tr('waiting'):tr('running')}</small></a>${value!==null?`<div class="home-job-track"><i style="width:${value}%"></i></div>`:''}`;}).join(''));
 }
 function paint(value){if(!root)return;snapshot=value;paintCards();paintMedia();paintProviders();paintEnvironment();paintFeatured();paintJobs();
  if(deck&&!deckTouched&&deck.getState().reducedMotion&&deck.getState().mode==='auto'){
   const latest=domains.map((key,index)=>({index,time:stamp(value.domains?.[key]?.latestWork)})).sort((a,b)=>b.time-a.time)[0];
   if(latest?.time&&latest.index!==deck.getState().index){deck.select(latest.index);deck.resume();}
  }
  const notice=root.querySelector('[data-home-notice]'),available=homeAppUpdateState(value.updates)==='available';notice.hidden=!available;if(available)html('[data-home-notice]',link('#settings/updates',tr('update'),'home-notice'));
  root.dataset.homeState=value.loading.length?'loading':Object.keys(value.errors).length?'partial':'ready';
 }
 function showError(message){const node=root?.querySelector('[data-home-action-error]');if(node){node.textContent=message;node.hidden=!message;}}
 function click(event){
  if(event.target.closest('[data-home-card],[data-home-dot]'))deckTouched=true;
  const asset=event.target.closest('[data-home-asset]');if(asset)openMedia?.(asset.dataset.homeAsset,{mediaType:asset.dataset.homeMedia});
  if(event.target.closest('[data-home-refresh]'))void data.refresh();
  const button=event.target.closest('[data-home-env]');if(button&&snapshot?.environment&&!busy){busy=true;showError('');paintEnvironment();void actions.executeEnvironment(button.dataset.homeEnv,snapshot.environment).finally(()=>{busy=false;if(root)paintEnvironment();});}
 }
 function submit(event){if(!event.target.matches('[data-home-chat]'))return;event.preventDefault();const input=event.target.querySelector('input'),target=event.target.querySelector('select').value;if(input.value.trim())actions.openChatDraft(input.value.trim(),target,snapshot?.synavique.latestRoom?.id||'');}
 // A first visit with nothing registered gets the welcome conversation
 // instead of an empty dashboard; it hands over to the dashboard when done.
 function mount(element){
  unmount();const token=++mountToken;
  void readFirstRun(fetcher).then(first=>{
   if(token!==mountToken||!element.isConnected)return;
   if(!first){mountDashboard(element);return;}
   firstRun=createHomeFirstRun({fetcher,onDone:()=>{firstRun=null;if(token===mountToken&&element.isConnected)mountDashboard(element);}});firstRun.mount(element);
  });
 }
 function mountDashboard(element){root=element;rendered.clear();root.innerHTML=render();root.addEventListener('click',click);root.addEventListener('submit',submit);
  actions=createHomeDashboardActions({navigate,fetcher,onRefresh:()=>data.refresh(),onError:showError});
  data=createHomeDashboardData({fetcher,storage,onChange:paint});
  deck=createHomeDeck({root,onOpen:openDomain,onChange:paintDeck});deck.start();void data.start();
  // Only refresh lightweight existing summaries while Home is visible. The
  // loader aborts/stales old replies; live input/card DOM never gets replaced.
  refreshTimer=setInterval(()=>{if(root&&!root.ownerDocument.hidden&&!busy)void data.refreshLive();},3000);
 }
 function unmount(){mountToken++;firstRun?.close();firstRun=null;clearInterval(refreshTimer);refreshTimer=null;deck?.dispose();deck=null;data?.stop();data=null;actions?.dispose();actions=null;if(root){root.removeEventListener('click',click);root.removeEventListener('submit',submit);}root=null;snapshot=null;rendered.clear();busy=false;deckTouched=false;}
 return {render,mount,unmount};
}
