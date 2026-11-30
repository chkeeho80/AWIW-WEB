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
    upscalers:null,edits:{},upError:{},outfits:{},outfitId:null,partnerOutfitId:null,selected:'',castOpen:false,actingOpen:false,promptOpen:false,
    room:null,roomStyle:'',roomBusy:false,roomError:''};
  let timer=0,clock=0,roomTimer=0;
  // Running cards show their own elapsed time, ticked here without redrawing the page.
  function tick(){for(const el of document.querySelectorAll('[data-rz-clock]')){const sec=Math.max(0,Math.round((Date.now()-Date.parse(el.dataset.rzClock))/1000));el.textContent=Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');}}
  const comfy=rest=>'/api/comfy/environments/'+encodeURIComponent(s.env)+'/'+rest;

  async function open(takeId,films,castId,outfitId){
    if(s.takeId===takeId)return;
    clearTimeout(timer);
    Object.assign(s,{takeId,jobs:read()[takeId]||[],status:{},error:'',busy:false,step:'',promptEdited:false,selected:'',castOpen:false,actingOpen:false,promptOpen:false,outfitId:outfitId||'',partnerOutfitId:null,room:null,roomStyle:'',roomBusy:false,roomError:''});
    clearTimeout(roomTimer);loadRoom();
    clearInterval(clock);clock=setInterval(tick,1000);
    loadRecords().then(()=>{repaint();refresh();},()=>{});
    // The characters first: the panel works while ComfyUI is still starting; the engine is checked apart.
    try{if(!s.characters){const data=await call('/api/character-assets?limit=60',{signal});s.characters=(data.items||[]).filter(c=>!c.deletedAt&&!c.archived);}}
    catch(err){if(!signal.aborted)s.error=err.message;}
    await checkEngine();
    s.prompt=defaultPrompt();repaint();refresh();
    if(castId&&s.characterId!==castId&&s.characters?.some(c=>c.id===castId))pickCharacter(castId);
  }
  // The video engine: a ComfyUI that is not up yet is checked again a little later, without blocking the panel.
  let engineTimer=0;
  async function checkEngine(){
    clearTimeout(engineTimer);
    try{
      if(!s.env){const envs=await call('/api/comfy/environments',{signal});const list=envs.items||envs;const pick=list.find(r=>r.currentForNewWork)||list.find(r=>r.defaultForNewWork)||list.find(r=>r.connection==='connected')||list[0];s.env=pick?.id||'';}
      if(s.env&&s.ready!==true){const cat=await call(comfy('video/catalog'),{signal});s.ready=Boolean(cat.recipes?.find(r=>r.id==='fasth3-omni')?.available);}
      if(s.env&&!s.upscalers){const cat=await call(comfy('video/upscale/catalog'),{signal}).catch(()=>null);if(cat)s.upscalers=Object.fromEntries((cat.engines||[]).map(x=>[x.id,x]));}
      s.engineError='';
    }catch(err){if(signal.aborted)return;s.engineError=err.message;engineTimer=setTimeout(()=>checkEngine().then(repaint),8000);}
  }
  // References: Video 1 = the take camera's empty set, Video 2 = the acting clip; for close shots a
  // wide still of the whole set is Picture 3 (the room map, so the model does not invent furniture
  // outside the close frame). A still is far lighter than a second video, which overflowed 32 GB.
  const isClose=()=>s.camera==='close';
  function defaultPrompt(){
    // A two-person shoot: the server writes the direction once the guide has measured each person's side.
    if(s.pair)return '';
    // With a kept place picture the server writes the direction (clay layout, room from the picture).
    if(keptRoom())return '';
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
      :' He is exactly where the pillar is, at the same moments, ending seated where it ends. As he reaches the seat he is already turning round to sit, slowing down and lowering himself onto it in one flowing movement: he never stops and stands still before turning, and never stands square to the seat first.';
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
      s.outfits[id]=(data.character?.outfits||[]).filter(row=>row.approved&&row.assetId);
      if(s.outfitId&&!s.outfits[id].some(row=>row.id===s.outfitId))s.outfitId='';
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
  // The place picture of the wide camera (server: blender-place.mjs): the take's clay render restyled
  // into a photograph of the room, checked to keep the framing. A kept one makes the room of every wide
  // realization from that picture; the panel only asks and shows.
  const roomPath=()=>'/api/blender-houses/'+encodeURIComponent(s.takeId)+'/room';
  async function loadRoom(){
    clearTimeout(roomTimer);
    const take=s.takeId;
    try{const data=await call(roomPath()+'?camera=wide',{signal});if(take!==s.takeId)return;s.room=data;s.roomError='';}
    catch(err){if(signal.aborted||take!==s.takeId)return;s.room=null;s.roomError=err.message;}
    repaint();
    if(s.room?.running)roomTimer=setTimeout(loadRoom,3000);
  }
  async function makeRoom(){
    if(s.roomBusy||s.room?.running)return;
    s.roomBusy=true;s.roomError='';repaint();
    try{s.room=await call(roomPath(),{signal,body:{camera:'wide',...(s.roomStyle.trim()?{style:s.roomStyle.trim()}:{}),...(s.env?{environmentId:s.env}:{})}});}
    catch(err){if(!signal.aborted)s.roomError=err.message;}
    finally{s.roomBusy=false;repaint();if(s.room?.running)roomTimer=setTimeout(loadRoom,3000);}
  }
  // A chosen picture used as it is (only cut to this camera's shape): the A side, an interior picture the set's camera was solved from.
  async function searchRoomPictures(){
    s.roomResults=null;repaint();
    try{const data=await call('/api/gallery/images?'+new URLSearchParams({mediaType:'image',limit:'24',sort:'modified',...(s.roomQuery?.trim()?{q:s.roomQuery.trim()}:{})}),{signal});s.roomResults=data.items||[];}
    catch(err){s.roomResults=[];if(!signal.aborted)s.roomError=err.message;}
    repaint();
  }
  async function useRoomPicture(assetId){
    if(s.roomBusy||s.room?.running)return;
    s.roomBusy=true;s.roomError='';repaint();
    try{s.room=await call(roomPath(),{signal,body:{camera:'wide',pictureAssetId:assetId}});s.roomResults=null;}
    catch(err){if(!signal.aborted)s.roomError=err.message;}
    finally{s.roomBusy=false;repaint();if(s.room?.running)roomTimer=setTimeout(loadRoom,3000);}
  }
  async function keepRoom(id){
    s.roomBusy=true;s.roomError='';repaint();
    try{s.room=await call(roomPath(),{signal,body:{camera:'wide',keep:id}});if(!s.promptEdited)s.prompt=defaultPrompt();}
    catch(err){if(!signal.aborted)s.roomError=err.message;}
    finally{s.roomBusy=false;repaint();}
  }
  const roomOn=()=>s.camera==='wide'&&!s.pair;
  const keptRoom=()=>roomOn()&&s.room?.kept?(s.room.candidates||[]).find(c=>c.id===s.room.kept)||null:null;
  // Make it real runs on the server (POST /:take/realize), the same path Canvas AI and MCP clients use:
  // it films the blocking guide (wide) or the empty set and room map (close), adds the pictures and
  // generates. The panel only sends the choices and shows the server's records.
  async function start(take){
    if(!s.fullId||s.busy)return;
    s.busy=true;s.error='';s.step=t('실사화를 시작하는 중…','Starting…');repaint();
    try{
      await call('/api/blender-houses/'+encodeURIComponent(take.id)+'/realize',{signal,body:{camera:s.camera,characterId:s.characterId,fullAssetId:s.fullId,faceAssetId:s.faceId,outfitId:s.outfitId||'',...(s.pair?{partnerOutfitId:s.partnerOutfitId||''}:{}),
        ...(s.acting?{actingAssetId:s.acting.id}:{}),...(s.promptEdited&&s.prompt.trim()?{prompt:s.prompt.trim()}:{}),...(s.env?{environmentId:s.env}:{})}});
      await loadRecords();
      // The new realization's card is shown on the monitor while it is made.
      if(s.jobs[0])s.selected=s.jobs[0].id;
    }catch(err){if(!signal.aborted)s.error=err.message;}
    finally{s.busy=false;s.step='';repaint();refresh();}
  }
  // Records come from the server; upscale state and the draft/finished toggle stay in this browser.
  async function loadRecords(){
    const data=await call('/api/blender-houses/'+encodeURIComponent(s.takeId)+'/realize',{signal});
    if(Array.isArray(data.cameras))s.cameras=data.cameras;
    const wasPair=Boolean(s.pair);s.pair=data.pair||null;
    if(s.pair&&s.partnerOutfitId===null)s.partnerOutfitId=s.pair.outfitId||'';
    if(s.pair?.characterId&&!s.outfits[s.pair.characterId])call('/api/character-assets/'+encodeURIComponent(s.pair.characterId),{signal}).then(d=>{s.outfits[s.pair.characterId]=(d.character?.outfits||[]).filter(row=>row.approved&&row.assetId);repaint();},()=>{});if(Boolean(s.pair)!==wasPair&&!s.promptEdited)s.prompt=defaultPrompt();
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
  function close(){clearTimeout(timer);clearTimeout(engineTimer);clearTimeout(roomTimer);clearInterval(clock);s.takeId='';}

  // Finishing sits beside the caption as small controls: two engines to start it, a progress pill while
  // it runs, and a draft/finished switch once the finished copy is saved in Assets.
  function upBar(row,edit,upDone){
    const failed=edit&&EDIT_FINAL.includes(edit.status)&&edit.status!=='succeeded';
    const err=s.upError[row.id]||(failed?(edit.error?.message||t('업스케일이 실패했어요.','The upscale failed.')):'');
    const engineName=row.up?.engine==='seedvr2'?'SeedVR2':'RTX';
    if(upDone)return '<div class="tk-up"><span class="tk-up-label">'+e(t('완성본 저장됨','Finished copy saved')+' · '+engineName)+'</span><div class="tk-seg">'+
      '<button type="button" class="'+(row.showDraft?'':'is-on')+'" data-rz-view="up" data-rz-row="'+e(row.id)+'">'+t('완성본','Finished')+'</button>'+
      '<button type="button" class="'+(row.showDraft?'is-on':'')+'" data-rz-view="draft" data-rz-row="'+e(row.id)+'">'+t('초안','Draft')+'</button></div></div>';
    if(row.up&&!failed){const pct=Math.round((edit?.progress||0)*100);
      return '<div class="tk-up"><span class="tk-pill"><span class="ss-spinner" aria-hidden="true"></span>'+e(engineName+' '+t('완성본 만드는 중','finishing')+(edit?' · '+pct+'%':'…'))+'</span></div>';}
    const ok=id=>s.upscalers?.[id]?.ready;
    const btn=(id,label,time,main)=>'<button type="button" class="tk-btn'+(main?' is-main':'')+'" data-rz-upscale="'+id+'" data-rz-row="'+e(row.id)+'"'+(ok(id)?'':' disabled')+' title="'+e(!ok(id)?t('이 환경에서 준비되지 않았어요','Not ready in this environment'):id==='seedvr2'?t('SeedVR2 · 얼굴·피부 디테일 복원','SeedVR2 · restores face and skin detail'):t('RTX · 선명하게만','RTX · sharpening only'))+'">'+e(label)+'<small>'+e(time)+'</small></button>';
    return '<div class="tk-up"><span class="tk-up-label">'+t('완성본 2배','Finish 2×')+'</span>'+
      btn('seedvr2',t('고화질','Detail'),t('약 5분','~5 min'),true)+btn('rtx-vsr',t('빠르게','Fast'),t('15초','15 s'))+
      (err?'<p class="ss-error">'+e(err)+'</p>':'')+'</div>';
  }

  // ---------- views: monitor, its caption, the results strip and the side panel ----------
  // The shoot page shows one video large (the monitor); results sit as cards in a strip under it, the
  // newest first, so a new realization adds a card instead of pushing the page down. The guide and the
  // stand-in still are only references: shown on the monitor until there is a result, then last in the strip.
  // The shots come from the server (TAKE_SHOTS): a new directed shot appears here without a new design.
  const CAMS=()=>(s.cameras||[{id:'wide',ko:'와이드',en:'Wide',noteKo:'',noteEn:'',minutes:'4–6'}]).map(c=>[c.id,t(c.ko,c.en),t(c.noteKo,c.noteEn),c.minutes]);
  const camName=c=>(CAMS().find(x=>x[0]===c)||[c,c])[1];
  const hhmm=at=>at?new Date(at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):'';
  function view(row){
    const job=s.status[row.id]||{},done=['complete','completed'].includes(job.status),failed=FINAL.includes(job.status)&&!done;
    const file=done?job.files?.find(f=>f.type==='output'&&/\.mp4$/i.test(f.filename)):null;
    const edit=row.up?.jobId?s.edits[row.up.jobId]:null,upDone=edit?.status==='succeeded'&&edit.saved&&edit.result?.url;
    const shown=upDone&&!row.showDraft?{url:edit.result.url}:file;
    const size=upDone&&!row.showDraft?(edit.result.width&&edit.result.height?edit.result.width+'×'+edit.result.height:t('2배','2×')):'832×544';
    const preparing={guide:t('블렌더로 안내 영상을 만드는 중','Filming the reference in Blender'),sources:t('재료를 넘기는 중','Handing over the references')}[job.step];
    const label=done?t('완료','Done'):/^cancel/.test(job.status)?t('취소됨','Canceled'):failed?t('실패','Failed')+(job.status==='interrupted'?' · '+t('ComfyUI가 중간에 멈췄어요','ComfyUI stopped midway'):''):preparing||t('만드는 중','Making');
    const pct=Number(job.progress?.percent);
    return {job,done,failed,edit,upDone,shown,size,label,percent:Number.isFinite(pct)?Math.round(pct):0};
  }
  function selected(){
    const ids=s.jobs.map(r=>r.id);
    if(['guide','still','clay'].includes(s.selected)||ids.includes(s.selected)||/^room:/.test(s.selected)&&s.room?.candidates?.some(c=>'room:'+c.id===s.selected))return s.selected;
    return s.jobs.find(r=>view(r).done)?.id||s.jobs[0]?.id||'guide';
  }
  function waiting(title,sub,since,pct){
    return '<div class="tk-wait"><span class="ss-spinner" aria-hidden="true"></span><strong>'+e(title)+'</strong>'+
      '<span>'+(since?'<b data-rz-clock="'+e(since)+'">0:00</b>':'')+(pct?' · '+pct+'%':'')+(sub?(since||pct?' · ':'')+e(sub):'')+'</span>'+
      (pct?'<div class="rz-bar"><i style="width:'+pct+'%"></i></div>':'')+'</div>';
  }
  function monitor(take,x){
    const id=selected();let inner;
    if(id==='guide')inner=x.guide.ready?'<video controls preload="metadata" src="'+e(x.guide.url)+'"></video>':x.guide.error?'<div class="tk-wait is-failed"><strong>'+e(x.guide.error)+'</strong></div>':waiting(t('동선 안내 영상을 만드는 중','Making the blocking guide'),t('블렌더 3~4분','about 3–4 minutes in Blender'));
    else if(id==='still')inner=x.still?'<img alt="" src="'+e(x.still)+'">':'';
    else if(id==='clay')inner=s.room?.still?'<img alt="" src="'+e(s.room.still)+'">':'';
    else if(id.startsWith('room:')){const c=s.room.candidates.find(c=>'room:'+c.id===id);inner='<img alt="" src="'+e(c.url)+'">'+(s.overlay&&s.room?.still?'<img class="tk-overlay" alt="" src="'+e(s.room.still)+'">':'');}
    else{const row=s.jobs.find(r=>r.id===id),v=view(row);
      inner=v.shown?'<video controls preload="metadata" src="'+e(v.shown.url)+'"></video>'
        :v.failed?'<div class="tk-wait is-failed"><strong>'+e(v.label)+'</strong>'+(v.job.error?'<span>'+e(typeof v.job.error==='string'?v.job.error:JSON.stringify(v.job.error))+'</span>':'')+'</div>'
        :waiting(v.label,t('보통 4~6분','usually 4–6 minutes'),row.createdAt,v.percent);}
    return '<div class="ss-viewer tk-monitor" data-rz-monitor>'+inner+'</div>';
  }
  function caption(take,x){
    const id=selected();
    if(id==='guide')return '<div class="tk-info" data-rz-info><div><strong>'+t('동선 안내 영상','Blocking guide')+'</strong><span>'+e(t('회색 기둥이 계획한 동선과 앉는 순간을 보여줘요. 실사화는 이 동선을 따라가요.','The gray pillar shows the planned path and the moment he sits; realizations follow it.'))+'</span></div></div>';
    if(id==='still')return '<div class="tk-info" data-rz-info><div><strong>'+t('대역 장면','Stand-in still')+'</strong><span>'+e(t('블렌더에서 찍은 마네킹 대역의 한 장면이에요.','A frame of the mannequin stand-in from Blender.'))+'</span></div></div>';
    if(id==='clay')return '<div class="tk-info" data-rz-info><div><strong>'+t('덩어리 세트','Clay set')+'</strong><span>'+e(t('장소 사진은 이 구도 그대로 만들어요. 실사화는 이 덩어리 세트로 동선과 카메라를 잡아요.','Place pictures are made in exactly this framing; realizations take the path and camera from this clay set.'))+'</span></div></div>';
    if(id.startsWith('room:')){const c=s.room.candidates.find(c=>'room:'+c.id===id),kept=s.room.kept===c.id;
      return '<div class="tk-info" data-rz-info><div><strong>'+t('장소 사진','Place picture')+(kept?' · '+t('쓰는 중','In use'):'')+'</strong><span>'+e(c.aligned===null?t('고른 사진을 그대로 써요. 덩어리와 겹쳐 보고 벽·소파 선이 맞는지 확인해 주세요.','Your picture as it is. Lay it over the clay and check that the walls and furniture line up.'):c.aligned?t('덩어리 세트와 구도가 맞아요.','Lines up with the clay set.'):t('구도가 덩어리 세트와 달라요. 쓰면 사람이 다른 자리에 나올 수 있어요.','The framing differs from the clay set; people may land elsewhere.'))+'</span></div>'+
        '<div class="tk-up">'+(kept?'<button type="button" class="tk-btn" data-rz-room-keep="">'+t('쓰지 않기','Stop using')+'</button>':'<button type="button" class="tk-btn is-main" data-rz-room-keep="'+e(c.id)+'"'+(s.roomBusy?' disabled':'')+'>'+t('이 사진 쓰기','Use this picture')+'</button>')+
        '<button type="button" class="tk-btn'+(s.overlay?' is-main':'')+'" data-rz-overlay>'+(s.overlay?t('겹쳐 보기 끄기','Hide the clay'):t('덩어리와 겹쳐 보기','Lay over the clay'))+'</button></div></div>';}
    const row=s.jobs.find(r=>r.id===id),v=view(row);
    return '<div class="tk-info" data-rz-info><div><strong>'+e(t('실사화','Realization')+' · '+camName(row.camera))+'</strong><span>'+e([row.character,v.done?v.size:v.label,hhmm(row.createdAt)].filter(Boolean).join(' · '))+'</span></div>'+
      (v.done?upBar(row,v.edit,v.upDone):'')+'</div>';
  }
  // The strip does not carry the selection (marked on the page instead), so picking a card does not reload its thumbnails.
  function strip(take,x){
    const card=row=>{const v=view(row);
      const thumb=v.shown?'<video muted preload="metadata" src="'+e(v.shown.url)+'#t=7"></video>'
        :v.failed?'<span class="tk-thumb is-failed">'+e(t('실패','Failed'))+'</span>'
        :'<span class="tk-thumb"><span class="ss-spinner" aria-hidden="true"></span><b data-rz-clock="'+e(row.createdAt||new Date().toISOString())+'">0:00</b></span>';
      return '<button type="button" class="ss-still tk-card" data-rz-pick="'+e(row.id)+'">'+thumb+'<span>'+e(camName(row.camera)+' · '+(v.done?hhmm(row.createdAt):v.label))+'</span></button>';};
    const ref=(key,label,thumb)=>'<button type="button" class="ss-still tk-card is-ref" data-rz-pick="'+key+'">'+thumb+'<span>'+e(label)+'</span></button>';
    return '<div class="ss-strip tk-strip" data-rz-strip>'+s.jobs.map(card).join('')+
      ref('guide',t('동선 안내','Blocking guide'),x.guide.ready?'<video muted preload="metadata" src="'+e(x.guide.url)+'#t=4"></video>':'<span class="tk-thumb"><span class="ss-spinner" aria-hidden="true"></span></span>')+
      (keptRoom()?ref('room:'+keptRoom().id,t('장소 사진','Place picture'),'<img alt="" loading="lazy" src="'+e(keptRoom().url)+'">'):'')+
      (x.still?ref('still',t('대역 장면','Stand-in still'),'<img alt="" loading="lazy" src="'+e(x.still)+'">'):'')+'</div>';
  }
  function side(take,meta=''){
    if(s.error&&!s.characters)return '<aside class="ss-panel tk-side" data-rz-side><h3>'+t('실사화','Make it real')+'</h3><p class="ss-error">'+e(s.error)+'</p>'+meta+'</aside>';
    if(!s.characters)return '<aside class="ss-panel tk-side" data-rz-side><h3>'+t('실사화','Make it real')+'</h3><p class="ss-empty">'+t('준비 중…','Loading…')+'</p>'+meta+'</aside>';
    const notReady=s.engineError?'<p class="sh-caution">'+e(t('영상 엔진(ComfyUI)에 아직 연결되지 않았어요. 켜지면 저절로 다시 확인해요.','The video engine (ComfyUI) is not reachable yet; it is checked again on its own.'))+'</p>':s.ready===false?'<p class="sh-caution">'+e(t('FastH3 참조 생성 모델이 준비되지 않았어요. 만들기 › 영상에서 확인해 주세요.','The FastH3 reference model is not ready. Check Create › Video.'))+'</p>':'';
    // Four shots show at once; more fold under 'more shots', and the chosen one always stays in view.
    const all=CAMS(),chosenAt=all.findIndex(c=>c[0]===s.camera),shown=s.shotsOpen||all.length<=4?all:chosenAt>=4?[...all.slice(0,3),all[chosenAt]]:all.slice(0,4);
    const cams='<div class="tk-cams">'+shown.map(([v,l,d])=>'<button type="button" class="tk-cam'+(s.camera===v?' is-on':'')+'" data-rz-camera="'+v+'"><b>'+e(l)+'</b><small>'+e(d)+'</small></button>').join('')+'</div>'+(all.length>4?'<button type="button" class="ss-link tk-shots-more" data-rz-shots>'+(s.shotsOpen?t('샷 접기','Fewer shots'):t('샷 더 보기','More shots')+' ('+(all.length-4)+')')+'</button>':'');
    const who=s.characters.find(c=>c.id===s.characterId),open=s.castOpen||!who;
    const avatar=c=>c?.canonical?.thumbnailUrl?'<img alt="" src="'+e(c.canonical.thumbnailUrl)+'">':'<i aria-hidden="true"></i>';
    const pic=(p,kind)=>'<button type="button" class="rz-pic'+((kind==='full'?s.fullId:s.faceId)===p.assetId?' is-on':'')+'" data-rz-'+kind+'="'+e(p.assetId)+'"><img alt="" src="'+e(p.thumbnailUrl)+'"><span>'+e(p.role||'')+'</span></button>';
    const pics=s.characterId?(s.pictures.length?'<span class="tk-sub">'+t('전신·옷','Body and outfit')+'</span><div class="rz-pics">'+s.pictures.map(p=>pic(p,'full')).join('')+'</div><span class="tk-sub">'+t('얼굴','Face')+'</span><div class="rz-pics">'+s.pictures.map(p=>pic(p,'face')).join('')+'</div>':'<p class="ss-empty">'+t('사진을 불러오는 중…','Loading pictures…')+'</p>'):'';
    // What each one wears: a kept scene outfit of their character, or the clothes in the chosen picture.
    const outfitName=(list,id)=>(list||[]).find(row=>row.id===id)?.name||'';
    const outfitChips=(list,current,attr)=>(list||[]).length?'<span class="tk-sub">'+t('의상','Outfit')+'</span><div class="rz-chips">'+'<button type="button" class="ss-chip'+(!current?' is-on':'')+'" '+attr+'="">'+t('사진의 옷','As in the picture')+'</button>'+list.map(row=>'<button type="button" class="tk-outfit'+(row.id===current?' is-on':'')+'" '+attr+'="'+e(row.id)+'"><img alt="" src="'+e(row.thumbnailUrl||'')+'"><span>'+e(row.name)+'</span></button>').join('')+'</div>':'';
    const wearing=name=>name?' · '+name:'';
    const walker='<div class="tk-cast"><span class="tk-role">'+(s.pair?t('걸어오는 사람','Walks in'):t('누구로','Who'))+'</span><span class="tk-who">'+avatar(who)+e((who?.name||t('정하지 않음','Not chosen'))+wearing(outfitName(s.outfits[s.characterId],s.outfitId)))+'</span>'+
      (who?'<button type="button" class="ss-link" data-rz-cast>'+(open?t('닫기','Done'):t('바꾸기','Change'))+'</button>':'')+'</div>'+
      (open?'<div class="tk-open">'+outfitChips(s.outfits[s.characterId],s.outfitId,'data-rz-outfit')+'<span class="tk-sub">'+t('인물','Character')+'</span><div class="rz-chips">'+s.characters.map(c=>'<button type="button" class="rz-char'+(c.id===s.characterId?' is-on':'')+'" data-rz-character="'+e(c.id)+'">'+avatar(c)+e(c.name)+'</button>').join('')+'</div>'+(s.outfitId?'':pics)+'</div>':'<small class="tk-note">'+e(s.outfitId?t('의상 사진으로 입혀요.','Dressed from the outfit picture.'):t('사진은 캐릭터에서 자동으로 골라요.','Pictures are picked from the character automatically.'))+'</small>');
    const partner=s.pair?s.characters.find(c=>c.id===s.pair.characterId):null;
    const pairRow=s.pair?'<div class="tk-cast"><span class="tk-role">'+t('함께','Also there')+'</span><span class="tk-who">'+avatar(partner)+e((partner?.name||t('정하지 않음','Not chosen'))+' · '+(s.pair.pose==='stand'?t('서 있음','standing'):t('앉아 있음','seated'))+wearing(outfitName(s.outfits[s.pair.characterId],s.partnerOutfitId)))+'</span><span class="tk-fixed">'+t('촬영에서 정함','Set in the shoot')+'</span></div>'+
      ((s.outfits[s.pair.characterId]||[]).length?'<div class="tk-open">'+outfitChips(s.outfits[s.pair.characterId],s.partnerOutfitId,'data-rz-partner-outfit')+'</div>':'')+
      (!s.pair.characterId?'<p class="sh-caution">'+e(t('함께 있는 사람의 캐릭터가 정해지지 않았어요. 새 촬영에서 골라 주세요.','The second person has no character; choose one in a new shoot.'))+'</p>':''):'';
    const more=(key,label,state)=>'<button type="button" class="tk-more'+(s[key+'Open']?' is-open':'')+'" data-rz-more="'+key+'"><span>'+e(label)+'</span><small>'+e(state)+'</small></button>';
    const actingBody='<div class="rz-acting">'+
      (s.acting?'<p class="sh-caution">'+e(t('연기 영상을 넣으면 참조 영상이 두 개가 돼요. 그래픽 메모리 32GB에서도 아주 느려지거나 멈출 수 있어요.','An acting clip makes two reference videos, which can crawl or stall even on a 32 GB card.'))+'</p><span class="rz-picked"><img alt="" src="'+e('/api/gallery/images/'+encodeURIComponent(s.acting.id)+'/thumbnail')+'">'+e(s.acting.name)+'<button type="button" class="button" data-rz-acting-clear>'+t('빼기','Remove')+'</button></span>':'')+
      '<div class="rz-search"><input data-rz-query value="'+e(s.actingQuery)+'" placeholder="'+e(t('자산의 영상에서 찾기','Search Assets videos'))+'"><button type="button" class="button" data-rz-search>'+t('찾기','Search')+'</button><button type="button" class="button" data-rz-bible>'+t('연기 바이블','Acting bible')+'</button></div>'+
      (s.actingResults?'<div class="rz-results">'+(s.actingResults.length?s.actingResults.map(v=>'<button type="button" class="rz-clip" data-rz-acting="'+e(v.id)+'"><img alt="" loading="lazy" src="'+e('/api/gallery/images/'+encodeURIComponent(v.id)+'/thumbnail')+'"><span>'+e(v.name)+'</span></button>').join(''):'<span class="ss-empty">'+t('찾은 영상이 없어요.','No videos found.')+'</span>')+'</div>':'')+'</div>';
    const hint=s.camera==='two'?t('<Picture 1> 걸어오는 사람 전신, <Picture 2> 처음부터 있는 사람 얼굴, <Video 1> 카메라 움직임과 두 사람 머리 자리(회색 타원)예요.','<Picture 1> the walker’s full body, <Picture 2> the face of the man already there, <Video 1> the camera move and both head spots (gray ovals).')
      :s.pair?t('<Picture 1> 걸어오는 사람, <Picture 2> 처음부터 있는 사람, <Video 1> '+(isClose()?'카메라의 빈 세트, <Picture 3> 방 전체 지도':'빈 세트와 두 기둥')+'이에요.','<Picture 1> the man who walks in, <Picture 2> the man already there, <Video 1> '+(isClose()?'the camera’s empty set, <Picture 3> the room map':'the empty set with two pillars')+'.')
      :keptRoom()?t('<Picture 1> 전신, <Picture 2> 장소 사진, <Video 1> 덩어리 세트와 동선 기둥, <Video 2> 연기 영상이에요. 비워 두면 앱이 지시문을 써요.','<Picture 1> full body, <Picture 2> the place picture, <Video 1> the clay set with the pillar, <Video 2> acting. Leave empty and the app writes the direction.')
      :t(isClose()?'<Picture 1> 전신, <Picture 2> 얼굴, <Picture 3> 방 전체 지도, <Video 1> 카메라의 빈 세트, <Video 2> 연기 영상이에요.':'<Picture 1> 전신, <Picture 2> 얼굴, <Video 1> 빈 세트와 동선 기둥, <Video 2> 연기 영상이에요.',isClose()?'<Picture 1> full body, <Picture 2> face, <Picture 3> the room map, <Video 1> the camera’s empty set, <Video 2> acting.':'<Picture 1> full body, <Picture 2> face, <Video 1> the empty set with the pillar, <Video 2> acting.');
    const promptBody='<div class="tk-open"><textarea class="rz-prompt" data-rz-prompt rows="6"'+(s.pair?' placeholder="'+e(t('비워 두면 앱이 두 사람 지시문을 자동으로 써요.','Leave empty and the app writes the two-person direction.'))+'"':'')+'>'+e(s.prompt)+'</textarea><small class="tk-note">'+e(hint)+'</small></div>';
    // 3. The place picture (wide, one person): kept, being made, or the words to make one.
    const room=s.room,kept=keptRoom();
    const roomThumb=c=>'<button type="button" class="tk-place-pick'+(s.selected==='room:'+c.id?' is-on':'')+(room.kept===c.id?' is-kept':'')+'" data-rz-pick="room:'+e(c.id)+'"><img alt="" loading="lazy" src="'+e(c.url)+'"><span class="'+(c.aligned===false?'is-off':'is-ok')+'">'+e(room.kept===c.id?t('쓰는 중','In use'):c.aligned===null?t('고른 사진','Chosen'):c.aligned?t('구도 맞음','Lines up'):t('구도 어긋남','Off'))+'</span></button>';
    const roomBody=!roomOn()?'':!room?(s.roomError?'<p class="ss-error">'+e(s.roomError)+'</p>':'<p class="ss-empty">'+t('불러오는 중…','Loading…')+'</p>'):
      (kept?'<div class="tk-place"><img alt="" src="'+e(kept.url)+'"><div><b>'+t('이 사진의 방으로 만들어요','The room comes from this picture')+'</b><small>'+e(t('덩어리 세트가 동선·카메라를, 이 사진이 방의 모습을 정해요.','The clay set gives path and camera; this picture the look.'))+'</small></div></div>'
        :'<small class="tk-note">'+e(t('이 카메라의 덩어리 세트를 그대로 두고 방 사진으로 바꿔요. 고른 사진이 있으면 배경이 늘 그 사진대로 나와요.','Turns this camera’s clay set into a photograph of the room, framing untouched. With a picture chosen, the background always follows it.'))+'</small>')+
      (room.running?waiting(t('장소 사진을 만드는 중','Making the place picture'),room.step==='clay'?t('블렌더로 덩어리 세트를 찍는 중','Filming the clay set in Blender'):(room.attempt?room.attempt+'/'+room.attempts+' · ':'')+t('구도가 맞을 때까지','until one lines up')):
        '<div class="tk-seg tk-place-mode"><button type="button" class="'+(s.roomMode!=='make'?'is-on':'')+'" data-rz-room-mode="pick">'+t('고른 사진 쓰기','Use a picture')+'</button><button type="button" class="'+(s.roomMode==='make'?'is-on':'')+'" data-rz-room-mode="make">'+t('덩어리에서 만들기','Make from the clay')+'</button></div>'+
        (s.roomMode!=='make'?'<div class="tk-open"><small class="tk-note">'+e(t('고른 인테리어 사진을 그대로 써요. 이 카메라가 그 사진에서 계산한 카메라일 때 맞아요.','Your chosen interior picture, as it is: right when this camera was solved from that picture.'))+'</small><div class="rz-search"><input data-rz-room-query value="'+e(s.roomQuery||'')+'" placeholder="'+e(t('자산의 사진에서 찾기','Search Assets pictures'))+'"><button type="button" class="button" data-rz-room-search>'+t('찾기','Search')+'</button></div>'+
          (s.roomResults?'<div class="rz-results">'+(s.roomResults.length?s.roomResults.map(p=>'<button type="button" class="rz-clip" data-rz-room-picture="'+e(p.id)+'"'+(s.roomBusy?' disabled':'')+'><img alt="" loading="lazy" src="'+e('/api/gallery/images/'+encodeURIComponent(p.id)+'/thumbnail')+'"><span>'+e(p.name)+'</span></button>').join(''):'<span class="ss-empty">'+t('찾은 사진이 없어요.','No pictures found.')+'</span>')+'</div>':'')+'</div>':
        '<div class="tk-open"><textarea class="rz-prompt tk-place-words" data-rz-room-style rows="3" placeholder="'+e(room.look?t('비워 두면 이 세트에서 고른 모습대로: ','Leave empty for this set’s look: ')+room.look:t('방의 모습 (예: 짙은 초록 벽, 회색 부클 소파, 원목 바닥, 얇은 흰 커튼)','The look of the room (e.g. deep green wall, gray boucle sofa, oak floor, sheer white curtains)'))+'">'+e(s.roomStyle)+'</textarea>'+
        '<button type="button" class="button" data-rz-room-make'+(s.roomBusy||(!s.roomStyle.trim()&&!room.look)?' disabled':'')+'>'+(kept||room.candidates?.length?t('다시 만들기','Make again'):t('장소 사진 만들기','Make the place picture'))+'</button><small class="tk-note">'+e(t('한 장 15초쯤 · 구도가 어긋나면 3장까지 다시 만들어요','About 15 s each · up to 3 tries until the framing lines up'))+'</small></div>'))+
      (room.candidates?.length?'<div class="tk-place-list">'+room.candidates.slice(0,6).map(roomThumb).join('')+'</div>':'')+
      (room.error||s.roomError?'<p class="ss-error">'+e(room.error||s.roomError)+'</p>':'');
    const span=(CAMS().find(c=>c[0]===s.camera)||[])[3]||'4–6',minutes=t('약 '+span.replace('–','~')+'분','about '+span+' min');
    return '<aside class="ss-panel tk-side" data-rz-side><h3>'+t('실사화','Make it real')+'</h3>'+notReady+
      '<section class="tk-sec"><span class="tk-step">1</span><div><strong>'+t('카메라','Camera')+'</strong>'+cams+'</div></section>'+
      '<section class="tk-sec"><span class="tk-step">2</span><div><strong>'+t('배역','Cast')+'</strong>'+walker+pairRow+'</div></section>'+
      (roomOn()?'<section class="tk-sec"><span class="tk-step">3</span><div><strong>'+t('장소 사진','Place picture')+' <small class="tk-opt">'+t('선택','Optional')+'</small></strong>'+roomBody+'</div></section>':'')+
      '<div class="tk-mores">'+more('acting',t('연기 영상','Acting clip'),s.acting?s.acting.name:t('선택 · 없음','Optional · none'))+(s.actingOpen?actingBody:'')+
        more('prompt',t('지시문 직접 쓰기','Write the direction'),s.promptEdited?t('직접 쓴 지시문','Your direction'):t('고급 · 자동','Advanced · automatic'))+(s.promptOpen?promptBody:'')+'</div>'+
      (s.error?'<p class="ss-error">'+e(s.error)+'</p>':'')+
      '<div class="tk-go"><button type="button" class="button is-primary" data-rz-start'+(s.fullId&&!s.busy&&s.ready!==false?'':' disabled')+'>'+t('실사화 시작','Make it real')+'</button><span class="rz-step">'+e(s.step||minutes+' · 832×544 '+t('초안','draft'))+'</span></div>'+meta+'</aside>';
  }
  // Each part is redrawn only when its own markup changes, so a playing video or a field being typed in is left alone.
  const parts=(take,x,meta)=>({monitor:monitor(take,x),info:caption(take,x),strip:strip(take,x),side:side(take,meta)});
  function click(el,take){
    if(el.dataset.rzPick){s.selected=el.dataset.rzPick;repaint();return true;}
    if(el.dataset.rzOutfit!==undefined){s.outfitId=el.dataset.rzOutfit;repaint();return true;}
    if(el.dataset.rzPartnerOutfit!==undefined){s.partnerOutfitId=el.dataset.rzPartnerOutfit;repaint();return true;}
    if(el.hasAttribute('data-rz-shots')){s.shotsOpen=!s.shotsOpen;repaint();return true;}
    if(el.hasAttribute('data-rz-cast')){s.castOpen=!s.castOpen;repaint();return true;}
    if(el.dataset.rzMore){s[el.dataset.rzMore+'Open']=!s[el.dataset.rzMore+'Open'];repaint();return true;}
    if(el.dataset.rzCharacter){pickCharacter(el.dataset.rzCharacter);return true;}
    if(el.dataset.rzFull){s.fullId=el.dataset.rzFull;repaint();return true;}
    if(el.dataset.rzFace){s.faceId=el.dataset.rzFace;repaint();return true;}
    if(el.dataset.rzCamera){s.camera=el.dataset.rzCamera;if(!s.promptEdited)s.prompt=defaultPrompt();repaint();return true;}
    if(el.hasAttribute('data-rz-search')){searchActing();return true;}
    if(el.hasAttribute('data-rz-bible')){s.actingQuery='';searchActing();return true;}
    if(el.dataset.rzActing){s.acting=s.actingResults?.find(v=>v.id===el.dataset.rzActing)||null;s.actingResults=null;if(!s.promptEdited)s.prompt=defaultPrompt();repaint();return true;}
    if(el.hasAttribute('data-rz-acting-clear')){s.acting=null;if(!s.promptEdited)s.prompt=defaultPrompt();repaint();return true;}
    if(el.hasAttribute('data-rz-start')){start(take);return true;}
    if(el.hasAttribute('data-rz-room-make')){makeRoom();return true;}
    if(el.hasAttribute('data-rz-overlay')){s.overlay=!s.overlay;repaint();return true;}
    if(el.dataset.rzRoomMode){s.roomMode=el.dataset.rzRoomMode;repaint();return true;}
    if(el.hasAttribute('data-rz-room-search')){searchRoomPictures();return true;}
    if(el.dataset.rzRoomPicture){useRoomPicture(el.dataset.rzRoomPicture);return true;}
    if(el.dataset.rzRoomKeep!==undefined){keepRoom(el.dataset.rzRoomKeep||null);return true;}
    if(el.dataset.rzUpscale){const row=s.jobs.find(r=>r.id===el.dataset.rzRow);if(row&&!editBusy(row)){row.up=null;upscale(row,el.dataset.rzUpscale,take);}return true;}
    if(el.dataset.rzView){const row=s.jobs.find(r=>r.id===el.dataset.rzRow);if(row){row.showDraft=el.dataset.rzView==='draft';repaint();}return true;}
    return false;
  }
  function input(target){
    if(target.matches('[data-rz-prompt]')){s.prompt=target.value;s.promptEdited=true;return true;}
    if(target.matches('[data-rz-query]')){s.actingQuery=target.value;return true;}
    // (The button is enabled in place: redrawing the panel while typing would take the cursor away.)
    if(target.matches('[data-rz-room-query]')){s.roomQuery=target.value;return true;}
    if(target.matches('[data-rz-room-style]')){s.roomStyle=target.value;const go=target.closest('[data-rz-side]')?.querySelector('[data-rz-room-make]');if(go)go.disabled=s.roomBusy||(!s.roomStyle.trim()&&!s.room?.look);return true;}
    return false;
  }
  return {open,close,parts,selected,click,input,state:s};
}
