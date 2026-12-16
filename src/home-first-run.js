import { registerMessages, t, getLocale } from './i18n.js';
import { isMotionReduced } from './motion.js';
import { pictureChoice, pictureWriter, writerLabel, reviewLabel, reviewCues, showPictureReview } from './reminique-picture-review.js';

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
  syncing:'Matching Civitai', synced:'Civitai matched', indexing:'Bringing in', preparing:'Making previews', home:'Go to Home',
  error:'Something went wrong: {message}', retry:'Try again',
  goOn:'Next', later:'Later', a_ready:'Ready', a_preparing:'Preparing in the background', a_later:'Later', a_skip:'Skipped',
  q_engine:'Drawing engine', engineReady:'The drawing engine is ready.', engineReadySub:'The built-in ComfyUI on this PC does the drawing. Nothing to set up.',
  enginePreparing:'The drawing engine is still being prepared.', engineBgSub:'It keeps going in the background. Progress stays at the top.',
  engineQ:'Shall we prepare the drawing engine on this PC?', engineRetryQ:'Preparing the drawing engine stopped last time. Try again?',
  engineSub:'The built-in ComfyUI does the drawing. It needs about {gb} GB of free space and runs in the background while you go on.',
  enginePrepare:'Prepare it now', engineUnsupported:'The built-in engine cannot run on this PC.', engineUnsupportedSub:'You can connect your own ComfyUI later from the ComfyUI menu.',
  engineRun:'Preparing engine', engineDone:'Engine ready', engineStop:'Engine stopped',
  q_key:'Civitai key', keyQ:'Do you have a Civitai API key?', keySub:'With a key, model names and previews are found and downloads start right away. Make one at civitai.com › Account settings › API keys.',
  keyField:'Civitai API key', keySave:'Check and save', keyChecking:'Checking the key with Civitai…', keyOk:'Civitai accepted the key.', keyOkUser:'Civitai accepted the key · {name}',
  keyBad:'Civitai did not accept this key. Copy it again and paste it here.', keyUnreached:'Saved. Civitai could not be reached now, so the key is checked later.', keyEmpty:'Paste the key first.',
  keySavedBad:'The saved key was not accepted. Paste a new one?', keyEnv:'The key comes from an environment variable, so change it there.',
  a_keyOk:'Accepted', a_keySaved:'Saved, check later',
  q_ai:'AI partner', aiQ:'A paid AI connected on this PC will help.', aiSub:'It polishes prompts, plans scenes and suggests models. With several, Claude answers first, then Codex, then the rest.',
  aiQLocal:'The small AI on this PC will help.', aiLocalSub:'If you sign in to a paid AI such as Claude or Codex on this PC, it answers first.',
  aiQNone:'No AI is here to help yet.', aiNoneSub:'Download the small AI and it helps right on this PC. Paid AIs such as Codex or Claude join on their own once installed and signed in, and answer first. Everything else works without AI.',
  aiFirst:'Paid AI · answers first', aiLinked:'Paid AI · connected', aiLocal:'On this PC', aiLocalBackup:'On this PC · backup', aiSmall:'Small AI', aiLocalReady:'Ready', aiLocalNeed:'About {gb} GB download', aiLocalBusy:'Downloading', aiLocalNo:'Not available on this PC',
  aiPrepare:'Download the small AI ({gb} GB)', aiPrepareToo:'Also download the small AI ({gb} GB)', aiWithout:'Go on without AI', a_aiPaid:'{name} first · {n} connected', a_aiNone:'No AI', aiRun:'Preparing small AI', aiDone:'Small AI ready',
  a_aiLocal:'Small AI downloading', a_aiReady:'Small AI ready',
  setupDone:'The basics are set.',
  q_pic:'First picture', q_model:'Model', picQ:'What would you like to make?', picSub:'Describe a scene in a sentence or two. {name} writes the prompt and picks a model that suits it.',
  picSubNone:'Describe a scene in a sentence or two. Without an AI, the default model draws your words as they are.',
  picField:'The picture you want', picAsk:'Let the AI pick', picNext:'Next', picIdea1:'A man drinking coffee by a sunny window in the morning', picIdea2:'A rainy night alley glowing with neon', picIdea3:'An old movie poster that reads "AWIW"',
  picThinking:'{name} · writing the prompt and picking a model…', picPicked:'This is how I would draw it.', picPickedNone:'The default model draws it.',
  picRec:'Recommended', picHave:'On this PC', picNeed:'About {gb} GB download', picUnknown:'Not checked',
  descZit:'Fast (8 steps). Photoreal people and everyday scenes.', descKrea:'Stylised looks, mood and cinematic light.', descMoss:'Lettering in the picture, posters and designed layouts.',
  licFree:'Commercial use OK · Apache 2.0', licKrea:'Commercial use only under $1M yearly revenue',
  picPrompt:'Prompt', shape_square:'Square', shape_portrait:'Portrait', shape_landscape:'Landscape', picDraw:'Draw it', picDrawDl:'Download and draw ({gb} GB)',
  picDl:'Downloading {model}', picGen:'Drawing', picLoad:'the model loads first, which can take a minute or two', picSave:'Saving to Assets', picLeave:'Go Home without waiting', picBg:'It keeps going in the background and saves to Assets when done.',
  picDone:'Your first picture is here. It is saved in Assets.', picOpen:'See it in Assets', picFail:'The picture could not be made: {message}',
  picNoEngine:'The first picture needs the drawing engine.', picEngineWait:'It is being prepared now. This step goes on by itself once it is ready.', picEngineLater:'Prepare the engine later from the ComfyUI menu and make pictures from Create.',
  a_picLeft:'Making in the background', a_picDone:'Saved',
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
  syncing:'Civitai 맞추는 중', synced:'Civitai 맞춤', indexing:'데려오는 중', preparing:'미리보기 만드는 중', home:'홈으로 가기',
  error:'문제가 생겼어요: {message}', retry:'다시 해 볼게요',
  goOn:'다음으로', later:'나중에', a_ready:'준비됨', a_preparing:'뒤에서 준비 중', a_later:'나중에', a_skip:'건너뜀',
  q_engine:'그림 그릴 엔진', engineReady:'그림 그릴 엔진은 준비돼 있어요.', engineReadySub:'이 PC의 내장 ComfyUI가 그림을 그려요. 따로 할 일은 없어요.',
  enginePreparing:'그림 그릴 엔진을 아직 준비하고 있어요.', engineBgSub:'뒤에서 계속 준비해요. 진행은 위쪽에 보여요.',
  engineQ:'이 PC에 그림 그릴 엔진을 준비해 둘까요?', engineRetryQ:'지난번에 엔진 준비가 멈췄어요. 다시 해 볼까요?',
  engineSub:'내장 ComfyUI가 그림을 그려요. 빈 공간이 {gb}GB쯤 필요하고, 준비는 뒤에서 하니 다음 단계를 계속할 수 있어요.',
  enginePrepare:'지금 준비하기', engineUnsupported:'이 PC에서는 내장 엔진을 쓸 수 없어요.', engineUnsupportedSub:'나중에 ComfyUI 메뉴에서 가진 ComfyUI를 연결할 수 있어요.',
  engineRun:'엔진 준비 중', engineDone:'엔진 준비됨', engineStop:'엔진 준비 멈춤',
  q_key:'Civitai 키', keyQ:'Civitai API 키가 있으세요?', keySub:'키가 있으면 모델 이름과 미리보기를 찾고, 내려받기도 바로 돼요. civitai.com › 계정 설정 › API Keys에서 만들 수 있어요.',
  keyField:'Civitai API 키', keySave:'확인하고 저장', keyChecking:'Civitai에 키를 확인하는 중…', keyOk:'Civitai가 키를 확인해 줬어요.', keyOkUser:'Civitai가 키를 확인해 줬어요 · {name}',
  keyBad:'Civitai가 이 키를 받지 않았어요. 키를 다시 복사해서 붙여 주세요.', keyUnreached:'저장했어요. 지금은 Civitai에 닿지 않아 확인은 나중에 해요.', keyEmpty:'키를 먼저 붙여 주세요.',
  keySavedBad:'저장된 키를 Civitai가 받지 않았어요. 새 키를 붙여 볼까요?', keyEnv:'키가 환경 변수에서 와서 그쪽에서 바꿔야 해요.',
  a_keyOk:'확인됨', a_keySaved:'저장, 확인은 나중에',
  q_ai:'도와줄 AI', aiQ:'이 PC에 연결된 유료 AI가 도와요.', aiSub:'프롬프트를 다듬고, 장면을 계획하고, 모델을 골라 줘요. 여러 개면 Claude, Codex, 그 밖의 순서로 먼저 써요.',
  aiQLocal:'이 PC의 작은 AI가 도와요.', aiLocalSub:'Claude나 Codex 같은 유료 AI에 이 PC에서 로그인하면 그쪽이 먼저 답해요.',
  aiQNone:'아직 도와줄 AI가 없어요.', aiNoneSub:'작은 AI를 내려받으면 이 PC에서 바로 도와요. Codex, Claude 같은 유료 AI는 설치하고 로그인하면 저절로 이어지고 먼저 답해요. AI가 없어도 다른 기능은 그대로 써요.',
  aiFirst:'유료 AI · 먼저 답함', aiLinked:'유료 AI · 연결됨', aiLocal:'이 PC', aiLocalBackup:'이 PC · 예비', aiSmall:'작은 AI', aiLocalReady:'준비됨', aiLocalNeed:'약 {gb}GB 내려받기', aiLocalBusy:'내려받는 중', aiLocalNo:'이 PC에서는 쓸 수 없어요',
  aiPrepare:'작은 AI 내려받기 ({gb}GB)', aiPrepareToo:'작은 AI도 내려받기 ({gb}GB)', aiWithout:'AI 없이 할게요', a_aiPaid:'{name} 먼저 · {n}개 연결', a_aiNone:'AI 없음', aiRun:'작은 AI 준비 중', aiDone:'작은 AI 준비됨',
  a_aiLocal:'작은 AI 내려받는 중', a_aiReady:'작은 AI 준비됨',
  setupDone:'기본 준비를 마쳤어요.',
  q_pic:'첫 그림', q_model:'모델', picQ:'무엇을 만들어 보고 싶으세요?', picSub:'떠오르는 장면을 한두 문장으로 적어 주세요. {name}가 프롬프트를 쓰고 어울리는 모델을 골라요.',
  picSubNone:'떠오르는 장면을 한두 문장으로 적어 주세요. 도와줄 AI가 없어서 적은 문장 그대로 기본 모델이 그려요.',
  picField:'만들고 싶은 그림', picAsk:'AI에게 맡기기', picNext:'다음으로', picIdea1:'아침 햇살이 드는 창가에서 커피를 마시는 남자', picIdea2:'비 내리는 밤, 네온이 번지는 골목', picIdea3:'"AWIW"라고 적힌 오래된 영화 포스터',
  picThinking:'{name} · 프롬프트를 쓰고 모델을 고르는 중…', picPicked:'이렇게 그려 볼게요.', picPickedNone:'기본 모델로 그려 볼게요.',
  picRec:'추천', picHave:'이 PC에 있음', picNeed:'약 {gb}GB 내려받기', picUnknown:'확인 못 함',
  descZit:'빠르게(8단계) 그리는 사실적인 인물과 일상 장면', descKrea:'스타일과 분위기가 있는 그림, 영화 같은 빛', descMoss:'그림 속 글자, 포스터, 짜임새 있는 구성',
  licFree:'상업 이용 가능 · Apache 2.0', licKrea:'상업 이용은 연 매출 100만 달러 미만만',
  picPrompt:'프롬프트', shape_square:'정사각형', shape_portrait:'세로', shape_landscape:'가로', picDraw:'그리기', picDrawDl:'내려받고 그리기 ({gb}GB)',
  picDl:'{model} 내려받는 중', picGen:'그리는 중', picLoad:'모델을 처음 불러올 때는 1~2분쯤 걸려요', picSave:'자산에 저장하는 중', picLeave:'기다리지 않고 홈으로', picBg:'뒤에서 계속 만들고, 끝나면 자산에 저장해요.',
  picDone:'첫 그림이 나왔어요. 자산에 저장해 뒀어요.', picOpen:'자산에서 보기', picFail:'그림을 만들지 못했어요: {message}',
  picNoEngine:'첫 그림은 그림 그릴 엔진이 있어야 만들 수 있어요.', picEngineWait:'지금 준비하고 있어요. 준비되면 이 단계가 저절로 이어져요.', picEngineLater:'엔진은 나중에 ComfyUI 메뉴에서 준비하고, 그림은 만들기에서 그릴 수 있어요.',
  a_picLeft:'뒤에서 만드는 중', a_picDone:'저장됨',
 },
});
const tr=(key,vars)=>t('homeFirstRun.'+key,vars);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const gb=bytes=>(Number(bytes||0)/1e9).toLocaleString(getLocale()==='ko'?'ko-KR':'en-US',{maximumFractionDigits:1});
const STEPS=['assets','engine','civitai','ai','picture'];
const num=value=>Number(value||0).toLocaleString(getLocale()==='ko'?'ko-KR':'en-US');
class Stop extends Error {}

