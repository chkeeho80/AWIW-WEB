import { registerMessages, t, getLocale } from './i18n.js';

// Home's first-run conversation. Each step asks one thing, waits for the
// person, then folds into a quiet line above. Every number shown is read from
// the app: found folders, registered sources and live indexing progress.
registerMessages('homeFirstRun', {
 en: {
  hello:'Welcome.', bringQ:'Shall we bring in what you already have?',
  bringSub:'Models, LoRAs and pictures you already have become assets here as they are. Files stay where they are; the app only remembers the place.',
  scan:'Look in the usual places', pick:'Choose a folder', none:'I have nothing yet', skip:'Look around on my own',
  scanning:'Looking in the usual places', scanningSub:'Drives, Documents, Desktop and Downloads, two folders deep.',
  inspecting:'Looking at the folder', found1:'Found it here.', foundN:'Found {n} places.', foundNone:'Nothing in the usual places yet.',
  pickSub:'Keep only the ones to bring in. You can add or remove folders later in Library.',
  bringGo:'Bring in the chosen ones', pickMore:'Choose another folder', tryPick:'Choose a folder myself', noneGo:'Start without', picking:'Waiting for the folder window…',
  cancelled:'No folder chosen.', topFound:'Most found', other:'Found', registered:'Already in the app', models:'Models', loras:'LoRAs', images:'Pictures', more:'+',
  appModels:'Models folder', appImages:'Pictures folder', appFolder:'Chosen folder',
  pouring:'Bringing them in', pourSub:'Names and previews from Civitai are matched quietly in the background. Quick matches show as unverified until the full check.',
  broughtN:'{n} assets are coming in.', keepGoing:'The rest keeps coming in the background. Progress stays at the top.',
  q_bring:'Bring in what you have?', q_found:'Found folders', q_pour:'Bring in', a_none:'Nothing yet', a_n:'{n} places', a_assets:'{n} assets',
  syncing:'Matching Civitai', synced:'Civitai matched', indexing:'Bringing in', preparing:'Making previews', home:'Go to Home', nextSoon:'From here: the engine, the Civitai key, an AI partner and your first picture.',
  error:'Something went wrong: {message}', retry:'Try again',
 },
 ko: {
  hello:'어서 오세요.', bringQ:'이미 가진 것부터 데려올까요?',
  bringSub:'쓰던 모델과 LoRA, 만든 그림이 있다면 그대로 이 앱의 자산이 돼요. 파일은 옮기지 않고 자리만 기억해요.',
  scan:'자주 쓰는 곳 살펴보기', pick:'폴더 직접 고르기', none:'가진 게 없어요', skip:'혼자 둘러볼게요',
  scanning:'자주 쓰는 곳을 살펴보는 중이에요', scanningSub:'드라이브와 문서·바탕화면·다운로드 폴더를 두 단계 안쪽까지 봐요.',
  inspecting:'고른 폴더를 살펴보는 중이에요', found1:'여기서 찾았어요.', foundN:'{n}곳에서 찾았어요.', foundNone:'자주 쓰는 곳에는 아직 아무것도 없네요.',
  pickSub:'데려올 곳만 남겨 주세요. 언제든 라이브러리에서 더하거나 뺄 수 있어요.',
  bringGo:'고른 곳 데려오기', pickMore:'다른 폴더도 고르기', tryPick:'폴더 직접 고를게요', noneGo:'없이 시작할게요', picking:'폴더 고르는 창을 기다리는 중…',
  cancelled:'폴더를 고르지 않았어요.', topFound:'가장 많이 찾은 곳', other:'찾은 곳', registered:'이미 앱에 있음', models:'모델', loras:'LoRA', images:'그림', more:'+',
  appModels:'모델 폴더', appImages:'그림 폴더', appFolder:'고른 폴더',
  pouring:'데려오는 중이에요', pourSub:'Civitai에서 이름과 미리보기를 맞추는 일은 뒤에서 조용히 해요. 빠르게 찾은 것은 전체 확인 전까지 "확인 전"으로 보여요.',
  broughtN:'자산 {n}개가 들어오고 있어요.', keepGoing:'나머지는 뒤에서 계속 데려와요. 진행은 위쪽에 계속 보여요.',
  q_bring:'이미 가진 것부터 데려올까요?', q_found:'찾은 곳', q_pour:'데려오기', a_none:'없음', a_n:'{n}곳', a_assets:'자산 {n}개',
  syncing:'Civitai 맞추는 중', synced:'Civitai 맞춤', indexing:'데려오는 중', preparing:'미리보기 만드는 중', home:'홈으로 가기', nextSoon:'이어서 엔진, Civitai 키, 도와줄 AI, 첫 그림 순서로 갖춰요.',
  error:'문제가 생겼어요: {message}', retry:'다시 해 볼게요',
 },
});
const tr=(key,vars)=>t('homeFirstRun.'+key,vars);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=value=>Number(value||0).toLocaleString(getLocale()==='ko'?'ko-KR':'en-US');
class Stop extends Error {}

