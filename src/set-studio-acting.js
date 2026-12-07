// Set studio "acting bible": short full-body acting clips kept as reusable material. The video model
// acts naturally when it is asked for one plain action on a gray stage; a clip that came out well is
// kept and reused as the acting reference of later realizations (other places, other episodes).
// Clips are ordinary Assets videos; the bible keeps its own list of them on the server (action, mood, who, prompt),
// so it adds no collection or tags to the Library. Canvas AI and MCP read the same list.
const TAG='연기';

export const ACTIONS=[
  ['walk','걷기','Walk','walks naturally across the studio floor toward the camera, then stops and stands'],
  ['sit','앉기','Sit down','walks to a plain light-gray cube seat, turns and sits down on it, then rests his hands on his thighs'],
  ['stand','일어나기','Stand up','sits on a plain light-gray cube seat, then stands up and takes a step forward'],
  ['turn','돌아보기','Turn around','stands with his back to the camera, then turns around to face the camera'],
  ['wait','서서 기다리기','Wait','stands in place, shifts his weight and glances around naturally, waiting'],
  ['custom','직접 쓰기','Custom','']
];
export const MOODS=[
  ['calm','담담하게','Calm','calm and relaxed'],
  ['tired','지친','Tired','tired, heavy and slow'],
  ['bright','신난','Upbeat','upbeat and energetic'],
  ['nervous','긴장한','Nervous','nervous and hesitant']
];
const LENGTHS=[[124,'5초','5 s'],[158,'6.5초','6.5 s']];

