import { registerMessages, t, getLocale } from './i18n.js';
import { adjustDraft } from './home-draft-controls.js';
import { mountAssistantPairs } from './reminique-prompt-pair.js';
import { createSkyEvents } from './home-cosmos-events.js';
import { pictureChoice, pictureWriter, writerLabel, reviewLabel, reviewCues, showPictureReview } from './reminique-picture-review.js';
import { waveformLines, waveformPaths } from './gallery-audio-waveforms.js';

// Home: one question in the middle of a quiet sky. A sentence becomes a small
// spiral galaxy while the result is made, the galaxy falls into the result,
// and the result then joins the sky as its nearest star. Scrolling travels
// into the sky: newer results are near, older ones wait far away as stars.
// Nothing on screen says so; it is found by scrolling.
registerMessages('homeCosmos', {
 en: {
  adjust:'Adjust draft',ask:'What shall we make?', field:'One sentence of what comes to mind', auto:'AI decides', image:'Picture', video:'Video', music:'Music', sfx:'Sound effect', voice:'Voice', soon:'Coming soon',
  thinking:'Thinking it through', thinkingWith:'{name} is thinking it through', picked:'{model} · {shape}', shape_square:'square', shape_portrait:'portrait', shape_landscape:'landscape',
  needs:'{model} is not on this PC yet. It needs about {gb} GB first.', downloadMake:'Download and make', useOwned:'Make with {model} instead', cancel:'Cancel',
  downloading:'Downloading the model', loading:'Loading the model. The first time takes a minute or two.', generating:'Making it', saving:'Saving', aligning:'Placing the lyrics on the song',
  failed:'It could not be made: {message}', noEngine:'The drawing engine is not ready yet.', stop:'Stop', stopped:'Stopped.', again:'Make another like it', openAsset:'Open in assets', close:'Close',
  today:'Today', yesterday:'Yesterday', fromAssets:'from assets', justNow:'Just now', listen:'Play', memory:'A forgotten memory', reason:'{reason}',
  needsNoSize:'{model} is not on this PC yet. Its files need to be downloaded first.', preparing:'Preparing the voice engine', seconds:'{n} s', play:'Play', pause:'Pause', audio:'Sound'
 },
 ko: {
  adjust:'초안 조정',ask:'무엇을 만들어 볼까요?', field:'떠오르는 걸 한 문장으로', auto:'AI가 정하기', image:'그림', video:'영상', music:'음악', sfx:'효과음', voice:'목소리', soon:'곧 열려요',
  thinking:'생각하는 중', thinkingWith:'{name}가 생각하는 중', picked:'{model} · {shape}', shape_square:'정사각', shape_portrait:'세로', shape_landscape:'가로',
  needs:'{model}은 아직 이 PC에 없어요. 먼저 약 {gb} GB를 내려받아야 해요.', downloadMake:'내려받고 만들기', useOwned:'{model}로 만들기', cancel:'그만두기',
  downloading:'모델 내려받는 중', loading:'모델을 불러오는 중이에요. 처음에는 1~2분쯤 걸려요.', generating:'만드는 중', saving:'저장하는 중', aligning:'가사를 노래에 맞추는 중',
  failed:'만들지 못했어요: {message}', noEngine:'그림 엔진이 아직 준비되지 않았어요.', stop:'멈추기', stopped:'멈췄어요.', again:'비슷하게 하나 더', openAsset:'자산에서 보기', close:'닫기',
  today:'오늘', yesterday:'어제', fromAssets:'자산에서', justNow:'방금', listen:'듣기', memory:'잊고 있던 기억', reason:'{reason}',
  needsNoSize:'{model}은 아직 이 PC에 없어요. 먼저 파일을 내려받아야 해요.', preparing:'목소리 엔진 준비 중', seconds:'{n}초', play:'재생', pause:'멈춤', audio:'소리'
 }
});
const tr=(key,vars)=>t('homeCosmos.'+key,vars);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KINDS=[['auto',true],['image',true],['video',true],['music',true],['sfx',true],['voice',true]];
const MODEL_NAMES={'z-image-turbo':'Z-Image Turbo',krea2:'Krea 2','moss-image':'MOSS-Image','minimax-h3':'MiniMax H3',ltx23:'LTX 2.3',yue2:'YuE2','ace-step-1.5':'ACE-Step 1.5','stable-audio-3-sfx':'Stable Audio 3','qwen3-tts-custom-voice':'Qwen3-TTS'};
const ACTIVE=['downloading','preparing','generating','saving','aligning'];
const SOUNDS=['audio','music','sfx','voice'];
const isSound=kind=>SOUNDS.includes(kind);
// Each kind spins its own galaxy colours. "AI decides" starts in plain
// starlight and takes on the colours of the kind the AI picks.
const PALETTES={
 auto:{inner:['rgba(235,240,255,.9)','rgba(200,210,255,.85)'],outer:['rgba(130,160,255,.85)','rgba(180,140,255,.8)','rgba(255,178,110,.8)'],glow:[225,230,255]},
 image:{inner:['rgba(212,242,90,.9)','rgba(235,240,255,.9)'],outer:['rgba(130,160,255,.85)','rgba(180,140,255,.8)','rgba(255,120,150,.8)'],glow:[212,242,90]},
 video:{inner:['rgba(255,190,110,.92)','rgba(255,236,200,.9)'],outer:['rgba(255,112,88,.85)','rgba(214,90,170,.8)','rgba(255,160,80,.8)'],glow:[255,170,90]},
 music:{inner:['rgba(214,150,255,.92)','rgba(240,225,255,.9)'],outer:['rgba(255,120,200,.85)','rgba(120,110,255,.85)','rgba(170,120,255,.8)'],glow:[200,140,255]},
 sfx:{inner:['rgba(110,240,220,.92)','rgba(220,255,248,.9)'],outer:['rgba(80,170,255,.85)','rgba(150,255,170,.8)','rgba(70,210,230,.8)'],glow:[100,230,210]},
 voice:{inner:['rgba(255,196,176,.92)','rgba(255,240,232,.9)'],outer:['rgba(255,140,170,.85)','rgba(255,212,140,.8)','rgba(240,120,130,.8)'],glow:[255,180,170]},
};
const ACCENT={image:'212,242,90',video:'255,170,90',music:'200,140,255',sfx:'100,230,210',voice:'255,180,170',audio:'200,140,255'};
const SKY_FILL=48;
const ease=x=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;
const gauss=()=>{let u=0,v=0;while(!u)u=Math.random();while(!v)v=Math.random();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
function rnd(seed){let s=seed%2147483646+1;return()=>{s=(s*16807)%2147483647;return (s-1)/2147483646;};}
function hash(text){let h=7;for(const c of String(text))h=(h*31+c.charCodeAt(0))%2147483647;return h;}
function tinted(color,size=32){const c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d'),h=size/2;
 const r=g.createRadialGradient(h,h,0,h,h,h);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.18,color);r.addColorStop(.5,color.replace(/[\d.]+\)$/,'.18)'));r.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=r;g.fillRect(0,0,size,size);return c;}
function dayLabel(value){const date=new Date(value);if(Number.isNaN(date.getTime()))return '';const today=new Date();today.setHours(0,0,0,0);const day=new Date(date);day.setHours(0,0,0,0);
 const diff=Math.round((today-day)/864e5);if(diff<=0)return tr('today');if(diff===1)return tr('yesterday');return date.toLocaleDateString(getLocale(),{month:'long',day:'numeric'});}
const thumb=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/thumbnail';
const fileOf=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/file';
const kindOf=row=>row.kind==='image'||row.mediaType==='image'?'image':row.mediaType==='video'?'video':row.mediaType==='audio'?'audio':row.kind||'image';

