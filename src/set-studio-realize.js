// Set studio "make it real": a full FastH3 reference generation, the recipe that produced the
// convincing Leo take. Blender supplies the place: the take's camera is re-rendered as an empty
// set (the stand-in hidden). The character comes from two pictures (full body, face); natural
// motion from an optional acting clip in Assets; the blocking from the prompt. The video model
// draws the whole person, so no CG body or clothes survive into the result.
import {actingClips} from './set-studio-acting.js';
const KEY='awiw.setstudio.realize.v2';
const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch{return {};}};
const write=value=>{try{localStorage.setItem(KEY,JSON.stringify(value));}catch{}};

async function call(path,{signal,body}={}){
  const response=await fetch(path,body===undefined?{signal}:{method:'POST',signal,headers:{'content-type':'application/json','x-awiw-request':'1'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error?.message||data.message||String(response.status));
  return data.data??data;
}
const roleOf=p=>[p.role,...(p.roles||[])].join(' ');
const FINAL=['complete','completed','failed','error','interrupted','canceled','cancelled','missing'];

export function createRealizePanel({e,t,fileUrl,signal,repaint}){
  const s={takeId:'',env:'',ready:null,characters:null,characterId:'',pictures:[],fullId:'',faceId:'',camera:'wide',
    acting:null,actingQuery:'',actingResults:null,prompt:'',promptEdited:false,busy:false,step:'',error:'',jobs:[],status:{},
    upscalers:null,edits:{},upError:{}};
  let timer=0;
  const comfy=rest=>'/api/comfy/environments/'+encodeURIComponent(s.env)+'/'+rest;

  async function open(takeId,films,castId){
    if(s.takeId===takeId)return;
    clearTimeout(timer);
    Object.assign(s,{takeId,jobs:read()[takeId]||[],status:{},error:'',busy:false,step:'',promptEdited:false});
    loadRecords().then(()=>{repaint();refresh();},()=>{});
    try{
      if(!s.env){const envs=await call('/api/comfy/environments',{signal});const list=envs.items||envs;const pick=list.find(r=>r.currentForNewWork)||list.find(r=>r.defaultForNewWork)||list.find(r=>r.connection==='connected')||list[0];s.env=pick?.id||'';}
      if(s.env&&s.ready===null){const cat=await call(comfy('video/catalog'),{signal});s.ready=Boolean(cat.recipes?.find(r=>r.id==='fasth3-omni')?.available);}
      if(s.env&&!s.upscalers){const cat=await call(comfy('video/upscale/catalog'),{signal}).catch(()=>null);s.upscalers=Object.fromEntries((cat?.engines||[]).map(x=>[x.id,x]));}
      if(!s.characters){const data=await call('/api/character-assets?limit=60',{signal});s.characters=(data.items||[]).filter(c=>!c.deletedAt&&!c.archived);}
    }catch(err){if(!signal.aborted)s.error=err.message;}
    s.prompt=defaultPrompt();repaint();refresh();
    if(castId&&s.characterId!==castId&&s.characters?.some(c=>c.id===castId))pickCharacter(castId);
  }
  // References: Video 1 = the take camera's empty set, Video 2 = the acting clip; for close shots a
  // wide still of the whole set is Picture 3 (the room map, so the model does not invent furniture
  // outside the close frame). A still is far lighter than a second video, which overflowed 32 GB.
  const isClose=()=>s.camera==='close';
  function defaultPrompt(){
    // A two-person shoot: the server writes the direction once the guide has measured each person's side.
    if(s.pair)return '';
    const who=s.characters?.find(c=>c.id===s.characterId)?.name||'the character';
    const actingTag='<Video 2>';
    const room=isClose()
      ?'An unbroken eight-second live action close shot that follows exactly the camera movement and framing of <Video 1>. The room is exactly the furnished living room shown whole in <Picture 3>: the same L-shaped sofa, glass coffee table, rug, windows, shelf and floor; nothing else exists in it. '
      :'An unbroken eight-second live action shot from the camera of <Video 1>, inside the exact furnished room seen in <Video 1>. Match its camera and framing. Preserve every piece of furniture, the windows, walls and floor exactly as seen. ';
    // Blocking: the gray pillar in <Video 1> marks where he is at each moment (path, timing, sitting).
    const marker='In <Video 1> a plain gray rounded pillar marks where the actor is at each moment: it moves along the planned path and becomes shorter when he sits. It is only a position marker, never an object; it never appears in the result. ';
    // Wide: he is wherever the pillar is. Close: the camera of <Video 1> follows him, so it carries the path.
    const where=isClose()
      ?' He walks up to the seat following the camera of <Video 1>, turns and sits down as it settles on him; keep him framed as that camera does.'
      :' He is exactly where the pillar is: the same path across the floor, the same timing, the turn in front of the seat and the moment he sits, ending seated in the same place.';
    const action=where+' He moves like a real person: a natural relaxed walk with weight shifting over each foot, loose swinging arms, and a smooth natural sit, bending at the hips and knees. Ground his feet and contact shadows to the floor.';
    return room+(isClose()?'':marker)+'The room contains ONE actor throughout: adult '+who+', identity, face and hair from <Picture 1> and <Picture 2>, wearing exactly the outfit of <Picture 1>.'+
      (s.acting?' His relaxed natural movement and proportions follow '+actingTag+'.':'')+action+' Real skin, real hair and real clothes; '+(isClose()?'':'no pillar or gray shape anywhere. ')+'No cuts, no dialogue, no new objects.';
  }
  async function pickCharacter(id){
    s.characterId=id;s.pictures=[];s.fullId=s.faceId='';repaint();
    try{
      const data=await call('/api/character-assets/'+encodeURIComponent(id),{signal});
      s.pictures=[data.canonical,...(data.approved||[])].filter(p=>p?.assetId&&p.available!==false).filter((p,i,a)=>a.findIndex(q=>q.assetId===p.assetId)===i);
      const tallest=[...s.pictures].sort((a,b)=>(b.height/b.width||0)-(a.height/a.width||0))[0];
      s.fullId=(s.pictures.find(p=>/full/i.test(roleOf(p)))||s.pictures.find(p=>/body/i.test(roleOf(p)))||tallest)?.assetId||'';
      s.faceId=(s.pictures.find(p=>/portrait|face/i.test(roleOf(p)))||data.canonical)?.assetId||s.fullId;
      if(!s.promptEdited)s.prompt=defaultPrompt();
    }catch(err){s.error=err.message;}
    repaint();
  }
  async function searchActing(){
    s.actingResults=null;repaint();
    try{
      if(!s.actingQuery.trim()){s.actingResults=await actingClips(signal);s.actingFromBible=true;}
      else{const data=await call('/api/gallery/images?'+new URLSearchParams({mediaType:'video',limit:'24',sort:'modified',q:s.actingQuery.trim()}),{signal});s.actingResults=data.items||[];s.actingFromBible=false;}
    }
    catch(err){s.actingResults=[];s.error=err.message;}
    repaint();
  }
  // Make it real runs on the server (POST /:take/realize), the same path Canvas AI and MCP clients use:
  // it films the blocking guide (wide) or the empty set and room map (close), adds the pictures and
  // generates. The panel only sends the choices and shows the server's records.
  async function start(take){
    if(!s.fullId||s.busy)return;
    s.busy=true;s.error='';s.step=t('실사화를 시작하는 중…','Starting…');repaint();
    try{
      await call('/api/blender-houses/'+encodeURIComponent(take.id)+'/realize',{signal,body:{camera:s.camera,characterId:s.characterId,fullAssetId:s.fullId,faceAssetId:s.faceId,
        ...(s.acting?{actingAssetId:s.acting.id}:{}),...(s.promptEdited&&s.prompt.trim()?{prompt:s.prompt.trim()}:{}),...(s.env?{environmentId:s.env}:{})}});
      await loadRecords();
    }catch(err){if(!signal.aborted)s.error=err.message;}
    finally{s.busy=false;s.step='';repaint();refresh();}
  }
  // Records come from the server; upscale state and the draft/finished toggle stay in this browser.
  async function loadRecords(){
    const data=await call('/api/blender-houses/'+encodeURIComponent(s.takeId)+'/realize',{signal});
    const wasPair=Boolean(s.pair);s.pair=data.pair||null;if(Boolean(s.pair)!==wasPair&&!s.promptEdited)s.prompt=defaultPrompt();
    const local=read()[s.takeId]||[];
    // A realization whose video was deleted from Assets is no longer shown.
    const removed=new Set((data.records||[]).filter(r=>r.status==='deleted').map(r=>r.promptId||'pending:'+r.id));
    const rows=(data.records||[]).filter(r=>r.status!=='deleted').map(r=>{const id=r.promptId||'pending:'+r.id,old=local.find(x=>x.id===id)||{};
      return {...old,id,recordId:r.id,env:r.env,camera:r.camera,character:r.character,step:r.step,error:r.error,createdAt:r.createdAt};});
    for(const old of local)if(!removed.has(old.id)&&!rows.some(row=>row.id===old.id))rows.push(old);
    s.jobs=rows.slice(0,20);
  }
  // Finishing: the draft is upscaled through the video editor's own export (the same engines,
  // limits and asset saving as Edit > Video). SeedVR2 restores detail; RTX VSR is a fast sharpen.
  const saveRows=()=>{const all=read();all[s.takeId]=s.jobs;write(all);};
  async function upscale(row,engine,take){
    const job=s.status[row.id]||{},file=job.files?.find(f=>f.type==='output'&&/\.mp4$/i.test(f.filename));
    const assetId=file&&job.assetRegistrations?.[file.index]?.assetId;
    s.upError[row.id]='';
    if(!assetId){s.upError[row.id]=t('생성 영상이 아직 자산에 등록되지 않았어요. 잠시 뒤 다시 눌러 주세요.','The generated video is not in Assets yet. Try again in a moment.');repaint();return;}
    const info=s.upscalers?.[engine];
    if(!info?.ready){s.upError[row.id]=t('이 업스케일러를 지금 쓸 수 없어요.','This upscaler is not available right now.');repaint();return;}
    row.up={engine};repaint();
    try{
      const source=await call('/api/edit-video/sources',{signal,body:{assetId}});
      const upscale=engine==='seedvr2'
        ?{enabled:true,environmentId:row.env,engine,scale:2,target:'2x',model:info.defaults?.model||info.models?.[0]||'',vae:info.defaults?.vae||info.vaes?.[0]||''}
        :{enabled:true,environmentId:row.env,engine,scale:2,target:'2x',quality:'ULTRA',strength:1};
      const name=take.name+' · '+(row.character||t('실사화','Real'))+' · '+(engine==='seedvr2'?'SeedVR2':'RTX')+' 2×';
      const {work}=await call('/api/edit-video/works',{signal,body:{name,sourceId:(source.source||source).id,settings:{output:{format:'mp4',quality:'high'},upscale}}});
      const {job:edit}=await call('/api/edit-video/works/'+encodeURIComponent(work.id)+'/render',{signal,body:{expectedRevision:work.revision,requestId:crypto.randomUUID(),mode:'export'}});
      row.up={engine,workId:work.id,jobId:edit.id,name};s.edits[edit.id]=edit;saveRows();
    }catch(err){row.up=null;if(!signal.aborted)s.upError[row.id]=err.message;}
    repaint();refresh();
  }
  const EDIT_FINAL=['succeeded','failed','canceled','cancelled','interrupted','missing'];
  const editBusy=row=>{const job=row.up?.jobId?s.edits[row.up.jobId]:null;return Boolean(row.up)&&(!job||!EDIT_FINAL.includes(job.status)||job.status==='succeeded'&&!job.saved);};
  async function refreshEdits(){
    await Promise.all(s.jobs.filter(row=>row.up?.jobId).map(async row=>{
      const known=s.edits[row.up.jobId];
      if(known&&EDIT_FINAL.includes(known.status)&&(known.status!=='succeeded'||known.saved))return;
      try{
        let {job}=await call('/api/edit-video/jobs/'+encodeURIComponent(row.up.jobId),{signal});
        // Keep the finished file in Assets next to the draft, like Edit > Video's save.
        if(job.status==='succeeded'&&!job.saved)job=(await call('/api/edit-video/jobs/'+encodeURIComponent(job.id)+'/save',{signal,body:{name:row.up.name||'Set studio upscale'}})).job;
        s.edits[row.up.jobId]=job;
      }catch(err){if(!signal.aborted)s.edits[row.up.jobId]={status:'missing',error:{message:err.message}};}
    }));
  }
  async function refresh(){
    clearTimeout(timer);
    if(!s.jobs.length||signal.aborted)return;
    const before=JSON.stringify(s.status);
    // A realization still being prepared on the server has no generation yet: read its record again.
    if(s.jobs.some(row=>row.id.startsWith('pending:')&&row.step!=='failed'))await loadRecords().catch(()=>{});
    await Promise.all(s.jobs.map(async row=>{
      if(row.id.startsWith('pending:')){s.status[row.id]={status:row.step==='failed'?'failed':'preparing',step:row.step,error:row.error||''};return;}
      if(FINAL.includes(s.status[row.id]?.status))return;
      try{const v=await call('/api/comfy/environments/'+encodeURIComponent(row.env)+'/video/jobs/'+encodeURIComponent(row.id),{signal});s.status[row.id]=v.job??v;}
      catch(err){s.status[row.id]={status:'missing',error:err.message};}
    }));
    const editsBefore=JSON.stringify(s.edits);
    await refreshEdits();
    if(JSON.stringify(s.status)!==before||JSON.stringify(s.edits)!==editsBefore)repaint();
    const editing=s.jobs.some(editBusy);
    if(editing||s.jobs.some(row=>!FINAL.includes(s.status[row.id]?.status)))timer=setTimeout(refresh,editing?3000:5000);
  }
  function close(){clearTimeout(timer);s.takeId='';}

  function upBar(row,edit,upDone){
    const failed=edit&&EDIT_FINAL.includes(edit.status)&&edit.status!=='succeeded';
    const err=s.upError[row.id]||(failed?(edit.error?.message||t('업스케일이 실패했어요.','The upscale failed.')):'');
    const engineName=row.up?.engine==='seedvr2'?'SeedVR2':'RTX';
    if(upDone)return '<div class="rz-up is-done"><span>'+e(t('완성본이 자산에 저장됐어요','The finished video is saved in Assets')+' · '+engineName)+'</span><div class="rz-chips">'+
      '<button type="button" class="ss-chip'+(row.showDraft?'':' is-on')+'" data-rz-view="up" data-rz-row="'+e(row.id)+'">'+t('완성본','Finished')+'</button>'+
      '<button type="button" class="ss-chip'+(row.showDraft?' is-on':'')+'" data-rz-view="draft" data-rz-row="'+e(row.id)+'">'+t('초안','Draft')+'</button></div></div>';
    if(row.up&&!failed){const pct=Math.round((edit?.progress||0)*100);
      return '<div class="rz-up is-busy"><span class="ss-spinner"></span><span>'+e(engineName+' '+t('업스케일 중','upscaling')+(edit?' · '+pct+'%':'…'))+'</span><div class="rz-bar"><i style="width:'+pct+'%"></i></div></div>';}
    const ok=id=>s.upscalers?.[id]?.ready;
    const btn=(id,label,hint)=>'<button type="button" class="button rz-up-btn'+(id==='seedvr2'?' is-primary':'')+'" data-rz-upscale="'+id+'" data-rz-row="'+e(row.id)+'"'+(ok(id)?'':' disabled title="'+e(t('이 환경에서 준비되지 않았어요','Not ready in this environment'))+'"')+'><b>'+e(label)+'</b><small>'+e(hint)+'</small></button>';
    return '<div class="rz-up"><span>'+e(t('완성본 만들기 · 2배','Finish · 2×'))+'</span>'+
      btn('seedvr2',t('고화질 SeedVR2','Detail · SeedVR2'),t('8초에 약 5분 · 얼굴·피부 디테일 복원','about 5 min per 8 s · restores face and skin detail'))+
      btn('rtx-vsr',t('빠르게 RTX','Fast · RTX'),t('8초에 약 15초 · 선명하게만','about 15 s per 8 s · sharpening only'))+
      (err?'<p class="ss-error">'+e(err)+'</p>':'')+'</div>';
  }
  function render(take,films){
    // The panel no longer needs the stand-in films: the realization works from the pillar guide.
    const head='<section class="rz"><header><h3>'+t('실사화','Make it real')+'</h3><p>'+e(t('촬영의 카메라로 블렌더가 빈 세트에 회색 기둥이 동선대로 움직이는 안내 영상을 찍고, 영상 모델(FastH3)이 그 방에 캐릭터를 처음부터 그려 넣어요. 캐릭터는 기둥이 간 길로 걷고 같은 순간에 앉으며, 얼굴·몸·옷은 사진대로 나와요.','Blender films the empty set from the take’s camera with a gray pillar moving along the blocking, and the video model (FastH3) draws the character into that room from scratch: he walks the pillar’s path and sits when it does, with face, body and outfit from the pictures.'))+'</p></header>';
    if(s.error&&!s.characters)return head+'<p class="ss-error">'+e(s.error)+'</p></section>';
    if(!s.characters)return head+'<p class="ss-empty">'+t('준비 중…','Loading…')+'</p></section>';
    const notReady=s.ready===false?'<p class="sh-caution">'+e(t('FastH3 참조 생성 모델이 준비되지 않았어요. 만들기 › 영상에서 확인해 주세요.','The FastH3 reference model is not ready. Check Create › Video.'))+'</p>':'';
    const chars='<div class="rz-row"><span>'+t('누구로','Who')+'</span><div class="rz-chips">'+s.characters.map(c=>'<button type="button" class="rz-char'+(c.id===s.characterId?' is-on':'')+'" data-rz-character="'+e(c.id)+'">'+(c.canonical?.thumbnailUrl?'<img alt="" src="'+e(c.canonical.thumbnailUrl)+'">':'')+e(c.name)+'</button>').join('')+'</div></div>';
    const pic=(p,kind)=>'<button type="button" class="rz-pic'+((kind==='full'?s.fullId:s.faceId)===p.assetId?' is-on':'')+'" data-rz-'+kind+'="'+e(p.assetId)+'"><img alt="" src="'+e(p.thumbnailUrl)+'"><span>'+e(p.role||'')+'</span></button>';
    const pics=s.characterId?(s.pictures.length?'<div class="rz-row"><span>'+t('전신·옷','Body & outfit')+'</span><div class="rz-pics">'+s.pictures.map(p=>pic(p,'full')).join('')+'</div></div><div class="rz-row"><span>'+t('얼굴','Face')+'</span><div class="rz-pics">'+s.pictures.map(p=>pic(p,'face')).join('')+'</div></div>':'<p class="ss-empty">'+t('사진을 불러오는 중…','Loading pictures…')+'</p>'):'';
    const cams='<div class="rz-row"><span>'+t('카메라','Camera')+'</span><div class="rz-chips">'+[['wide',t('와이드','Wide')],['close',t('따라가기 (트래킹)','Follow (tracking)')],...(s.pair&&s.pair.pose!=='stand'?[['two',t('따라가다 투샷','Follow to two-shot')]]:[])].map(([v,l])=>'<button type="button" class="ss-chip'+(s.camera===v?' is-on':'')+'" data-rz-camera="'+v+'">'+e(l)+'</button>').join('')+'</div></div>';
    const acting='<div class="rz-row"><span>'+t('연기','Acting')+'</span><div class="rz-acting">'+
      (s.acting?'<p class="sh-caution">'+e(t('연기 영상을 넣으면 참조 영상이 두 개가 돼요. 그래픽 메모리 32GB에서도 아주 느려지거나 멈출 수 있어요. 동선과 자연스러운 걸음·앉기는 기둥 안내만으로 나와요.','An acting clip makes two reference videos, which can crawl or stall even on a 32 GB card. The pillar guide alone gives the blocking and a natural walk and sit.'))+'</p><span class="rz-picked"><img alt="" src="'+e('/api/gallery/images/'+encodeURIComponent(s.acting.id)+'/thumbnail')+'">'+e(s.acting.name)+'<button type="button" class="button" data-rz-acting-clear>'+t('빼기','Remove')+'</button></span>'
        :'<span class="rz-none">'+t('연기 영상 없음 (글로만 동작을 지시)','No acting clip (movement from the text only)')+'</span>')+
      '<div class="rz-search"><input data-rz-query value="'+e(s.actingQuery)+'" placeholder="'+e(t('자산의 영상에서 찾기 (예: walk, 걷기)','Search Assets videos (e.g. walk)'))+'"><button type="button" class="button" data-rz-search>'+t('찾기','Search')+'</button><button type="button" class="button" data-rz-bible>'+t('연기 바이블','Acting bible')+'</button></div>'+
      (s.actingResults?'<div class="rz-results">'+(s.actingResults.length?s.actingResults.map(v=>'<button type="button" class="rz-clip" data-rz-acting="'+e(v.id)+'"><img alt="" loading="lazy" src="'+e('/api/gallery/images/'+encodeURIComponent(v.id)+'/thumbnail')+'"><span>'+e(v.name)+'</span></button>').join(''):'<span class="ss-empty">'+t('찾은 영상이 없어요.','No videos found.')+'</span>')+'</div>':'')+
      '<small>'+e(t('연기 바이블 버튼을 누르면 모아 둔 연기가 나와요. 회색 배경에서 전신으로 한 동작만 하는 짧은 영상이 가장 좋아요.','The Acting bible button lists the clips you kept. A short full-body clip of one action on a plain background works best.'))+'</small></div></div>';
    const partnerName=s.pair?(s.characters.find(c=>c.id===s.pair.characterId)?.name||t('정하지 않음','not chosen')):'';
    const pairRow=s.pair?'<div class="rz-row"><span>'+t('함께','Also there')+'</span><div><strong>'+e(partnerName)+'</strong> · '+e(s.pair.pose==='stand'?t('서 있음','standing'):t('앉아 있음','seated'))+
      '<small>'+e(t('두 사람 촬영이에요. 사진은 한 사람당 1장(와이드는 전신, 따라가기는 얼굴)만 넣고, 화면 왼쪽·오른쪽 자리로 두 사람을 구분하는 지시문을 앱이 자동으로 써요. 따라가기 카메라에 함께 있는 사람이 안 나오면 한 사람 장면으로 만들어요.','A two-person shoot: one picture each (full body for wide, face for follow) and the app writes the direction naming them by side of the frame. If the second person is not in the follow shot, it is made as one person.'))+'</small>'+
      (!s.pair.characterId?'<p class="sh-caution">'+e(t('함께 있는 사람의 캐릭터가 정해지지 않았어요. 새 촬영에서 골라 주세요.','The second person has no character; choose one in a new shoot.'))+'</p>':'')+'</div></div>':'';
    const prompt=pairRow+'<div class="rz-row"><span>'+t('지시','Direction')+'</span><div><textarea class="rz-prompt" data-rz-prompt rows="5"'+(s.pair?' placeholder="'+e(t('비워 두면 앱이 두 사람 지시문을 자동으로 써요. 직접 쓰면 그대로 써요.','Leave empty and the app writes the two-person direction; anything written here is used as is.'))+'"':'')+'>'+e(s.prompt)+'</textarea><small>'+e(s.camera==='two'?t('<Picture 1> 걸어오는 사람 전신, <Picture 2> 앉아 있는 사람 얼굴, <Video 1> 카메라 움직임과 두 사람 머리 자리(회색 타원)예요. 따라가다가 앉기 직전 두 사람 가슴 위 투샷으로 물러나요.','<Picture 1> the walker’s full body, <Picture 2> the seated man’s face, <Video 1> the camera move and both head spots (gray ovals). It follows, then eases back onto a chest-up two-shot as he sits.'):s.pair?t('<Picture 1> 걸어오는 사람, <Picture 2> 처음부터 있는 사람'+(isClose()?', <Picture 3> 방 전체 지도':'')+', <Video 1> '+(isClose()?'카메라의 빈 세트':'빈 세트와 두 기둥')+'이에요.','<Picture 1> the man who walks in, <Picture 2> the man already there'+(isClose()?', <Picture 3> the whole-room map':'')+', <Video 1> '+(isClose()?'the camera’s empty set':'the empty set with two pillars')+'.'):t(isClose()?'<Picture 1> 전신, <Picture 2> 얼굴, <Picture 3> 방 전체 지도, <Video 1> 카메라가 배우를 따라가는 빈 세트, <Video 2> 연기 영상이에요.':'<Picture 1> 전신, <Picture 2> 얼굴, <Video 1> 빈 세트와 동선 기둥, <Video 2> 연기 영상이에요. 동선은 촬영에서 정한 대로 기둥이 알려줘요.',isClose()?'<Picture 1> full body, <Picture 2> face, <Picture 3> the whole-room map, <Video 1> the camera’s empty set, <Video 2> acting.':'<Picture 1> is the full body, <Picture 2> the face, <Video 1> the empty set, <Video 2> the acting clip. Edit the text to change the blocking.'))+'</small></div></div>';
    const go='<div class="rz-go"><span class="rz-step">'+e(s.step||t('8초 · 832×544 초안 · 처음엔 동선 안내 영상 3~4분 + 생성 3~5분','8 s · 832×544 draft · first the blocking guide (3–4 min), then 3–5 min to generate'))+'</span><button type="button" class="button is-primary" data-rz-start'+(s.fullId&&!s.busy&&s.ready!==false?'':' disabled')+'>'+t('실사화 시작','Make it real')+'</button></div>';
    const results=s.jobs.map(row=>{
      const job=s.status[row.id]||{},done=['complete','completed'].includes(job.status),failed=FINAL.includes(job.status)&&!done;
      const file=done?job.files?.find(f=>f.type==='output'&&/\.mp4$/i.test(f.filename)):null;
      const preparing={guide:t('블렌더로 안내 영상을 만드는 중','Filming the blocking reference'),sources:t('재료를 넘기는 중','Handing over the references')}[job.step];
      const label=done?t('완료','Done'):/^cancel/.test(job.status)?t('취소됨','Canceled'):failed?t('실패','Failed')+(job.status==='interrupted'?' · '+t('ComfyUI가 중간에 멈췄어요','ComfyUI stopped midway'):''):preparing||t('만드는 중','Making');
      const edit=row.up?.jobId?s.edits[row.up.jobId]:null,upDone=edit?.status==='succeeded'&&edit.saved&&edit.result?.url;
      const shown=upDone&&!row.showDraft?{url:edit.result.url}:file;
      const size=upDone&&!row.showDraft?(edit.result.width&&edit.result.height?edit.result.width+'×'+edit.result.height:t('2배','2×')):'832×544';
      return '<article class="rz-take"><div class="rz-pair"><figure><video controls muted preload="metadata" src="'+e(fileUrl(take.id,row.camera==='close'?'plate-close.mp4':row.camera==='two'?'guide-two.mp4':'guide-wide.mp4'))+'"></video><figcaption>'+(row.camera==='close'?t('카메라 빈 세트','Camera empty set'):row.camera==='two'?t('따라가다 투샷 안내 (머리 타원)','Follow to two-shot guide (head ovals)'):t('동선 안내 (기둥)','Blocking guide (pillar)'))+'</figcaption></figure>'+
        '<figure>'+(shown?'<video controls muted preload="metadata" src="'+e(shown.url)+'"></video>':'<div class="rz-wait">'+(!failed?'<span class="ss-spinner"></span>':'')+'<span>'+e(label)+'</span>'+(job.error?'<small>'+e(typeof job.error==='string'?job.error:JSON.stringify(job.error))+'</small>':'')+'</div>')+
        '<figcaption>'+e(t('실사화','Real')+(row.character?' · '+row.character:'')+(done?' · '+size:''))+'</figcaption></figure></div>'+(done?upBar(row,edit,upDone):'')+'</article>';
    }).join('');
    return head+notReady+chars+pics+cams+acting+prompt+(s.error?'<p class="ss-error">'+e(s.error)+'</p>':'')+go+results+'</section>';
  }
  function click(el,take){
    if(el.dataset.rzCharacter){pickCharacter(el.dataset.rzCharacter);return true;}
    if(el.dataset.rzFull){s.fullId=el.dataset.rzFull;repaint();return true;}
    if(el.dataset.rzFace){s.faceId=el.dataset.rzFace;repaint();return true;}
    if(el.dataset.rzCamera){s.camera=el.dataset.rzCamera;if(!s.promptEdited)s.prompt=defaultPrompt();repaint();return true;}
    if(el.hasAttribute('data-rz-search')){searchActing();return true;}
    if(el.hasAttribute('data-rz-bible')){s.actingQuery='';searchActing();return true;}
    if(el.dataset.rzActing){s.acting=s.actingResults?.find(v=>v.id===el.dataset.rzActing)||null;s.actingResults=null;if(!s.promptEdited)s.prompt=defaultPrompt();repaint();return true;}
    if(el.hasAttribute('data-rz-acting-clear')){s.acting=null;if(!s.promptEdited)s.prompt=defaultPrompt();repaint();return true;}
    if(el.hasAttribute('data-rz-start')){start(take);return true;}
    if(el.dataset.rzUpscale){const row=s.jobs.find(r=>r.id===el.dataset.rzRow);if(row&&!editBusy(row)){row.up=null;upscale(row,el.dataset.rzUpscale,take);}return true;}
    if(el.dataset.rzView){const row=s.jobs.find(r=>r.id===el.dataset.rzRow);if(row){row.showDraft=el.dataset.rzView==='draft';repaint();}return true;}
    return false;
  }
  function input(target){
    if(target.matches('[data-rz-prompt]')){s.prompt=target.value;s.promptEdited=true;return true;}
    if(target.matches('[data-rz-query]')){s.actingQuery=target.value;return true;}
    return false;
  }
  return {open,close,render,click,input,state:s};
}
