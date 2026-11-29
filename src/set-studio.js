import {getLocale} from './i18n.js';
import {createShootDesigner} from './set-studio-shoot.js';
import {createRealizePanel} from './set-studio-realize.js';
import {createActingBible} from './set-studio-acting.js';
import {createStageEditor} from './set-studio-stage.js';

// Set studio: one home for places, stand-in actors and filmed takes. Blender stays the engine
// underneath; this page reads the same projects as the Blender workspace and links to it for
// advanced editing.
const base='/api/blender-houses';
const t=(ko,en)=>getLocale()==='ko'?ko:en;
const PROVIDERS=[['codex','Codex'],['claude','Claude'],['gemini','Gemini'],['grok','Grok']];
const INTERIOR={original:['기본 구조','Base build'],studio:['스튜디오 인테리어','Studio interior'],authored:['AI 인테리어','AI interior'],'room-study':['방 하나 연구','Room study'],native:['AI 블렌더 장면','AI Blender scene'],actor:['대역 배우','Stand-in actor'],'actor-take':['연기 촬영','Performance take']};
const STATE={ready:['준비됨','Ready'],building:['짓는 중','Building'],failed:['실패','Failed'],paused:['멈춤','Paused'],installing:['블렌더 준비 중','Preparing Blender'],plan:['평면도 그리는 중','Drawing plan']};

async function api(path,signal,body){
  const options=body===undefined?{signal}:{method:'POST',signal,headers:{'content-type':'application/json','x-awiw-request':'1'},body:JSON.stringify(body)};
  const response=await fetch(base+path,options);
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error?.message||data.message||String(data.error||response.status));
  return data.data??data;
}
const fileUrl=(id,name)=>base+'/'+encodeURIComponent(id)+'/'+name;
const isImage=name=>/\.jpe?g$/i.test(name);
const isFilm=name=>/\.mp4$/i.test(name);
const plural=(n,one,many)=>n+' '+(n===1?one:many);