export function createHomeCosmos({fetcher=(...args)=>fetch(...args),openMedia}={}){
 let root=null,stage=null,bg=null,bx=null,fxc=null,cx=null,W=0,H=0,F=720,DPR=1,raf=0,last=0,alive=false,resizeObserver=null;
 let memory=null,memoryTotal=null,glints=[],dim=1,items=[],marks=[],stars=[],cam=0,camTarget=0,vel=0,shift=0,shiftTarget=0,still=0,frontVis=1,moving=0,selected='auto',busy=false,poll=0,galaxy=null,closing=[];
 const SPR={};const $=selector=>root?.querySelector(selector);
 let pairs,turn=0;
 const GAP=()=>H*.28,START=()=>H*.56,DEPTH=9000;

 async function api(path,body,method=body===undefined?'GET':'POST'){
  const response=await fetcher(path,{method,cache:'no-store',headers:method==='GET'?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const value=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(value?.error?.message||value?.message||response.statusText),{code:value?.error?.code||value?.code,status:response.status});
  return value;
 }
 function render(){
  return `<div class="hc" data-hc><canvas class="hc-bg" data-hc-bg></canvas><div class="hc-items" data-hc-items></div><div class="hc-marks" data-hc-marks></div><canvas class="hc-fx" data-hc-fx></canvas>
   <form class="hc-front" data-hc-front autocomplete="off"><h1>${esc(tr('ask'))}</h1>
    <input class="hc-input" data-hc-input maxlength="600" placeholder="${esc(tr('field'))}" aria-label="${esc(tr('ask'))}">
    <div class="hc-said" data-hc-said hidden></div>
    <div class="hc-words" data-hc-words>${KINDS.map(([key,open],i)=>`${i?'<i>·</i>':''}<button type="button" data-hc-kind="${key}" class="${key==='auto'?'is-on':''}" ${open?'':`disabled title="${esc(tr('soon'))}"`}>${esc(tr(key))}</button>`).join('')}</div>
    <button type="button" class="hc-adjust-start" data-hc-adjust><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 6h4m4 0h8M2 14h8m4 0h4"/><circle cx="8" cy="6" r="2"/><circle cx="12" cy="14" r="2"/></svg>${esc(tr('adjust'))}</button>
   </form>
   <div class="hc-status" data-hc-status hidden></div>
   <div class="hc-result" data-hc-result></div>
   <div class="hc-view" data-hc-view><div class="hc-card"><div data-hc-view-body></div><div class="hc-view-meta" data-hc-view-meta></div><div class="hc-links" data-hc-view-links></div></div></div>
  </div>`;
 }

 /* ---------- the sky ---------- */
 // Star colours by temperature, like a real night sky: mostly white, some blue,
 // a fair share of yellow and orange, and a few red ones. Kept soft so none
 // of it reads as a warning colour.
 function starColour(roll){
  if(roll<.12)return {c:'#cdd8ff',glow:'blue'};
  if(roll<.62)return {c:'#eef1ff',glow:'white'};
  if(roll<.78)return {c:'#fff0d4',glow:'core'};
  if(roll<.93)return {c:'#ffd0a0',glow:'orange'};
  return {c:'#ffab96',glow:'red'};
 }
 // Stars fill a disc so the slowly turning sky never shows an empty corner.
 function makeStars(){const r=rnd(7);stars=Array.from({length:4400},()=>{const a=r()*Math.PI*2,d=3200*Math.sqrt(r());return {x:Math.cos(a)*d,y:Math.sin(a)*d*.9,z:r()*DEPTH,s:r()*1.3+.3,...starColour(r()),tw:r()*6.3,f:.6+r()*2};});glints=[];}
 // The app zooms the page on large screens (html zoom 1.5 at 4K): a bounding box comes back multiplied by
 // that zoom while drawing and CSS positions use the page's own pixels, so the sky is sized from clientWidth.
 function size(){if(!stage)return;const r=stage.getBoundingClientRect();W=Math.max(1,stage.clientWidth||r.width);H=Math.max(1,stage.clientHeight||r.height);F=H*.667;DPR=Math.min(2,(globalThis.devicePixelRatio||1)*(r.width/W||1));
  for(const [c,x] of [[bg,bx],[fxc,cx]]){c.width=W*DPR;c.height=H*DPR;x.setTransform(DPR,0,0,DPR,0,0);}
  root.style.setProperty('--hc-unit',(H/1080).toFixed(4));
  items.forEach((it,i)=>{it.z=START()+i*GAP();});fitItems();}
 const MAX=()=>Math.max(0,START()+(items.length-1)*GAP()-H*.18);
 function placeFor(i,seed){const r=rnd(seed);const ang=.6+i*2.39996+(r()-.5)*.5,rad=H*(.28+r()*.34);return {x:Math.cos(ang)*rad*1.25,y:Math.sin(ang)*rad*.8,tw:r()*6,hue:r()<.5?'blue':'white'};}
 function itemElement(entry){
  const el=document.createElement('button');el.type='button';el.className='hc-it';el.dataset.hcAsset=entry.assetId;
  const caption=`<b>${esc(tr(entry.kind||'image'))}</b> · ${esc(entry.day)}${entry.fromHome?'':' · '+esc(tr('fromAssets'))}`;
  el.style.setProperty('--hc-acc',ACCENT[entry.kind]||ACCENT.image);
  if(entry.kind==='video')el.classList.add('is-video');
  // A sound has no picture: the sky draws it as a ribbon of light here.
  el.innerHTML=isSound(entry.kind)?`<span class="hc-rib"></span><span class="hc-cap">${caption}</span>`
   :`<img class="hc-pic" src="${esc(thumb(entry.assetId))}" alt="" loading="lazy" decoding="async"><span class="hc-cap">${caption}</span>`;
  el.setAttribute('aria-label',(entry.idea||entry.name||entry.day));
  return el;
 }
 // Travelling further back brings in older assets, a page at a time, until
 // the library runs out; there is no fixed end to the sky.
 let olderFrom=0,olderDone=false,olderLoading=false;
 function rowEntry(row){return {assetId:row.id,kind:kindOf(row),idea:'',model:'',day:dayLabel(row.modified),fromHome:false,name:row.name||row.file||''};}
 async function loadOlder(){
  if(olderDone||olderLoading||!root)return;olderLoading=true;
  try{const page=await api('/api/gallery/images?limit='+SKY_FILL+'&offset='+olderFrom);if(!root)return;const rows=page.items||[];olderFrom+=rows.length;if(rows.length<SKY_FILL)olderDone=true;
   const seen=new Set(items.map(it=>it.assetId)),box=$('[data-hc-items]'),start=items.length;
   for(const row of rows){if(seen.has(row.id)||row.availability&&row.availability!=='available')continue;seen.add(row.id);
    const entry=rowEntry(row),i=items.length,el=itemElement(entry);box.appendChild(el);const place=placeFor(i,hash(entry.assetId));
    items.push({...place,...entry,el,z:START()+i*GAP(),hue:isSound(entry.kind)?'k_'+entry.kind:place.hue});}
   if(items.length>start){fitItems();buildMarks();}
  }catch{olderDone=true;}finally{olderLoading=false;}
 }
 function setItems(list){
  const box=$('[data-hc-items]');box.innerHTML='';
  items=list.map((entry,i)=>{const el=itemElement(entry);box.appendChild(el);return {...placeFor(i,hash(entry.assetId)),...entry,el,z:START()+i*GAP(),hue:isSound(entry.kind)?'k_'+entry.kind:entry.fromHome?'lime':placeFor(i,hash(entry.assetId)).hue};});
  fitItems();
  buildMarks();
 }
 // Keep every result inside the screen when it comes nearest.
 function fitItems(){const limitX=W*.36*START()/F,limitY=H*.34*START()/F;for(const it of items){it.x=Math.max(-limitX,Math.min(limitX,it.x));it.y=Math.max(-limitY,Math.min(limitY,it.y));}}
 function buildMarks(){const box=$('[data-hc-marks]');box.innerHTML='';marks=[];
  items.forEach((it,i)=>{if(!i||items[i-1].day===it.day)return;const el=document.createElement('div');el.className='hc-mark';el.textContent=it.day;box.appendChild(el);marks.push({el,it});});}
 async function loadSky(){
  const [home,recent]=await Promise.all([api('/api/home/sky').catch(()=>({items:[]})),api('/api/gallery/images?limit='+SKY_FILL).catch(()=>({items:[]}))]);
  const known=new Map((recent.items||[]).map(row=>[row.id,row]));
  const seen=new Set(),list=[];
  for(const row of home.items||[]){if(seen.has(row.assetId))continue;seen.add(row.assetId);const asset=known.get(row.assetId);if(asset&&asset.availability&&asset.availability!=='available')continue;
   list.push({assetId:row.assetId,kind:kindOf(row),idea:row.idea||'',model:row.model||'',day:dayLabel(row.createdAt),fromHome:true,name:asset?.name||'',lyrics:row.lyrics||null});}
  for(const row of recent.items||[]){if(seen.has(row.id)||row.availability&&row.availability!=='available')continue;seen.add(row.id);list.push(rowEntry(row));}
  olderFrom=(recent.items||[]).length;olderDone=olderFrom<SKY_FILL;
  if(root)setItems(list);
 }
 function project(x,y,z){const d=z-cam;if(d<=1)return null;const k=F/d;return {sx:W/2+x*k,sy:H*.5+y*k,k,d};}
 function frame(now){
  if(!alive)return;raf=requestAnimationFrame(frame);
  if(root.ownerDocument.hidden){last=now;return;}
  const dt=Math.min(50,now-(last||now))/16.7;last=now;
  const prev=cam;cam+=(camTarget-cam)*.075*dt;vel=cam-prev;
  const travelling=Math.abs(vel)>.25||Math.abs(camTarget-cam)>6;still=travelling?0:still+dt;moving+=((travelling?1:0)-moving)*(travelling?.12:.035)*dt;
  shift+=(shiftTarget-shift)*.06*dt;
  const time=now/1000,unit=H/1080;
  bx.clearRect(0,0,W,H);bx.globalCompositeOperation='lighter';
  const streak=Math.min(40,Math.abs(vel)/unit*1.2);
  // The whole sky turns very slowly around the middle (one turn in about nine minutes).
  const turn=time*.012,tc=Math.cos(turn),ts=Math.sin(turn);
  const place=st=>{let z=st.z-cam/unit%DEPTH;if(z<=1)z+=DEPTH;const k=F/unit/z,x=(st.x*tc-st.y*ts)*unit,y=(st.x*ts+st.y*tc)*unit;return {z,k,x,y,sx:W/2+x*k,sy:H/2+y*k};};
  for(const s of stars){const q=place(s),z=q.z,k=q.k,sx=q.sx,sy=q.sy;if(sx<-20||sx>W+20||sy<-20||sy>H+20)continue;
   const a=Math.min(1,(1-z/DEPTH)*1.6)*(.55+.45*Math.sin(time*s.f+s.tw));const r=s.s*Math.min(3,k*2.2);bx.globalAlpha=a;
   if(streak>1.5){const z2=z+vel/unit*streak*.6,k2=F/unit/Math.max(1,z2);bx.strokeStyle=s.c;bx.lineWidth=Math.max(.5,r*.7);bx.beginPath();bx.moveTo(sx,sy);bx.lineTo(W/2+q.x*k2,H/2+q.y*k2);bx.stroke();}
   else{bx.fillStyle=s.c;bx.fillRect(sx-r/2,sy-r/2,r,r);}}
  // Now and then a random far star flares into a small four-pointed glint.
  if(streak<1.5&&glints.length<6&&Math.random()<.035*dt)glints.push({s:stars[Math.floor(Math.random()*stars.length)],t0:time,life:1.2+Math.random()*1.3,size:.7+Math.random()*.8});
  glints=glints.filter(g=>time-g.t0<g.life);
  for(const g of glints){const q=place(g.s);if(q.sx<0||q.sx>W||q.sy<0||q.sy>H||streak>1.5||frontVis>.3&&Math.abs(q.sx-W/2)<W*.22&&Math.abs(q.sy-H*.5)<H*.14)continue;
   // A soft round bloom: the star swells into a faint halo and settles back.
   const e=Math.pow(Math.sin(Math.PI*(time-g.t0)/g.life),2),u=Math.max(.8,unit),halo=(10+22*e)*g.size*u,core=(3+6*e)*g.size*u;
   bx.globalAlpha=.35*e;bx.drawImage(SPR[g.s.glow],q.sx-halo,q.sy-halo,halo*2,halo*2);
   bx.globalAlpha=.9*e;bx.drawImage(SPR.white,q.sx-core,q.sy-core,core*2,core*2);}
  const nearAt=H*1.75,fadeAt=H*.62;
  for(const it of items){const p=project(it.x,it.y,it.z+shift);
   if(!p||p.d<H*.11){it.el.style.opacity=0;it.el.style.pointerEvents='none';continue;}
   const near=p.d<nearAt?Math.min(1,(nearAt-p.d)/(H*.55)):0,pass=p.d<fadeAt?Math.max(0,(p.d-H*.11)/(fadeAt-H*.11)):1;
   const glow=(1-near*.85)*Math.min(1,(DEPTH*unit*1.6-p.d)/(4000*unit))*(1-frontVis*.6);
   if(glow>.02){const twinkle=.75+.25*Math.sin(time*1.7+it.tw),rr=Math.max(6,28*p.k*2.4)*twinkle;bx.globalAlpha=glow;bx.drawImage(SPR[it.hue],p.sx-rr,p.sy-rr,rr*2,rr*2);bx.globalAlpha=glow*.9;bx.drawImage(SPR.core,p.sx-rr*.35,p.sy-rr*.35,rr*.7,rr*.7);}
   const ex=Math.hypot((p.sx-W/2)/(W*.25),(p.sy-H*.5)/(H*.36)),clear=1-frontVis*(1-Math.min(1,Math.max(0,(ex-.8)/.3)));
   dim+=((busy?.3:1)-dim)*.04*dt;const o=near*pass*clear*dim;it.seen={x:p.sx,y:p.sy,r:H*.16*p.k*1.05,o};it.el.style.opacity=o.toFixed(3);it.el.style.pointerEvents=o>.4?'auto':'none';it.el.style.zIndex=String(Math.round(10000-p.d));
   it.el.style.transform=`translate(${p.sx.toFixed(1)}px,${p.sy.toFixed(1)}px) translate(-50%,-50%) scale(${(p.k*1.05).toFixed(4)})`;
   it.el.style.setProperty('--hc-capo',p.d<H*1.2?Math.min(1,(H*1.2-p.d)/(H*.37)).toFixed(3):'0');
   if(o>.01&&isSound(it.kind))drawRibbon(it,p,o,time,unit);}
  // Rare sky events while Home is calm, and the forgotten result drifting by.
  const avoid=(x,y)=>items.some(it=>it.seen&&it.seen.o>.15&&Math.hypot(x-it.seen.x,y-it.seen.y)<it.seen.r+H*.04);
  events.draw(bx,{time,W,H,unit,turn,stars,place,avoid,calm:!busy&&streak<1.5&&still>20&&!$('[data-hc-view]').classList.contains('is-in')});
  drawMemory(time,unit);
  bx.globalAlpha=1;bx.globalCompositeOperation='source-over';
  for(const m of marks){const p=project(0,-H*.055,m.it.z+shift-GAP()*.5);
   if(!p||p.d<H*.13){m.el.style.opacity=0;continue;}
   const o=Math.min(1,(H*2.4-p.d)/(H*.83))*Math.min(1,(p.d-H*.13)/(H*.33))*moving;
   m.el.style.opacity=Math.max(0,o).toFixed(3);m.el.style.transform=`translate(${p.sx.toFixed(1)}px,${p.sy.toFixed(1)}px) translate(-50%,-50%) scale(${(p.k*1.1).toFixed(4)})`;}
  // The question flies past when leaving now, and rises again once travel stops.
  const front=$('[data-hc-front]');const target=busy?1:still>40?1:Math.max(0,1-cam/(H*.3));
  frontVis+=(target-frontVis)*(target>frontVis?.045:.12)*dt;
  front.style.opacity=frontVis.toFixed(3);front.style.pointerEvents=frontVis>.6?'auto':'none';
  if(!front.classList.contains('is-up'))front.style.transform=`translate(-50%,-50%) scale(${(cam<H*.3&&still<=40?1+cam/(H*.46):1+(1-frontVis)*.35).toFixed(4)})`;
  else front.style.transform='';
 }
 // An aurora ribbon: a few soft strands of the kind's colour that sway like
 // sound, brighter while the pointer rests on it.
 function drawRibbon(it,p,o,time,unit){
  const s=p.k*1.05,len=200*unit*s,amp=28*unit*s,seed=hash(it.assetId)%997,waves=4.5+seed%3,hover=it.el.matches(':hover')?1.7:1;
  it.lit=(it.lit||1)+(hover-(it.lit||1))*.15;const lit=it.lit,colour=ACCENT[it.kind]||ACCENT.audio,x0=p.sx-len/2;
  bx.globalAlpha=Math.min(1,o*.2*lit);const g=len*.55;bx.drawImage(SPR[it.hue]||SPR.core,p.sx-g,p.sy-g*.55,g*2,g*1.1);
  for(let layer=0;layer<5;layer++){
   bx.globalAlpha=Math.min(1,o*(.46-layer*.075)*lit);bx.strokeStyle=`rgb(${colour})`;bx.lineWidth=Math.max(.6,(2.8-layer*.45)*unit*s*1.6);
   bx.beginPath();
   for(let i=0;i<=48;i++){const u=i/48,env=Math.pow(Math.sin(Math.PI*u),1.3),swell=.55+.45*Math.sin(time*.7+u*3+seed);
    const y=p.sy+Math.sin(u*waves+time*(1.1+layer*.17)+layer*.8+seed)*env*amp*swell+(layer-2)*1.6*unit*s;
    if(i)bx.lineTo(x0+u*len,y);else bx.moveTo(x0+u*len,y);}
   bx.stroke();}
 }
 function wheel(event){
  if(event.target.closest?.('.hc-adjust'))return;
  if(!root||$('[data-hc-view]').classList.contains('is-in')||busy)return;
  event.preventDefault();camTarget=Math.max(0,Math.min(MAX(),camTarget+event.deltaY*1.5*(H/1080)));
  if(camTarget>MAX()-GAP()*8)void loadOlder();
 }

 /* ---------- the galaxy while making ---------- */
 function textPoints(text,x,y,font){const o=document.createElement('canvas'),c=o.getContext('2d');o.width=Math.ceil(W);o.height=Math.ceil(H);c.font=font;c.textAlign='center';c.textBaseline='middle';c.fillStyle='#fff';c.fillText(text,x,y);
  const d=c.getImageData(0,0,o.width,o.height).data,pts=[];for(let yy=0;yy<o.height;yy+=3)for(let xx=0;xx<o.width;xx+=3)if(d[(yy*o.width+xx)*4+3]>140)pts.push([xx,yy]);return pts.length?pts:[[W/2,H/2]];}
 function imagePoints(image,rect,count){const step=Math.max(3,Math.round(Math.sqrt(rect.w*rect.h/count)));const o=document.createElement('canvas'),c=o.getContext('2d');o.width=rect.w;o.height=rect.h;c.drawImage(image,0,0,rect.w,rect.h);
  const d=c.getImageData(0,0,rect.w,rect.h).data,pts=[];for(let y=0;y<rect.h;y+=step)for(let x=0;x<rect.w;x+=step){const i=(y*rect.w+x)*4;pts.push([rect.x+x,rect.y+y,`rgb(${d[i]},${d[i+1]},${d[i+2]})`]);}return pts;}
 // Sprites of one kind's galaxy colours, made once.
 const paletteSprites={};
 function spritesOf(kind){const pal=PALETTES[kind]||PALETTES.auto;return paletteSprites[kind]||=({inner:pal.inner.map(c=>tinted(c)),outer:pal.outer.map(c=>tinted(c)),glow:pal.glow});}
 function startGalaxy(from,kind='auto'){
  stopGalaxy();
  let pal=spritesOf(kind),was=null,mixAt=0;const MIX=1400;
  const gx=W/2,gy=H*.52,R=Math.min(W,H)*.34,tilt=.46,rot=-.22,cr=Math.cos(rot),sr=Math.sin(rot),ARMS=3,N=2400;
  const parts=Array.from({length:N},(_,i)=>{const f=from[(i*7)%from.length];const u=Math.pow(Math.random(),1.7),r=8+u*R;
   const th0=(i%ARMS)*2*Math.PI/ARMS+Math.log(1+r/30)*2.3+gauss()*(.12+u*.38);
   const kind=u<.1?'core':u<.42?'inner':'outer',ix=kind==='inner'?(Math.random()<.75?0:1):Math.floor(Math.random()*3);
   return {sx:f[0],sy:f[1],r,th0,w:.5+.07/Math.sqrt(.12+u),kind,ix,sz:((kind==='core'?7:4)+Math.random()*(kind==='core'?7:5))*Math.max(.8,H/1080),ph:Math.random()*6.3,tw:Math.random()*2.5+.8,d:Math.random()*.4,tx:gx,ty:gy,col:'#fff'};});
  const pos=(p,time)=>{const th=p.th0+time*p.w;const x=Math.cos(th)*p.r,y=Math.sin(th)*p.r*tilt;return [gx+x*cr-y*sr,gy+x*sr+y*cr];};
  const t0=performance.now(),gather=1500;let condenseAt=0,condenseMs=2000,onDone=null,done=false,fade=0,id=0;
  const state={stop(){cancelAnimationFrame(id);cx.clearRect(0,0,W,H);},
   condense(points,callback){points=points.length?points:[[gx,gy,'#fff']];parts.forEach((p,i)=>{const q=points[i%points.length];p.tx=q[0];p.ty=q[1];p.col=q[2];p.hidden=i>=points.length;});onDone=callback;condenseAt=Math.max(performance.now(),t0+gather);},
   dissolve(){fade=performance.now();},
   // The colours flow over to another kind's galaxy.
   recolour(next){const to=spritesOf(next);if(to===pal)return;was=pal;pal=to;mixAt=performance.now();}};
  const spriteOf=(set,p)=>p.kind==='core'?SPR.core:set[p.kind][p.ix%set[p.kind].length];
  function draw(now){
   if(!alive)return;
   const e=now-t0,time=e/1000;cx.clearRect(0,0,W,H);
   const ce=condenseAt?now-condenseAt:-1,busyAlpha=Math.min(1,e/gather)*(ce>0?Math.max(0,1-ce/condenseMs*1.6):1)*(fade?Math.max(0,1-(now-fade)/700):1);
   cx.globalCompositeOperation='lighter';
   const mix=was?Math.min(1,(now-mixAt)/MIX):1;if(mix>=1)was=null;
   const glow=was?was.glow.map((v,i)=>Math.round(v+(pal.glow[i]-v)*mix)):pal.glow;
   const pulse=1+Math.sin(time*1.8)*.08,core=cx.createRadialGradient(gx,gy,0,gx,gy,R*.55*pulse);
   core.addColorStop(0,`rgba(255,240,200,${.55*busyAlpha})`);core.addColorStop(.25,`rgba(${glow.join(',')},${.16*busyAlpha})`);core.addColorStop(1,'rgba(0,0,0,0)');
   cx.globalAlpha=1;cx.fillStyle=core;cx.save();cx.translate(gx,gy);cx.rotate(rot);cx.scale(1,tilt*1.4);cx.translate(-gx,-gy);cx.fillRect(gx-R,gy-R,R*2,R*2);cx.restore();
   const solid=[];
   for(const p of parts){let x,y,k=0;const twinkle=.55+.45*Math.sin(time*p.tw+p.ph);
    if(e<gather){const q=ease(Math.min(1,Math.max(0,(e/gather-p.d*.6)/(1-p.d*.6))));const [ex,ey]=pos(p,time);const sw=Math.sin(q*Math.PI)*80;x=p.sx+(ex-p.sx)*q+Math.cos(p.th0)*sw;y=p.sy+(ey-p.sy)*q+Math.sin(p.th0)*sw*.5;}
    else if(ce<0){[x,y]=pos(p,time);}
    else{if(p.hidden)continue;k=ease(Math.min(1,Math.max(0,(ce/condenseMs-p.d)/(1-p.d))));const [bx0,by0]=pos(p,time);const spin=(1-k)*(1-k)*.9,dx=p.tx-bx0,dy=p.ty-by0;x=bx0+dx*k+(-dy)*spin*.15*(1-k);y=by0+dy*k+dx*spin*.15*(1-k);}
    if(k>.55){solid.push([x,y,p.col,k]);continue;}
    const s=p.sz*(1-k*.7)*(.7+.3*twinkle),alpha=Math.max(0,((p.kind==='core'?.9:.65)*twinkle*(1-k*1.4>0?1-k*1.4:0)+.08)*(fade?busyAlpha:1));
    if(was&&p.kind!=='core'){cx.globalAlpha=alpha*(1-mix);cx.drawImage(spriteOf(was,p),x-s/2,y-s/2,s,s);cx.globalAlpha=alpha*mix;}else cx.globalAlpha=alpha;
    cx.drawImage(spriteOf(pal,p),x-s/2,y-s/2,s,s);}
   cx.globalCompositeOperation='source-over';
   for(const [x,y,col,k] of solid){const s=1.6+(k-.55)*6;cx.globalAlpha=Math.min(1,(k-.55)*3);cx.fillStyle=col;cx.fillRect(x-s/2,y-s/2,s,s);}
   cx.globalAlpha=1;
   if(ce>condenseMs+150&&!done){done=true;onDone?.();setTimeout(()=>{if(galaxy===state){cx.clearRect(0,0,W,H);galaxy=null;}},1100);return;}
   if(fade&&now-fade>750){cx.clearRect(0,0,W,H);if(galaxy===state)galaxy=null;return;}
   id=requestAnimationFrame(draw);}
  id=requestAnimationFrame(draw);
  galaxy=state;return state;
 }
 function stopGalaxy(){galaxy?.stop();galaxy=null;}

 /* ---------- making ---------- */
 function status(text,actions=''){const node=$('[data-hc-status]');if(!node)return;node.hidden=!text&&!actions;node.innerHTML=`${text?`<span>${esc(text)}</span>`:''}${actions}`;}
 function lift(said){const front=$('[data-hc-front]');front.classList.add('is-up');$('[data-hc-input]').hidden=true;const node=$('[data-hc-said]');node.hidden=false;node.textContent=said;}
 function settle(){const front=$('[data-hc-front]');if(!front)return;front.classList.remove('is-up');const input=$('[data-hc-input]');input.hidden=false;input.value='';$('[data-hc-said]').hidden=true;status('');busy=false;}
 async function submit(event,adjust=false){
  event.preventDefault();if(busy)return;
  const input=$('[data-hc-input]'),idea=input.value.trim();if(!idea){input.focus();return;}
  const suggestPair=pairs?.canAdvise();
  turn++;pairs?.clear();
  busy=true;camTarget=0;
  const r=input.getBoundingClientRect(),sr=stage.getBoundingClientRect(),style=getComputedStyle(input);
  const zoom=sr.width/(stage.clientWidth||sr.width)||1;
  const from=textPoints(idea,(r.left-sr.left+r.width/2)/zoom,(r.top-sr.top+r.height/2)/zoom,`${style.fontSize} ${style.fontFamily}`);
  lift(idea);const spin=startGalaxy(from,selected);status(tr('thinking'));
  try{
   const request={idea,kind:selected,...(suggestPair?{suggestPair:true}:{}),language:getLocale()==='en'?'en':'ko'};
   let plan=await api('/api/home/suggest',request);
   if(!root)return;
   if(plan.writerOffer){
    const {token}=plan.writerOffer,{text,options}=pictureWriter(plan.writerOffer);
    status(text,options.map(({id,title,best})=>`<button type="button" data-hc-writer class="${best?'is-pri':''}" data-hc-go="${esc(id)}">${esc(title)}</button>`).join('')+
     `<button type="button" data-hc-go="cancel">${esc(tr('cancel'))}</button>`);
    $('[data-hc-go="cancel"]').focus({preventScroll:true});
    const pick=await new Promise(done=>{pending=done;});
    if(!root)return;
    if(!options.some(item=>item.id===pick)){galaxy?.dissolve();settle();input.value=idea;input.focus();return;}
    plan=await api('/api/home/suggest',{...request,writerChoice:{token,id:pick}});
    if(!root)return;
   }
   spin.recolour(plan.kind);
   if(plan.brain?.kind==='paid'&&plan.brain.name)status(tr('thinkingWith',{name:plan.brain.name}));
   const choice=plan.models?.find(item=>item.id===plan.model);
   if(!plan.environment&&plan.kind!=='voice'){fail(tr('noEngine'));return;}
   let reviewedPicks;
   if(adjust){
    const owner=root;
    const review=await new Promise(done=>adjustDraft($('[data-hc-status]'),plan,MODEL_NAMES[plan.model]||plan.model,done));
    if(!root||root!==owner||!stage?.contains(input))return;
    if(!review){galaxy?.dissolve();settle();input.value=idea;input.focus();return;}
    const {changes,picked}=review;
    reviewedPicks=picked;
    Object.assign(plan,changes);
    if(Object.keys(changes).length)plan.editedFields=Object.keys(changes);
    status(tr('thinking'));
   }
   const option=plan.kind==='image' && pictureChoice(plan,plan.models);
   if(option){
    status(option.reason,`<button type="button" class="is-pri" data-hc-go="keep">${esc(option.keep)}</button><button type="button" data-hc-go="alternative">${esc(option.use)}</button><button type="button" data-hc-go="cancel">${esc(tr('cancel'))}</button>`);
    $('[data-hc-go="keep"]').focus({preventScroll:true});
    const pick=await new Promise(done=>{pending=done;});
    if(pick==='cancel'){galaxy?.dissolve();settle();return;}
    if(pick==='alternative')plan.model=option.model;
   }else if(choice&&choice.owned===false){
    const owned=plan.models.find(item=>item.owned&&!(item.id==='minimax-h3'&&plan.seconds<5)),name=MODEL_NAMES[plan.model]||plan.model;
    const text=choice.missingBytes?tr('needs',{model:name,gb:Math.max(.1,choice.missingBytes/1e9).toFixed(1)}):tr('needsNoSize',{model:name});
    status(text,`<button type="button" class="is-pri" data-hc-go="download">${esc(tr('downloadMake'))}</button>${owned?`<button type="button" data-hc-go="${esc(owned.id)}">${esc(tr('useOwned',{model:MODEL_NAMES[owned.id]||owned.id}))}</button>`:''}<button type="button" data-hc-go="cancel">${esc(tr('cancel'))}</button>`);
    const pick=await new Promise(done=>{pending=done;});
    if(pick==='cancel'){galaxy?.dissolve();settle();return;}
    if(pick!=='download')plan.model=pick;
   }
   const intentJob=await api('/api/home/create',{kind:plan.kind,idea,model:plan.model,prompt:plan.prompt,shape:plan.shape,editedFields:plan.editedFields,reviewedPicks,
    ...(plan.kind==='image'?{pictureReceipt:plan.pictureReceipt}:{sfxReceipt:plan.sfxReceipt,voiceReceipt:plan.voiceReceipt,musicReceipt:plan.musicReceipt,bpm:plan.bpm,videoReceipt:plan.videoReceipt,generateAudio:plan.generateAudio,lyrics:plan.lyrics,seconds:plan.seconds,voice:plan.voice,language:plan.language,instruction:plan.instruction})});
   watch(['image','video','music','voice','sfx'].includes(plan.kind)?writerLabel(plan.brain):'',intentJob?.id,reviewCues(plan,!!plan.editedFields));
  }catch(error){fail(error.code==='no-engine'?tr('noEngine'):tr('failed',{message:error.message}));}
 }
 let pending=null;
 function fail(message){galaxy?.dissolve();busy=false;const front=$('[data-hc-front]');if(!front)return;
  status(message,`<button type="button" data-hc-go="close">${esc(tr('close'))}</button>`);}
 function watch(writer='',intentId,intent){
  clearTimeout(poll);
  const tick=async()=>{
   if(!root)return;
   let job;try{job=(await api('/api/home/job')).job;}catch{poll=setTimeout(tick,2000);return;}
   if(!root||!job)return;
   if(ACTIVE.includes(job.status)){
    if(!galaxy){lift(job.idea||'');startGalaxy([[W/2,H*.13]],job.kind);busy=true;}
    const done=job.download?.totalBytes?Math.floor(job.download.completedBytes/job.download.totalBytes*100):null;
    const pct=job.progress?.percent!=null?Math.floor(job.progress.percent):null;
    const text=job.status==='downloading'&&job.download?tr('downloading')+(done!=null?` · ${done}%`:''):job.status==='preparing'?tr('preparing'):job.status==='saving'?tr('saving'):job.status==='aligning'?tr('aligning'):pct?`${tr('generating')} · ${pct}%`:tr('loading');
    status(writer?writer+' · '+text:text,`<button type="button" data-hc-go="stop">${esc(tr('stop'))}</button>`);
    poll=setTimeout(tick,1200);return;
   }
   if(job.status==='complete'&&job.result){
    if(intentId&&job.id===intentId)job.intent=intent;
    land(job);return;
   }
   if(job.status==='stopped'){galaxy?.dissolve();settle();return;}
   if(job.status==='failed')fail(tr('failed',{message:job.error||''}));
  };
  tick();
 }
 /* ---------- sounds ---------- */
 // How loud a sound is along its length, read once per file. Without it
 // (a file the browser cannot decode) a calm made-up shape stands in.
 const peaksCache=new Map(),PEAKS=160;
 function fakePeaks(seed,n=PEAKS){const r=rnd(seed);return Array.from({length:n},(_,i)=>.18+.5*Math.abs(Math.sin(i*.12+seed))*(.6+.4*r()));}
 function soundPeaks(assetId,n=PEAKS){
  if(!peaksCache.has(assetId))peaksCache.set(assetId,(async()=>{
   const data=await (await fetcher(fileOf(assetId),{cache:'force-cache'})).arrayBuffer();
   const Context=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;const audio=await new Context(1,44100,44100).decodeAudioData(data);
   const channel=audio.getChannelData(0),size=Math.max(1,Math.floor(channel.length/n)),peaks=[];
   for(let i=0;i<n;i++){let sum=0;for(let j=i*size;j<Math.min(channel.length,(i+1)*size);j+=8)sum+=channel[j]*channel[j];peaks.push(Math.sqrt(sum/(size/8)));}
   const top=Math.max(...peaks)||1;return peaks.map(v=>Math.max(.04,v/top));
  })().catch(()=>fakePeaks(hash(assetId)%97,n)));
  return peaksCache.get(assetId);
 }
 // Thin flowing lines, the same waveform the rest of the app draws.
 const waveShape=peaks=>waveformPaths(peaks,1000,100,.9,24).reverse().map(line=>`<path d="${line.d}" style="opacity:${line.alpha}" vector-effect="non-scaling-stroke"/>`).join('');
 // A sound plays in a waveform that lights up as it plays; touch it to jump.
 function playerHtml(assetId,kind,peaks,autoplay){
  return `<div class="hc-player" data-hc-player style="--hc-acc:${ACCENT[kind]||ACCENT.audio}">
   <button type="button" class="hc-play" data-hc-play aria-label="${esc(tr('play'))}"><i></i></button>
   <div class="hc-wave" data-hc-wave><svg viewBox="0 0 1000 100" preserveAspectRatio="none">${waveShape(peaks)}</svg><div class="hc-wave-on"><svg viewBox="0 0 1000 100" preserveAspectRatio="none">${waveShape(peaks)}</svg></div></div>
   <audio src="${esc(fileOf(assetId))}" preload="auto"${autoplay?' autoplay':''}></audio></div>`;
 }
 function wirePlayer(box,assetId){
  const player=box.querySelector('[data-hc-player]');if(!player)return null;const audio=player.querySelector('audio');
  const sync=()=>{player.classList.toggle('is-playing',!audio.paused);player.style.setProperty('--p',((audio.currentTime/(audio.duration||1))*100).toFixed(2)+'%');};
  for(const name of ['play','pause','timeupdate','ended','loadedmetadata'])audio.addEventListener(name,sync);
  // The real shape replaces the stand-in when it is read.
  void soundPeaks(assetId).then(peaks=>{if(!player.isConnected)return;player.querySelectorAll('.hc-wave svg').forEach(svg=>{svg.innerHTML=waveShape(peaks);});});
  return audio;
 }
 // Points spread evenly along the same lines, one for every particle of the
 // galaxy, so the whole galaxy settles into the waveform and the lines read
 // as lines (the bright line gets the most).
 function soundPoints(peaks,rect,colour,count=2400){const pts=[],lines=waveformLines(peaks,rect.w,rect.h,.9,24),share=[.56,.26,.18];
  lines.forEach((line,n)=>{const p=line.points,lengths=[0];for(let i=1;i<p.length;i++)lengths.push(lengths[i-1]+Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]));
   const total=lengths.at(-1)||1,want=Math.round(count*share[n]);let j=1;
   for(let k=0;k<want;k++){const at=k/(want-1||1)*total;while(j<p.length-1&&lengths[j]<at)j++;const f=(at-lengths[j-1])/((lengths[j]-lengths[j-1])||1);
    pts.push([rect.x+p[j-1][0]+(p[j][0]-p[j-1][0])*f,rect.y+p[j-1][1]+(p[j][1]-p[j-1][1])*f,colour]);}});
  return pts;}
 // A song's lyrics under its player. With timings it runs like karaoke: the
 // line being sung in the middle, each word filling in as it is sung, the
 // lines before and after dimmed, and the part of the song above. Without
 // timings the lyrics are simply listed.
 function lyricsHtml(lyrics){
  if(!lyrics?.lines?.length)return '';
  if(!lyrics.timed)return `<div class="hc-lyrics is-plain">${lyrics.lines.map((line,i)=>`${line.section&&line.section!==lyrics.lines[i-1]?.section?`<i>${esc(line.section)}</i>`:''}<p>${esc(line.text)}</p>`).join('')}</div>`;
  return '<div class="hc-lyrics" data-hc-lyrics><i data-hc-ly-sec></i><p class="is-prev" data-hc-ly="prev"></p><p class="is-now" data-hc-ly="now"></p><p class="is-next" data-hc-ly="next"></p></div>';
 }
 function wireLyrics(box,audio,lyrics){
  const view=box.querySelector('[data-hc-lyrics]');if(!view||!audio||!lyrics?.timed)return;
  const lines=lyrics.lines,slot=name=>view.querySelector(`[data-hc-ly="${name}"]`),sec=view.querySelector('[data-hc-ly-sec]');
  let shown=-2,spans=[],frame=0;
  const wordsOf=line=>line.words?.length?line.words:[{text:line.text,start:line.start,end:line.end}];
  // The aligner splits words more finely than they are written (a Korean
  // particle comes as its own piece), so the pieces are laid back into the
  // line as written, keeping its own spaces.
  function lineHtml(line){let at=0,html='';
   for(const word of wordsOf(line)){const found=line.text.indexOf(word.text,at);
    if(found<0){html+=(html?' ':'')+`<span>${esc(word.text)}</span>`;continue;}
    html+=esc(line.text.slice(at,found))+`<span>${esc(word.text)}</span>`;at=found+word.text.length;}
   return html+esc(line.text.slice(at));}
  function update(){
   if(!view.isConnected){cancelAnimationFrame(frame);return;}
   const t=audio.currentTime;let i=-1;for(let n=0;n<lines.length;n++){if(lines[n].start<=t+.05)i=n;else break;}
   if(i!==shown){shown=i;
    slot('prev').textContent=lines[i-1]?.text||'';slot('next').textContent=lines[i+1]?.text||'';
    const now=slot('now');now.innerHTML=i<0?'':lineHtml(lines[i]);spans=[...now.children];
    if(i<0)slot('next').textContent=lines[0]?.text||'';
    sec.textContent=(lines[Math.max(0,i)]?.section)||'';
    view.classList.remove('is-moved');void view.offsetWidth;view.classList.add('is-moved');}
   if(i>=0)wordsOf(lines[i]).forEach((word,n)=>{const span=spans[n];if(span)span.style.setProperty('--f',(Math.max(0,Math.min(1,(t-word.start)/Math.max(.05,word.end-word.start)))*100).toFixed(1)+'%');});
   if(!audio.paused)frame=requestAnimationFrame(update);
  }
  for(const name of ['play','seeked','timeupdate','loadedmetadata'])audio.addEventListener(name,()=>{cancelAnimationFrame(frame);update();});
  update();
 }
 /* ---------- results ---------- */
 const resultLinks=job=>`<div class="hc-links"><button type="button" class="is-pri" data-hc-again="${esc(job.idea||'')}">${esc(tr('again'))}</button><button type="button" data-hc-open="${esc(job.result.assetId)}" data-hc-media="${esc(isSound(job.kind)?'audio':job.kind)}">${esc(tr('openAsset'))}</button></div>`;
 function resultMeta(job){const parts=[`<b>${esc(tr(job.kind||'image'))}</b>`,esc(MODEL_NAMES[job.model]||job.model||'')];
  const measured=job.review?.checks?.find(row=>['musicLength','musicLimit','duration','sfxLength'].includes(row.topic))?.actual;
  if(job.kind==='image')parts.push(esc(tr('shape_'+(job.shape||'square'))));
  else if(job.seconds&&job.kind!=='voice')parts.push(esc(tr('seconds',{n:job.kind==='sfx'?Number((measured??job.seconds).toFixed(3)):measured?Number(measured.toFixed(2)):Math.round(job.seconds)})));
  return `<div class="hc-result-meta">${parts.filter(Boolean).join(' · ')}${reviewButton(job)}</div>`;}
 function reviewButton(job){return job?.review?`<button type="button" class="rp-launch" data-hc-review>✧ ${esc(reviewLabel(job.review))}</button>`:'';}
 // A result that plays stays until it has played; then it joins the sky.
 function joinAfter(media){
  const later=()=>closing.push(setTimeout(()=>join(lastJob),4000));
  if(!media){closing.push(setTimeout(()=>join(lastJob),9000));return;}
  media.addEventListener('ended',later,{once:true});
  closing.push(setTimeout(function check(){if(media.paused&&!media.ended)join(lastJob);else if(!media.ended)closing.push(setTimeout(check,4000));},12000));
 }
 function land(job){
  status('');lastJob=job;
  const box=$('[data-hc-result]'),kind=job.kind||job.result.kind||'image',url=job.result.url||fileOf(job.result.assetId);
  box.style.setProperty('--hc-acc',ACCENT[kind]||ACCENT.image);
  const reveal=(top,html,after)=>{box.innerHTML=html;box.style.top=top+'px';box.classList.add('is-in');after?.();};
  const fit=(w0,h0)=>{const h=Math.min(H*.56,600*(H/1080)),w=Math.min(W*.7,h*w0/h0),hh=w*h0/w0;return {x:Math.round(W/2-w/2),y:Math.round(H*.54-hh/2),w:Math.max(1,Math.round(w)),h:Math.max(1,Math.round(hh))};};
  if(isSound(kind)){
   // The points gather exactly where the player's waveform will be.
   const unit=H/1080,total=Math.min(W*.5,760*unit),lead=80*unit,rect={x:Math.round(W/2-total/2+lead),y:Math.round(H*.44-75*unit),w:Math.round(total-lead),h:Math.round(150*unit)};
   void soundPeaks(job.result.assetId).then(peaks=>{
    if(!root)return;
    const said=kind==='voice'&&job.prompt?`<p class="hc-said-line">“${esc(job.prompt)}”</p>`:'';
    const show=()=>reveal(rect.y,`${playerHtml(job.result.assetId,kind,peaks,true)}${lyricsHtml(job.result.lyrics)}${said}${resultMeta(job)}${resultLinks(job)}`,()=>{const audio=wirePlayer(box,job.result.assetId);wireLyrics(box,audio,job.result.lyrics);audio?.play().catch(()=>{});joinAfter(audio);});
    if(galaxy)galaxy.condense(soundPoints(peaks,rect,`rgb(${ACCENT[kind]||ACCENT.audio})`),show);else show();
   });
   return;
  }
  if(kind==='video'){
   const video=document.createElement('video');video.muted=true;video.preload='auto';video.playsInline=true;video.crossOrigin='anonymous';
   let landed=false;const go=()=>{if(landed||!root)return;landed=true;
    const rect=fit(video.videoWidth||16,video.videoHeight||9);let points=[];try{points=imagePoints(video,rect,2400);}catch{}
    const show=()=>reveal(rect.y,`<video class="hc-video" src="${esc(url)}" style="height:${rect.h}px" controls autoplay playsinline></video>${resultMeta(job)}${resultLinks(job)}`,()=>{
     const player=box.querySelector('video');player.play().catch(()=>{player.muted=true;player.play().catch(()=>{});});joinAfter(player);});
    if(galaxy)galaxy.condense(points,show);else show();};
   video.addEventListener('loadeddata',()=>{video.currentTime=Math.min(.05,video.duration||0);},{once:true});
   video.addEventListener('seeked',go,{once:true});video.addEventListener('error',()=>{galaxy?.dissolve();join(job);},{once:true});
   setTimeout(go,8000);video.src=url;
   return;
  }
  const image=new Image();image.decoding='async';
  image.onload=()=>{
   if(!root)return;
   const rect=fit(image.naturalWidth,image.naturalHeight);
   const show=()=>reveal(rect.y,`<img src="${esc(image.src)}" alt="" style="height:${rect.h}px">${resultMeta(job)}${resultLinks(job)}`,()=>joinAfter(null));
   if(galaxy)galaxy.condense(imagePoints(image,rect,2400),show);else show();
  };
  image.onerror=()=>{galaxy?.dissolve();join(job);};
  image.src=job.result.url||thumb(job.result.assetId);
 }
 // The finished result shrinks into the sky and becomes its nearest star.
 function join(job){
  closing.forEach(clearTimeout);closing=[];
  const box=$('[data-hc-result]');if(!box)return;
  box.querySelectorAll('audio,video').forEach(media=>media.pause());
  if(box.classList.contains('is-in')){box.classList.add('is-away');closing.push(setTimeout(()=>{box.classList.remove('is-in','is-away');box.innerHTML='';},1300));}
  if(job?.result?.assetId&&!items.some(it=>it.assetId===job.result.assetId)){
   const kind=job.kind||job.result.kind||'image';
   const entry={assetId:job.result.assetId,kind,idea:job.idea||'',model:job.model||'',day:tr('today'),fromHome:true,lyrics:job.result.lyrics||null};
   const el=itemElement(entry);el.classList.add('is-new');$('[data-hc-items]').appendChild(el);
   items.forEach(it=>{it.z+=GAP();});shift=-GAP();shiftTarget=0;
   items.unshift({...entry,el,x:-H*.48,y:-H*.16,z:START(),tw:1,hue:isSound(kind)?'k_'+kind:'lime'});buildMarks();
  }
  closing.push(setTimeout(settle,1300));
 }
 // A random older result from the library drifts closer, waits a moment and drifts back.
 const events=createSkyEvents({sprites:SPR,onMemory:()=>{if(memory)return false;void startMemory();return true;}});
 async function startMemory(){
  try{
   if(memoryTotal===null)memoryTotal=Number((await api('/api/gallery/images?limit=1&mediaType=image')).total)||0;
   if(memoryTotal<2||!root)return;
   const low=Math.min(60,memoryTotal-1),offset=low+Math.floor(Math.random()*(memoryTotal-low));
   const row=(await api('/api/gallery/images?limit=1&mediaType=image&offset='+offset)).items?.[0];
   if(!row||!root||items.some(it=>it.assetId===row.id)||memory)return;
   const date=new Date(row.modified),day=Number.isNaN(date.getTime())?'':date.toLocaleDateString(getLocale(),{year:'numeric',month:'long',day:'numeric'});
   const el=document.createElement('button');el.type='button';el.className='hc-it is-memory is-star';el.dataset.hcMemory=row.id;el.setAttribute('aria-label',tr('memory'));
   el.innerHTML=`<img class="hc-pic" src="${esc(thumb(row.id))}" alt=""><span class="hc-cap"><b>${esc(tr('memory'))}</b> · ${esc(day)}</span>`;
   const image=el.querySelector('img');await new Promise(done=>{image.onload=image.onerror=done;});
   if(!root||memory)return;
   $('[data-hc-items]').appendChild(el);
   // Somewhere away from the question, not too near the edge.
   const left=Math.random()<.5,sx=W*(left?.1+Math.random()*.18:.72+Math.random()*.18),sy=H*(.16+Math.random()*.68);
   memory={assetId:row.id,kind:'image',idea:'',model:'',day,el,mode:'star',t0:performance.now()/1000,sx,sy,tx:W*(left?.24:.76),ty:H*.48};
  }catch{}
 }
 // The forgotten one waits as a star unlike the others: it beats twice, sends
 // a gold ripple out, and rests, over and over. Touched, it comes close and
 // shows what it is; left alone, it fades after a while.
 function drawMemory(time,unit){
  if(!memory)return;
  const m=memory,u=Math.max(.8,unit),el=m.el;
  bx.globalCompositeOperation='lighter';
  if(m.mode==='star'){
   const age=time-m.t0,life=90;
   if(age>life){el.remove();memory=null;return;}
   const fade=Math.min(1,age/3,(life-age)/4)*dim,beat=(time-m.t0)%2.8,pulse=Math.exp(-Math.pow((beat-.15)/.09,2))+.7*Math.exp(-Math.pow((beat-.45)/.09,2));
   const core=(7+6*pulse)*u,halo=(30+26*pulse)*u;
   bx.globalAlpha=fade*(.45+.4*pulse);bx.drawImage(SPR.lime,m.sx-halo,m.sy-halo,halo*2,halo*2);
   bx.globalAlpha=fade*(.7+.3*pulse);bx.drawImage(SPR.core,m.sx-core*1.6,m.sy-core*1.6,core*3.2,core*3.2);
   bx.globalAlpha=fade;bx.drawImage(SPR.white,m.sx-core*.6,m.sy-core*.6,core*1.2,core*1.2);
   if(beat>.15&&beat<2.2){const k=(beat-.15)/2.05,r=(8+70*Math.sqrt(k))*u;bx.globalAlpha=fade*.35*Math.pow(1-k,1.8);bx.strokeStyle='rgb(246,231,196)';bx.lineWidth=1.2*u;bx.beginPath();bx.arc(m.sx,m.sy,r,0,Math.PI*2);bx.stroke();}
   el.style.opacity=fade>.3?'1':'0';el.style.pointerEvents=fade>.3?'auto':'none';el.style.zIndex='9000';
   el.style.transform=`translate(${m.sx.toFixed(1)}px,${m.sy.toFixed(1)}px) translate(-50%,-50%)`;
  }else{
   // come close (1.6s), wait, then shrink back into the dark
   const age=time-m.t0,stay=14,life=1.6+stay+2.4;
   if(age>life){el.remove();memory=null;return;}
   const come=ease(Math.min(1,age/1.6)),go=age>1.6+stay?ease(Math.min(1,(age-1.6-stay)/2.4)):0,k=come*(1-go);
   const x=m.sx+(m.tx-m.sx)*k,y=m.sy+(m.ty-m.sy)*k,scale=.05+.95*k*(H/1080)*1.15;
   const glow=(1-k)*.9,gs=40*u;bx.globalAlpha=glow;bx.drawImage(SPR.core,x-gs,y-gs,gs*2,gs*2);
   el.style.opacity=Math.min(1,k*1.4).toFixed(3);el.style.pointerEvents=k>.6?'auto':'none';el.style.setProperty('--hc-capo',Math.max(0,k*2-1).toFixed(3));
   el.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${scale.toFixed(4)})`;
  }
 }
 function touchMemory(){
  if(!memory)return;
  if(memory.mode==='star'){memory.mode='near';memory.t0=performance.now()/1000;memory.el.classList.remove('is-star');return;}
  openView(memory.assetId);
 }
 function openView(asset){
  const it=items.find(row=>row.assetId===asset)||(memory?.assetId===asset?memory:null);if(!it)return;
  const body=$('[data-hc-view-body]');body.closest('.hc-card').style.setProperty('--hc-acc',ACCENT[it.kind]||ACCENT.image);
  body.innerHTML=isSound(it.kind)?`${playerHtml(it.assetId,it.kind,fakePeaks(hash(it.assetId)%97),true)}${lyricsHtml(it.lyrics)}`
   :it.kind==='video'?`<video class="hc-video" src="${esc(fileOf(it.assetId))}" poster="${esc(thumb(it.assetId))}" controls autoplay playsinline></video>`:`<img src="${esc(thumb(it.assetId))}" alt="">`;
  $('[data-hc-view-meta]').innerHTML=`<b>${esc(tr(it.kind||'image'))}</b> · ${esc(it.day)}${it.model?' · '+esc(MODEL_NAMES[it.model]||it.model):''}${it.idea?`<p>${esc(it.idea)}</p>`:''}`;
  $('[data-hc-view-links]').innerHTML=`${it.idea?`<button type="button" class="is-pri" data-hc-again="${esc(it.idea)}">${esc(tr('again'))}</button>`:''}<button type="button" data-hc-open="${esc(it.assetId)}" data-hc-media="${esc(isSound(it.kind)?'audio':it.kind)}">${esc(tr('openAsset'))}</button>`;
  if(lastJob?.result?.assetId===it.assetId)$('[data-hc-view-meta]').insertAdjacentHTML('beforeend',reviewButton(lastJob));
  $('[data-hc-view]').classList.add('is-in');
  if(isSound(it.kind)){const audio=wirePlayer(body,it.assetId);wireLyrics(body,audio,it.lyrics);audio?.play().catch(()=>{});}
 }
 function click(event){
  if(event.target.closest('[data-hc-adjust]')){void submit(event,true);return;}
  if(event.target.closest('[data-hc-review]')){
   const landed=!!event.target.closest('[data-hc-result]'),job=lastJob;
   const dialog=showPictureReview(root,job,fetcher,()=>{if(landed&&root&&lastJob===job)joinAfter(null);});
   if(dialog&&job.kind==='video')root.querySelectorAll('.hc-video').forEach(player=>player.pause());
   if(dialog&&['music','voice','sfx'].includes(job.kind))root.querySelectorAll('[data-hc-player] audio').forEach(player=>player.pause());
   if(dialog&&landed){closing.forEach(clearTimeout);closing=[];}
   return;
  }
  const play=event.target.closest('[data-hc-play]');if(play){const audio=play.closest('[data-hc-player]')?.querySelector('audio');if(audio){if(audio.paused)audio.play().catch(()=>{});else audio.pause();}return;}
  const wave=event.target.closest('[data-hc-wave]');if(wave){const audio=wave.closest('[data-hc-player]')?.querySelector('audio');if(audio&&audio.duration){const r=wave.getBoundingClientRect();audio.currentTime=Math.max(0,Math.min(1,(event.clientX-r.left)/r.width))*audio.duration;audio.play().catch(()=>{});}return;}
  const go=event.target.closest('[data-hc-go]');
  if(go){const value=go.dataset.hcGo;
   if(value==='stop'){void api('/api/home/stop',{}).catch(()=>{});return;}
   if(value==='close'){status('');settle();return;}
   if(pending){const done=pending;pending=null;status(tr('thinking'));done(value);}return;}
  const kind=event.target.closest('[data-hc-kind]');if(kind&&!kind.disabled){selected=kind.dataset.hcKind;pairs?.sync();root.querySelectorAll('[data-hc-kind]').forEach(node=>node.classList.toggle('is-on',node===kind));$('[data-hc-input]').focus();return;}
  const open=event.target.closest('[data-hc-open]');if(open){closeView();openMedia?.(open.dataset.hcOpen,{mediaType:open.dataset.hcMedia==='audio'?'audio':open.dataset.hcMedia});return;}
  const again=event.target.closest('[data-hc-again]');if(again){closeView();if($('[data-hc-result]').classList.contains('is-in'))join(lastJob);closing.push(setTimeout(()=>{const input=$('[data-hc-input]');if(input){input.value=again.dataset.hcAgain;input.focus();}},1400));camTarget=0;return;}
  if(event.target.closest('[data-hc-memory]')){touchMemory();return;}
  const item=event.target.closest('[data-hc-asset]');if(item){openView(item.dataset.hcAsset);return;}
  if(event.target.closest('[data-hc-view]')&&!event.target.closest('.hc-card'))closeView();
 }
 let lastJob=null;
 function closeView(){const view=$('[data-hc-view]');if(!view)return;view.classList.remove('is-in');view.querySelectorAll('audio,video').forEach(media=>media.pause());}
 function key(event){if(event.key==='Escape'&&!root?.querySelector('.rp-review[open]'))closeView();}

 function mount(element){
  unmount();root=element;root.innerHTML=render();alive=true;
  pairs=mountAssistantPairs({host:root,field:'[data-hc-input]',dock:$('[data-hc-front]'),fetcher,esc,
   L:(ko,en)=>getLocale()==='ko'?ko:en,
   context:()=>!busy && ['image','auto'].includes(selected) && !$('[data-hc-view]')?.classList.contains('is-in')
    ?{surface:selected==='image'?'home-image':'home',id:selected,revision:turn}:null,
  });
  stage=$('[data-hc]');bg=$('[data-hc-bg]');bx=bg.getContext('2d');fxc=$('[data-hc-fx]');cx=fxc.getContext('2d');
  if(!SPR.core)Object.assign(SPR,{core:tinted('rgba(255,236,190,.95)'),lime:tinted('rgba(212,242,90,.9)'),blue:tinted('rgba(130,160,255,.85)'),violet:tinted('rgba(180,140,255,.8)'),white:tinted('rgba(235,240,255,.9)'),orange:tinted('rgba(255,178,110,.85)'),red:tinted('rgba(255,112,92,.85)'),rose:tinted('rgba(255,120,150,.8)')});
  for(const [kind,rgb] of Object.entries(ACCENT))SPR['k_'+kind]||=tinted(`rgba(${rgb},.8)`);
  makeStars();size();resizeObserver=new ResizeObserver(size);resizeObserver.observe(stage);
  stage.addEventListener('wheel',wheel,{passive:false});root.addEventListener('click',click);root.addEventListener('submit',submit);root.ownerDocument.addEventListener('keydown',key);
  stage.hcSky=events;last=0;raf=requestAnimationFrame(frame);
  void loadSky();
  // A result still being made when Home opens picks up where it is.
  void api('/api/home/job').then(value=>{const job=value.job;if(!root||!job)return;if(ACTIVE.includes(job.status))watch();else if(!busy&&job.review)lastJob=job;}).catch(()=>{});
 }
 function unmount(){
  pairs?.dispose();pairs=null;
  root?.querySelector('.rp-review')?.close();lastJob=null;
  alive=false;cancelAnimationFrame(raf);clearTimeout(poll);closing.forEach(clearTimeout);closing=[];stopGalaxy();resizeObserver?.disconnect();resizeObserver=null;
  if(root){stage?.removeEventListener('wheel',wheel);root.removeEventListener('click',click);root.removeEventListener('submit',submit);root.ownerDocument.removeEventListener('keydown',key);}
  memory?.el.remove();memory=null;pending=null;busy=false;cam=camTarget=shift=shiftTarget=0;items=[];marks=[];olderFrom=0;olderDone=false;olderLoading=false;root=null;stage=null;
 }
 return {render,mount,unmount};
}
