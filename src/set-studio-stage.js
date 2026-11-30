// Stage pictures in the Set studio: a chosen picture of a place becomes one of its cameras.
// ① pick the picture, ② pair numbered corners of the set (on the plan) with where they are in the picture,
// ③ solve the camera, look at the clay laid over the picture, name it and choose the same-place lenses, keep.
// The server does the work (POST /api/blender-houses/<set>/stage, blender-stage.mjs); the Canvas AI and MCP
// use the same calls.
const KINDS=[['door','문','Doors'],['wall','벽 끝','Wall ends'],['window','창','Windows']];

export function createStageEditor({e,t,api,fileUrl,signal,repaint,onSaved}){
  let s=null;
  const fresh=setId=>({setId,step:'pick',query:'',results:null,picture:null,points:null,plan:null,planState:'',kind:'door',active:null,pairs:{},solving:false,solve:null,mix:50,adoptName:'',
    name:'',lenses:{wide:true,full:false,mid:true,tall:false},centers:{},lensPick:null,saving:false,saved:null,error:'',cameras:[],spins:null,spinCamera:'',spinning:false,picking:''});
  const gallery=async params=>{const r=await fetch('/api/gallery/images?'+new URLSearchParams(params),{signal});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error?.message||String(r.status));return (d.data??d).items||[];};
  const pictureUrl=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/file';
  const thumbUrl=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/thumbnail';
  const fail=err=>{if(signal.aborted)return;s.error=err.message;repaint();};

  async function open(setId){
    s=fresh(setId);repaint();
    search().catch(fail);
    spinsLoad().catch(fail);
    try{const d=await api('/'+encodeURIComponent(setId)+'/stage?view=points',signal);s.points=d.points;repaint();}catch(err){fail(err);}
    try{
      let plan=await api('/'+encodeURIComponent(setId)+'/plan',signal);
      if(!plan.ready){s.planState='drawing';repaint();await api('/'+encodeURIComponent(setId)+'/plan',signal,{});for(let i=0;i<60&&!plan.ready;i+=1){await new Promise(r=>setTimeout(r,1500));plan=await api('/'+encodeURIComponent(setId)+'/plan',signal);}}
      s.plan=plan.plan;s.planState=plan.ready?'ready':'error';repaint();
    }catch(err){s.planState='error';fail(err);}
  }
  // Spins of the place (blender-spin.mjs): from a stage camera the video model turns a full circle, all of it one room; a frame
  // of it is the picture a new stage camera is made from, in the same steps as any picture.
  async function spinsLoad(){
    const st=await api('/'+encodeURIComponent(s.setId)+'/stage',signal);
    s.cameras=(st.cameras||[]).filter(c=>!c.tall&&(c.zoom||1)===1&&Array.isArray(c.location)).map(c=>c.name);
    if(!s.spinCamera||!s.cameras.includes(s.spinCamera))s.spinCamera=s.cameras[0]||'';
    await spinsPoll();
  }
  async function spinsPoll(){
    for(let i=0;i<400&&s&&!signal.aborted;i+=1){
      const setId=s.setId,d=await api('/'+encodeURIComponent(setId)+'/stage?view=spins',signal);if(!s||s.setId!==setId)return;
      s.spins=d.spins||[];repaint();
      if(!s.spins.some(r=>r.state==='guide'||r.state==='generating'))return;
      await new Promise(r=>setTimeout(r,5000));
    }
  }
  async function spinStart(){
    s.spinning=true;s.error='';repaint();
    try{await api('/'+encodeURIComponent(s.setId)+'/stage',signal,{op:'spin',camera:s.spinCamera});await spinsPoll();}catch(err){fail(err);}finally{if(s){s.spinning=false;repaint();}}
  }
  async function spinPick(spinId,frame){
    s.picking=spinId+':'+frame;s.error='';repaint();
    try{const d=await api('/'+encodeURIComponent(s.setId)+'/stage',signal,{op:'spin-pick',spinId,frame});s.picture={id:d.pictureAssetId,width:d.width,height:d.height};s.step='pair';s.pairs={};s.solve=null;}
    catch(err){fail(err);}finally{if(s){s.picking='';repaint();}}
  }
  function spinView(){
    const busy=(s.spins||[]).some(r=>r.state==='guide'||r.state==='generating');
    const rows=(s.spins||[]).map(r=>{
      const head='<div class="sg-spin-h"><b>'+e(r.camera)+'</b><small>'+e(new Date(r.createdAt).toLocaleString())+'</small></div>';
      if(r.state==='done')return '<div class="sg-spin-row">'+head+'<video class="sg-spin-video" src="'+e(r.url)+'" controls muted loop playsinline preload="metadata"></video><p class="sh-note">'+e(t('쓸 방향의 장면을 눌러요. 그 사진으로 카메라를 만들어요.','Press the view you need: a camera is made from that picture.'))+'</p><div class="sg-spin-frames">'+r.frames.map(f=>'<button type="button" class="sg-spin-frame'+(s.picking===r.id+':'+f.frame?' is-busy':'')+'" data-sg-spin-frame="'+e(r.id+':'+f.frame)+'"'+(s.picking?' disabled':'')+'><img loading="lazy" alt="" src="'+e(f.url)+'"><span>'+f.frame+'</span></button>').join('')+'</div></div>';
      if(r.state==='failed')return '<div class="sg-spin-row">'+head+'<p class="ss-error">'+e(t('만들지 못했어요: ','Could not be made: ')+(r.error||''))+'</p></div>';
      return '<div class="sg-spin-row">'+head+'<p class="sh-note"><span class="ss-spin"></span> '+e(r.state==='guide'?t('회색 안내 영상을 만드는 중…','Making the gray guide…'):t('회전 영상을 만드는 중… (보통 3~5분)','Making the spin video… (usually 3–5 minutes)'))+'</p></div>';
    }).join('');
    const pick=s.cameras.length?'<div class="sg-spin-make"><select data-sg-spin-camera>'+s.cameras.map(n=>'<option value="'+e(n)+'"'+(n===s.spinCamera?' selected':'')+'>'+e(n)+'</option>').join('')+'</select><button type="button" class="button" data-sg="spin"'+(busy||s.spinning||!s.spinCamera?' disabled':'')+'>'+e(t('360도 회전 영상 만들기','Make a 360° spin'))+'</button></div>'
      :'<p class="sh-note">'+e(t('이 장소에 무대 카메라가 하나 있어야 회전 영상을 만들 수 있어요.','The place needs a stage camera to spin from.'))+'</p>';
    return '<section class="sg-spin"><strong>'+e(t('360도 회전 영상에서 고르기','Pick from a 360° spin'))+'</strong><p class="sh-note">'+e(t('무대 카메라 하나에서 방을 한 바퀴 도는 영상을 만들어요. 한 번에 이어 그리니 어느 방향이든 같은 방이에요. 필요한 방향의 장면을 골라 새 카메라로 만들어요.','From one stage camera the room is turned round in one take, so every side is the same room. Pick the view a scene needs and make it a camera.'))+'</p>'+pick+rows+'</section>';
  }
  async function search(){s.results=null;repaint();s.results=await gallery({mediaType:'image',limit:'30',sort:'modified',...(s.query.trim()?{q:s.query.trim()}:{})});repaint();}
  function close(){s=null;}

  // ---------- geometry ----------
  const toPlan=at=>{const [x0,y0,x1,y1]=s.plan.bounds,[w,h]=s.plan.image;return [(at[0]-x0)/(x1-x0)*w,(y1-at[1])/(y1-y0)*h];};
  const paired=()=>Object.keys(s.pairs).length;
  const point=id=>s.points?.find(p=>p.id===Number(id));
  // The 832:544 cuts of the picture for the chosen lenses (blender-stage.mjs lensCut), for drawing them.
  function cut(zoom,center,tall=false){
    const {width:W,height:H}=s.picture,A=tall?9/16:832/544,fit=W/H>A?[H*A,H]:[W,W/A],w=fit[0]/zoom,h=fit[1]/zoom,c=center||[W/2,H/2];
    return [Math.max(0,Math.min(W-w,c[0]-w/2)),Math.max(0,Math.min(H-h,c[1]-h/2)),w,h];
  }
  const LENS=[['wide',1,'넓게','Wide'],['full',1.3,'전신','Full figure'],['mid',1.6,'상반신','Medium'],['tall',1,'세로 9:16','Vertical 9:16']];

  // ---------- render ----------
  function render(set){
    const head='<div class="ss-detail-head"><button type="button" class="ss-back" data-act="back">← '+e(set?.name||t('장소','Place'))+'</button><h2>'+t('사진으로 카메라 만들기','Camera from a picture')+'</h2><span class="ss-grow"></span>'+
      [['pick','① '+t('사진','Picture')],['pair','② '+t('점 짝짓기','Pair points')],['check','③ '+t('확인·등록','Check and keep')]].map(([k,l])=>'<span class="sg-step'+(s.step===k?' is-on':'')+'">'+e(l)+'</span>').join('')+'</div>';
    const err=s.error?'<p class="ss-error">'+e(s.error)+'</p>':'';
    if(s.step==='pick')return head+err+pickView();
    if(s.step==='pair')return head+err+pairView();
    return head+err+checkView();
  }
  function pickView(){
    const list=s.results===null?'<p class="ss-empty">'+t('불러오는 중…','Loading…')+'</p>':s.results.length?'<div class="sg-pictures">'+s.results.map(p=>'<button type="button" class="sg-picture" data-sg-picture="'+e(p.id)+'" data-w="'+(p.width||0)+'" data-h="'+(p.height||0)+'"><img loading="lazy" alt="" src="'+e(thumbUrl(p.id))+'"><span>'+e(p.name||p.file||p.id)+'</span></button>').join('')+'</div>':'<p class="ss-empty">'+t('찾는 사진이 없어요.','No pictures found.')+'</p>';
    return spinView()+'<div class="sg-pick"><p class="sh-note">'+e(t('무대로 쓸 사진을 골라요. 인테리어 시안이나 회전 영상에서 뽑은 장면처럼, 이 장소를 찍은 사진이면 돼요.','Choose the picture to use as a stage: an interior proposal or a frame from a spin video of this place.'))+'</p>'+
      '<form class="sg-search" data-sg-search><input data-sg-query value="'+e(s.query)+'" placeholder="'+e(t('사진 이름으로 찾기','Search pictures by name'))+'"><button class="button" type="submit">'+t('찾기','Search')+'</button></form>'+list+'</div>';
  }
  function photo(extra=''){
    const {width:W,height:H}=s.picture,step=[25,50,100,200].find(v=>Math.max(W,H)/v<=18)||200;
    let grid='';
    for(let x=step;x<W;x+=step)grid+='<line class="sg-grid'+(x%(step*4)?'':' is-major')+'" x1="'+x+'" y1="0" x2="'+x+'" y2="'+H+'"/>'+(x%(step*2)?'':'<text class="sg-grid-label" x="'+(x+4)+'" y="'+(W/55+4)+'" font-size="'+(W/60)+'">'+x+'</text>');
    for(let y=step;y<H;y+=step)grid+='<line class="sg-grid'+(y%(step*4)?'':' is-major')+'" x1="0" y1="'+y+'" x2="'+W+'" y2="'+y+'"/>'+(y%(step*2)?'':'<text class="sg-grid-label" x="4" y="'+(y-4)+'" font-size="'+(W/60)+'">'+y+'</text>');
    const r=W/70,dots=Object.entries(s.pairs).map(([id,[x,y]])=>'<g class="sg-dot'+(Number(id)===s.active?' is-on':'')+'"><circle cx="'+x+'" cy="'+y+'" r="'+r+'"/><text x="'+x+'" y="'+y+'" font-size="'+r*1.1+'">'+e(id)+'</text></g>').join('');
    return '<div class="sg-photo" style="--r:'+(W/H)+'"><img alt="" src="'+e(pictureUrl(s.picture.id))+'">'+extra+'<svg viewBox="0 0 '+W+' '+H+'" data-sg-photo>'+grid+dots+'</svg></div>';
  }
  function planBox(){
    if(s.planState!=='ready')return '<div class="sg-plan is-empty">'+e(s.planState==='error'?t('평면도를 그리지 못했어요.','The plan could not be drawn.'):t('평면도를 그리는 중… (처음 한 번, 10초 안쪽)','Drawing the plan… (once, under 10 s)'))+'</div>';
    const [w,h]=s.plan.image,list=(s.points||[]).filter(p=>p.kind===s.kind||s.pairs[p.id]);
    const seen=new Map();
    for(const p of list){const [x,y]=toPlan(p.at),key=Math.round(x/14)+','+Math.round(y/14);if(!seen.has(key)||s.pairs[p.id]||p.id===s.active)seen.set(key,{p,x,y});}
    const dots=[...seen.values()].map(({p,x,y})=>'<g class="sg-pin'+(s.pairs[p.id]?' is-done':'')+(p.id===s.active?' is-on':'')+'" data-sg-point="'+p.id+'"><circle cx="'+x+'" cy="'+y+'" r="13"/><text x="'+x+'" y="'+y+'">'+p.id+'</text></g>').join('');
    return '<div class="sg-plan"><div class="sh-plan-box" style="--r:'+(w/h)+'"><img alt="" src="'+e(fileUrl(s.setId,'plan.png'))+'"><svg viewBox="0 0 '+w+' '+h+'">'+dots+'</svg></div></div>';
  }
  function pairView(){
    const active=point(s.active);
    const hint=active?t('사진에서 "'+active.ko+'" 자리를 클릭하세요.','Click where “'+active.en+'” is in the picture.'):t('오른쪽 평면도나 목록에서 점을 고르세요. 문 모서리처럼 사진에서 또렷이 보이는 점이 좋아요.','Choose a point on the plan or in the list: corners you can see clearly in the picture, like door corners.');
    const list=(s.points||[]).filter(p=>p.kind===s.kind).slice(0,80).map(p=>'<button type="button" class="sg-row'+(p.id===s.active?' is-on':'')+(s.pairs[p.id]?' is-done':'')+'" data-sg-point="'+p.id+'"><b>'+p.id+'</b><span>'+e(t(p.ko,p.en))+'</span>'+(s.pairs[p.id]?'<small>'+s.pairs[p.id].map(Math.round).join(', ')+'</small>':'')+'</button>').join('');
    const done=Object.keys(s.pairs).map(id=>'<button type="button" class="ss-chip is-on" data-sg-unpair="'+id+'" title="'+e(t('빼기','Remove'))+'">'+e(id+' · '+t(point(id)?.ko||'',point(id)?.en||''))+' ×</button>').join('');
    return '<div class="sg-pair"><div class="sg-left">'+photo()+'<p class="sg-hint'+(active?' is-on':'')+'">'+e(hint)+'</p></div>'+
      '<aside class="sg-side"><strong>'+t('덩어리 기준점','Set points')+'</strong>'+planBox()+
      '<div class="rz-chips">'+KINDS.map(([k,ko,en])=>'<button type="button" class="ss-chip'+(s.kind===k?' is-on':'')+'" data-sg-kind="'+k+'">'+e(t(ko,en))+'</button>').join('')+'</div>'+
      '<div class="sg-list">'+list+'</div>'+
      (done?'<div class="sg-done">'+done+'</div>':'')+
      '<p class="sh-note">'+e(paired()>=5?t('짝 '+paired()+'개. 계산할 수 있어요. 많을수록, 화면에 고르게 퍼질수록 정확해요.','Pairs: '+paired()+'. Ready to solve; more pairs spread across the picture are more accurate.'):paired()>=3?t('짝 '+paired()+'개. 카메라를 눈높이에 수평으로 두고 계산해요. 5개 이상이면 높이와 기울기도 계산해요.','Pairs: '+paired()+'. Solved level at eye height; five or more also solve height and tilt.'):t('짝 '+paired()+'/3 — 3개 이상이면 계산할 수 있어요.','Pairs: '+paired()+'/3 — three or more to solve.'))+'</p>'+
      '<div class="sg-actions"><button type="button" class="button" data-sg="repick">'+t('다른 사진','Another picture')+'</button><button type="button" class="button is-primary" data-sg="solve"'+(paired()>=3&&!s.solving?'':' disabled')+'>'+(s.solving?t('계산하는 중…','Solving…'):t('카메라 계산','Solve the camera'))+'</button></div>'+
      '<details class="sg-adopt"><summary>'+t('세트 카메라 그대로 쓰기','Use a set camera as it is')+'</summary><p class="sh-note">'+e(t('사진이 거의 벽 하나뿐이라 점이 모자랄 때, 이 사진에 손으로 맞춰 둔 세트 카메라가 있으면 그 카메라를 그대로 써요.','When the picture is mostly one wall and a set camera was already fitted to it by hand, use that camera as it is.'))+'</p>'+
      '<label class="sh-name"><span>'+t('세트 카메라 이름','Set camera name')+'</span><input data-sg-adopt maxlength="120" value="'+e(s.adoptName)+'"></label>'+
      '<div class="sg-actions"><button type="button" class="button" data-sg="adopt"'+(s.adoptName.trim()&&!s.solving?'':' disabled')+'>'+t('이 카메라로 겹쳐 보기','Overlay from this camera')+'</button></div></details></aside></div>';
  }
  function checkView(){
    const v=s.solve,c=v.camera,q={good:t('잘 맞아요','Lines up well'),fair:t('조금 어긋나요','Slightly off'),poor:t('많이 어긋나요 — 점을 다시 확인하세요','Far off — check the points'),adopted:t('세트 카메라를 그대로 썼어요 — 겹친 모습으로 확인하세요','Set camera taken as it is — check the overlay'),unsure:t('확실하지 않아요 — 점이 모두 한 벽에 있어요. 다른 벽이나 문의 점을 하나 더 짝지어 주세요','Unsure — every point is on one wall. Pair one on another wall or a door')}[v.quality];
    const lenses=LENS.filter(([k])=>s.lenses[k]);
    const boxes=lenses.map(([k,z,ko,en])=>{const [x,y,w,h]=cut(z,s.centers[k],k==='tall');return '<g class="sg-cut'+(s.lensPick===k?' is-on':'')+'"><rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'"/><text x="'+(x+8)+'" y="'+(y+s.picture.width/40)+'" font-size="'+s.picture.width/48+'">'+e(t(ko,en))+'</text></g>';}).join('');
    const mixed='<div class="sg-photo" style="--r:'+(s.picture.width/s.picture.height)+'"><img alt="" src="'+e(pictureUrl(s.picture.id))+'"><img class="sg-clay" alt="" src="'+e(v.clay)+'" style="opacity:'+(s.mix/100)+'"><svg viewBox="0 0 '+s.picture.width+' '+s.picture.height+'" data-sg-photo>'+boxes+'</svg></div>';
    return '<div class="sg-pair"><div class="sg-left">'+mixed+
      '<label class="sg-mix"><span>'+t('사진','Picture')+'</span><input type="range" min="0" max="100" step="1" value="'+s.mix+'" data-sg-mix><span>'+t('덩어리','Clay')+'</span></label>'+
      '<p class="sg-hint">'+e(s.lensPick?t('사진에서 이 렌즈 화면의 가운데를 클릭하세요.','Click the middle of this lens in the picture.'):t('렌즈 칩을 한 번 더 누르면 그 화면의 가운데를 사진에서 고를 수 있어요.','Press a lens chip again to choose its middle in the picture.'))+'</p></div>'+
      '<aside class="sg-side"><div class="sg-quality is-'+v.quality+'"><strong>'+e(q)+'</strong>'+(v.quality==='adopted'?'':'<span>'+t('오차','Error')+' '+c.percent+'%</span>')+'</div>'+
      '<dl class="ss-kv"><dt>'+t('자리','Place')+'</dt><dd>'+c.location.slice(0,2).map(n=>n.toFixed(2)).join(', ')+' m · '+t('높이','height')+' '+c.location[2].toFixed(2)+' m</dd><dt>'+t('방향','Heading')+'</dt><dd>'+Math.round(c.heading)+'° · '+t('숙임','tilt')+' '+c.pitch.toFixed(1)+'°</dd><dt>'+t('렌즈','Lens')+'</dt><dd>'+c.lens.toFixed(1)+' mm</dd></dl>'+
      '<label class="sh-name"><span>'+t('카메라 이름','Camera name')+'</span><input data-sg-name maxlength="60" value="'+e(s.name)+'" placeholder="'+e(t('예: B · 욕실 문 쪽 (밤)','e.g. B · bathroom door (night)'))+'"></label>'+
      '<strong>'+t('같은 자리 렌즈','Same-place lenses')+'</strong><div class="rz-chips">'+LENS.map(([k,z,ko,en])=>'<button type="button" class="ss-chip'+(s.lenses[k]?' is-on':'')+(s.lensPick===k?' is-picking':'')+'" data-sg-lens="'+k+'"'+(k==='wide'?' disabled':'')+'>'+e(k==='tall'?t(ko,en):t(ko,en)+' '+z+'×')+'</button>').join('')+'</div>'+
      '<p class="sh-note">'+e(t('고른 렌즈마다 카메라가 하나씩 생기고, 사진도 그 범위로 잘라 같이 등록돼요. 이 카메라로 찍는 촬영은 이 사진을 장소 사진으로 써요.','Each lens becomes a camera with its cut of the picture. Shoots from these cameras use the picture as their place picture.'))+'</p>'+
      (s.saved?'<p class="sh-note sh-ok">'+e(t('새 버전에 등록했어요.','Kept in a new version.'))+'</p><button type="button" class="button is-primary" data-sg="open-saved">'+t('새 버전 열기','Open the new version')+'</button>':
        '<div class="sg-actions"><button type="button" class="button" data-sg="back-pair">'+t('점 고치기','Fix the points')+'</button><button type="button" class="button is-primary" data-sg="keep"'+(s.name.trim()&&!s.saving?'':' disabled')+'>'+(s.saving?t('등록하는 중…','Keeping…'):t('무대 사진으로 등록','Keep as a stage'))+'</button></div>')+'</aside></div>';
  }

  // ---------- events ----------
  function photoClick(svg,ev){
    if(!s?.picture)return;
    const box=svg.getBoundingClientRect(),x=(ev.clientX-box.left)/box.width*s.picture.width,y=(ev.clientY-box.top)/box.height*s.picture.height;
    if(s.step==='pair'&&s.active){s.pairs[s.active]=[+x.toFixed(1),+y.toFixed(1)];s.active=null;s.solve=null;repaint();return;}
    if(s.step==='check'&&s.lensPick){s.centers[s.lensPick]=[x,y];s.lensPick=null;repaint();}
  }
  async function solve(){
    s.solving=true;s.error='';repaint();
    try{s.solve=await api('/'+encodeURIComponent(s.setId)+'/stage',signal,{op:'solve',pictureAssetId:s.picture.id,pairs:Object.entries(s.pairs).map(([point,[x,y]])=>({point:Number(point),x,y}))});s.step='check';}
    catch(err){fail(err);}finally{s.solving=false;repaint();}
  }
  async function adopt(){
    s.solving=true;s.error='';repaint();
    try{s.solve=await api('/'+encodeURIComponent(s.setId)+'/stage',signal,{op:'adopt',pictureAssetId:s.picture.id,camera:s.adoptName.trim()});s.step='check';}
    catch(err){fail(err);}finally{s.solving=false;repaint();}
  }
  async function keep(){
    s.saving=true;s.error='';repaint();
    const lenses=LENS.filter(([k])=>s.lenses[k]).map(([k,zoom,ko])=>({zoom,...(k==='tall'?{tall:true,name:'세로'}:k==='wide'?{}:{name:ko}),...(s.centers[k]?{center:s.centers[k].map(n=>+n.toFixed(1))}:{})}));
    try{
      let st=await api('/'+encodeURIComponent(s.setId)+'/stage',signal,{op:'keep',solveId:s.solve.id,name:s.name.trim(),lenses});
      for(let i=0;i<240&&st.saving?.running;i+=1){await new Promise(r=>setTimeout(r,2500));st=await api('/'+encodeURIComponent(s.setId)+'/stage',signal);}
      if(st.saving?.error)throw Error(st.saving.error);
      s.saved=st.saving?.setId||null;
    }catch(err){fail(err);}finally{s.saving=false;repaint();}
  }
  function click(el,ev){
    if(!s)return false;
    if(el.matches('[data-sg-photo]')){photoClick(el,ev);return true;}
    const pin=el.closest('[data-sg-point]');if(pin){s.active=Number(pin.dataset.sgPoint);s.kind=point(s.active)?.kind||s.kind;repaint();return true;}
    if(el.dataset.sgPicture){const img=el.querySelector('img');s.picture={id:el.dataset.sgPicture,width:Number(el.dataset.w)||img?.naturalWidth||832,height:Number(el.dataset.h)||img?.naturalHeight||544};s.step='pair';s.pairs={};s.solve=null;
      // The real size (a gallery item may not list it).
      const probe=new Image();probe.onload=()=>{if(s?.picture?.id===el.dataset.sgPicture){s.picture.width=probe.naturalWidth;s.picture.height=probe.naturalHeight;repaint();}};probe.src=pictureUrl(s.picture.id);
      repaint();return true;}
    if(el.dataset.sgKind){s.kind=el.dataset.sgKind;repaint();return true;}
    if(el.dataset.sgUnpair){delete s.pairs[el.dataset.sgUnpair];s.solve=null;repaint();return true;}
    if(el.dataset.sgLens){const k=el.dataset.sgLens;if(s.lenses[k]&&s.lensPick!==k)s.lensPick=k;else{s.lenses[k]=!s.lenses[k];s.lensPick=null;if(!s.lenses[k])delete s.centers[k];}repaint();return true;}
    const act=el.dataset.sg;
    if(act==='repick'){s.step='pick';s.picture=null;s.pairs={};repaint();return true;}
    if(act==='solve'){solve();return true;}
    if(act==='adopt'){adopt();return true;}
    if(act==='back-pair'){s.step='pair';repaint();return true;}
    if(act==='keep'){keep();return true;}
    if(act==='spin'){spinStart();return true;}
    if(el.dataset.sgSpinFrame){const [id,frame]=el.dataset.sgSpinFrame.split(':');spinPick(id,Number(frame));return true;}
    if(act==='open-saved'){onSaved?.(s.saved);return true;}
    return false;
  }
  function input(target){
    if(!s)return false;
    if(target.matches('[data-sg-query]')){s.query=target.value;return true;}
    if(target.matches('[data-sg-spin-camera]')){s.spinCamera=target.value;return true;}
    if(target.matches('[data-sg-adopt]')){s.adoptName=target.value;const b=target.closest('.sg-adopt')?.querySelector('[data-sg="adopt"]');if(b)b.disabled=!s.adoptName.trim()||s.solving;return true;}
    if(target.matches('[data-sg-name]')){s.name=target.value;const b=target.closest('.sg-side')?.querySelector('[data-sg="keep"]');if(b)b.disabled=!s.name.trim()||s.saving;return true;}
    if(target.matches('[data-sg-mix]')){s.mix=Number(target.value);const clay=target.closest('.sg-left')?.querySelector('.sg-clay');if(clay)clay.style.opacity=s.mix/100;return true;}
    return false;
  }
  function submit(form){if(!s||!form.matches('[data-sg-search]'))return false;search().catch(fail);return true;}
  return {open,close,render,click,input,submit,get active(){return Boolean(s);},get setId(){return s?.setId||null;}};
}