export function createSetStudio({escapeHtml:e}){
  let host,life,timer,items=[],error='',tab='place',query='',filter='all';
  let detail=null,detailId=null,still=null,mode='look',light='day',panoIndex=0,viewer=null,viewerLife=null;
  let creating=false,form={name:'',brief:'',provider:'codex'},requestId=crypto.randomUUID(),revise={brief:'',provider:'codex'},reviseId=crypto.randomUUID(),sending=false;
  const thumbs=new Map(),loadingThumbs=new Set();
  let lastSig='';
  let stageInfo=null,staging=null,shooting=false,designer=null,realize=null,bible=null,guide={id:'',ready:false,running:false,error:''},guideTimer=0;
  const takeFilms=()=>(model().exports||[]).map((name,i)=>({name,file:'export-'+i+'.bin'})).filter(f=>isFilm(f.name));

  const byId=id=>items.find(item=>item.id===id);
  // A place made from another place (a revision, a kept stage) is one of its versions, whatever its name: the group is one
  // card under the newest version's name. (Grouping by the name before ' · ' split Leo's home, whose versions were renamed,
  // into many cards.)
  function rootOf(item){
    let node=item,guard=0;
    while(node?.kind==='place'&&node.sourceId&&guard++<40){const parent=byId(node.sourceId);if(parent?.kind!=='place')break;node=parent;}
    return node;
  }
  // The card for a group shows the newest finished version (and its name).
  const groupOf=root=>[root,...versionsOf(root)];
  const newest=root=>groupOf(root).sort((a,b)=>b.created.localeCompare(a.created));
  const face=root=>{const all=newest(root);return all.find(item=>item.state==='ready'&&item.cover)||all.find(item=>item.state==='ready')||root;};
  const groupName=root=>versionsOf(root).length?face(root).name:root.name;
  const versionsOf=root=>items.filter(item=>item.kind==='place'&&item.id!==root.id&&rootOf(item)?.id===root.id);
  function visible(){
    const words=query.trim().toLowerCase();
    return items.filter(item=>item.kind===tab&&(tab!=='place'||rootOf(item).id===item.id)
      &&(!words||(item.kind==='place'?groupOf(item):[item]).some(member=>member.name.toLowerCase().includes(words)))
      &&(tab!=='place'||filter==='all'||(filter==='house'?item.floors>0&&item.interior!=='room-study':!(item.floors>0&&item.interior!=='room-study')))
      &&(tab!=='take'||filter==='all'||placeOf(item)?.id===filter));
  }
  const counts=()=>({place:items.filter(i=>i.kind==='place'&&rootOf(i).id===i.id).length,actor:items.filter(i=>i.kind==='actor').length,acting:bible?.count()??'',take:items.filter(i=>i.kind==='take').length});
  const stateLabel=item=>t(...(STATE[item.state]||[item.state,item.state]));
  const stateClass=item=>item.state==='ready'?'is-ok':item.state==='failed'?'is-bad':item.state==='paused'?'':'is-run';
  const kindLabel=item=>t(...(INTERIOR[item.interior]||['',''])).trim();
  function badge(item){
    if(item.kind==='place'){
      const parts=[];
      if(item.floors>1)parts.push(t(item.floors+'층',plural(item.floors,'floor','floors')));
      if(item.rooms)parts.push(t('방 '+item.rooms,plural(item.rooms,'room','rooms')));
      if(item.shots)parts.push(t('카메라 '+item.shots,plural(item.shots,'camera','cameras')));
      if(item.panoramas)parts.push('360°');
      return parts.join(' · ');
    }
    if(item.kind==='take'){const films=item.exports.filter(isFilm).length;return films?t('영상 '+films,plural(films,'film','films')):'';}
    return '';
  }

  function remember(){
    const params=new URLSearchParams();if(tab!=='place')params.set('tab',tab);if(detailId)params.set('id',detailId);
    const url=new URL(location.href);url.hash='director/set-studio'+(params.size?'?'+params:'');history.replaceState(history.state,'',url);
  }

  // ---------- thumbnails ----------
  function thumb(item){
    if(!item.cover||item.state!=='ready')return;
    const key=item.id+'|'+item.cover;
    if(thumbs.has(key)||loadingThumbs.has(key))return;
    loadingThumbs.add(key);
    api('/'+encodeURIComponent(item.id)+'/preview?shot='+encodeURIComponent(item.cover),life.signal).then(data=>{
      thumbs.set(key,'data:'+data.preview.mimeType+';base64,'+data.preview.data);
      // In the shoot designer, fill the picture in place: a full redraw could swallow a click on the plan.
      if(shooting){host?.querySelectorAll('[data-shoot-set="'+CSS.escape(item.id)+'"] .sh-opt-img,[data-shoot-actor="'+CSS.escape(item.id)+'"] .sh-opt-img').forEach(node=>{node.style.backgroundImage='url("'+thumbs.get(key)+'")';});return;}
      host?.querySelectorAll('[data-thumb="'+CSS.escape(key)+'"]').forEach(node=>{node.style.backgroundImage='url("'+thumbs.get(key)+'")';node.classList.add('is-loaded');});
    }).catch(()=>{}).finally(()=>loadingThumbs.delete(key));
  }
  const cover=item=>{const key=item.id+'|'+item.cover,src=thumbs.get(key);return '<div class="ss-cover'+(src?' is-loaded':'')+'" data-thumb="'+e(key)+'"'+(src?' style="background-image:url(&quot;'+src+'&quot;)"':'')+'>';};

  // ---------- list ----------
  function card(root){
    const versions=root.kind==='place'?versionsOf(root).length:0,item=root.kind==='place'?face(root):root;
    const title=groupName(root);
    const where=item.kind==='take'?placeOf(item):null;
    const sub=item.kind==='take'?(where?groupName(where):t('장소 정보 없음','No place recorded')):[kindLabel(item),versions?t('버전 '+(versions+1),(versions+1)+' versions'):''].filter(Boolean).join(' · ');
    return '<button type="button" class="ss-card" data-open="'+e(item.id)+'">'+cover(item)+
      '<span class="ss-state '+stateClass(item)+'">'+e(stateLabel(item))+'</span>'+(badge(item)?'<span class="ss-badge">'+e(badge(item))+'</span>':'')+'</div>'+
      '<span class="ss-card-meta"><strong>'+e(title)+'</strong><span>'+e(sub)+'</span></span></button>';
  }
  function addCard(){
    if(tab==='actor')return '<div class="ss-card ss-add"><strong>'+t('새 대역 배우','New stand-in actor')+'</strong><p>'+t('캐릭터와 체격(키·어깨·다리 길이)을 맞춘 3D 대역이에요. 얼굴은 실사화 단계에서 캐릭터 사진으로 그려요.','A 3D stand-in matched to your character’s build. The face comes from the character’s pictures when the shot is made real.')+'</p><a class="button" href="#director/blender?start=new-actor">'+t('대역 배우 만들기','Make a stand-in')+'</a></div>';
    if(tab==='take'){const place=filter!=='all'&&byId(filter);return '<div class="ss-card ss-add"><strong>'+t('새 촬영','New shoot')+'</strong><p>'+t('장소를 고르고, 누가 어떤 동선으로 걷고 앉을지 평면도에서 정해요.','Choose a place, then set who walks and sits where on the plan.')+'</p><button type="button" class="button is-primary" data-act="shoot"'+(place?' data-set="'+e(face(place).id)+'"':'')+'>'+t('촬영 시작','Start a shoot')+'</button></div>';}
    return '<div class="ss-card ss-add"><strong>'+t('새 장소 만들기','Make a new place')+'</strong>'+
      '<button type="button" class="ss-way" data-act="create">'+t('설명으로','From a description')+'<small>'+t('"햇살 드는 서울 원룸"','“A sunny Seoul studio flat”')+'</small></button>'+
      '<span class="ss-way is-soon">'+t('사진으로','From photos')+'<small>'+t('준비 중','Coming soon')+'</small></span>'+
      '<span class="ss-way is-soon">'+t('스토리에서','From a story')+'<small>'+t('준비 중','Coming soon')+'</small></span>'+
      '<a class="ss-way" href="#director/blender?start=new">'+t('직접 배치','Lay it out yourself')+'<small>'+t('층·방 크기 고르기','Floors and room sizes')+'</small></a>'+
      '<a class="ss-way" href="#director/blender?start=new-study">'+t('방 하나 연구','Single room study')+'<small>'+t('기본 거실 세트','Built-in living room')+'</small></a></div>';
  }
  function createForm(){
    return '<form class="ss-create" data-create><div class="ss-create-head"><strong>'+t('설명으로 새 장소 만들기','Make a place from a description')+'</strong><button type="button" class="button" data-act="close-create">'+t('닫기','Close')+'</button></div>'+
      '<label><span>'+t('장소 이름','Place name')+'</span><input data-form="name" maxlength="80" required value="'+e(form.name)+'" placeholder="'+e(t('예: 레오의 원룸','e.g. Leo’s studio flat'))+'"></label>'+
      '<label class="is-wide"><span>'+t('어떤 장소인가요','Describe the place')+'</span><textarea data-form="brief" maxlength="3000" required rows="3" placeholder="'+e(t('예: 남향 큰 창이 있는 서울 오래된 아파트 거실. 빈티지 소파와 원목 바닥, 오후 햇살.','e.g. An old Seoul apartment living room with a big south window, vintage sofa, wood floor and afternoon sun.'))+'">'+e(form.brief)+'</textarea></label>'+
      '<label><span>'+t('맡길 AI','AI to build it')+'</span><select data-form="provider">'+PROVIDERS.map(([v,l])=>'<option value="'+v+'"'+(v===form.provider?' selected':'')+'>'+l+'</option>').join('')+'</select></label>'+
      '<div class="ss-create-foot"><span>'+t('연결된 AI가 블렌더 장면을 짓고, 끝나면 목록에 나타나요.','Your connected AI builds the Blender scene; it appears here when done.')+'</span><button class="button is-primary" type="submit"'+(sending?' disabled':'')+'>'+t('짓기 시작','Start building')+'</button></div></form>';
  }
  function list(){
    const c=counts(),rows=visible();
    const chip=([v,l])=>'<button type="button" class="ss-chip'+(filter===v?' is-on':'')+'" data-filter="'+e(v)+'">'+e(l)+'</button>';
    const takePlaces=tab==='take'?[...new Map(items.filter(i=>i.kind==='take').map(placeOf).filter(Boolean).map(p=>[p.id,p])).values()]:[];
    const chips=tab==='place'?[['all',t('전체','All')],['house',t('집 전체','Whole houses')],['room',t('방·장면','Rooms & scenes')]].map(chip).join('')
      :tab==='take'?[['all',t('최근 촬영','Recent')],...takePlaces.map(p=>[p.id,groupName(p)])].map(chip).join(''):'';
    return '<div class="ss-top"><div class="ss-tabs" role="tablist">'+
      [['place',t('장소','Places')],['acting',t('연기 바이블','Acting bible')],['take',t('촬영','Shoots')]].map(([v,l])=>'<button type="button" role="tab" aria-selected="'+(tab===v)+'" data-tab="'+v+'">'+e(l)+' <b>'+c[v]+'</b></button>').join('')+'</div></div>'+
      (tab==='acting'?bible.render():
      '<div class="ss-bar"><input class="ss-search" type="search" data-query value="'+e(query)+'" placeholder="'+e(t('이름으로 찾기','Find by name'))+'">'+chips+'<span class="ss-grow"></span><span class="ss-sort">'+t('최근 만든 순','Newest first')+'</span></div>'+
      (error?'<p class="ss-error" role="alert">'+e(error)+'</p>':'')+(creating?createForm():'')+
      '<div class="ss-grid">'+(tab==='take'&&filter==='all'?rows.slice(0,12):rows).map(card).join('')+addCard()+'</div>'+
      (tab==='take'&&filter==='all'&&rows.length>12?'<p class="ss-empty">'+e(t('최근 12개만 보여요. 위에서 장소를 고르면 그 장소의 촬영이 모두 나와요.','Showing the 12 most recent. Pick a place above to see all of its shoots.'))+'</p>':'')+
      (rows.length?'':'<p class="ss-empty">'+e(query?t('찾는 항목이 없어요.','Nothing matches.'):t('아직 없어요.','Nothing here yet.'))+'</p>'));
  }
  // Shoots are found by where they were filmed.
  function placeOf(item){
    let node=item,guard=0;
    while(node&&node.kind!=='place'&&node.sourceId&&guard++<20)node=byId(node.sourceId);
    return node?.kind==='place'?rootOf(node):null;
  }

  // ---------- detail ----------
  const model=()=>detail?.model||{};
  function stills(){
    const m=model(),item=byId(detailId)||{};
    const staged=(stageInfo?.id===item.id?stageInfo.cameras:[]).filter(c=>c.url).map(c=>({key:'stage:'+c.name,label:c.name,url:c.url}));
    if(m.native)return [...staged,...(m.exports||[]).map((name,i)=>({key:'export-'+i+'.bin',name,label:name.replace(/^\d+-/,'').replace(/\.[a-z0-9]+$/i,'').replace(/[-_]/g,' ')})).filter(s=>isImage(s.name)&&!/4k/i.test(s.name))];
    const rooms=(m.rooms||[]).map(r=>({key:r.id,label:r.name,room:true})),shots=(m.shots||[]).map(s=>({key:s.id,label:s.name}));
    const list=[...rooms,...shots].map(s=>({...s,file:s.key+'-'+(m.study?'day':light)+'.jpg'}));
    if(item.viewable)list.push({key:'exterior',label:t('외관','Exterior'),file:'exterior-'+light+'.jpg'});
    return [...staged,...list];
  }
  const stillFile=s=>s.file||s.key;
  const stillUrl=(id,s)=>s.url||fileUrl(id,stillFile(s));
  const hasNight=()=>Boolean(!model().native&&!model().study&&model().rooms?.length);
  const panoramas=()=>{const m=model();if(m.study)return (m.panoramas||[]).map(name=>({file:name}));if(m.native)return (m.exports||[]).map((name,i)=>({name,file:'export-'+i+'.bin'})).filter(p=>/panorama/i.test(p.name)&&isImage(p.name));return [];};
  const lookable=()=>Boolean(byId(detailId)?.viewable)||panoramas().length>0;
  function placeDetail(item){
    if(item.state==='ready')loadStage(item.id);
    const list=stills(),current=list.find(s=>s.key===still)||list[0];
    const versions=versionsOf(rootOf(item)),root=rootOf(item);
    const look=mode==='look'&&lookable();
    const seg=(name,options,value)=>'<div class="ss-seg" role="group">'+options.map(([v,l])=>'<button type="button" data-'+name+'="'+v+'" aria-pressed="'+(value===v)+'">'+e(l)+'</button>').join('')+'</div>';
    const viewerInner=look?'<canvas data-view></canvas><span class="ss-hint">'+e(t('드래그해서 둘러보기 · 휠로 앞뒤 이동','Drag to look around · scroll to move'))+'</span><span class="ss-loading" data-view-loading>'+e(t('3D 장면을 여는 중…','Opening the 3D scene…'))+'</span>'
      :current?'<img alt="'+e(current.label)+'" src="'+e(stillUrl(item.id,current))+'">':'<span class="ss-loading">'+e(t('아직 렌더된 장면이 없어요.','No rendered views yet.'))+'</span>';
    const shots=(model().shots||[]);
    return '<div class="ss-detail-head"><button type="button" class="ss-back" data-act="back">← '+t('세트장','Set studio')+'</button><h2>'+e(item.name)+'</h2>'+
      (item.state!=='ready'?'<span class="ss-state '+stateClass(item)+'">'+e(stateLabel(item))+'</span>':'')+'<span class="ss-grow"></span>'+
      '<button type="button" class="button is-quiet" data-act="rename">'+t('이름 바꾸기','Rename')+'</button><button type="button" class="button is-quiet" data-act="trash">'+t('휴지통으로','Move to trash')+'</button>'+'<a class="button" href="#director/blender?house='+e(item.id)+'">'+t('고급 편집','Advanced editing')+'</a>'+
      '<button type="button" class="button is-primary" data-act="shoot" data-set="'+e(item.id)+'">'+t('이 장소에서 촬영','Shoot in this place')+'</button></div>'+
      '<div class="ss-detail"><div class="ss-stage"><div class="ss-viewer">'+viewerInner+
      '<div class="ss-hud">'+(lookable()?seg('mode',[['look',t('둘러보기','Look around')],['stills',t('사진','Stills')]],look?'look':'stills'):'')+(hasNight()?seg('light',[['day',t('낮','Day')],['night',t('밤','Night')]],light):'')+'</div>'+
      (look&&panoramas().length>1?'<div class="ss-hud ss-hud-right">'+seg('pano',panoramas().map((_,i)=>[String(i),t('360° '+(i+1),'360° '+(i+1))]),String(panoIndex))+'</div>':'')+
      (current&&!look?'<div class="ss-viewer-actions"><a class="button" download href="'+e(stillUrl(item.id,current))+'">'+t('이 사진 받기','Download this still')+'</a></div>':'')+'</div>'+
      '<div class="ss-strip">'+list.map(s=>'<button type="button" class="ss-still'+(current?.key===s.key&&!look?' is-on':'')+'" data-still="'+e(s.key)+'"><img loading="lazy" alt="" src="'+e(stillUrl(item.id,s))+'"><span>'+e(s.label)+'</span></button>').join('')+'</div></div>'+
      '<aside class="ss-panel">'+
      (shots.length?'<h3>'+t('카메라 자리','Camera spots')+'</h3><div class="ss-shots">'+shots.map(s=>'<button type="button" data-still="'+e(s.id)+'"><img loading="lazy" alt="" src="'+e(fileUrl(item.id,s.id+'-'+(model().study?'day':light)+'.jpg'))+'"><span>'+e(s.name)+'</span></button>').join('')+'</div>':'')+
      stagePanel(item)+
      '<h3>'+t('이 장소','This place')+'</h3><dl class="ss-kv">'+
        (item.floors&&item.interior!=='room-study'?'<dt>'+t('구성','Layout')+'</dt><dd>'+e(badge(item))+'</dd>':'')+
        '<dt>'+t('만든 방법','Made as')+'</dt><dd>'+e(kindLabel(item))+'</dd>'+
        '<dt>'+t('만든 날','Created')+'</dt><dd>'+e(new Date(item.created).toLocaleDateString(getLocale()))+'</dd>'+
        (root.id!==item.id?'<dt>'+t('원본','Original')+'</dt><dd><button type="button" class="ss-link" data-open="'+e(root.id)+'">'+e(root.name)+'</button></dd>':'')+
      '</dl>'+
      (versions.length?'<h3>'+t('버전','Versions')+' <b>'+(versions.length+1)+'</b></h3><div class="ss-versions">'+newest(root).map(v=>'<button type="button" data-open="'+e(v.id)+'"'+(v.id===item.id?' aria-current="true"':'')+'>'+e(v.name)+'<span>'+e([v.id===face(root).id?t('최신','Newest'):'',(v.created||'').slice(0,10),kindLabel(v)].filter(Boolean).join(' · '))+'</span></button>').join('')+'</div>':'')+
      (item.state==='ready'?'<h3>'+t('AI로 고치기','Revise with AI')+'</h3><form class="ss-revise" data-revise><textarea data-revise-brief maxlength="3000" rows="4" placeholder="'+e(t('예: 소파를 창 쪽으로 돌리고, 러그를 따뜻한 색으로 바꿔 줘','e.g. Turn the sofa toward the window and make the rug a warm colour'))+'">'+e(revise.brief)+'</textarea>'+
        '<p class="ss-revise-note">'+t('원본은 그대로 두고 새 버전으로 만들어요.','The original stays; this makes a new version.')+'</p>'+
        '<div class="ss-revise-row"><label><span>'+t('맡길 AI','AI')+'</span><select data-revise-provider>'+PROVIDERS.map(([v,l])=>'<option value="'+v+'"'+(v===revise.provider?' selected':'')+'>'+l+'</option>').join('')+'</select></label><button class="button is-primary" type="submit"'+(sending?' disabled':'')+'>'+t('새 버전 만들기','Make a new version')+'</button></div></form>':'')+
      (item.error?'<p class="ss-error">'+e(item.error)+'</p>':'')+
      '<div class="ss-advanced"><a class="button" download href="'+e(fileUrl(item.id,'house.blend'))+'">.blend '+t('받기','download')+'</a><a class="button" href="#director/blender?house='+e(item.id)+'">'+t('블렌더 화면에서 열기','Open in Blender workspace')+'</a></div>'+
      '</aside></div>'+placeShoots(root);
  }
  // Stage cameras: cameras solved from a chosen picture, each with its picture (set-studio-stage.js).
  function loadStage(id){
    if(stageInfo?.id===id)return;stageInfo={id,cameras:[]};
    api('/'+encodeURIComponent(id)+'/stage',life.signal).then(st=>{if(stageInfo?.id!==id)return;stageInfo.cameras=st.cameras||[];if(detailId===id&&!staging?.active&&st.cameras?.length)paint();}).catch(()=>{});
  }
  function stagePanel(item){
    if(item.state!=='ready')return '';
    loadStage(item.id);
    const cams=stageInfo?.id===item.id?stageInfo.cameras:[];
    return '<h3>'+t('무대 카메라','Stage cameras')+(cams.length?' <b>'+cams.length+'</b>':'')+'</h3>'+
      (cams.length?'<div class="ss-shots">'+cams.map(c=>'<button type="button" class="sg-cam" data-still="'+e('stage:'+c.name)+'"><img loading="lazy" alt="" src="'+e(c.url)+'"><span>'+e(c.name)+'<small>'+e(c.zoom+'× · '+c.lens+' mm')+'</small></span></button>').join('')+'</div>':'<p class="sh-note">'+e(t('고른 사진을 이 장소의 카메라로 만들어요. 그 카메라로 찍으면 사진 속 방 그대로 실사화돼요.','Turn a chosen picture into a camera of this place. Shoots from it are realized in the room of the picture.'))+'</p>')+
      '<button type="button" class="button" data-act="stage" data-set="'+e(item.id)+'">'+t('사진으로 카메라 만들기','Camera from a picture')+'</button>';
  }
  // The shoots filmed in a place, whichever of its versions they used.
  const shootsIn=root=>items.filter(i=>i.kind==='take'&&placeOf(i)?.id===root.id);
  function placeShoots(root){
    const takes=shootsIn(root);
    return '<section class="ss-section ss-place-shoots"><header><strong>'+t('이 장소의 촬영','Shoots in this place')+'</strong><span>'+e(t('촬영 '+takes.length,plural(takes.length,'shoot','shoots')))+'</span></header>'+
      (takes.length?'<div class="ss-grid">'+takes.map(card).join('')+'</div>':'<p class="ss-empty">'+t('아직 이 장소에서 찍은 촬영이 없어요. 위의 \'이 장소에서 촬영\'으로 시작해요.','No shoots here yet. Start one with “Shoot in this place” above.')+'</p>')+'</section>';
  }
  // The shoot's blocking guide (empty set + pillar). Start it once the take is ready.
  async function watchGuide(id){
    clearTimeout(guideTimer);
    if(guide.id!==id)guide={id,ready:false,running:false,error:''};
    try{
      let g=await api('/'+encodeURIComponent(id)+'/guide?camera=wide',life.signal);
      if(!g.ready&&!g.running)g=await api('/'+encodeURIComponent(id)+'/guide',life.signal,{camera:'wide'});
      if(guide.id!==id)return;
      guide.ready=Boolean(g.ready);guide.running=!g.ready;
    }catch(err){if(guide.id===id)guide.error=err.message;}
    if(detailId===id)repaintTake();
    if(guide.id===id&&!guide.ready&&!guide.error&&detailId===id)guideTimer=setTimeout(()=>watchGuide(id),4000);
  }
  const MOMENTS={'moment-1-start':['출발','Start'],'moment-2-turn':['돌기','Turn'],'moment-3-sit':['앉기','Sit'],'moment-4-seated':['앉은 뒤','Seated'],stage:['대표 장면','Key frame']};
  // ---------- a finished shoot: monitor, results strip and the make-it-real panel ----------
  function takeExtras(item){
    const images=(model().exports||[]).map((name,i)=>({name,file:'export-'+i+'.bin'})).filter(f=>isImage(f.name));
    const still=images.find(f=>/stage|seated/i.test(f.name))||images[0];
    return {guide:{ready:guide.id===item.id&&guide.ready,error:guide.id===item.id?guide.error:'',url:fileUrl(item.id,'guide-wide.mp4')},still:still?fileUrl(item.id,still.file):''};
  }
  function takeMeta(item){
    const set=item.sourceId?byId(item.sourceId):null;
    return '<dl class="ss-kv tk-meta">'+(set?'<dt>'+t('장소','Place')+'</dt><dd><button type="button" class="ss-link" data-open="'+e(set.id)+'">'+e(set.name)+'</button></dd>':'')+
      '<dt>'+t('만든 날','Created')+'</dt><dd>'+e(new Date(item.created).toLocaleDateString(getLocale()))+'</dd></dl>';
  }
  let takeHtml={};
  // Who is in the shoot, by the take's own cast (names arrive with the character list).
  function takeChips(item){
    const set=item.sourceId?byId(item.sourceId):null,st=realize.state;
    const name=id=>st.characters?.find(c=>c.id===id)?.name||'';
    const walker=name(detail?.author?.characterId),pair=detail?.author?.partner;
    const chip=text=>'<span class="tk-chip">'+e(text)+'</span>';
    return '<span class="tk-chips" data-rz-chips>'+(set?'<button type="button" class="tk-chip is-place" data-open="'+e(set.id)+'">'+e(set.name)+'</button>':'')+
      (walker?chip(walker+' · '+(pair?t('걸어옴','walks in'):t('주인공','lead'))):'')+
      (pair&&st.characters?chip((name(pair.characterId)||t('함께 있는 사람','Second person'))+' · '+(pair.pose==='stand'?t('서 있음','standing'):t('앉아 있음','seated'))):'')+'</span>';
  }
  const takeParts=item=>({...realize.parts(item,takeExtras(item),takeMeta(item)),chips:takeChips(item)});
  function takeDetail(item){
    const parts=takeParts(item);takeHtml={...parts};
    return '<div class="ss-detail-head"><button type="button" class="ss-back" data-act="back">← '+t('세트장','Set studio')+'</button><h2>'+e(item.name)+'</h2>'+parts.chips+
      '<span class="ss-grow"></span><button type="button" class="button is-quiet" data-act="rename">'+t('이름 바꾸기','Rename')+'</button><button type="button" class="button is-quiet" data-act="trash">'+t('휴지통으로','Move to trash')+'</button>'+'<a class="button" href="#director/blender?house='+e(item.id)+'">'+t('고급 편집','Advanced editing')+'</a></div>'+
      '<div class="ss-detail tk"><div class="ss-stage tk-stage">'+parts.monitor+parts.info+parts.strip+'</div>'+parts.side+'</div>'+
      (item.error?'<p class="ss-error">'+e(item.error)+'</p>':'');
  }
  // Redraw only the parts whose markup changed; a field being typed in keeps its panel until it loses focus.
  function repaintTake(){
    const item=detailId&&byId(detailId);
    if(!host||!item||shooting||item.kind!=='take'||item.state!=='ready'||!host.querySelector('.tk'))return;
    const parts=takeParts(item);
    for(const [key,html] of Object.entries(parts)){
      if(takeHtml[key]===html)continue;
      const node=host.querySelector('[data-rz-'+key+']');if(!node)continue;
      if(key==='side'&&node.contains(document.activeElement)&&document.activeElement.matches('input,textarea'))continue;
      const tpl=document.createElement('template');tpl.innerHTML=html;const fresh=tpl.content.firstElementChild,left=node.scrollLeft,top=node.scrollTop;node.replaceWith(fresh);if(fresh){fresh.scrollLeft=left;fresh.scrollTop=top;}takeHtml[key]=html;
    }
    markPick();
  }
  const markPick=()=>{const id=realize.selected();for(const b of host?.querySelectorAll('[data-rz-pick]')||[])b.classList.toggle('is-on',b.dataset.rzPick===id);};
  function mediaDetail(item){
    if(item.kind==='take'&&item.state==='ready')return takeDetail(item);
    const exports=model().exports||[];
    const films=exports.map((name,i)=>({name,file:'export-'+i+'.bin'})).filter(f=>isFilm(f.name));
    const images=exports.map((name,i)=>({name,file:'export-'+i+'.bin'})).filter(f=>isImage(f.name));
    const set=item.kind==='take'&&item.sourceId?byId(item.sourceId):null;
    return '<div class="ss-detail-head"><button type="button" class="ss-back" data-act="back">← '+t('세트장','Set studio')+'</button><h2>'+e(item.name)+'</h2>'+
      (item.state!=='ready'?'<span class="ss-state '+stateClass(item)+'">'+e(stateLabel(item))+'</span>':'')+'<span class="ss-grow"></span>'+
      '<button type="button" class="button is-quiet" data-act="rename">'+t('이름 바꾸기','Rename')+'</button><button type="button" class="button is-quiet" data-act="trash">'+t('휴지통으로','Move to trash')+'</button>'+'<a class="button" href="#director/blender?house='+e(item.id)+'">'+t('고급 편집','Advanced editing')+'</a>'+
      (item.kind==='actor'?'<button type="button" class="button is-primary" data-act="shoot" data-actor="'+e(item.id)+'">'+t('이 배우로 촬영','Shoot with this stand-in')+'</button>':'')+'</div>'+
      '<div class="ss-media">'+
        films.map(f=>'<figure><video controls preload="metadata" src="'+e(fileUrl(item.id,f.file))+'"></video><figcaption>'+e(f.name.replace(/\.mp4$/i,''))+'</figcaption></figure>').join('')+
        images.map(f=>{const key=f.name.replace(/\.[a-z]+$/i,''),m=MOMENTS[key];return '<figure><img alt="" src="'+e(fileUrl(item.id,f.file))+'"><figcaption>'+e(m?t(m[0],m[1]):key)+'</figcaption></figure>';}).join('')+
        (!films.length&&!images.length?(item.state==='failed'||item.state==='ready'||item.state==='paused'?'<p class="ss-empty">'+t('아직 결과가 없어요.','No results yet.')+'</p>'
          :'<div class="ss-progress"><span class="ss-spinner" aria-hidden="true"></span><div><strong>'+t('블렌더가 작업 중이에요','Blender is working on it')+'</strong><span>'+e(detail?.stage||t('준비 중','Getting ready'))+(detail?.frame?' · '+t('프레임 ','frame ')+detail.frame:'')+'</span><small>'+t('보통 몇 분 걸려요. 이 화면은 끝나면 저절로 바뀌어요.','This usually takes a few minutes. The page updates when it is done.')+'</small></div></div>'):'')+
      '</div>'+

      '<dl class="ss-kv ss-kv-wide"><dt>'+t('종류','Kind')+'</dt><dd>'+e(kindLabel(item))+'</dd>'+
        (set?'<dt>'+t('장소','Place')+'</dt><dd><button type="button" class="ss-link" data-open="'+e(set.id)+'">'+e(set.name)+'</button></dd>':'')+
        '<dt>'+t('만든 날','Created')+'</dt><dd>'+e(new Date(item.created).toLocaleDateString(getLocale()))+'</dd></dl>'+
      (item.error?'<p class="ss-error">'+e(item.error)+'</p>':'');
  }

  // ---------- 3D and 360° viewers ----------
  function haltViewer(){viewerLife?.abort();viewerLife=null;viewer=null;}
  function startViewer(){
    const canvas=host.querySelector('[data-view]');if(!canvas||!detail)return;
    const item=byId(detailId);const ctrl=new AbortController();viewerLife=ctrl;
    const done=()=>host?.querySelector('[data-view-loading]')?.remove();
    const fail=err=>{const node=host?.querySelector('[data-view-loading]');if(node)node.textContent=err.message;};
    if(item?.viewable){
      import('./blender-house-view.js').then(({openHouseModel})=>ctrl.signal.aborted?null:openHouseModel(canvas,fileUrl(item.id,'house.glb'),detail.model,ctrl.signal,detail.materials?.environment)).then(v=>{
        if(!v||ctrl.signal.aborted)return;viewer=v;const first=(detail.model.rooms.find(r=>r.kind==='living')||detail.model.rooms[0])?.id;viewer.select(still&&still!=='exterior'?still:first||'exterior');done();
      }).catch(err=>{if(!ctrl.signal.aborted)fail(err);});
    }else{
      const pano=panoramas()[panoIndex]||panoramas()[0];if(!pano)return;
      openPanorama(canvas,fileUrl(item.id,pano.file),ctrl.signal).then(v=>{if(ctrl.signal.aborted)return;viewer=v;done();}).catch(err=>{if(!ctrl.signal.aborted)fail(err);});
    }
  }

  // ---------- render ----------
  // A repaint rebuilds the page; keep the strips (and the page) scrolled where the user left them.
  function keepScroll(){
    const saved=[...host.querySelectorAll('.ss-strip,.ss-shots,.tk-strip,.ss')].map((el,i)=>[el.className.split(' ')[0]+':'+i,el.scrollLeft,el.scrollTop]);
    return ()=>{const now=[...host.querySelectorAll('.ss-strip,.ss-shots,.tk-strip,.ss')];for(const [key,left,top] of saved){const [cls,i]=key.split(':');const el=now[Number(i)];if(el&&el.className.split(' ')[0]===cls){el.scrollLeft=left;el.scrollTop=top;}}};
  }
  function paint(){
    if(!host)return;
    const restore=keepScroll();queueMicrotask(()=>host&&restore());
    haltViewer();
    if(staging?.active){host.innerHTML='<div class="ss">'+staging.render(byId(staging.setId))+'</div>';return;}
    if(shooting){
      // One choice per place (its newest finished version), plus the set already chosen.
      const chosen=designer.state.setId&&byId(designer.state.setId);
      const places=[...new Set([...items.filter(i=>i.kind==='place'&&rootOf(i).id===i.id).map(face),...(chosen?[chosen]:[])])].filter(i=>i.state==='ready');
      const actors=items.filter(i=>i.kind==='actor'&&i.state==='ready');
      host.innerHTML='<div class="ss">'+designer.render(places,actors)+'</div>';
      [...places,...actors].forEach(thumb);return;
    }
    const item=detailId&&byId(detailId);
    host.innerHTML='<div class="ss">'+(item?(item.kind==='place'?placeDetail(item):mediaDetail(item)):list())+'</div>';
    if(item){if(item.kind==='place')shootsIn(rootOf(item)).forEach(thumb);if(item.kind==='place'&&mode==='look'&&lookable()&&detail)startViewer();if(item.kind==='take'&&item.state==='ready')markPick();if(item.kind==='take'&&item.state==='ready'&&detail?.id===item.id){realize.open(item.id,takeFilms(),detail.author?.characterId,detail.author?.outfitId);if(guide.id!==item.id||!guide.ready&&!guideTimer)watchGuide(item.id);}}
    else if(tab==='acting')bible.open();
    else visible().forEach(root=>thumb(root.kind==='place'?face(root):root));
  }
  async function load(){
    const data=await api('?view=library',life.signal);items=data.items;error='';
    if(detailId&&!byId(detailId))detailId=null;
    // Refresh the open project while it is working, and once more when it finishes.
    const open=detailId&&byId(detailId);
    if(detailId&&(!detail||detail.id!==detailId||open&&(open.state!=='ready'||detail.state!=='ready')))detail=await api('/'+encodeURIComponent(detailId),life.signal);
    // Polling must not rebuild the page (images and videos flash) unless something changed.
    const sig=JSON.stringify(items)+JSON.stringify(detail&&{id:detail.id,state:detail.state,stage:detail.stage,frame:detail.frame,error:detail.error,exports:detail.model?.exports});
    if(!shooting&&!staging?.active&&sig!==lastSig){lastSig=sig;paint();}schedule();
  }
  function schedule(){
    clearTimeout(timer);
    if(items.some(item=>!['ready','failed','paused'].includes(item.state)))timer=setTimeout(()=>load().catch(report),3000);
  }
  function report(err){if(life?.signal.aborted)return;error=err.message;paint();}
  async function open(id){
    detailId=id;still=null;mode='look';light='day';panoIndex=0;revise={brief:'',provider:revise.provider};reviseId=crypto.randomUUID();
    const item=byId(id);if(item)tab=item.kind;
    detail=null;remember();paint();
    detail=await api('/'+encodeURIComponent(id),life.signal);
    if(detailId===id)paint();

  }

  function mount(target){
    unmount();host=target;life=new AbortController();lastSig='';const opts={signal:life.signal};
    const params=new URLSearchParams(location.hash.split('?')[1]);
    tab=['place','acting','take'].includes(params.get('tab'))?params.get('tab'):'place';detailId=params.get('id');
    host.innerHTML='<div class="ss"><p class="ss-empty">'+t('세트장을 여는 중…','Opening Set studio…')+'</p></div>';
    shooting=false;
    realize=createRealizePanel({e,t,fileUrl,signal:life.signal,repaint:()=>repaintTake()});
    bible=createActingBible({e,t,signal:life.signal,repaint:countOnly=>{const count=host?.querySelector('[data-tab="acting"] b');if(count)count.textContent=bible.count()??'';if(countOnly)return;const node=host?.querySelector('.ab');if(!node||shooting||detailId||tab!=='acting')return;
      const focus=document.activeElement?.matches?.('[data-ab-custom],[data-ab-query]')?document.activeElement:null,key=focus&&[...focus.attributes].find(a=>a.name.startsWith('data-ab-'))?.name,pos=focus?.selectionStart;
      const tpl=document.createElement('template');tpl.innerHTML=bible.render();node.replaceWith(tpl.content.firstElementChild||'');

      if(key){const again=host.querySelector('['+key+']');again?.focus();if(pos!=null)again?.setSelectionRange?.(pos,pos);}}});
    staging=createStageEditor({e,t,api,fileUrl,signal:life.signal,repaint:()=>{if(staging?.active)paint();},onSaved:id=>{staging.close();load().then(()=>id&&open(id)).catch(report);}});
    designer=createShootDesigner({e,t,api,fileUrl,signal:life.signal,repaint:()=>{if(shooting)paint();},
      thumbFor:item=>thumbs.get(item.id+'|'+item.cover),
      onFilmed:id=>{shooting=false;designer.close();tab='take';load().then(()=>open(id)).catch(report);}});
    host.addEventListener('click',ev=>{
      const plan=ev.target.closest('[data-plan-click]');if(plan&&shooting){designer.planClick(plan,ev);return;}
      if(staging?.active){const node=ev.target.closest('[data-sg-photo],[data-sg-point],button');if(node&&host.contains(node)){if(node.dataset.act==='back'){staging.close();paint();return;}if(staging.click(node,ev))return;}if(node?.dataset.act!==undefined)return;}
      const el=ev.target.closest('button,[data-act]');if(!el||!host.contains(el))return;
      if(shooting&&designer.click(el,ev))return;
      if(!shooting&&detailId&&byId(detailId)?.kind==='take'&&realize.click(el,byId(detailId)))return;
      if(!shooting&&!detailId&&tab==='acting'&&bible.click(el))return;
      if(el.dataset.open){open(el.dataset.open).catch(report);return;}
      if(el.dataset.tab){tab=el.dataset.tab;filter='all';creating=false;remember();paint();return;}
      if(el.dataset.filter){filter=el.dataset.filter;paint();return;}
      if(el.dataset.mode){mode=el.dataset.mode;paint();return;}
      if(el.dataset.light){light=el.dataset.light;paint();return;}
      if(el.dataset.pano!==undefined){panoIndex=Number(el.dataset.pano);paint();return;}
      if(el.dataset.still){still=el.dataset.still;if(mode==='look'&&viewer?.select&&byId(detailId)?.viewable){viewer.select(still);return;}mode='stills';paint();return;}
      const act=el.dataset.act;
      if(act==='back'){if(shooting){shooting=false;designer.close();paint();return;}detailId=null;detail=null;remember();paint();return;}
      if(act==='stage'){haltViewer();staging.open(el.dataset.set);return;}
      if(act==='shoot'){shooting=true;haltViewer();designer.open({setId:el.dataset.set||'',actorId:el.dataset.actor||''});paint();return;}
      if(act==='create'){creating=true;requestId=crypto.randomUUID();paint();host.querySelector('[data-form="name"]')?.focus();return;}
      if(act==='close-create'){creating=false;paint();}
      if(act==='rename'){
        const item=byId(detailId);if(!item)return;
        const name=prompt(t('새 이름','New name'),item.name||'');
        if(name===null||!name.trim()||name.trim()===item.name)return;
        api('/'+encodeURIComponent(item.id)+'/name',life.signal,{name:name.trim()}).then(()=>load()).catch(report);
        return;
      }
      if(act==='trash'){
        const item=byId(detailId);if(!item)return;
        const ok=confirm(t('"'+item.name+'"을(를) 세트장에서 빼서 휴지통 폴더로 옮길까요?\n파일은 지우지 않고 .awiw-data/blender-houses/.trash 에 보관돼요.','Move "'+item.name+'" out of Set studio into the trash folder?\nNothing is deleted; it is kept in .awiw-data/blender-houses/.trash.'));
        if(!ok)return;
        api('/'+encodeURIComponent(item.id)+'/trash',life.signal,{}).then(()=>{detailId=null;detail=null;remember();return load();}).catch(report);
      }
    },opts);
    host.addEventListener('input',ev=>{
      if(staging?.active&&staging.input(ev.target))return;
      if(shooting&&designer.input(ev.target))return;
      if(!shooting&&detailId&&byId(detailId)?.kind==='take'&&realize.input(ev.target))return;
      if(!shooting&&!detailId&&tab==='acting'&&bible.input(ev.target))return;
      if(ev.target.matches('[data-query]')){query=ev.target.value;const pos=ev.target.selectionStart;paint();const input=host.querySelector('[data-query]');input?.focus();input?.setSelectionRange(pos,pos);return;}
      if(ev.target.dataset.form){form[ev.target.dataset.form]=ev.target.value;requestId=crypto.randomUUID();return;}
      if(ev.target.matches('[data-revise-brief]')){revise.brief=ev.target.value;reviseId=crypto.randomUUID();}
    },opts);
    host.addEventListener('change',ev=>{
      if(ev.target.dataset.form){form[ev.target.dataset.form]=ev.target.value;requestId=crypto.randomUUID();}
      if(ev.target.matches('[data-revise-provider]')){revise.provider=ev.target.value;reviseId=crypto.randomUUID();}
    },opts);
    host.addEventListener('submit',ev=>{
      ev.preventDefault();if(staging?.active&&staging.submit(ev.target))return;if(sending)return;
      if(ev.target.matches('[data-create]')){
        sending=true;paint();
        api('/native',life.signal,{requestId,sourceId:null,name:form.name.trim(),provider:form.provider,brief:form.brief.trim()}).then(()=>{
          creating=false;form={name:'',brief:'',provider:form.provider};requestId=crypto.randomUUID();return load();
        }).catch(report).finally(()=>{sending=false;paint();});
      }
      if(ev.target.matches('[data-revise]')){
        const item=byId(detailId);if(!item||!revise.brief.trim())return;
        sending=true;paint();
        api('/native',life.signal,{requestId:reviseId,sourceId:item.id,name:(item.name.slice(0,64)+t(' · 새 버전',' · revision')).slice(0,80),provider:revise.provider,brief:revise.brief.trim()}).then(()=>{
          revise={brief:'',provider:revise.provider};reviseId=crypto.randomUUID();detailId=null;detail=null;tab='place';remember();return load();
        }).catch(report).finally(()=>{sending=false;paint();});
      }
    },opts);
    // Acting clips preview on hover.
    host.addEventListener('mouseover',ev=>{const v=ev.target.closest?.('video[data-ab-hover]');if(v&&v.paused)v.play().catch(()=>{});},opts);
    host.addEventListener('mouseout',ev=>{const v=ev.target.closest?.('video[data-ab-hover]');if(v&&!v.contains(ev.relatedTarget)){v.pause();}},opts);
    load().catch(report);bible.peek();
  }
  function unmount(){staging?.close();clearTimeout(timer);clearTimeout(guideTimer);guideTimer=0;designer?.close();realize?.close();bible?.close();haltViewer();life?.abort();life=null;if(host)host.innerHTML='';host=null;}
  return {mount,unmount};
}