export function createHomeFirstRun({fetcher=(...args)=>fetch(...args),onDone=()=>{},reducedMotion=()=>isMotionReduced()}={}){
 let root=null,now=null,past=null,pills=null,stage=null,run=0,poll=null;
 const live={sources:new Set(),progress:[],engine:null,localAi:null,watchEngine:false,watchAi:false,slowTick:0};
 const api=async(path,{method='GET',body}={})=>{
  const response=await fetcher(path,{method,cache:'no-store',headers:method==='GET'?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(data?.error?.message||data?.message||response.statusText),{status:response.status,code:data?.error?.code||data?.code||''});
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
  const pct=(done,total)=>total>0?` <b>${Math.min(99,Math.floor(done/total*100))}%</b>`:'';
  if(live.watchEngine&&live.engine){const b=live.engine,state=b.status;
   if(state==='complete')out.push(`<span class="hfr-pill"><i class="hfr-dot ok"></i>${esc(tr('engineDone'))}</span>`);
   else if(['queued','running'].includes(state))out.push(`<span class="hfr-pill"><i class="hfr-dot run"></i>${esc(tr('engineRun'))}${b.progress?.mode==='determinate'?pct(b.progress.receivedBytes,b.progress.totalBytes):''}</span>`);
   else if(['failed','canceled','interrupted'].includes(state))out.push(`<span class="hfr-pill"><i class="hfr-dot"></i>${esc(tr('engineStop'))}</span>`);}
  if(live.watchAi&&live.localAi){const r=live.localAi,prep=r.preparation||{};
   if(r.ready)out.push(`<span class="hfr-pill"><i class="hfr-dot ok"></i>${esc(tr('aiDone'))}</span>`);
   else if(r.status==='preparing'||prep.status==='running')out.push(`<span class="hfr-pill"><i class="hfr-dot run"></i>${esc(tr('aiRun'))}${pct(prep.downloadedBytes,prep.totalBytes)}</span>`);}
  pills.innerHTML=out.join('');
 }
 async function refreshProgress(){
  try{live.progress=(await api('/api/assets/progress')).items||[];}catch{ /* The next poll tries again. */ }
  // Engine and local AI change slowly; read them every third tick.
  if(live.slowTick++%3===0){
   if(live.watchEngine)try{live.engine=(await api('/api/comfy/environments')).builtin||null;}catch{ /* Kept from the last read. */ }
   if(live.watchAi)try{live.localAi=(await api('/api/prompts/ai/status')).runtime||null;}catch{ /* Kept from the last read. */ }
  }
  renderPills();
 }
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
 // ---- engine, key and AI partner ----
 async function engine(token){
  const data=await api('/api/comfy/environments').catch(()=>null);guard(token);
  const builtin=data?.builtin||null,state=builtin?.status||'not-prepared';
  live.engine=builtin;
  if(state==='complete'){await say(tr('engineReady'),'mid',token);sub(tr('engineReadySub'));await sleep(1700,token);await settle(tr('q_engine'),tr('a_ready'),token);return;}
  if(['queued','running'].includes(state)){
   live.watchEngine=true;startPolling();renderPills();
   await say(tr('enginePreparing'),'mid',token);sub(tr('engineBgSub'));
   await choose([['next',tr('goOn'),'pri']],token);await settle(tr('q_engine'),tr('a_preparing'),token);return;}
  if(state==='unsupported'){
   await say(tr('engineUnsupported'),'mid',token);sub(tr('engineUnsupportedSub'));
   await choose([['next',tr('goOn'),'pri']],token);await settle(tr('q_engine'),tr('a_later'),token);return;}
  const setup=await api('/api/comfy/setup/managed').catch(()=>null);guard(token);
  const need=setup?.requirements?.minimumFreeBytes||0;
  await say(tr(['failed','canceled','interrupted'].includes(state)?'engineRetryQ':'engineQ'),'mid',token);
  if(need)sub(tr('engineSub',{gb:gb(need)}));
  const choice=await choose([['prepare',tr('enginePrepare'),'pri'],['later',tr('later'),'ghost']],token);
  if(choice.key==='prepare'){
   await api('/api/comfy/setup/managed/prepare-default',{method:'POST',body:{}});guard(token);
   live.watchEngine=true;live.slowTick=0;startPolling();void refreshProgress();
   await settle(tr('q_engine'),tr('a_preparing'),token);return;}
  await settle(tr('q_engine'),tr('a_later'),token);
 }

 // The key goes to the server, which keeps it and asks Civitai whose it is.
 async function checkKey(token){
  try{const result=await api('/api/civitai/check',{method:'POST',body:{}});guard(token);return {ok:true,username:result.username||''};}
  catch(error){if(error instanceof Stop)throw error;return {ok:false,invalid:error.code==='invalid-key'||error.status===400,message:error.message};}
 }
 function keyForm(token){
  return new Promise((ok,no)=>{
   const form=document.createElement('form');form.className='hfr-key';form.noValidate=true;
   form.innerHTML=`<label class="hfr-field"><span>${esc(tr('keyField'))}</span><input type="password" name="key" autocomplete="off" spellcheck="false" maxlength="200"></label>
    <div class="hfr-acts"><button type="submit" class="hfr-btn pri">${esc(tr('keySave'))}</button><button type="button" class="hfr-btn ghost" data-hfr-k="skip">${esc(tr('later'))}</button></div><p class="hfr-note" role="status"></p>`;
   const input=form.querySelector('input'),note=form.querySelector('.hfr-note');
   form.addEventListener('submit',event=>{event.preventDefault();if(token!==run)return no(new Stop());const value=input.value.trim();if(!value){note.textContent=tr('keyEmpty');input.focus();return;}ok({key:'save',value,form,note,input});});
   form.querySelector('[data-hfr-k=skip]').addEventListener('click',()=>{if(token!==run)return no(new Stop());ok({key:'skip',form});});
   now.appendChild(form);input.focus({preventScroll:true});
  });
 }
 async function civitaiKey(token){
  const settings=await api('/api/civitai/settings').catch(()=>null);guard(token);
  if(settings?.configured){
   const line=sub(tr('keyChecking'));const result=await checkKey(token);line.remove();
   if(result.ok){await say(result.username?tr('keyOkUser',{name:result.username}):tr('keyOk'),'mid',token);await sleep(1500,token);await settle(tr('q_key'),tr('a_keyOk'),token);return;}
   if(!result.invalid){await say(tr('keyUnreached'),'mid',token);await sleep(1800,token);await settle(tr('q_key'),tr('a_keySaved'),token);return;}
   if(settings.source==='environment'){await say(tr('keySavedBad'),'mid',token);sub(tr('keyEnv'));await choose([['next',tr('goOn'),'pri']],token);await settle(tr('q_key'),tr('a_later'),token);return;}
   await say(tr('keySavedBad'),'mid',token);
  }else{await say(tr('keyQ'),'mid',token);sub(tr('keySub'));}
  for(;;){
   const answer=await keyForm(token);
   if(answer.key==='skip'){await settle(tr('q_key'),tr('a_skip'),token);return;}
   const {form,note,input,value}=answer;form.classList.add('is-busy');note.textContent=tr('keyChecking');
   for(const node of form.querySelectorAll('button,input'))node.disabled=true;
   try{await api('/api/civitai/settings',{method:'POST',body:{apiKey:value}});}
   catch(error){if(error instanceof Stop)throw error;note.textContent=tr('error',{message:error.message});for(const node of form.querySelectorAll('button,input'))node.disabled=false;form.classList.remove('is-busy');continue;}
   guard(token);input.value='';
   const result=await checkKey(token);
   if(result.ok){form.remove();await say(result.username?tr('keyOkUser',{name:result.username}):tr('keyOk'),'mid',token);await sleep(1500,token);await settle(tr('q_key'),tr('a_keyOk'),token);return;}
   if(!result.invalid){form.remove();await say(tr('keyUnreached'),'mid',token);await sleep(1800,token);await settle(tr('q_key'),tr('a_keySaved'),token);return;}
   // A key Civitai refused is not kept.
   await api('/api/civitai/settings',{method:'POST',body:{apiKey:''}}).catch(()=>{});guard(token);
   form.remove();sub(tr('keyBad'));
  }
 }

 // The app's AI picker answers features: a signed-in paid AI first, else the small AI on this PC.
 async function partner(token){
  const brain=await api('/api/ai/brain?refresh=1').catch(()=>null);guard(token);
  const connected=brain?.connected||[],onPc=brain?.local||{},paidNames={claude:'Claude',codex:'Codex',grok:'Grok',gemini:'Gemini'};
  const supported=onPc.supported!==false,ready=onPc.ready===true,downloading=onPc.preparing===true,missing=Number(onPc.missingBytes||0);
  if(downloading){live.watchAi=true;startPolling();}
  const kind=connected.length?'paid':ready?'local':'none';
  await say(tr(kind==='paid'?'aiQ':kind==='local'?'aiQLocal':'aiQNone'),'mid',token);
  sub(tr(kind==='paid'?'aiSub':kind==='local'?'aiLocalSub':'aiNoneSub'));
  const box=document.createElement('div');box.className='hfr-cards';
  const cards=connected.map((id,index)=>`<div class="hfr-card is-on is-static"><svg aria-hidden="true"><rect/></svg><span class="hfr-card-k"><span>${esc(index===0?tr('aiFirst'):tr('aiLinked'))}</span><span class="hfr-check">✓</span></span><strong>${esc(paidNames[id]||id)}</strong></div>`);
  cards.push(`<div class="hfr-card is-static ${ready&&kind==='local'?'is-on':''}"><svg aria-hidden="true"><rect/></svg><span class="hfr-card-k"><span>${esc(tr(kind==='paid'?'aiLocalBackup':'aiLocal'))}</span>${ready?'<span class="hfr-check">✓</span>':''}</span><strong>${esc(tr('aiSmall'))}</strong><span class="hfr-tags"><span class="hfr-tag">${esc(!supported?tr('aiLocalNo'):ready?tr('aiLocalReady'):downloading?tr('aiLocalBusy'):tr('aiLocalNeed',{gb:gb(missing)}))}</span></span></div>`);
  box.innerHTML=cards.join('');now.appendChild(box);
  const answer=kind==='paid'?tr('a_aiPaid',{name:paidNames[connected[0]]||connected[0],n:connected.length}):kind==='local'?tr('a_aiReady'):downloading?tr('a_aiLocal'):tr('a_aiNone');
  if(ready||downloading||!supported||!missing){await choose([['next',tr('goOn'),'pri']],token);await settle(tr('q_ai'),answer,token);return;}
  const choice=await choose(kind==='paid'?[['next',tr('goOn'),'pri'],['local',tr('aiPrepareToo',{gb:gb(missing)})]]:[['local',tr('aiPrepare',{gb:gb(missing)}),'pri'],['next',tr('aiWithout'),'ghost']],token);
  if(choice.key==='local'){
   await api('/api/prompts/ai/runtime/prepare',{method:'POST',body:{}});guard(token);
   live.watchAi=true;live.slowTick=0;startPolling();void refreshProgress();
   await settle(tr('q_ai'),kind==='paid'?answer+' · '+tr('a_aiLocal'):tr('a_aiLocal'),token);return;}
  await settle(tr('q_ai'),answer,token);
 }

 // ---- first picture ----
 const ACTIVE_PIC=['downloading','generating','saving'];
 // Waits for the engine while it is being prepared; "later" ends the step.
 async function waitEngine(token){
  await say(tr('picNoEngine'),'mid',token);
  const preparing=['queued','running'].includes(live.engine?.status)||['queued','running'].includes((await api('/api/comfy/environments').catch(()=>null))?.builtin?.status);guard(token);
  if(!preparing){sub(tr('picEngineLater'));await choose([['next',tr('goOn'),'pri']],token);await settle(tr('q_pic'),tr('a_later'),token);return null;}
  sub(tr('picEngineWait'));live.watchEngine=true;startPolling();
  let left=false;const later=choose([['later',tr('later'),'ghost']],token).then(()=>{left=true;}).catch(()=>{});
  for(;;){
   await sleep(3000,token);if(left){await settle(tr('q_pic'),tr('a_later'),token);return null;}
   const state=await api('/api/first-picture').catch(()=>null);guard(token);
   if(state?.environment){now.innerHTML='';void later;return state;}
  }
 }
 function ideaForm(token,brain){
  return new Promise((ok,no)=>{
   const form=document.createElement('form');form.className='hfr-key hfr-idea';form.noValidate=true;
   const ideas=['picIdea1','picIdea2','picIdea3'].map(key=>tr(key));
   form.innerHTML=`<label class="hfr-field"><span>${esc(tr('picField'))}</span><textarea name="idea" rows="2" maxlength="600"></textarea></label>
    <div class="hfr-chips">${ideas.map(text=>`<button type="button" class="hfr-chip" data-hfr-idea="${esc(text)}">${esc(text)}</button>`).join('')}</div>
    <div class="hfr-acts"><button type="submit" class="hfr-btn pri">${esc(tr(brain.kind==='none'?'picNext':'picAsk'))}</button><button type="button" class="hfr-btn ghost" data-hfr-k="later">${esc(tr('later'))}</button></div><p class="hfr-note" role="status"></p>`;
   const input=form.querySelector('textarea'),note=form.querySelector('.hfr-note');
   form.addEventListener('click',event=>{const chip=event.target.closest('[data-hfr-idea]');if(!chip)return;input.value=chip.dataset.hfrIdea;input.focus();});
   input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();form.requestSubmit();}});
   form.addEventListener('submit',event=>{event.preventDefault();if(token!==run)return no(new Stop());const value=input.value.trim();if(!value){note.textContent=tr('picField');input.focus();return;}ok({key:'go',value,form,note});});
   form.querySelector('[data-hfr-k=later]').addEventListener('click',()=>{if(token!==run)return no(new Stop());ok({key:'later',form});});
   now.appendChild(form);input.focus({preventScroll:true});
  });
 }
 function modelCard(item,picked,option){
  const recommendation=option?.model===item.id?option.tag:item.id===picked?tr('picRec'):'';
  const have=item.owned===true,tag=have?tr('picHave'):item.owned===false?tr('picNeed',{gb:gb(item.missingBytes)}):tr('picUnknown');
  return `<button type="button" class="hfr-card ${item.id===picked?'is-on':''}" data-hfr-model="${esc(item.id)}" aria-pressed="${item.id===picked}"><svg aria-hidden="true"><rect/></svg>
   <span class="hfr-card-k"><span>${esc(recommendation)}</span><span class="hfr-check">✓</span></span><strong>${esc(item.name)}</strong><span class="hfr-desc">${esc(tr({'z-image-turbo':'descZit',krea2:'descKrea','moss-image':'descMoss'}[item.id]||'descZit'))}</span>
   <span class="hfr-tags"><span class="hfr-tag ${have?'is-ok':''}">${esc(tag)}</span><span class="hfr-tag">${esc(tr(item.license==='krea-community'?'licKrea':'licFree'))}</span></span></button>`;
 }
 async function picture(token){
  let state=await api('/api/first-picture').catch(()=>null);guard(token);
  if(state?.job&&ACTIVE_PIC.includes(state.job.status))return watchPicture(token,state.job,state.items||[]);
  if(!state?.environment){state=await waitEngine(token);if(!state)return;}
  const brain=await api('/api/ai/brain').catch(()=>({kind:'none'}));guard(token);
  await say(tr('picQ'),'mid',token);
  sub(getLocale()==='ko'?'떠오르는 장면을 적어 주세요. 그리기 전에 문장과 모델을 확인할 수 있어요.':
    'Describe a scene. You can review the prompt and model before drawing.');
  let suggestion=null,idea='';
  for(;;){
   const answer=await ideaForm(token,brain);
   if(answer.key==='later'){answer.form.remove();await settle(tr('q_pic'),tr('a_later'),token);return;}
   const {form,note,value}=answer;form.classList.add('is-busy');for(const node of form.querySelectorAll('button,textarea'))node.disabled=true;
   note.textContent=getLocale()==='ko'?'초안을 준비하고 있어요…':'Preparing your draft…';
   try{
    const body={idea:value,language:getLocale()==='ko'?'ko':'en'};
    suggestion=await api('/api/first-picture/suggest',{method:'POST',body});guard(token);
    if(suggestion.writerOffer){
     const offer=suggestion.writerOffer,{text,options}=pictureWriter(offer);
     form.querySelector('.hfr-chips')?.remove();
     form.querySelector('.hfr-acts')?.remove();
     note.textContent=text;
     const choices=options.map(({id,title,best})=>[id,title,best?'pri':'']);
     const pick=await choose([['later',tr('later'),'ghost'],...choices],token);guard(token);
     if(pick.key==='later'){form.remove();await settle(tr('q_pic'),tr('a_later'),token);return;}
     note.textContent=getLocale()==='ko'?'초안을 준비하고 있어요…':'Preparing your draft…';
     suggestion=await api('/api/first-picture/suggest',{method:'POST',body:{...body,writerChoice:{token:offer.token,id:pick.key}}});guard(token);
    }
    idea=value;form.remove();break;
   }
   catch(error){if(error instanceof Stop)throw error;form.remove();sub(tr('error',{message:error.message}));}
  }
  await settle(tr('q_pic'),idea,token);
  const items=suggestion.items||state.items||[];
  let picked=suggestion.model,shape=suggestion.shape||'square';
  await say(tr(suggestion.brain?.kind==='none'?'picPickedNone':'picPicked'),'mid',token);
  const writer=writerLabel(suggestion.brain);
  if(writer)sub(writer);
  if(suggestion.reason)sub(suggestion.reason);
  const option=pictureChoice(suggestion,items);
  const guidance=option && sub(option.reason);
  const box=document.createElement('div');box.className='hfr-cards';now.appendChild(box);
  const paint=()=>{box.innerHTML=items.map(item=>modelCard(item,picked,guidance?.hidden?null:option)).join('');};paint();
  const editor=document.createElement('div');editor.className='hfr-key hfr-prompt';
  editor.innerHTML=`<label class="hfr-field"><span>${esc(tr('picPrompt'))}</span><textarea rows="4" maxlength="4000"></textarea></label>
   <div class="hfr-shapes" role="group">${['square','portrait','landscape'].map(key=>`<button type="button" class="hfr-chip" data-hfr-shape="${key}" aria-pressed="${key===shape}">${esc(tr('shape_'+key))}</button>`).join('')}</div>`;
  const prompt=editor.querySelector('textarea');prompt.value=suggestion.prompt||idea;now.appendChild(editor);
  let usedSuggestion=false;
  const suggestedShape=suggestion.editSuggestions?.shape;
  if(suggestedShape||suggestion.editDefaults?.includes('shape')){
   const en=getLocale()==='en',hint=document.createElement(suggestedShape?'button':'small');
   hint.textContent=suggestedShape?(en?'Use my edit · ':'내 수정값 사용 · ')+tr('shape_'+suggestedShape):
    (en?'Framing from my edits':'내가 조정한 화면 비율 반영');
   if(suggestedShape){
    hint.type='button';hint.className='hfr-chip';
    hint.onclick=()=>{usedSuggestion=true;editor.querySelector('[data-hfr-shape="'+suggestedShape+'"]')?.click();};
    editor.addEventListener('click',event=>{
     const target=event.target.closest('[data-hfr-shape]');
     if(!usedSuggestion||!target)return;
     const selected=target.dataset.hfrShape===suggestedShape;
     hint.textContent=(selected?(en?'Selected':'제안 선택됨'):(en?'Apply again':'다시 적용'))+' · '+tr('shape_'+suggestedShape);
    });
   }
   editor.appendChild(hint);
  }
  if(guidance)prompt.addEventListener('input',()=>{
   const edited=prompt.value.trim()!==suggestion.prompt.trim();
   if(guidance.hidden!==edited){guidance.hidden=edited;paint();}
  });
  editor.addEventListener('click',event=>{const node=event.target.closest('[data-hfr-shape]');if(!node)return;shape=node.dataset.hfrShape;for(const other of editor.querySelectorAll('[data-hfr-shape]'))other.setAttribute('aria-pressed',String(other===node));});
  let actions=null;
  const drawLabel=()=>{const item=items.find(row=>row.id===picked);return item?.owned===false?tr('picDrawDl',{gb:gb(item.missingBytes)}):tr('picDraw');};
  box.addEventListener('click',event=>{const node=event.target.closest('[data-hfr-model]');if(!node)return;picked=node.dataset.hfrModel;paint();const button=actions?.querySelector('[data-hfr-k=draw]');if(button)button.textContent=drawLabel();});
  for(;;){
   const pending=choose([['draw',drawLabel(),'pri'],['later',tr('later'),'ghost']],token);
   actions=now.querySelector('.hfr-acts:last-child');
   const choice=await pending;
   if(choice.key==='later'){await settle(tr('q_pic'),tr('a_later'),token);return;}
   const text=prompt.value.trim();if(!text){prompt.focus();continue;}
   try{
    const job=await api('/api/first-picture/create',{method:'POST',body:{model:picked,prompt:text,shape,pictureReceipt:suggestion.pictureReceipt,reviewedPicks:usedSuggestion?['shape']:[],...(shape!==suggestion.shape?{editedFields:['shape']}:{})}});guard(token);
    await settle(tr('q_model'),items.find(row=>row.id===picked)?.name||picked,token);
    return watchPicture(token,job,items,reviewCues(suggestion,text!==suggestion.prompt.trim()));
   }catch(error){if(error instanceof Stop)throw error;sub(tr('error',{message:error.message}));}
  }
 }
 // Shows download, drawing and saving as they happen; leaving keeps the job going.
 async function watchPicture(token,job,items,intent){
  const name=items.find(row=>row.id===job.model)?.name||job.model;
  const bar=document.createElement('div');bar.className='hfr-prog';bar.innerHTML='<span class="hfr-prog-t"></span><i><b></b></i>';now.appendChild(bar);
  const label=bar.querySelector('.hfr-prog-t'),fill=bar.querySelector('b');
  let left=false;const leave=choose([['leave',tr('picLeave'),'ghost']],token).then(()=>{left=true;}).catch(()=>{});void leave;
  const paint=current=>{
   const d=current.download||{},p=current.progress||{};
   if(current.status==='downloading'){const pct=d.totalBytes?Math.min(100,d.completedBytes/d.totalBytes*100):0;label.textContent=`${tr('picDl',{model:name})} · ${gb(d.completedBytes)} / ${gb(d.totalBytes)}GB`;fill.style.width=pct+'%';}
   else if(current.status==='generating'){const pct=Number(p.percent||0);label.textContent=pct?`${tr('picGen')} · ${Math.round(pct)}%`:`${tr('picGen')} · ${tr('picLoad')}`;fill.style.width=pct+'%';}
   else if(current.status==='saving'){label.textContent=tr('picSave');fill.style.width='100%';}
   bar.classList.toggle('is-wait',current.status==='generating'&&!Number(p.percent||0));
  };
  paint(job);
  for(;;){
   if(left){now.innerHTML='';sub(tr('picBg'));await settle(tr('q_pic'),tr('a_picLeft'),token);return;}
   await sleep(1000,token);
   const current=(await api('/api/first-picture/job').catch(()=>null))?.job;guard(token);
   if(!current)continue;
   paint(current);
   if(current.status==='complete'){
    now.innerHTML='';
    const figure=document.createElement('figure');figure.className='hfr-pic';
    figure.innerHTML=`<img alt="" src="${esc(current.image?.url||'')}">${current.image?.assetUrl?`<figcaption><a href="${esc(current.image.assetUrl)}">${esc(tr('picOpen'))}</a></figcaption>`:''}`;
    now.appendChild(figure);
    if(current.review){
     const review=document.createElement('button');review.type='button';review.className='rp-launch';
     review.textContent='✧ '+reviewLabel(current.review);
     review.onclick=()=>showPictureReview(root,{...current,intent:job.id&&job.id===current.id?intent:undefined},fetcher);
     figure.appendChild(review);
    }
    await say(tr('picDone'),'mid',token);return 'shown';
   }
   if(['failed','stopped'].includes(current.status)){
    now.innerHTML='';await say(tr('picFail',{message:current.error||current.status}),'mid',token);
    const next=await choose([['retry',tr('retry'),'pri'],['later',tr('later'),'ghost']],token);
    await settle(tr('q_pic'),next.key==='later'?tr('a_later'):'',token);
    if(next.key==='retry')return picture(token);
    return;
   }
  }
 }

 function fly(wrap,target,label){
  const chip=document.createElement('span');chip.className='hfr-fly';chip.textContent=label;
  // Bounding boxes come back multiplied by the page zoom on large screens; positions are in the page's own pixels.
  const side=Math.random()<.5,box=wrap.getBoundingClientRect(),zoom=box.width/(wrap.clientWidth||box.width)||1,bw=box.width/zoom,bh=box.height/zoom;
  chip.style.left=(side?0:Math.max(0,bw-120))+'px';chip.style.top=Math.round(Math.random()*Math.max(0,bh-24))+'px';wrap.appendChild(chip);
  requestAnimationFrame(()=>{const cell=target.getBoundingClientRect();chip.style.transform=`translate(${(cell.left-box.left)/zoom+30-parseFloat(chip.style.left)}px,${(cell.top-box.top)/zoom+20-parseFloat(chip.style.top)}px) scale(.6)`;chip.style.opacity='0';});
  setTimeout(()=>chip.remove(),1000);
 }
 async function finish(token,outcome){
  await say(tr('setupDone'),'mid',token);
  await choose([['home',tr('home'),'pri']],token);
  await api('/api/onboarding/complete',{method:'POST',body:{outcome}});
  close();onDone();
 }

 async function main(){
  const token=++run;past.innerHTML='';now.innerHTML='';
  try{
   // A flow that already finished some steps resumes after the last one.
   const saved=await api('/api/onboarding').catch(()=>null);guard(token);
   const done=STEPS.indexOf(saved?.step);
   if(done<0){await assets(token);await mark('assets');}
   if(done<1){await engine(token);await mark('engine');}
   if(done<2){await civitaiKey(token);await mark('civitai');}
   if(done<3){await partner(token);await mark('ai');}
   if(done<4){await picture(token);await mark('picture');}
   await finish(token,'finished');
  }catch(error){
   if(error instanceof Stop)return;
   now.innerHTML='';await say(tr('error',{message:error.message}),'mid',token).catch(()=>{});
   const again=await choose([['retry',tr('retry'),'pri'],['skip',tr('skip'),'ghost']],token).catch(()=>null);
   if(again?.key==='retry')void main();else if(again)void skip();
  }
 }
 async function assets(token){
  const how=await greet(token);
  if(how==='none')return;
  let found=[];
  if(how==='scan'){found=await scan(token);await settle(tr('scan'),found.length?tr('a_n',{n:found.length}):tr('a_none'),token);}
  if(how==='pick'||!found.length){
   if(how==='scan'){await say(tr('foundNone'),'mid',token);const next=await choose([['pick',tr('tryPick'),'pri'],['none',tr('noneGo'),'ghost']],token);await settle(tr('foundNone'),next.label,token);if(next.key==='none')return;}
   for(;;){const item=await pickFolder(token);if(item&&(item.models||item.images)){found=[item];break;}
    await say(tr('cancelled'),'mid',token);const next=await choose([['pick',tr('pick'),'pri'],['none',tr('noneGo'),'ghost']],token);await settle(tr('cancelled'),next.label,token);if(next.key==='none')return;}
  }
  const chosen=await pickFound(token,found);
  await pour(token,chosen);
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
 function close(){root?.querySelector('.rp-review')?.close();run++;clearInterval(poll);poll=null;if(root)root.innerHTML='';root=now=past=pills=stage=null;live.sources.clear();}
 return {mount,close};
}

export async function readFirstRun(fetcher=(...args)=>fetch(...args)){
 try{const response=await fetcher('/api/onboarding',{cache:'no-store',headers:{Accept:'application/json'}});if(!response.ok)return false;return (await response.json()).firstRun===true;}
 catch{return false;}
}
