// Set studio "make it real": a Blender take keeps its blocking, camera and set; the existing
// Motion swap engine (H3 Ref2VA + character swap) replaces the stand-in with a character from
// a chosen picture. The take film becomes a Motion reference source, the picture a base
// source, and the swap job's result is saved to Assets by the Motion owner as usual.
const KEY='awiw.setstudio.realize.v1';
const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch{return {};}};
const write=value=>{try{localStorage.setItem(KEY,JSON.stringify(value));}catch{}};

async function call(path,{signal,body}={}){
  const response=await fetch(path,body===undefined?{signal}:{method:'POST',signal,headers:{'content-type':'application/json','x-awiw-request':'1'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error?.message||data.message||String(response.status));
  return data.data??data;
}
const blobUrl=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});

export function createRealizePanel({e,t,fileUrl,signal,repaint}){
  const s={takeId:'',env:'',ready:null,characters:null,characterId:'',pictures:[],assetId:'',camera:'',jobs:[],busy:false,step:'',error:''};
  let timer=0;
  const motion=rest=>'/api/comfy/environments/'+encodeURIComponent(s.env)+'/motion/'+rest;

  async function open(takeId,films){
    if(s.takeId===takeId)return;
    clearTimeout(timer);
    Object.assign(s,{takeId,camera:films.find(f=>/wide/i.test(f.name))?.file||films[0]?.file||'',jobs:read()[takeId]||[],error:'',busy:false,step:''});
    try{
      if(!s.env){const envs=await call('/api/comfy/environments',{signal});const list=envs.items||envs;const pick=list.find(r=>r.currentForNewWork)||list.find(r=>r.defaultForNewWork)||list.find(r=>r.connection==='connected')||list[0];s.env=pick?.id||'';}
      if(s.env&&s.ready===null){const cat=await call(motion('catalog'),{signal});const swap=cat.offline?cat:cat.swap;s.ready=Boolean(swap?.ready);}
      if(!s.characters){const data=await call('/api/character-assets?limit=60',{signal});s.characters=(data.items||[]).filter(c=>!c.deletedAt&&!c.archived);}
    }catch(err){if(!signal.aborted)s.error=err.message;}
    repaint();refresh();
  }
  async function pickCharacter(id){
    s.characterId=id;s.pictures=[];s.assetId='';repaint();
    try{
      const data=await call('/api/character-assets/'+encodeURIComponent(id),{signal});
      s.pictures=[data.canonical,...(data.approved||[])].filter(p=>p?.assetId&&p.available!==false).filter((p,i,a)=>a.findIndex(q=>q.assetId===p.assetId)===i);
      // Swap works best from a head-to-feet picture: prefer a body role, then the tallest picture.
      const body=s.pictures.find(p=>/body|full/i.test([p.role,...(p.roles||[])].join(' ')));
      s.assetId=(body||[...s.pictures].sort((a,b)=>(b.height/b.width||0)-(a.height/a.width||0))[0])?.assetId||'';
    }catch(err){s.error=err.message;}
    repaint();
  }
  async function start(take){
    if(!s.assetId||!s.camera||s.busy)return;
    s.busy=true;s.error='';s.step=t('촬영 영상을 넘기는 중…','Handing over the take…');repaint();
    try{
      const film=await (await fetch(fileUrl(take.id,s.camera),{signal})).blob();
      const ref=await call('/api/comfy/environments/'+encodeURIComponent(s.env)+'/video/sources',{signal,body:{dataUrl:await blobUrl(new Blob([film],{type:'video/mp4'})),name:take.name+'.mp4',mediaType:'video',purpose:'motion',maxPixels:389376}});
      s.step=t('인물 사진을 넘기는 중…','Handing over the picture…');repaint();
      const base=await call('/api/comfy/environments/'+encodeURIComponent(s.env)+'/video/sources',{signal,body:{assetId:s.assetId,mediaType:'image'}});
      s.step=t('실사화 작업을 시작하는 중…','Starting the swap…');repaint();
      const character=s.characters.find(c=>c.id===s.characterId);
      const job=await call(motion('jobs'),{signal,body:{engine:'swap',requestId:crypto.randomUUID(),baseSourceId:base.id,referenceSourceId:ref.id,start:0,seconds:8,width:1344,height:768,quality:'fast',prompt:'',
        title:(take.name+' · '+(character?.name||t('실사화','real'))).slice(0,80),options:{frame:true,faces:true,neighbors:true,sound:false}}});
      s.jobs=[{id:job.id,env:s.env,camera:s.camera,assetId:s.assetId,character:character?.name||'',createdAt:new Date().toISOString()},...s.jobs].slice(0,12);
      const all=read();all[take.id]=s.jobs;write(all);
      s.status={...s.status,[job.id]:job};
    }catch(err){if(!signal.aborted)s.error=err.message;}
    finally{s.busy=false;s.step='';repaint();refresh();}
  }
  async function refresh(){
    clearTimeout(timer);
    if(!s.jobs.length||signal.aborted)return;
    s.status=s.status||{};
    const before=JSON.stringify(s.status);
    await Promise.all(s.jobs.map(async row=>{
      if(['done','failed','stopped'].includes(s.status[row.id]?.status))return;
      try{s.status[row.id]=await call('/api/comfy/environments/'+encodeURIComponent(row.env)+'/motion/jobs/'+encodeURIComponent(row.id),{signal});}
      catch(err){s.status[row.id]={status:'missing',error:err.message};}
    }));
    if(JSON.stringify(s.status)!==before)repaint();
    if(s.jobs.some(row=>['queued','running'].includes(s.status[row.id]?.status)))timer=setTimeout(refresh,5000);
  }
  function close(){clearTimeout(timer);s.takeId='';}

  function render(take,films){
    if(!films.length)return '';
    const status=s.status||{};
    const head='<section class="rz"><header><h3>'+t('실사화','Make it real')+'</h3><p>'+e(t('블렌더 촬영의 동선·카메라·세트는 그대로 두고, 대역 배우만 캐릭터 사진 속 인물로 바꿔요. (동작 따라하기의 "사람만 바꾸기", H3)','Keeps the take’s blocking, camera and set, and swaps the stand-in for the person in a character picture (Motion “Swap the person”, H3).'))+'</p></header>';
    if(s.error&&!s.characters)return head+'<p class="ss-error">'+e(s.error)+'</p></section>';
    if(!s.characters)return head+'<p class="ss-empty">'+t('준비 중…','Loading…')+'</p></section>';
    const notReady=s.ready===false?'<p class="sh-caution">'+e(t('인물 바꾸기 모델이 아직 준비되지 않았어요. 만들기 › 동작 따라하기에서 준비해 주세요.','The swap engine is not ready. Prepare it in Create › Motion.'))+' <a href="#composer/motion">'+t('열기','Open')+'</a></p>':'';
    const chars='<div class="rz-row"><span>'+t('누구로','Who')+'</span><div class="rz-chips">'+s.characters.map(c=>'<button type="button" class="rz-char'+(c.id===s.characterId?' is-on':'')+'" data-rz-character="'+e(c.id)+'">'+(c.canonical?.thumbnailUrl?'<img alt="" src="'+e(c.canonical.thumbnailUrl)+'">':'')+e(c.name)+'</button>').join('')+'</div></div>';
    const pics=s.characterId?'<div class="rz-row"><span>'+t('사진','Picture')+'</span><div class="rz-pics">'+(s.pictures.length?s.pictures.map(p=>'<button type="button" class="rz-pic'+(p.assetId===s.assetId?' is-on':'')+'" data-rz-picture="'+e(p.assetId)+'"><img alt="" src="'+e(p.thumbnailUrl)+'"><span>'+e(p.role||'')+'</span></button>').join(''):'<span class="ss-empty">'+t('사진을 불러오는 중…','Loading pictures…')+'</span>')+'</div><small>'+e(t('머리부터 발끝까지 보이는 사진이 가장 잘 돼요. 옷도 이 사진에서 가져와요.','A head-to-feet picture works best. Clothes come from this picture too.'))+'</small></div>':'';
    const cams='<div class="rz-row"><span>'+t('카메라','Camera')+'</span><div class="rz-chips">'+films.map(f=>'<button type="button" class="ss-chip'+(f.file===s.camera?' is-on':'')+'" data-rz-camera="'+e(f.file)+'">'+e(/wide/i.test(f.name)?t('와이드','Wide'):/close/i.test(f.name)?t('클로즈업','Close-up'):f.name.replace(/\.mp4$/i,''))+'</button>').join('')+'</div></div>';
    const go='<div class="rz-go">'+(s.step?'<span class="rz-step">'+e(s.step)+'</span>':'<span class="rz-step">'+e(t('8초 · 보통 5~10분 걸려요','8 seconds · usually 5–10 minutes'))+'</span>')+'<button type="button" class="button is-primary" data-rz-start'+(s.assetId&&s.camera&&!s.busy&&s.ready!==false?'':' disabled')+'>'+t('실사화 시작','Make it real')+'</button></div>';
    const results=s.jobs.map(row=>{
      const job=status[row.id]||{},done=job.status==='done',live=['queued','running'].includes(job.status);
      const steps=(job.steps||[]).map(step=>step.status==='done'?'●':step.status==='running'?'◐':'○').join(' ');
      const label={queued:t('대기 중','Queued'),running:t('만드는 중','Making'),done:t('완료','Done'),failed:t('실패','Failed'),stopped:t('멈춤','Stopped'),missing:t('기록 없음','Not found')}[job.status]||t('확인 중','Checking');
      return '<article class="rz-take"><div class="rz-pair"><figure><video controls muted preload="metadata" src="'+e(fileUrl(take.id,row.camera))+'"></video><figcaption>'+t('블렌더 촬영','Blender take')+'</figcaption></figure>'+
        '<figure>'+(done?'<video controls muted preload="metadata" src="'+e('/api/comfy/environments/'+encodeURIComponent(row.env)+'/motion/jobs/'+encodeURIComponent(row.id)+'/file')+'"></video>':'<div class="rz-wait">'+(live?'<span class="ss-spinner"></span>':'')+'<span>'+e(label)+(steps?' · '+steps:'')+'</span>'+(job.error?'<small>'+e(job.error)+'</small>':'')+'</div>')+
        '<figcaption>'+e(t('실사화','Real')+(row.character?' · '+row.character:''))+(done&&job.result?.assetId?' · <a href="#assets/videos?asset='+e(job.result.assetId)+'">'+t('자산에서 보기','Open in Assets')+'</a>':'')+'</figcaption></figure></div></article>';
    }).join('');
    return head+notReady+chars+pics+cams+(s.error?'<p class="ss-error">'+e(s.error)+'</p>':'')+go+results+'</section>';
  }
  function click(el,take){
    if(el.dataset.rzCharacter){pickCharacter(el.dataset.rzCharacter);return true;}
    if(el.dataset.rzPicture){s.assetId=el.dataset.rzPicture;repaint();return true;}
    if(el.dataset.rzCamera){s.camera=el.dataset.rzCamera;repaint();return true;}
    if(el.hasAttribute('data-rz-start')){start(take);return true;}
    return false;
  }
  return {open,close,render,click,state:s};
}