// A drag-to-look 360° view of an equirectangular still.
async function openPanorama(canvas,url,signal){
  const T=await import('./vendor/three.module.js');
  const renderer=new T.WebGLRenderer({canvas,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.6));renderer.outputColorSpace=T.SRGBColorSpace;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(72,1,.1,100);
  const texture=await new T.TextureLoader().loadAsync(url);texture.colorSpace=T.SRGBColorSpace;
  if(signal.aborted){texture.dispose();renderer.dispose();return {};}
  const geometry=new T.SphereGeometry(10,64,32);geometry.scale(-1,1,1);
  const material=new T.MeshBasicMaterial({map:texture});scene.add(new T.Mesh(geometry,material));
  let yaw=0,pitch=0,drag=null,raf=0;
  function size(){const w=canvas.clientWidth||1,h=canvas.clientHeight||1;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
  function frame(){raf=0;const p=Math.cos(pitch);camera.lookAt(Math.sin(yaw)*p,Math.sin(pitch),-Math.cos(yaw)*p);renderer.render(scene,camera);}
  const draw=()=>{if(!raf)raf=requestAnimationFrame(frame);};
  const observer=new ResizeObserver(()=>{size();draw();});observer.observe(canvas);
  const opts={signal};
  canvas.addEventListener('pointerdown',ev=>{drag={x:ev.clientX,y:ev.clientY,yaw,pitch};canvas.setPointerCapture(ev.pointerId);},opts);
  canvas.addEventListener('pointermove',ev=>{if(!drag)return;const k=camera.fov/canvas.clientHeight*Math.PI/180;yaw=drag.yaw-(ev.clientX-drag.x)*k;pitch=Math.max(-1.4,Math.min(1.4,drag.pitch+(ev.clientY-drag.y)*k));draw();},opts);
  canvas.addEventListener('pointerup',()=>{drag=null;},opts);
  canvas.addEventListener('wheel',ev=>{ev.preventDefault();camera.fov=Math.max(35,Math.min(95,camera.fov+ev.deltaY*.03));camera.updateProjectionMatrix();draw();},{...opts,passive:false});
  signal.addEventListener('abort',()=>{cancelAnimationFrame(raf);observer.disconnect();geometry.dispose();material.dispose();texture.dispose();renderer.dispose();},{once:true});
  size();draw();
  return {};
}