export function createHomeFirstRun({fetcher=(...args)=>fetch(...args),onDone=()=>{},reducedMotion=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches}={}){
 let root=null,now=null,past=null,pills=null,stage=null,run=0,poll=null;
 const live={sources:new Set(),progress:[]};
 const api=async(path,{method='GET',body}={})=>{
  const response=await fetcher(path,{method,cache:'no-store',headers:method==='GET'?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data?.error?.message||data?.message||response.statusText);
  return data;
 };
 const guard=token=>{if(token!==run||!root)throw new Stop();};
 const sleep=(ms,token)=>new Promise((ok,no)=>setTimeout(()=>token===run&&root?ok():no(new Stop()),reducedMotion()?Math.min(ms,120):ms));

 // A line lands one character at a time and resolves after the last one.
 async function say(text,size,token,into=now){
  const p=document.createElement('p');p.className='hfr-say '+size;
  if(reducedMotion())p.textContent=text;
  else p.innerHTML=[...text].map((c,j)=>`<span class="hfr-ch" style="animation-delay:${j*34}ms">${c===' '?'&nbsp;':esc(c)}</span>`).join('');
  into.appendChild(p);await sleep(text.length*34+380,token);return p;
 }
 function sub(text){const p=document.createElement('p');p.className='hfr-sub';p.textContent=text;now.appendChild(p);return p;}
 // Buttons resolve with the chosen key; nothing moves on until the person picks.
 function choose(list,token){
  return new Promise((ok,no)=>{const box=document.createElement('div');box.className='hfr-acts';
   box.innerHTML=list.map(([key,label,cls],i)=>`<button type="button" class="hfr-btn ${cls||''}" data-hfr-k="${key}" style="animation-delay:${i*80}ms">${esc(label)}</button>`).join('');
   box.addEventListener('click',event=>{const button=event.target.closest('[data-hfr-k]');if(!button)return;if(token!==run)return no(new Stop());box.remove();ok({key:button.dataset.hfrK,label:button.textContent});});
   now.appendChild(box);box.querySelector('button')?.focus({preventScroll:true});});
 }
 // The finished exchange folds into one quiet line above.
 async function settle(question,answer,token){
  now.classList.add('is-leaving');await sleep(380,token);
  const line=document.createElement('div');line.className='hfr-past-line';line.innerHTML=`<span>${esc(question)}</span>${answer?`<em>→ ${esc(answer)}</em>`:''}`;past.appendChild(line);
  while(past.children.length>3)past.firstChild.remove();
  now.innerHTML='';now.classList.remove('is-leaving');
 }
 function busy(on){stage?.classList.toggle('is-busy',on);}

 function renderPills(){
  if(!pills)return;
  const mine=live.progress.filter(item=>live.sources.has(item.sourceId));
  const out=[];
  const indexing=mine.filter(item=>item.status==='running'||item.phase&&!['complete','idle'].includes(item.phase));
  if(indexing.length){const done=indexing.reduce((n,item)=>n+Number(item.indexed||0),0),total=indexing.reduce((n,item)=>n+Number(item.total||item.discovered||0),0);
   const listed=total>0&&done>=total;out.push(`<span class="hfr-pill"><i class="hfr-dot run"></i>${esc(tr(listed?'preparing':'indexing'))}${listed?'':` <b>${num(done)}${total?' / '+num(total):''}</b>`}</span>`);}
  const sync=mine.map(item=>item.civitaiSync).filter(value=>value?.enabled);
  if(sync.length){const total=sync.reduce((n,s)=>n+Number(s.total||0),0),quick=sync.reduce((n,s)=>n+Number(s.quickChecked||0),0),done=sync.reduce((n,s)=>n+Number(s.completed||0),0);
   const finished=total>0&&done>=total;out.push(`<span class="hfr-pill"><i class="hfr-dot ${finished?'ok':'run'}"></i>${esc(tr(finished?'synced':'syncing'))}${total&&!finished?` <b>${num(Math.max(quick,done))} / ${num(total)}</b>`:''}</span>`);}
  pills.innerHTML=out.join('');
 }
 async function refreshProgress(){try{live.progress=(await api('/api/assets/progress')).items||[];renderPills();}catch{ /* The next poll tries again. */ }}
 function startPolling(){if(poll)return;poll=setInterval(()=>{if(root&&!root.ownerDocument.hidden)void refreshProgress();},900);}

 // ---- scenes ----
 async function greet(token){
  await say(tr('hello'),'sm',token);
  await say(tr('bringQ'),'big',token);
  sub(tr('bringSub'));
  const choice=await choose([['scan',tr('scan'),'pri'],['pick',tr('pick')],['none',tr('none'),'ghost']],token);
  await settle(tr('q_bring'),choice.label,token);return choice.key;
 }
 async function scan(token){
  busy(true);
  await say(tr('scanning'),'mid',token);sub(tr('scanningSub'));
  now.insertAdjacentHTML('beforeend','<div class="hfr-scan"><i></i></div>');
  try{const result=await api('/api/asset-folders/discover');guard(token);return (result.items||[]).filter(item=>item.models&&!item.models.registered||item.images&&!item.images.registered);}
  finally{busy(false);}
 }
 async function pickFolder(token){
  const line=sub(tr('picking'));
  const result=await api('/api/directories/pick',{method:'POST',body:{}});guard(token);line.remove();
  if(!result?.path)return null;
  busy(true);
  try{const item=await api('/api/asset-folders/inspect?path='+encodeURIComponent(result.path));guard(token);return item;}
  finally{busy(false);}
 }
 const appName=item=>({'models-folder':tr('appModels'),'images-folder':tr('appImages'),folder:tr('appFolder')})[item.app]||item.app;
 function card(item,index){
  const tags=[];
  if(item.models){tags.push(`<span class="hfr-tag">${esc(tr('models'))} <b>${num(item.models.count-item.models.loras)}${item.models.partial?tr('more'):''}</b></span>`);if(item.models.loras)tags.push(`<span class="hfr-tag">${esc(tr('loras'))} <b>${num(item.models.loras)}</b></span>`);}
  if(item.images)tags.push(`<span class="hfr-tag">${esc(tr('images'))} <b>${num(item.images.count)}${item.images.partial?tr('more'):''}</b></span>`);
  const where=item.models?.path||item.images?.path||item.root;
  return `<button type="button" class="hfr-card is-on" data-hfr-card="${index}" aria-pressed="true" style="animation-delay:${index*140}ms"><svg aria-hidden="true"><rect style="animation-delay:${index*140}ms"/></svg>
   <span class="hfr-card-k"><span>${esc(index===0?tr('topFound'):tr('other'))}</span><span class="hfr-check">✓</span></span><strong>${esc(appName(item))}</strong><span class="hfr-path" title="${esc(where)}">${esc(where)}</span><span class="hfr-tags">${tags.join('')}</span></button>`;
 }
 async function pickFound(token,found){
  await say(found.length>1?tr('foundN',{n:found.length}):tr('found1'),'mid',token);
  sub(tr('pickSub'));
  const box=document.createElement('div');box.className='hfr-cards';now.appendChild(box);
  const paint=()=>{box.innerHTML=found.map(card).join('');};paint();
  box.addEventListener('click',event=>{const node=event.target.closest('[data-hfr-card]');if(!node)return;const on=!node.classList.contains('is-on');node.classList.toggle('is-on',on);node.setAttribute('aria-pressed',String(on));});
  await sleep(400,token);
  for(;;){
   const choice=await choose([['go',tr('bringGo'),'pri'],['more',tr('pickMore'),'ghost']],token);
   if(choice.key==='more'){const item=await pickFolder(token).catch(error=>{if(error instanceof Stop)throw error;sub(tr('error',{message:error.message}));return null;});
    if(item&&(item.models||item.images)){const keep=new Set([...box.querySelectorAll('.hfr-card:not(.is-on)')].map(node=>Number(node.dataset.hfrCard)));found.push(item);paint();for(const index of keep)box.querySelector(`[data-hfr-card="${index}"]`)?.classList.remove('is-on');}
    continue;}
   const chosen=[...box.querySelectorAll('.hfr-card.is-on')].map(node=>found[Number(node.dataset.hfrCard)]);
   if(chosen.length){await settle(tr('q_found'),tr('a_n',{n:chosen.length}),token);return chosen;}
  }
 }
 async function pour(token,chosen){
  await say(tr('pouring'),'mid',token);sub(tr('pourSub'));
  const modelPaths=chosen.map(item=>item.models).filter(value=>value&&!value.registered).map(value=>value.path);
  const imagePaths=chosen.map(item=>item.images).filter(value=>value&&!value.registered).map(value=>value.path);
  const expected={models:chosen.reduce((n,item)=>n+(item.models&&!item.models.registered?item.models.count-item.models.loras:0),0),loras:chosen.reduce((n,item)=>n+(item.models&&!item.models.registered?item.models.loras:0),0),images:chosen.reduce((n,item)=>n+(item.images&&!item.images.registered?item.images.count:0),0)};
  const keys=['models','loras','images'].filter(key=>expected[key]>0);
  const wrap=document.createElement('div');wrap.className='hfr-pour';
  wrap.innerHTML=`<div class="hfr-sink">${keys.map(key=>`<div class="hfr-count" data-hfr-count="${key}"><b>0</b><span>${esc(tr(key))}</span></div>`).join('')}</div>`;now.appendChild(wrap);
  const results=await Promise.all([
   modelPaths.length?api('/api/model-sources/batch',{method:'POST',body:{paths:modelPaths,autoSync:true}}):{items:[]},
   imagePaths.length?api('/api/gallery/sources/batch',{method:'POST',body:{paths:imagePaths}}):{items:[]},
  ]);guard(token);
  for(const result of results)for(const row of result.items||[])if(row.source?.id)live.sources.add(row.source.id);
  startPolling();
  // Counters follow the real index; chips fly in while it climbs.
  const started=Date.now(),shown={models:0,loras:0,images:0};
  for(let tick=0;Date.now()-started<9000;tick++){
   await refreshProgress();guard(token);
   const mine=live.progress.filter(item=>live.sources.has(item.sourceId));
   const modelIndexed=mine.filter(item=>item.kind==='models').reduce((n,item)=>n+Number(item.indexed||0),0);
   const imageIndexed=mine.filter(item=>item.kind==='gallery').reduce((n,item)=>n+Number(item.indexed||0),0);
   const loraShare=expected.models+expected.loras?expected.loras/(expected.models+expected.loras):0;
   const target={loras:Math.round(Math.min(modelIndexed,expected.models+expected.loras)*loraShare),images:imageIndexed};target.models=Math.min(modelIndexed,expected.models+expected.loras)-target.loras;
   for(const key of keys){const node=wrap.querySelector(`[data-hfr-count="${key}"]`);if(shown[key]!==target[key]){shown[key]=target[key];node.querySelector('b').textContent=num(target[key]);node.classList.remove('is-pop');void node.offsetWidth;node.classList.add('is-pop');if(!reducedMotion())fly(wrap,node,tr(key));}}
   const finished=mine.length&&mine.every(item=>['complete','idle','ready'].includes(item.status)||item.phase==='complete');
   if(finished&&tick>2)break;
   await sleep(700,token);
  }
  const total=shown.models+shown.loras+shown.images,expectedTotal=expected.models+expected.loras+expected.images;
  await say(tr('broughtN',{n:num(Math.max(total,expectedTotal))}),'mid',token);
  if(total<expectedTotal)sub(tr('keepGoing'));
  await sleep(1800,token);
  await settle(tr('q_pour'),tr('a_assets',{n:num(expectedTotal)}),token);
 }
 function fly(wrap,target,label){
  const chip=document.createElement('span');chip.className='hfr-fly';chip.textContent=label;
  const side=Math.random()<.5,box=wrap.getBoundingClientRect();
  chip.style.left=(side?0:Math.max(0,box.width-120))+'px';chip.style.top=Math.round(Math.random()*Math.max(0,box.height-24))+'px';wrap.appendChild(chip);
  requestAnimationFrame(()=>{const cell=target.getBoundingClientRect();chip.style.transform=`translate(${cell.left-box.left+30-parseFloat(chip.style.left)}px,${cell.top-box.top+20-parseFloat(chip.style.top)}px) scale(.6)`;chip.style.opacity='0';});
  setTimeout(()=>chip.remove(),1000);
 }
 async function finish(token,outcome){
  await say(tr('nextSoon'),'sm',token);
  await choose([['home',tr('home'),'pri']],token);
  await api('/api/onboarding/complete',{method:'POST',body:{outcome}});
  close();onDone();
 }

 async function main(){
  const token=++run;past.innerHTML='';now.innerHTML='';
  try{
   // A flow that already brought folders in resumes after that step.
   const saved=await api('/api/onboarding').catch(()=>null);guard(token);
   if(saved?.step==='assets'){await finish(token,'finished');return;}
   const how=await greet(token);
   if(how==='none'){await finish(token,'finished');return;}
   let found=[];
   if(how==='scan'){found=await scan(token);await settle(tr('scan'),found.length?tr('a_n',{n:found.length}):tr('a_none'),token);}
   if(how==='pick'||!found.length){
    if(how==='scan'){await say(tr('foundNone'),'mid',token);const next=await choose([['pick',tr('tryPick'),'pri'],['none',tr('noneGo'),'ghost']],token);await settle(tr('foundNone'),next.label,token);if(next.key==='none'){await finish(token,'finished');return;}}
    for(;;){const item=await pickFolder(token);if(item&&(item.models||item.images)){found=[item];break;}
     await say(tr('cancelled'),'mid',token);const next=await choose([['pick',tr('pick'),'pri'],['none',tr('noneGo'),'ghost']],token);await settle(tr('cancelled'),next.label,token);if(next.key==='none'){await finish(token,'finished');return;}}
   }
   const chosen=await pickFound(token,found);
   await pour(token,chosen);
   await mark('assets');
   await finish(token,'finished');
  }catch(error){
   if(error instanceof Stop)return;
   now.innerHTML='';await say(tr('error',{message:error.message}),'mid',token).catch(()=>{});
   const again=await choose([['retry',tr('retry'),'pri'],['skip',tr('skip'),'ghost']],token).catch(()=>null);
   if(again?.key==='retry')void main();else if(again)void skip();
  }
 }
 async function mark(step){try{await api('/api/onboarding/progress',{method:'POST',body:{step}});}catch{ /* The flow still goes on; only resuming is lost. */ }}
 async function skip(){run++;try{await api('/api/onboarding/complete',{method:'POST',body:{outcome:'skipped'}});}catch{ /* Home still opens; the flow returns next visit. */ }close();onDone();}
 function mount(element){
  root=element;
  root.innerHTML=`<section class="hfr" aria-label="${esc(tr('hello'))}"><div class="hfr-bg" aria-hidden="true"><i class="a"></i><i class="b"></i></div>
   <header class="hfr-bar"><span class="hfr-date">${esc(new Date().toLocaleDateString(getLocale(),{month:'long',day:'numeric',weekday:'long'}))}</span><span class="hfr-pills" data-hfr-pills aria-live="polite"></span><button type="button" class="hfr-skip" data-hfr-skip>${esc(tr('skip'))}</button></header>
   <div class="hfr-flow"><div class="hfr-past" data-hfr-past></div><div class="hfr-now" data-hfr-now aria-live="polite"></div></div></section>`;
  stage=root.querySelector('.hfr');now=root.querySelector('[data-hfr-now]');past=root.querySelector('[data-hfr-past]');pills=root.querySelector('[data-hfr-pills]');
  root.querySelector('[data-hfr-skip]').addEventListener('click',()=>void skip());
  void main();
 }
 function close(){run++;clearInterval(poll);poll=null;if(root)root.innerHTML='';root=now=past=pills=stage=null;live.sources.clear();}
 return {mount,close};
}

export async function readFirstRun(fetcher=(...args)=>fetch(...args)){
 try{const response=await fetcher('/api/onboarding',{cache:'no-store',headers:{Accept:'application/json'}});if(!response.ok)return false;return (await response.json()).firstRun===true;}
 catch{return false;}
}
