// Set studio "make it real": a full FastH3 reference generation, the recipe that produced the
// convincing Leo take. Blender supplies the place: the take's camera is re-rendered as an empty
// set (the stand-in hidden). The character comes from two pictures (full body, face); natural
// motion from an optional acting clip in Assets; the blocking from the prompt. The video model
// draws the whole person, so no CG body or clothes survive into the result.
import {actingClips} from './set-studio-acting.js';
const KEY='awiw.setstudio.realize.v2';
const BUDGET=15; // seconds of reference video the engine accepts in total
const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch{return {};}};
const write=value=>{try{localStorage.setItem(KEY,JSON.stringify(value));}catch{}};

async function call(path,{signal,body}={}){
  const response=await fetch(path,body===undefined?{signal}:{method:'POST',signal,headers:{'content-type':'application/json','x-awiw-request':'1'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error?.message||data.message||String(response.status));
  return data.data??data;
}
const dataUrl=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// The first frame of a video file as a PNG data URL (the wide empty set as a room still).
async function firstFrame(url){
  const video=document.createElement('video');video.muted=true;video.preload='auto';video.src=url;
  await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=()=>reject(Error('The empty set could not be read.'));});
  video.currentTime=0.05;await new Promise(resolve=>{video.onseeked=resolve;});
  const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;
  canvas.getContext('2d').drawImage(video,0,0);video.removeAttribute('src');video.load();
  return canvas.toDataURL('image/png');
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
  async function start(take){
    if(!s.fullId||s.busy)return;
    s.busy=true;s.error='';repaint();
    const say=text=>{s.step=text;repaint();};
    try{
      // 1. The empty set from the take's camera (made once, then reused).
      say(t('블렌더로 동선 안내 영상을 만드는 중…','Filming the blocking guide in Blender…'));
      const base='/api/blender-houses/'+encodeURIComponent(take.id)+'/';
      async function ensure(kind,camera){
        let plate=await call(base+kind+'?camera='+camera,{signal});
        if(!plate.ready){if(!plate.running)await call(base+kind,{signal,body:{camera}});for(let i=0;i<450&&!plate.ready;i++){await wait(2000);plate=await call(base+kind+'?camera='+camera,{signal});}}
        if(!plate.ready)throw Error(t('블렌더 영상을 만들지 못했어요.','Blender could not film the reference.'));
        return plate;
      }
      // <Video 1>: the empty set with the pillar marker (one video keeps a 32 GB card fast).
      // Wide: the pillar shows the path on screen. Close: the camera itself tracks the actor, and a
      // pillar would fill the frame and hide the framing, so the close camera keeps the empty set (test F).
      const plate=await ensure(isClose()?'plate':'guide',s.camera),map=isClose()?await ensure('plate','wide'):null;
      const upload=async(file,name,seconds)=>{const blob=await (await fetch(fileUrl(take.id,file),{signal})).blob();
        return (await call(comfy('video/sources'),{signal,body:{dataUrl:await dataUrl(new Blob([blob],{type:'video/mp4'})),name:take.name+' · '+name,mediaType:'video',purpose:'motion',trimEnd:seconds}})).id;};
      // 2. References: the pillar moves for all eight seconds, so the guide is sent whole.
      say(t('재료를 넘기는 중…','Handing over the references…'));
      const plateSeconds=8;
      const videos=[await upload(plate.file,'empty set',plateSeconds)];
      const used=plateSeconds;
      if(s.acting){
        const room=BUDGET-used;
        if(room<2)throw Error(t('참조 영상은 합쳐서 15초까지예요. 연기 영상을 빼고 해 주세요.','References are limited to 15 seconds in total. Remove the acting clip.'));
        // Two reference videos overflow a 32 GB card (steps slow from seconds to many minutes).
        const acting=await call(comfy('video/sources'),{signal,body:{assetId:s.acting.id,mediaType:'video',purpose:'motion',...(s.acting.duration>room?{trimEnd:room}:{})}});
        videos.push(acting.id);
      }
      const pictures=[];
      for(const assetId of [s.fullId,s.faceId].filter((v,i,a)=>v&&a.indexOf(v)===i))pictures.push((await call(comfy('video/sources'),{signal,body:{assetId,mediaType:'image'}})).id);
      if(map)pictures.push((await call(comfy('video/sources'),{signal,body:{dataUrl:await firstFrame(fileUrl(take.id,map.file)),name:take.name+' · room map.png',mediaType:'image'}})).id);
      // Free the models and caches a previous generation left behind: a second run in the same
      // ComfyUI session otherwise starts near the memory limit and slows down step by step.
      if(await call(comfy('video/memory/release'),{signal,body:{}}).then(r=>r.requested,()=>false))await wait(3000);
      // 3. Generate with the FastH3 omni-reference recipe at the draft size.
      say(t('영상 생성을 시작하는 중…','Starting the generation…'));
      const cat=(await call(comfy('video/catalog'),{signal})).recipes.find(r=>r.id==='fasth3-omni');
      if(!cat?.available)throw Error(t('FastH3 참조 생성을 지금 쓸 수 없어요.','FastH3 reference generation is not available.'));
      const settings={...cat.defaults,recipeId:cat.id,mode:'reference',samplingProfileId:'fasth3-omni-8step',width:832,height:544,fps:24,frames:192,generateAudio:false,
        referenceAudioSourceIds:[],referenceSourceIds:pictures,referenceVideoSourceIds:videos,refImageSize:'match',memoryMode:'balanced',prompt:s.prompt.trim()};
      const job=await call(comfy('video/generate'),{signal,body:{settings}});
      const id=job.promptId??job.job?.promptId??job.id;
      const character=s.characters.find(c=>c.id===s.characterId);
      s.jobs=[{id,env:s.env,camera:s.camera,character:character?.name||'',createdAt:new Date().toISOString()},...s.jobs].slice(0,12);
      const all=read();all[take.id]=s.jobs;write(all);
    }catch(err){if(!signal.aborted)s.error=err.message;}
    finally{s.busy=false;s.step='';repaint();refresh();}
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
    await Promise.all(s.jobs.map(async row=>{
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
    const cams='<div class="rz-row"><span>'+t('카메라','Camera')+'</span><div class="rz-chips">'+[['wide',t('와이드','Wide')],['close',t('클로즈업','Close-up')]].map(([v,l])=>'<button type="button" class="ss-chip'+(s.camera===v?' is-on':'')+'" data-rz-camera="'+v+'">'+e(l)+'</button>').join('')+'</div></div>';
    const acting='<div class="rz-row"><span>'+t('연기','Acting')+'</span><div class="rz-acting">'+
      (s.acting?'<p class="sh-caution">'+e(t('연기 영상을 넣으면 참조 영상이 두 개가 돼요. 그래픽 메모리 32GB에서도 아주 느려지거나 멈출 수 있어요. 동선과 자연스러운 걸음·앉기는 기둥 안내만으로 나와요.','An acting clip makes two reference videos, which can crawl or stall even on a 32 GB card. The pillar guide alone gives the blocking and a natural walk and sit.'))+'</p><span class="rz-picked"><img alt="" src="'+e('/api/gallery/images/'+encodeURIComponent(s.acting.id)+'/thumbnail')+'">'+e(s.acting.name)+'<button type="button" class="button" data-rz-acting-clear>'+t('빼기','Remove')+'</button></span>'
        :'<span class="rz-none">'+t('연기 영상 없음 (글로만 동작을 지시)','No acting clip (movement from the text only)')+'</span>')+
      '<div class="rz-search"><input data-rz-query value="'+e(s.actingQuery)+'" placeholder="'+e(t('자산의 영상에서 찾기 (예: walk, 걷기)','Search Assets videos (e.g. walk)'))+'"><button type="button" class="button" data-rz-search>'+t('찾기','Search')+'</button><button type="button" class="button" data-rz-bible>'+t('연기 바이블','Acting bible')+'</button></div>'+
      (s.actingResults?'<div class="rz-results">'+(s.actingResults.length?s.actingResults.map(v=>'<button type="button" class="rz-clip" data-rz-acting="'+e(v.id)+'"><img alt="" loading="lazy" src="'+e('/api/gallery/images/'+encodeURIComponent(v.id)+'/thumbnail')+'"><span>'+e(v.name)+'</span></button>').join(''):'<span class="ss-empty">'+t('찾은 영상이 없어요.','No videos found.')+'</span>')+'</div>':'')+
      '<small>'+e(t('연기 바이블 버튼을 누르면 모아 둔 연기가 나와요. 회색 배경에서 전신으로 한 동작만 하는 짧은 영상이 가장 좋아요.','The Acting bible button lists the clips you kept. A short full-body clip of one action on a plain background works best.'))+'</small></div></div>';
    const prompt='<div class="rz-row"><span>'+t('지시','Direction')+'</span><div><textarea class="rz-prompt" data-rz-prompt rows="5">'+e(s.prompt)+'</textarea><small>'+e(t(isClose()?'<Picture 1> 전신, <Picture 2> 얼굴, <Picture 3> 방 전체 지도, <Video 1> 카메라가 배우를 따라가는 빈 세트, <Video 2> 연기 영상이에요.':'<Picture 1> 전신, <Picture 2> 얼굴, <Video 1> 빈 세트와 동선 기둥, <Video 2> 연기 영상이에요. 동선은 촬영에서 정한 대로 기둥이 알려줘요.',isClose()?'<Picture 1> full body, <Picture 2> face, <Picture 3> the whole-room map, <Video 1> the camera’s empty set, <Video 2> acting.':'<Picture 1> is the full body, <Picture 2> the face, <Video 1> the empty set, <Video 2> the acting clip. Edit the text to change the blocking.'))+'</small></div></div>';
    const go='<div class="rz-go"><span class="rz-step">'+e(s.step||t('8초 · 832×544 초안 · 처음엔 동선 안내 영상 3~4분 + 생성 3~5분','8 s · 832×544 draft · first the blocking guide (3–4 min), then 3–5 min to generate'))+'</span><button type="button" class="button is-primary" data-rz-start'+(s.fullId&&!s.busy&&s.ready!==false?'':' disabled')+'>'+t('실사화 시작','Make it real')+'</button></div>';
    const results=s.jobs.map(row=>{
      const job=s.status[row.id]||{},done=['complete','completed'].includes(job.status),failed=FINAL.includes(job.status)&&!done;
      const file=done?job.files?.find(f=>f.type==='output'&&/\.mp4$/i.test(f.filename)):null;
      const label=done?t('완료','Done'):/^cancel/.test(job.status)?t('취소됨','Canceled'):failed?t('실패','Failed')+(job.status==='interrupted'?' · '+t('ComfyUI가 중간에 멈췄어요','ComfyUI stopped midway'):''):t('만드는 중','Making');
      const edit=row.up?.jobId?s.edits[row.up.jobId]:null,upDone=edit?.status==='succeeded'&&edit.saved&&edit.result?.url;
      const shown=upDone&&!row.showDraft?{url:edit.result.url}:file;
      const size=upDone&&!row.showDraft?(edit.result.width&&edit.result.height?edit.result.width+'×'+edit.result.height:t('2배','2×')):'832×544';
      return '<article class="rz-take"><div class="rz-pair"><figure><video controls muted preload="metadata" src="'+e(fileUrl(take.id,'guide-'+(row.camera||'wide')+'.mp4'))+'"></video><figcaption>'+t('동선 안내 (기둥)','Blocking guide (pillar)')+'</figcaption></figure>'+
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