async function call(path,{signal,body}={}){
  const response=await fetch(path,body===undefined?{signal}:{method:'POST',signal,headers:{'content-type':'application/json','x-awiw-request':'1'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error?.message||data.message||String(response.status));
  return data.data??data;
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const roleOf=p=>[p.role,...(p.roles||[])].join(' ');

// The bible lives on the server (/api/blender-houses/acting): the screen, Canvas AI and MCP clients
// read and change the same clips, and a clip being made is put into the bible by the server when done.
const ACTING='/api/blender-houses/acting';
export async function actingBible(signal){return call(ACTING,{signal});}
export async function actingClips(signal){return ((await actingBible(signal)).clips||[]).map(clip=>({...clip,annotation:{tags:clip.tags,notes:clip.notes}}));}
const tagsOf=clip=>(clip.annotation?.tags||clip.tags||[]).filter(x=>typeof x==='string');
const HIDDEN='awiw.setstudio.acting.hidden.v1';

export function createActingBible({e,t,signal,repaint}){
  const s={clips:null,error:'',filter:'all',env:'',ready:null,characters:null,
    form:null,jobs:[],importQuery:'',importResults:null,busy:false,step:''};
  const hidden=()=>{try{return JSON.parse(localStorage.getItem(HIDDEN)||'[]')||[];}catch{return [];}};
  let timer=0,opened=false;
  const comfy=rest=>'/api/comfy/environments/'+encodeURIComponent(s.env)+'/'+rest;
  const blankForm=()=>({characterId:'',pictures:[],fullId:'',faceId:'',action:'walk',mood:'calm',custom:'',frames:124,importing:false});

  async function open(){
    if(opened){refresh();return;}
    opened=true;await reload();refresh();
  }
  async function reload(){
    try{const data=await actingBible(signal),gone=new Set(hidden());
      s.clips=(data.clips||[]).map(clip=>({...clip,annotation:{tags:clip.tags,notes:clip.notes}}));
      s.jobs=[...(data.making||[]),...(data.failed||[]).filter(r=>!gone.has(r.id))];}
    catch(err){if(!signal.aborted){s.error=err.message;s.clips??=[];}}
    repaint();
  }
  async function prepare(){
    try{
      if(!s.env){const envs=await call('/api/comfy/environments',{signal});const list=envs.items||envs;const pick=list.find(r=>r.currentForNewWork)||list.find(r=>r.defaultForNewWork)||list.find(r=>r.connection==='connected')||list[0];s.env=pick?.id||'';}
      if(s.env&&s.ready===null){const cat=await call(comfy('video/catalog'),{signal});s.ready=Boolean(cat.recipes?.find(r=>r.id==='fasth3-omni')?.available);}
      if(!s.characters){const data=await call('/api/character-assets?limit=60',{signal});s.characters=(data.items||[]).filter(c=>!c.deletedAt&&!c.archived);}
    }catch(err){if(!signal.aborted)s.error=err.message;}
    repaint();
  }
  async function pickCharacter(id){
    const f=s.form;f.characterId=id;f.pictures=[];f.fullId=f.faceId='';repaint();
    try{
      const data=await call('/api/character-assets/'+encodeURIComponent(id),{signal});
      f.pictures=[data.canonical,...(data.approved||[])].filter(p=>p?.assetId&&p.available!==false).filter((p,i,a)=>a.findIndex(q=>q.assetId===p.assetId)===i);
      const tallest=[...f.pictures].sort((a,b)=>(b.height/b.width||0)-(a.height/a.width||0))[0];
      f.fullId=(f.pictures.find(p=>/full/i.test(roleOf(p)))||f.pictures.find(p=>/body/i.test(roleOf(p)))||tallest)?.assetId||'';
      f.faceId=(f.pictures.find(p=>/portrait|face/i.test(roleOf(p)))||data.canonical)?.assetId||f.fullId;
    }catch(err){s.error=err.message;}
    repaint();
  }
  async function generate(){
    const f=s.form;
    if(!f?.fullId||s.busy)return;
    if(f.action==='custom'&&!f.custom.trim()){s.error=t('어떤 동작인지 적어 주세요.','Describe the action.');repaint();return;}
    s.busy=true;s.error='';s.step=t('영상 생성을 시작하는 중…','Starting the generation…');repaint();
    try{
      await call(ACTING,{signal,body:{make:{characterId:f.characterId,fullAssetId:f.fullId,faceAssetId:f.faceId,action:f.action,mood:f.mood,custom:f.custom.trim(),frames:f.frames,...(s.env?{environmentId:s.env}:{})}}});
      s.form=null;await reload();
    }catch(err){if(!signal.aborted)s.error=err.message;}
    finally{s.busy=false;s.step='';repaint();refresh();}
  }
  // While clips are being made the list is read again; the server puts each finished clip into the bible.
  async function refresh(){
    clearTimeout(timer);
    if(signal.aborted||!s.jobs.some(row=>row.status==='making'))return;
    timer=setTimeout(async()=>{await reload();refresh();},6000);
  }
  async function searchImport(){
    s.importResults=null;repaint();
    try{const data=await call('/api/gallery/images?'+new URLSearchParams({mediaType:'video',limit:'24',sort:'modified',...(s.importQuery.trim()?{q:s.importQuery.trim()}:{})}),{signal});
      const have=new Set((s.clips||[]).map(c=>c.id));s.importResults=(data.items||[]).filter(v=>!have.has(v.id));}
    catch(err){s.importResults=[];s.error=err.message;}
    repaint();
  }
  async function importClip(id){
    const f=s.form;
    try{await call(ACTING,{signal,body:{keep:{assetId:id,action:f.action,mood:f.mood,custom:f.custom.trim(),character:s.characters?.find(c=>c.id===f.characterId)?.name||''}}});s.form=null;s.importResults=null;await reload();}
    catch(err){s.error=err.message;repaint();}
  }
  async function remove(id){
    const clip=s.clips?.find(c=>c.id===id);
    if(!clip||!confirm(t('"'+clip.name+'"을(를) 연기 바이블에서 뺄까요? 영상은 자산에 그대로 남아요.','Remove "'+clip.name+'" from the acting bible? The video stays in Assets.')))return;
    try{await call(ACTING,{signal,body:{remove:id}});await reload();}
    catch(err){s.error=err.message;repaint();}
  }
  // The tab count on a plain visit.
  async function peek(){if(opened||s.clips)return;try{s.clips=await actingClips(signal);}catch{}repaint(true);}
  function close(){clearTimeout(timer);}

  // ---------- render ----------
  // Tags are saved as [연기, action, mood, who]; the filter offers the actions.
  const actionOf2=clip=>{const tags=tagsOf(clip);return tags[0]===TAG?tags[1]:'';};
  const actionTags=()=>[...new Set((s.clips||[]).map(actionOf2).filter(Boolean))];
  function card(clip){
    const tags=tagsOf(clip).filter(x=>x!==TAG);
    return '<article class="ab-clip"><video muted loop playsinline preload="metadata" data-ab-hover src="'+e('/api/gallery/images/'+encodeURIComponent(clip.id)+'/file')+'" poster="'+e('/api/gallery/images/'+encodeURIComponent(clip.id)+'/thumbnail')+'"></video>'+
      '<div class="ab-meta"><div class="ab-tags">'+tags.map(x=>'<span>'+e(x)+'</span>').join('')+'</div>'+
      '<div class="ab-row"><small>'+e(clip.name||'')+(clip.duration?' · '+Number(clip.duration).toFixed(1)+t('초','s'):'')+'</small><button type="button" class="ab-x" data-ab-remove="'+e(clip.id)+'" title="'+e(t('바이블에서 빼기','Remove from the bible'))+'">×</button></div></div></article>';
  }
  function pending(row){
    const failed=row.status==='failed',pct=Math.round(row.percent||0);
    return '<article class="ab-clip is-pending"><div class="ab-wait">'+(failed?'':'<span class="ss-spinner"></span>')+'<span>'+e(failed?t('실패','Failed')+(row.error?' · '+row.error:''):t('만드는 중','Making')+(pct?' '+pct+'%':''))+'</span></div>'+
      '<div class="ab-meta"><div class="ab-tags"><span>'+e(row.name)+'</span>'+(row.character?'<span>'+e(row.character)+'</span>':'')+'</div>'+(failed?'<div class="ab-row"><small></small><button type="button" class="ab-x" data-ab-dismiss="'+e(row.id)+'">×</button></div>':'')+'</div></article>';
  }
  function formView(){
    const f=s.form;
    const chip=(key,value,text)=>'<button type="button" class="ss-chip'+(f[key]===value?' is-on':'')+'" data-ab-set="'+key+'" data-ab-value="'+e(String(value))+'">'+e(text)+'</button>';
    const chars=s.characters?'<div class="rz-chips">'+s.characters.map(c=>'<button type="button" class="rz-char'+(c.id===f.characterId?' is-on':'')+'" data-ab-character="'+e(c.id)+'">'+(c.canonical?.thumbnailUrl?'<img alt="" src="'+e(c.canonical.thumbnailUrl)+'">':'')+e(c.name)+'</button>').join('')+'</div>':'<span class="ss-empty">'+t('불러오는 중…','Loading…')+'</span>';
    const pics=f.characterId&&f.pictures.length&&!f.importing?'<div class="ab-f-row"><span>'+t('사진','Pictures')+'</span><div class="rz-pics">'+f.pictures.map(p=>'<button type="button" class="rz-pic'+(f.fullId===p.assetId||f.faceId===p.assetId?' is-on':'')+'" data-ab-full="'+e(p.assetId)+'" title="'+e(t('전신·옷으로 쓰기','Use for body & outfit'))+'"><img alt="" src="'+e(p.thumbnailUrl)+'"><span>'+e(f.fullId===p.assetId?t('전신','Body'):f.faceId===p.assetId?t('얼굴','Face'):p.role||'')+'</span></button>').join('')+'</div></div>':'';
    const head='<div class="ab-form-head"><strong>'+(f.importing?t('자산에서 가져오기','Add from Assets'):t('새 연기 만들기','New acting clip'))+'</strong><button type="button" class="button" data-ab-close>'+t('닫기','Close')+'</button></div>';
    const what='<div class="ab-f-row"><span>'+t('동작','Action')+'</span><div class="rz-chips">'+ACTIONS.map(a=>chip('action',a[0],t(a[1],a[2]))).join('')+'</div></div>'+
      (f.action==='custom'?'<div class="ab-f-row"><span></span><input class="ab-custom" data-ab-custom maxlength="240" value="'+e(f.custom)+'" placeholder="'+e(t('예: 휴대폰을 보며 걸어오다 멈춰 선다 (영어도 좋아요)','e.g. walks in looking at his phone, then stops'))+'"></div>':'')+
      '<div class="ab-f-row"><span>'+t('분위기','Mood')+'</span><div class="rz-chips">'+MOODS.map(m=>chip('mood',m[0],t(m[1],m[2]))).join('')+'</div></div>';
    if(f.importing){
      return '<section class="ab-form">'+head+what+'<div class="ab-f-row"><span>'+t('누구','Who')+'</span>'+chars+'</div>'+
        '<div class="ab-f-row"><span>'+t('영상','Video')+'</span><div class="rz-search"><input data-ab-query value="'+e(s.importQuery)+'" placeholder="'+e(t('자산의 영상에서 찾기','Search Assets videos'))+'"><button type="button" class="button" data-ab-search>'+t('찾기','Search')+'</button></div></div>'+
        (s.importResults?'<div class="rz-results">'+(s.importResults.length?s.importResults.map(v=>'<button type="button" class="rz-clip" data-ab-import="'+e(v.id)+'"><img alt="" loading="lazy" src="'+e('/api/gallery/images/'+encodeURIComponent(v.id)+'/thumbnail')+'"><span>'+e(v.name)+'</span></button>').join(''):'<span class="ss-empty">'+t('찾은 영상이 없어요.','No videos found.')+'</span>')+'</div>':'')+
        '<p class="sh-note">'+e(t('동작·분위기를 먼저 고르고 영상을 누르면 그 이름표로 바이블에 들어가요.','Pick the action and mood first; the clip you click joins the bible with those tags.'))+'</p></section>';
    }
    const ready=f.fullId&&!s.busy&&s.ready!==false&&(f.action!=='custom'||f.custom.trim());
    return '<section class="ab-form">'+head+'<div class="ab-f-row"><span>'+t('누가','Who')+'</span>'+chars+'</div>'+pics+what+
      '<div class="ab-f-row"><span>'+t('길이','Length')+'</span><div class="rz-chips">'+LENGTHS.map(([v,ko,en])=>chip('frames',v,t(ko,en))).join('')+'</div></div>'+
      (s.ready===false?'<p class="sh-caution">'+e(t('FastH3 참조 생성 모델이 준비되지 않았어요. 만들기 › 영상에서 확인해 주세요.','The FastH3 reference model is not ready. Check Create › Video.'))+'</p>':'')+
      '<p class="sh-note">'+e(t('회색 스튜디오에서 전신이 보이게, 카메라를 고정하고 동작 하나만 찍어요. 얼굴·옷은 실사화할 때 다시 사진대로 맞춰지니, 동작이 자연스러운지만 보면 돼요.','One action, full body, locked camera on a gray stage. Face and outfit are matched again at realization, so judge only how natural the movement is.'))+'</p>'+
      '<div class="rz-go"><span class="rz-step">'+e(s.step||t('576×768 · 보통 2~4분','576×768 · usually 2–4 minutes'))+'</span><button type="button" class="button is-primary" data-ab-generate'+(ready?'':' disabled')+'>'+t('연기 만들기','Make the clip')+'</button></div></section>';
  }
  function render(){
    if(s.clips===null)return '<div class="ab"><p class="ss-empty">'+t('연기 바이블을 여는 중…','Opening the acting bible…')+'</p></div>';
    const tags=actionTags();
    const shown=(s.clips||[]).filter(c=>s.filter==='all'||actionOf2(c)===s.filter);
    const bar='<div class="ss-bar"><button type="button" class="ss-chip'+(s.filter==='all'?' is-on':'')+'" data-ab-filter="all">'+t('전체','All')+'</button>'+tags.map(x=>'<button type="button" class="ss-chip'+(s.filter===x?' is-on':'')+'" data-ab-filter="'+e(x)+'">'+e(x)+'</button>').join('')+
      '<span class="ss-grow"></span><button type="button" class="button" data-ab-open-import>'+t('자산에서 가져오기','Add from Assets')+'</button><button type="button" class="button is-primary" data-ab-open-new>'+t('새 연기 만들기','New acting clip')+'</button></div>';
    const intro='<p class="ab-intro">'+e(t('잘 나온 연기를 모아 두고 실사화할 때 골라 써요. 같은 걸음이나 앉기를 다른 장소·다른 회차에서 다시 뽑지 않아도 돼요.','Keep acting that came out well and pick it when you realize a shoot, instead of regenerating the same walk or sit for every place and episode.'))+'</p>';
    const list=s.jobs.map(pending).join('')+shown.map(card).join('');
    return '<div class="ab">'+intro+bar+(s.error?'<p class="ss-error">'+e(s.error)+'</p>':'')+(s.form?formView():'')+
      (list?'<div class="ab-grid">'+list+'</div>':'<p class="ss-empty">'+t('아직 모아 둔 연기가 없어요. 새 연기를 만들거나 자산에서 가져와 주세요.','No acting yet. Make a clip or add one from Assets.')+'</p>')+'</div>';
  }
  function click(el){
    const d=el.dataset;
    if(d.abFilter){s.filter=d.abFilter;repaint();return true;}
    if(el.hasAttribute('data-ab-open-new')){s.form=blankForm();s.error='';prepare();repaint();return true;}
    if(el.hasAttribute('data-ab-open-import')){s.form={...blankForm(),importing:true};s.error='';prepare();searchImport();return true;}
    if(el.hasAttribute('data-ab-close')){s.form=null;s.importResults=null;repaint();return true;}
    if(d.abCharacter){if(s.form.importing){s.form.characterId=d.abCharacter;repaint();}else pickCharacter(d.abCharacter);return true;}
    if(d.abFull){const f=s.form;if(f.fullId===d.abFull)return true;f.faceId=f.fullId===f.faceId?d.abFull:f.faceId;f.fullId=d.abFull;repaint();return true;}
    if(d.abSet){const v=d.abSet==='frames'?Number(d.abValue):d.abValue;s.form[d.abSet]=v;repaint();return true;}
    if(el.hasAttribute('data-ab-generate')){generate();return true;}
    if(el.hasAttribute('data-ab-search')){searchImport();return true;}
    if(d.abImport){importClip(d.abImport);return true;}
    if(d.abRemove){remove(d.abRemove);return true;}
    if(d.abDismiss){try{localStorage.setItem(HIDDEN,JSON.stringify([...hidden(),d.abDismiss].slice(-40)));}catch{}s.jobs=s.jobs.filter(r=>r.id!==d.abDismiss);repaint();return true;}
    return false;
  }
  function input(target){
    if(target.matches('[data-ab-custom]')){s.form.custom=target.value;const btn=target.closest('.ab-form')?.querySelector('[data-ab-generate]');if(btn)btn.disabled=!(s.form.fullId&&!s.busy&&s.ready!==false&&target.value.trim());return true;}
    if(target.matches('[data-ab-query]')){s.importQuery=target.value;return true;}
    return false;
  }
  return {open,peek,close,render,click,input,count:()=>s.clips?.length??null,state:s};
}
