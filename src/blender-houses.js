import {getLocale} from './i18n.js';

import {actorTools,takePayload,readFaceClip} from './blender-actors.js';

const base='/api/blender-houses';
const t=(ko,en)=>getLocale()==='ko'?ko:en;
const types={living:['거실','Living room'],kitchen:['주방','Kitchen'],dining:['식당','Dining room'],bedroom:['침실','Bedroom'],study:['서재','Study'],bath:['욕실','Bathroom']};
const finishes={cedar:['삼나무','Cedar'],limestone:['석회석','Limestone'],charcoal:['차콜','Charcoal']};
const roofs={gable:['박공','Gable'],flat:['평지붕','Flat'],shed:['외쪽 경사','Single slope']};
const room=kind=>({name:t(...types[kind]),kind,weight:1});
function initial(){return {name:t('새 주택','New house'),width:14,depth:11,style:'cedar',roof:'gable',floors:[['living','kitchen','dining','study'].map(room),['bedroom','bath'].map(room)]};}
const floorName=i=>t((i+1)+'층','Floor '+(i+1));
async function api(path,signal,body){
  const options=body===undefined?{signal}:{method:'POST',signal,headers:{'content-type':'application/json','x-awiw-request':'1'},body:JSON.stringify(body)};
  const response=await fetch(base+path,options);
  const data=await response.json();
  if(!response.ok)throw Error(data.error?.message||data.message||String(data.error||response.status));
  return data.data??data;
}

export function createBlenderHousesPage({escapeHtml:e}){
  let host,life,modelLife,viewer,timer,current,catalog,draft,requestId,brief,provider,tab,subject,light,busy,error,loadingProject=0;
  let interior='studio',palette,selection,materialEditor=false,comparison=false,slot='floor',source='polyhaven',term='',matches=[],finishId;
  let studyRequestId=crypto.randomUUID(),panoramaIndex=0;
  let crossingFilm=false,openKitchen=false,designerOpen=false,designRoomId='',designObject='',direction='',designProvider='codex',designId;
  const accountSelect=(attr,selected)=>'<select '+attr+'>'+['codex','claude','gemini','grok'].map(k=>opt(k,({codex:'Codex',claude:'Claude',gemini:'Gemini',grok:'Grok'})[k],selected)).join('')+'</select>';
  const slotNames={floor:['바닥','Floor'],joinery:['목공','Joinery'],cladding:['외장','Cladding'],walls:['회벽','Plaster'],stone:['석재','Stone'],fabric:['린넨','Linen'],ground:['대지','Ground'],environment:['환경광','Environment']};
  const sourceName=k=>k==='ambientcg'?'ambientCG':'Poly Haven';
  const opt=(v,label,selected)=>'<option value="'+e(v)+'"'+(v===selected?' selected':'')+'>'+e(label)+'</option>';
  const opts=(dict,selected)=>Object.entries(dict).map(([v,labels])=>opt(v,t(...labels),selected)).join('');
  const btn=(act,label,attr='')=>'<button type="button" data-act="'+act+'" '+attr+'>'+e(label)+'</button>';
  const field=(label,html)=>'<label><span>'+e(label)+'</span>'+html+'</label>';
  const actors=actorTools({t,e,field,btn,opt});
  function newDraft(plan=initial()){draft=structuredClone(plan);requestId=crypto.randomUUID();brief='';provider='codex';error='';paint();}
  function file(name){return base+'/'+current.id+'/'+name;}
  function choices(){
    return [['exterior',t('건물 외관','Exterior')],...current.plan.floors.flatMap((_,i)=>[
      ['floor-'+String(i+1).padStart(2,'0'),floorName(i)+' · '+t('단면','Cutaway')],
      ...current.model.rooms.filter(r=>r.floor===i).flatMap(r=>[[r.id,floorName(i)+' · '+r.name],...(current.model.shots||[]).filter(s=>s.roomId===r.id).map(s=>[s.id,s.name])])
    ])];
  }
  const still=(key,mode)=>key+(key.startsWith('floor-')?'':'-'+mode)+'.jpg';
  function design(){
    const input=(key,num,min,max)=>'<input required data-field="'+key+'" '+(num?'type="number" step="0.1" min="'+min+'" max="'+max+'"':'maxlength="80"')+' value="'+e(String(draft[key]))+'">';
    return '<form data-plan><div class="bh-heading"><h2>'+t('주택 설계','House design')+'</h2>'+ (current?btn('cancel',t('돌아가기','Back')):'')+'</div>'+
      '<div class="bh-fields">'+field(t('주택 이름','House name'),input('name'))+field(t('폭 (m)','Width (m)'),input('width',true,11,21))+field(t('깊이 (m)','Depth (m)'),input('depth',true,9,18))+field(t('외벽','Cladding'),'<select data-field="style">'+opts(finishes,draft.style)+'</select>')+field(t('지붕','Roof'),'<select data-field="roof">'+opts(roofs,draft.roof)+'</select>')+'</div>'+
      '<p class="bh-hint">'+t('방은 현관에서 시작해 중앙 복도 왼쪽과 오른쪽에 번갈아 놓입니다. 비율은 같은 쪽 방들의 깊이를 조절합니다.','Rooms alternate left and right from the entrance along a central hall. Proportions set the room depths on each side.')+'</p><div class="bh-floors">'+
      draft.floors.map((rooms,i)=>'<section class="bh-floor"><div class="bh-heading"><h3>'+floorName(i)+'</h3>'+btn('remove-floor',t('층 삭제','Remove floor'),'data-floor="'+i+'" '+(draft.floors.length<=1?'disabled':''))+'</div>'+
      rooms.map((r,j)=>'<div class="bh-room" data-i="'+i+'" data-j="'+j+'">'+field(t('방 이름','Room name'),'<input required maxlength="80" data-room="name" value="'+e(r.name)+'">')+field(t('용도','Type'),'<select data-room="kind">'+opts(types,r.kind)+'</select>')+field(t('비율','Proportion'),'<input required type="number" min="0.5" max="2" step="0.05" data-room="weight" value="'+r.weight+'">')+btn('remove-room','×','aria-label="'+e(t('방 삭제','Remove room')+' '+r.name)+'" '+(rooms.length<=2?'disabled':''))+'</div>').join('')+btn('add-room',t('+ 방 추가','+ Add room'),'data-floor="'+i+'" '+(rooms.length>=6?'disabled':''))+'</section>').join('')+'</div>'+
      '<div class="bh-actions">'+btn('add-floor',t('+ 층 추가','+ Add floor'),draft.floors.length>=3?'disabled':'')+'</div>'+
      '<details class="bh-ai" open><summary>'+t('AI 공간 설계','AI spatial design')+'</summary><div>'+field(t('연결 계정','Connected account'),'<select data-provider>'+['codex','claude','gemini','grok'].map(k=>opt(k,({codex:'Codex',claude:'Claude',gemini:'Gemini',grok:'Grok'})[k],provider)).join('')+'</select>')+field(t('원하는 집','Design brief'),'<textarea data-brief maxlength="3000" rows="2">'+e(brief)+'</textarea>')+btn('ai-build',t('요청으로 집과 인테리어 제작','Design and furnish from brief'),'class="bh-primary"')+btn('ai',t('평면 초안 검토','Review floor plan'))+'</div></details>'+
      '<div class="bh-actions"><button class="bh-primary" type="submit" '+(busy||!catalog.ready?'disabled':'')+'>'+t('Blender로 집 만들기','Build house in Blender')+'</button></div></form>';
  }
  function finishPanel(){
    if(!materialEditor)return '';
    const selected=selection[slot];
    return '<section class="bh-floor"><div class="bh-heading"><h3>'+t('가구·재질','Furnishings & materials')+'</h3>'+btn('close-materials',t('닫기','Close'))+'</div><p>'+t('가구 구성과 표면 재질을 선택하면 새 주택 버전으로 저장합니다.','Choose furnishings and finishes for a new house version.')+'</p><div class="bh-fields">'+
      field(t('가구 구성','Furnishings'),'<select data-interior>'+(current.interior==='authored'?opt('authored',t('현재 공간 설계','Current interior design'),interior):opt('studio',t('스튜디오 인테리어','Studio interior'),interior)+opt('original',t('기본 가구','Original furnishings'),interior))+'</select>')+
      field(t('표면','Surface'),'<select data-slot>'+Object.entries(slotNames).map(([k,n])=>opt(k,t(...n),slot)).join('')+'</select>')+
      field(t('현재 재질','Selected material'),'<output>'+e(selected?sourceName(selected.provider)+' · '+selected.id:t('기본 재질','Built-in material'))+'</output>')+
      (selected&&slot!=='environment'?field(t('반복 길이 (m)','Repeat size (m)'),'<input data-meters type="number" min="0.1" max="20" step="0.1" value="'+e(String(selected.meters))+'">'):'')+
      '</div><div class="bh-actions">'+btn('builtin',current.interior==='authored'?t('현재 표면 유지','Keep current finish'):t('이 표면은 기본 재질 사용','Use built-in on this surface'))+btn('preset-slot',t('추천 재질 복원','Restore suggested material'))+'</div><div class="bh-fields">'+
      field(t('라이브러리','Library'),'<select data-library>'+ (slot==='environment'?['polyhaven']:['polyhaven','ambientcg']).map(k=>opt(k,sourceName(k),source)).join('')+'</select>')+
      field(t('재질 검색 (영어)','Search materials (English)'),'<input data-term maxlength="90" value="'+e(term)+'">')+btn('search-materials',t('검색','Search'))+'</div>'+
      (matches===null?'<p>'+t('검색 결과가 없습니다.','No matching assets.')+'</p>':matches.length?'<div class="bh-fields">'+field(t('검색 결과','Results'),'<select data-match>'+matches.map(m=>opt(m.id,m.name+' · '+m.id,'')).join('')+'</select>')+btn('choose-material',t('이 재질 선택','Use selected material'))+'</div>':'')+
      '<div class="bh-actions">'+btn('finish',t('새 버전으로 렌더','Render new version'),'class="bh-primary" '+(!Object.keys(selection).length||busy?'disabled':''))+'</div></section>';
  }
  function authorPanel(){
    if(!designerOpen)return '';
    const items=current.model.designs?.[designRoomId]?.items||[];
    const living=current.model.rooms.find(r=>r.id===designRoomId);
    const canOpen=living?.kind==='living'&&!living.openHall&&!designObject&&current.model.rooms.some(r=>r.kind==='kitchen'&&r.floor===living.floor&&r.door[0]*living.door[0]<0&&r.bounds[2]===living.bounds[2]&&r.bounds[3]===living.bounds[3]);
    return '<section class="bh-ai bh-author"><div class="bh-fields">'+field(t('설계할 공간','Design scope'),'<select data-design-room>'+opt('',t('집 전체','Entire house'),designRoomId)+current.model.rooms.map(r=>opt(r.id,floorName(r.floor)+' · '+r.name,designRoomId)).join('')+'</select>')+
      (items.length?field(t('수정 대상','Edit target'),'<select data-design-object>'+opt('',t('방 전체','Entire room'),designObject)+items.map(i=>opt(i.id,i.name,designObject)).join('')+'</select>'):'')+
      field(t('연결 계정','Connected account'),accountSelect('data-design-provider',designProvider))+'</div>'+
      field(t('인테리어 요청','Art direction'),'<textarea rows="3" maxlength="3000" data-direction placeholder="'+t('두 사람이 마주 앉고 한 명이 주방으로 걸어갈 수 있는 거실','A living room for two actors, with a clear route into the kitchen')+'">'+e(direction)+'</textarea>')+
      (canOpen?'<label><input type="checkbox" data-open-kitchen '+(openKitchen?'checked':'')+'>'+t('거실과 주방 연결 · 양방향 촬영','Open living room to kitchen and add reverse shots')+'</label>':'')+
      btn('author',t('새 버전 제작','Create version'),'class="bh-primary"')+'</section>';
  }
  function nativeForm(){
    const saved=catalog.items.filter(item=>item.state==='ready');
    return '<form data-plan><div class="bh-heading"><h2>'+(draft.motion?t('배우에게 연출하기','Direct the actor'):t('AI 블렌더 작업실','AI Blender workspace'))+'</h2>'+btn('cancel',t('돌아가기','Back'))+'</div><div class="bh-fields">'+
      field(t('시작 장면','Starting scene'),'<select data-field="sourceId">'+(draft.motion?'':opt('',t('빈 장면','Empty scene'),draft.sourceId))+saved.map(item=>opt(item.id,item.name,draft.sourceId)).join('')+'</select>')+
      field(t('새 버전 이름','New version name'),'<input required maxlength="80" data-field="name" value="'+e(draft.name)+'">')+
      field(t('작업할 AI','Connected AI'),accountSelect('data-provider',provider))+'</div>'+
      field(t('작업 지시','Direction'),'<textarea required rows="5" maxlength="12000" data-brief>'+e(brief)+'</textarea>')+
      '<button class="bh-primary" type="submit">'+t('블렌더에서 작업','Run in Blender')+'</button></form>';
  }
  function nativeResult(){
    const model=current.model;
    const fullBody=model.exports.indexOf('full-body.jpg');
    const casting=current.interior==='actor'&&model.preview&&fullBody>=0;
    const directed=model.motion?model.exports.indexOf('directed.mp4'):-1;
    const portrait=casting?'<div class="bh-casting-views">'+[
      [file('export-'+fullBody+'.bin'),t('전신과 의상','Full body and wardrobe')],
      [file('preview.jpg'),t('얼굴','Portrait')]
    ].map(([url,title],index)=>'<section><h3>'+e(title)+'</h3><img '+(index?'data-render ':'')+'src="'+url+'" alt="'+e(title)+'"></section>').join('')+'</div>':'';
    return '<div class="bh-heading"><h2>'+e(current.plan.name)+'</h2><a href="'+file('house.blend')+'" download="'+e(current.plan.name)+'.blend">.blend ↓</a></div>'+
      (directed>=0?'<div class="bh-stage"><video controls playsinline preload="metadata" poster="'+file('preview.jpg')+'" src="'+file('export-'+directed+'.bin')+'"></video></div>':'')+
      (current.interior==='actor-take'?'<div class="bh-casting-views">'+['wide','close'].map((view,i)=>{
        const ix=model.exports.indexOf(view+'.mp4');return ix>=0?'<section><h3>'+e(i?t('얼굴과 상반신','Close shot'):t('전신과 동선','Wide shot'))+'</h3><video controls playsinline preload="metadata" src="'+file('export-'+ix+'.bin')+'"></video></section>':'';
      }).join('')+'</div>'+btn('cast',t('착석 시점·얼굴 연기 수정','Adjust timing or face')):'')+
      (current.interior==='actor'?'<p>'+t('전신·턱·눈 리그 · ARKit 표정 52개 · 발음 입 모양 21개와 휴지 상태','Body, jaw and eyes · 52 ARKit shapes · 21 speech shapes and rest')+'</p>'+btn('cast',t('이 배우로 촬영','Cast this actor')):'')+
      (casting?portrait:directed>=0?'':current.interior==='actor-take'&&model.exports.includes('wide.mp4')?'':model.preview?'<div class="bh-stage"><img data-render src="'+file('preview.jpg')+'" alt="'+e(current.plan.name)+'"></div>':'<p>'+t('장면을 저장했습니다.','Scene saved.')+'</p>')+
      (current.sourceId?'<a href="#director/blender?house='+e(current.sourceId)+'">'+t('시작 장면 열기','Open source scene')+'</a>':'')+
      (model.summary?'<p>'+e(model.summary)+'</p>':'')+
      (model.exports.length?'<div class="bh-actions">'+model.exports.map((name,i)=>'<a href="'+file('export-'+i+'.bin')+'" download="'+e(name)+'">'+e(name)+' ↓</a>').join('')+'</div>':'')+
      (model.console?'<details><summary>'+t('블렌더 출력','Blender output')+'</summary><pre>'+e(model.console)+'</pre></details>':'');
  }
  function project(){
    if(!current.model)return '<section class="bh-job"><h2>'+e(current.plan.name)+'</h2><p role="status">'+e(current.state==='building'?(current.stage||t('Blender에서 모델링 중…','Modeling in Blender…')):t('제작이 중단되었습니다.','Build interrupted.'))+'</p>'+(current.state!=='building'?btn('resume',t('제작 다시 시작','Resume build')):current.plan.kind==='native'?btn('cancel-native',t('작업 중지','Stop job')):'')+'</section>';
    if(current.model.native)return nativeResult();
    if(current.model.study){
      const model=current.model;
      const shots=[...model.rooms,...model.shots];
      const titles={window:t('창가에서','From the window'),fabric:t('직물과 좌방석','Upholstery'),table:t('식탁과 과일','Table detail'),reverse:t('반대 방향','Reverse angle'),curtain:t('커튼과 창호','Window treatment'),directed:t('지정 카메라','Directed camera')};
      const names=shots.map((shot,i)=>i===0?t('거실 전경','Living room'):titles[shot.id.split('-').at(-1)]||shot.name);
      const idx=Math.max(0,shots.findIndex(s=>s.id===subject));
      const stage=tab==='panorama'?'<canvas tabindex="0" aria-label="'+t('거실에서 둘러보기','Look around the room')+'"></canvas>':'<img data-render src="'+file(still(shots[idx].id,'day'))+'" alt="'+e(names[idx])+'">';
      return '<div class="bh-heading"><h2>'+e(current.plan.name)+'</h2><a href="'+file('house.blend')+'" download="'+e(current.plan.name)+'.blend">.blend ↓</a></div><div class="bh-toolbar"><div class="bh-switch">'+btn('study-render',t('카메라 컷','Camera shots'),'aria-pressed="'+(tab==='render')+'"')+btn('study-pano',t('360° 둘러보기','360° views'),'aria-pressed="'+(tab==='panorama')+'"')+'</div>'+
        (tab==='panorama'?field(t('서 있는 곳','Standing position'),'<select data-panorama>'+opt('0',t('입구 쪽','By the entrance'),String(panoramaIndex))+opt('1',t('식탁 옆','By the table'),String(panoramaIndex))+'</select>'):'<a href="'+file(still(shots[idx].id,'day'))+'" download>'+t('원본 사진 저장','Save full resolution')+'</a>')+'</div><div class="bh-stage">'+stage+'</div>'+
        (tab==='panorama'?'<p class="bh-guide">'+t('드래그 또는 방향키로 둘러보기 · 휠로 확대','Drag or use arrow keys to look around · Scroll to zoom')+'</p>':'<div class="bh-strip">'+shots.map((s,i)=>'<button type="button" data-shot="'+s.id+'" aria-pressed="'+(idx===i)+'"><img alt="" loading="lazy" src="'+file(still(s.id,'day'))+'"><span>'+e(names[i])+'</span></button>').join('')+'</div>');
    }
    const plan=current.plan,items=choices(),roomView=/^(room|shot)-/.test(subject);
    const switcher=['render','model','film'].map((k,i)=>btn(k,[t('렌더 이미지','Renders'),t('3D 둘러보기','Explore 3D'),t('투어 영상','Tour film')][i],'data-bh-tab="'+k+'" aria-pressed="'+(tab===k)+'"')).join('');
    const hasClay=tab==='render'&&Boolean(current.model.designs?.[subject]);
    const lighting=(hasClay?['day','night','clay']:['day','night']).map((v,i)=>btn(v,[t('낮','Day'),t('밤','Night'),t('회색 모델','Clay')][i],'data-light="'+v+'" aria-pressed="'+(v===light)+'"')).join('');
    let stage;
    if(tab==='render'&&comparison&&current.sourceId&&!subject.startsWith('shot-')){
      const shot=still(subject,light);
      stage='<div class="bh-compare">'+[[current.compareId||current.sourceId,t('이전 버전','Before')],[current.id,current.interior==='authored'?t('AI 공간 설계','AI interior'):current.interior==='studio'?t('스튜디오 인테리어','Studio interior'):t('표면 재질','PBR finishes')]].map(([id,label])=>'<figure><img src="'+base+'/'+id+'/'+shot+'" alt="'+e(label)+'"><figcaption>'+e(label)+'</figcaption></figure>').join('')+'</div>';
    }else if(tab==='render')stage='<img data-render src="'+file(still(subject,light))+'" alt="'+e(items.find(([k])=>k===subject)?.[1]||'')+'">';
    if(tab==='model')stage='<canvas tabindex="0" aria-label="'+t('Blender 3D 모델','Blender 3D model')+'"></canvas><span class="bh-loading" role="status">'+t('모델 여는 중…','Opening model…')+'</span>';
    if(tab==='film'){
      const film=crossingFilm&&current.model.crossing?'crossing':light;
      if(current.movies.includes(film))stage='<video controls playsinline preload="metadata" src="'+file('tour-'+film+'.mp4')+'"></video>';
      else stage='<img class="bh-cover" alt="" src="'+file('exterior-'+light+'.jpg')+'"><div class="bh-film">'+(current.state.startsWith('movie-')?'<span role="status" data-progress>'+progress()+'</span>':btn('make-film',t('이 동선으로 영상 렌더','Render camera tour'),'class="bh-primary"'))+'</div>';
    }
    return '<div class="bh-heading"><div><h2>'+e(plan.name)+'</h2><p>'+e(plan.width+' × '+plan.depth+' m · '+plan.floors.length+t('층',' floors')+' · '+t('방 ','')+current.model.rooms.length+t('개',' rooms'))+'</p></div><div class="bh-actions">'+btn('designer',t('AI 인테리어 설계','Design interior with AI'),'aria-expanded="'+designerOpen+'"')+btn('materials',t('가구·재질','Furnishings & materials'))+(current.sourceId&&tab==='render'&&light!=='clay'&&!subject.startsWith('shot-')?btn('compare',t('이전 버전과 비교','Compare versions'),'aria-pressed="'+comparison+'"'):'')+btn('copy',t('설계 복사','Duplicate design'))+'<a href="'+file('house.blend')+'" download="'+e(plan.name)+'.blend">.blend ↓</a></div></div>'+
      authorPanel()+finishPanel()+'<div class="bh-toolbar"><div class="bh-switch">'+switcher+'</div>'+(tab==='film'?'':field(t('시점','View'),'<select data-subject>'+items.map(([v,n])=>opt(v,n,subject)).join('')+'</select>'))+(tab==='film'&&current.model.crossing?'<div class="bh-switch">'+btn('crossing-film',t('거실 → 주방','Living room → kitchen'),'aria-pressed="'+crossingFilm+'"')+btn('full-film',t('집 전체','Entire house'),'aria-pressed="'+!crossingFilm+'"')+'</div>':'')+(tab!=='model'&&(tab==='film'?!crossingFilm:!subject.startsWith('floor-'))?'<div class="bh-switch bh-lights">'+lighting+'</div>':'')+'</div>'+
      '<div class="bh-stage">'+stage+'</div>'+(tab==='model'?'<div class="bh-guide">'+(roomView?t('드래그해서 둘러보기 · WASD 또는 화살표로 이동','Drag to look around · Use WASD or arrow keys to move'):t('드래그해서 회전 · 휠로 확대','Drag to orbit · Scroll to zoom'))+(roomView?'<span>'+['left','forward','back','right'].map((v,i)=>btn('step',['←','↑','↓','→'][i],'data-dir="'+v+'" aria-label="'+e([t('왼쪽','Left'),t('앞','Forward'),t('뒤','Back'),t('오른쪽','Right')][i])+'"')).join('')+'</span>':'')+'<a href="'+file('house.glb')+'" download>GLB ↓</a></div>':'')+
      (tab==='render'?'<div class="bh-strip">'+items.map(([k,n])=>'<button type="button" data-shot="'+k+'" aria-pressed="'+(k===subject)+'"><img alt="" loading="lazy" src="'+file(still(k,light==='clay'&&!current.model.designs?.[k]?'day':light))+'"><span>'+e(n)+'</span></button>').join('')+'</div>':'');
  }
  function progress(){return e(t('Blender 영상 렌더 중','Rendering in Blender')+' · '+current.frame+' / '+(current.state==='movie-crossing'?current.model.crossing.frames:current.model.frames));}
  function haltModel(){modelLife?.abort();modelLife=null;viewer=null;}
  function paint(){
    if(!host)return;haltModel();
    const msg=error||(!draft&&current?.error)||'';
    host.innerHTML='<main class="bh-page">'+(catalog?'<div class="bh-bar"><h1>'+t('블렌더 프로젝트','Blender projects')+'</h1><div class="bh-actions">'+(catalog.items.length?'<select data-project aria-label="'+t('저장한 주택','Saved houses')+'">'+catalog.items.map(x=>opt(x.id,x.name,current?.id)).join('')+'</select>':'')+ (catalog.ready&&catalog.nativeAvailable?btn('new-actor',t('3D 배우','3D actors'))+btn('cast',t('배우 촬영','Film actor'))+(current?.model?.native?btn('motion',t('배우에게 연출하기','Direct the actor')):''):'')+(catalog.ready&&catalog.nativeAvailable?btn('native',t('AI 블렌더 작업실','AI Blender workspace')):'')+(catalog.ready?btn('new-study',t('+ 거실 스터디','+ Living room study')):'')+(!draft?btn('new',t('+ 새 주택','+ New house')):'')+'</div></div>':'')+
      (msg?'<p class="bh-error" role="alert">'+e(msg)+'</p>':'')+
      (!catalog?'<p role="status">'+(msg?btn('reload',t('다시 열기','Retry')):t('불러오는 중…','Loading…'))+'</p>':(!catalog.ready?'<div class="bh-engine">'+t('주택을 제작하려면 로컬 Blender 엔진을 준비하세요.','Prepare the local Blender engine to build a house.')+' '+(catalog.canInstall?btn('install',t('엔진 준비','Prepare engine')):'')+'</div>':'')+(['actor','actor-take'].includes(draft?.kind)?actors.form(draft,catalog.items):draft?.kind==='native'?nativeForm():draft?.kind==='room-study'?'<form data-plan><div class="bh-heading"><h2>'+t('서쪽 창가 거실','West Atelier living room')+'</h2>'+ (current?btn('cancel',t('돌아가기','Back')):'')+'</div><div class="bh-fields">'+field(t('세트 이름','Set name'),'<input required maxlength="80" data-field="name" value="'+e(draft.name)+'">')+field(t('자연광','Daylight'),'<select data-field="lighting">'+opt('sun',t('오후 햇살','Afternoon sun'),draft.lighting)+opt('overcast',t('흐린 날','Overcast'),draft.lighting)+'</select>')+'</div><button class="bh-primary" type="submit">'+t('독립 거실 렌더','Render living room')+'</button></form>':draft?design():current?project():''))+
      (busy?'<p class="bh-pending" role="status">'+t('처리 중…','Working…')+'</p>':'')+'</main>';
    if(!draft&&current?.model?.study&&tab==='panorama'){
      const ctrl=new AbortController();modelLife=ctrl;
      import('./panorama-photo-view.js').then(({openPhotoView})=>{
        if(ctrl.signal.aborted)return;
        const panorama=openPhotoView(host.querySelector('canvas'),ctrl.signal);
        return panorama.load(file(current.model.panoramas[panoramaIndex]),true);
      }).catch(err=>{
        if(ctrl.signal.aborted)return;
        const stage=host.querySelector('.bh-stage');
        if(stage){stage.setAttribute('role','alert');stage.textContent=err.message;}
      });
    }
    if(!draft&&current?.model&&tab==='model'){
      const ctrl=new AbortController();modelLife=ctrl;
      (async()=>{try{const {openHouseModel}=await import('./blender-house-view.js');if(ctrl.signal.aborted)return;
        const v=await openHouseModel(host.querySelector('canvas'),file('house.glb'),current.model,ctrl.signal,current.materials?.environment);
        if(ctrl.signal.aborted)return;viewer=v;viewer.select(subject);host.querySelector('.bh-loading')?.remove();
      }catch(err){if(!ctrl.signal.aborted){const status=host.querySelector('.bh-loading');if(status)status.textContent=err.message;}}})();
    }
  }
  function remember(){const url=new URL(location.href);url.hash='director/blender?house='+current.id;history.replaceState(history.state,'',url);}
  function openingShot(house){
    if(house?.model?.study)return house.model.rooms[0].id;
    if(house?.interior==='authored'&&house.model)return house.author?.roomId||Object.keys(house.model.designs??{})[0]||'exterior';
    if(house?.interior!=='studio'||!house.model?.rooms.length)return 'exterior';
    const rooms=house.model.rooms;
    return (rooms.find(r=>r.kind==='living')||rooms[0]).id;
  }
  function resetView(){panoramaIndex=0;crossingFilm=Boolean(current?.model?.crossing);openKitchen=false;designerOpen=false;direction='';designId=crypto.randomUUID();designObject='';materialEditor=false;comparison=false;finishId=undefined;matches=[];tab='render';light='day';subject=openingShot(current);error='';}
  async function openProject(id){
    const seq=++loadingProject,s=life.signal;
    const item=await api('/'+id,s);if(s.aborted||seq!==loadingProject)return;
    clearTimeout(timer);current=item;draft=null;resetView();remember();paint();poll();
  }
  function poll(){
    clearTimeout(timer);if(!current||!['building','movie-day','movie-night','movie-crossing'].includes(current.state))return;
    const id=current.id,s=life.signal;
    timer=setTimeout(async()=>{try{const updated=await api('/'+id,s);if(s.aborted||current?.id!==id)return;
      if(!current.model&&updated.model){subject=openingShot(updated);crossingFilm=Boolean(updated.model.crossing);}
      const change=current.state!==updated.state||current.stage!==updated.stage;current=updated;
      if(updated.model&&catalog){const item=catalog.items.find(r=>r.id===updated.id);if(item)item.state=updated.state;}
      if(!draft&&change)paint();else if(host.querySelector('[data-progress]'))host.querySelector('[data-progress]').textContent=progress();
      poll();
    }catch(err){if(!s.aborted){error=err.message;paint();poll();}}},1400);
  }
  async function load(){
    const s=life.signal;catalog=await api('',s);
    const params=new URLSearchParams(location.hash.split('?')[1]),id=params.get('house');
    if(catalog.items.length)await openProject(catalog.items.find(r=>r.id===id)?.id||catalog.items[0].id);
    else newDraft();
    // Set studio opens a specific editor here (?start=new, new-study, new-actor, cast, native or motion).
    const start=params.get('start');
    if(['new','new-study','new-actor','cast','native','motion'].includes(start))await action(start);
  }
  async function action(act,el){
    const s=life.signal;
    if(act==='reload'){error='';await load();return;}
    if(act==='new-actor'||act==='cast'){requestId=crypto.randomUUID();draft=actors.draftFor(act==='cast',current,catalog.items);error='';paint();return;}
    if(act==='clear-face'&&draft?.kind==='actor-take'){delete draft.face;delete draft.clipName;requestId=crypto.randomUUID();paint();return;}
    if(act==='new'){newDraft();return;}
    if(act==='native'||act==='motion'){requestId=crypto.randomUUID();provider='codex';brief='';draft={kind:'native',motion:act==='motion',sourceId:current?.model?current.id:'',name:current?.model?(current.plan.name.slice(0,64)+t(' · 새 버전',' · edit')):t('새 블렌더 장면','New Blender scene')};error='';paint();return;}
    if(act==='new-study'){studyRequestId=crypto.randomUUID();draft={kind:'room-study',name:t('서쪽 창가 거실','West Atelier'),lighting:'sun'};error='';paint();return;}
    if(act==='study-render'||act==='study-pano'){tab=act==='study-pano'?'panorama':'render';paint();return;}
    if(act==='copy'){newDraft(current.plan);return;}
    if(act==='cancel'){draft=null;error='';paint();return;}
    if(act==='add-floor'){draft.floors.push(['bedroom','bath'].map(room));paint();return;}
    if(act==='remove-floor'||act==='add-room'){
      const i=Number(el.dataset.floor);
      if(act==='add-room')draft.floors[i].push(room('bedroom'));else draft.floors.splice(i,1);
      paint();return;
    }
    if(act==='remove-room'){const {i,j}=el.closest('.bh-room').dataset;draft.floors[i].splice(+j,1);paint();return;}
    if(act==='designer'){openKitchen=false;designerOpen=!designerOpen;if(designerOpen){designRoomId=subject?.startsWith('room-')?subject:current.model.rooms[0].id;designObject='';designId=crypto.randomUUID();}paint();return;}
    if(act==='crossing-film'||act==='full-film'){crossingFilm=act==='crossing-film';paint();return;}
    if(act==='step'){viewer?.step(el.dataset.dir);return;}
    if(['render','model','film'].includes(act)){if(tab!==act){tab=act;if(light==='clay')light='day';paint();}return;}
    if(['day','night','clay'].includes(act)){if(light!==act){light=act;if(act==='clay')comparison=false;paint();}return;}
    if(act==='compare'){comparison=!comparison;paint();return;}
    if(act==='close-materials'){materialEditor=false;paint();return;}
    if(act==='builtin'||act==='preset-slot'){if(act==='builtin')delete selection[slot];else selection[slot]=structuredClone(palette[slot]);finishId=crypto.randomUUID();paint();return;}
    if(act==='choose-material'){
      const found=matches?.find(r=>r.id===host.querySelector('[data-match]')?.value);
      if(found){selection[slot]={id:found.id,provider:found.provider,meters:selection[slot]?.meters??palette[slot].meters};finishId=crypto.randomUUID();paint();}return;
    }
    if(busy)return;
    busy=true;error='';paint();
    try{
      if(act==='materials'){palette=(await api('/materials',s)).preset;interior=current.interior==='authored'?'authored':'studio';selection=structuredClone(current.materials||palette);slot='floor';source=selection.floor?.provider||'polyhaven';matches=[];term='';materialEditor=true;finishId=crypto.randomUUID();}
      if(act==='search-materials'){
        const data=await api('/materials/search?'+new URLSearchParams({q:term,provider:source,kind:slot==='environment'?'environment':'texture'}),s);
        matches=data.items.length?data.items:null;
      }
      if(act==='finish'){
        current=await api('/'+current.id+'/materials',s,{requestId:finishId,materials:selection,interior});resetView();remember();catalog=await api('',s);
      }
      if(act==='install'){await api('/engine',s,{});catalog=await api('',s);}
      if(act==='author'){
        const result=await api('/'+current.id+'/interior',s,{requestId:designId,provider:designProvider,openKitchen:openKitchen&&Boolean(host.querySelector('[data-open-kitchen]')),brief:direction,roomId:designRoomId||undefined,objectId:designObject||undefined});
        current=result;resetView();remember();catalog=await api('',s);
      }
      if(act==='ai'||act==='ai-build'){const plan=await api('/design',s,{brief,provider});draft=plan;requestId=crypto.randomUUID();}
      if(act==='build'&&['actor','actor-take'].includes(draft?.kind)){
        const {kind,name,...profile}=draft;
        const making=kind==='actor';
        current=await api(making?'/actors':'/performances',s,{requestId,name,...(making?{profile}:{performance:takePayload(draft)})});
        draft=null;resetView();remember();catalog=await api('',s);
      }else if(act==='build'&&draft?.kind==='native'){
        current=await api('/native',s,{requestId,sourceId:draft.sourceId||null,name:draft.name,provider,brief,...(draft.motion?{motion:true}:{})});
        draft=null;resetView();remember();catalog=await api('',s);
      }else if(act==='build'&&draft?.kind==='room-study'){
        current=await api('/study',s,{requestId:studyRequestId,name:draft.name,lighting:draft.lighting});
        draft=null;resetView();remember();catalog=await api('',s);
      }else if(act==='build'||act==='ai-build'){
        const result=await api('',s,{plan:draft,requestId,...(brief?.trim()?{provider,brief}: {})});current=result;draft=null;resetView();remember();catalog=await api('',s);
      }
      if(act==='cancel-native')current=await api('/'+current.id+'/cancel',s,{});
      if(act==='resume')current=await api('/'+current.id+'/resume',s,{});
      if(act==='make-film')current=await api('/'+current.id+'/movie',s,{mode:crossingFilm&&current.model.crossing?'crossing':light});
    }finally{if(!s.aborted){busy=false;paint();poll();}}
  }
  function report(err,s){if(!s.aborted){error=err.message;paint();}}
  function unmount(){
    life?.abort();haltModel();clearTimeout(timer);host=null;current=null;catalog=null;draft=null;loadingProject++;busy=false;
  }
  return {mount(element){
    unmount();host=element;life=new AbortController();const s=life.signal,opts={signal:s};resetView();paint();
    host.addEventListener('click',ev=>{
      const el=ev.target.closest('button');if(!el||busy)return;
      if(el.dataset.shot){subject=el.dataset.shot;if(light==='clay'&&!current.model.designs?.[subject])light='day';paint();return;}
      if(el.dataset.act)action(el.dataset.act,el).catch(err=>report(err,s));
    },opts);
    host.addEventListener('submit',ev=>{ev.preventDefault();if(!busy)action('build').catch(err=>report(err,s));},opts);
    function edit(ev){
      const el=ev.target,k=el.dataset.field;
      if(el.hasAttribute('data-interior')&&interior!==el.value){interior=el.value;finishId=crypto.randomUUID();}
      if(el.hasAttribute('data-term'))term=el.value;
      if(el.hasAttribute('data-meters')&&selection[slot]){selection[slot].meters=el.valueAsNumber;finishId=crypto.randomUUID();}
      if(el.hasAttribute('data-direction')){direction=el.value;designId=crypto.randomUUID();}
      if(el.hasAttribute('data-design-provider')){designProvider=el.value;designId=crypto.randomUUID();}
      if(!draft)return;
      if(['native','actor','actor-take'].includes(draft.kind)&&(k||el.hasAttribute('data-provider')||el.hasAttribute('data-brief')))requestId=crypto.randomUUID();
      if(k)draft[k]=el.type==='number'?el.valueAsNumber:el.value;
      if(el.dataset.room){const {i,j}=el.closest('.bh-room').dataset;draft.floors[i][j][el.dataset.room]=el.type==='number'?el.valueAsNumber:el.value;}
      if(el.hasAttribute('data-brief'))brief=el.value;
      if(el.hasAttribute('data-provider'))provider=el.value;
    }
    host.addEventListener('input',edit,opts);
    host.addEventListener('change',ev=>{
      edit(ev);if(busy)return;
      if(ev.target.hasAttribute('data-face-file')&&draft?.kind==='actor-take'){
        const chosen=ev.target.files?.[0],target=draft;if(!chosen)return;
        if(chosen.size>2*1024*1024){report(Error(t('2 MB 이하의 얼굴 파일을 선택하세요.','Choose a face clip up to 2 MB.')),s);return;}
        chosen.text().then(text=>{if(s.aborted||draft!==target)return;const clip=readFaceClip(text,chosen.name,target.clipFps);
          if(!Array.isArray(clip?.frames)||!clip.frames.length)throw Error(t('얼굴 프레임이 없습니다.','Missing face frames.'));
          target.face=clip;target.clipName=chosen.name;requestId=crypto.randomUUID();error='';paint();}).catch(err=>report(err,s));return;
      }
      if(ev.target.hasAttribute('data-panorama')){panoramaIndex=Number(ev.target.value);paint();return;}
      if(ev.target.hasAttribute('data-open-kitchen')){openKitchen=ev.target.checked;designId=crypto.randomUUID();}
      if(ev.target.hasAttribute('data-design-room')){openKitchen=false;designRoomId=ev.target.value;designObject='';designId=crypto.randomUUID();paint();return;}
      if(ev.target.hasAttribute('data-design-object')){openKitchen=false;designObject=ev.target.value;designId=crypto.randomUUID();paint();return;}
      if(ev.target.hasAttribute('data-slot')){slot=ev.target.value;source=selection[slot]?.provider||'polyhaven';matches=[];term='';paint();return;}
      if(ev.target.hasAttribute('data-library')){source=ev.target.value;matches=[];paint();return;}
      if(ev.target.hasAttribute('data-project')){openProject(ev.target.value).catch(err=>report(err,s));return;}
      if(ev.target.hasAttribute('data-subject')){
        subject=ev.target.value;if(light==='clay'&&!current.model.designs?.[subject])light='day';
        if(tab==='model'&&viewer){viewer.select(subject);const guide=host.querySelector('.bh-guide');const tpl=document.createElement('template');tpl.innerHTML=project();const next=tpl.content.querySelector('.bh-guide');if(guide&&next)guide.replaceWith(next);}
        else paint();
      }
    },opts);
    load().catch(err=>report(err,s));
  },unmount};
}
