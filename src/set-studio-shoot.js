// Set studio shoot designer: choose a place and a stand-in, click the blocking on a top-down
// plan (how he begins and ends, where, the way he faces) and film a two-camera take of the cut's length (up to eight seconds).
// The plan and its surface heights come from Blender (POST /:id/plan), so the seat gets the
// real cushion height and the start is checked against the floor.

// How fast he walks is the cut's (it was always 1 m/s): metres per second, used to time the arrival.
const PACES=[['slow',.75,'천천히','Slowly'],['normal',1.0,'보통','Normal'],['fast',1.35,'빠르게','Quickly']];
// The longest take the video model makes in one go here (blender-actors.mjs MAX_SHOOT_SECONDS, measured); shorter is the cut's choice.
const MAX_SECONDS=8;
// The stand-in is a built-in gray mannequin: one per body type, rescaled to the shoot's height.
// The character only decides which pictures the realization uses; its body type and height are
// remembered per character because characters carry no measurements.
export const PHYSIQUES=[['slim','마른 체형','Slim'],['regular','보통 체형','Regular'],['athletic','근육형','Athletic'],['big','큰 체격','Big']];
export const presetName=physique=>'마네킹 · 남자 · '+(PHYSIQUES.find(p=>p[0]===physique)||PHYSIQUES[2])[1];
const CAST='awiw.setstudio.cast.v1';
const castMemory=()=>{try{return JSON.parse(localStorage.getItem(CAST)||'{}')||{};}catch{return {};}};
const remember=(id,value)=>{try{const all=castMemory();all[id]=value;localStorage.setItem(CAST,JSON.stringify(all));}catch{}};

export function createShootDesigner({e,t,api,fileUrl,thumbFor,signal,repaint,onFilmed}){
  const s={setId:'',actorId:'',plan:null,planState:'idle',points:{},begin:'stand',end:'sit',followAngle:'auto',followHeight:'chest',followDistance:'normal',pace:'normal',seconds:MAX_SECONDS,wideCamera:'',name:'',requestId:crypto.randomUUID(),sending:false,error:'',
    characters:null,characterId:'',physique:'athletic',heightCm:182,presets:[],
    // A second person who is there the whole shot (seated or standing still); placed after the blocking.
    // move: still, walk or back (backing away, still facing the one who walks); from/until in seconds.
    partner:{on:false,characterId:'',pose:'sit',heightCm:180,outfitId:'',move:'still',from:1,until:3.5},
    // What each one wears: the kept scene outfits of a character (from its detail), and the one chosen.
    outfitsOf:{},outfitId:''};
  function loadOutfits(id){
    if(!id||s.outfitsOf[id])return;
    s.outfitsOf[id]=[];
    fetch('/api/character-assets/'+encodeURIComponent(id),{signal}).then(r=>r.json()).then(v=>{s.outfitsOf[id]=(((v.data??v).character||{}).outfits||[]).filter(row=>row.approved&&row.assetId);repaint();}).catch(()=>{});
  }
  const outfitChips=(id,current,attr)=>{const list=s.outfitsOf[id]||[];if(!id||!list.length)return '';
    return '<div class="sh-cast-row"><span>'+t('의상','Outfit')+'</span><div class="rz-chips"><button type="button" class="ss-chip'+(!current?' is-on':'')+'" '+attr+'="">'+t('사진의 옷','As in the picture')+'</button>'+list.map(row=>'<button type="button" class="tk-outfit'+(row.id===current?' is-on':'')+'" '+attr+'="'+e(row.id)+'"><img alt="" src="'+e(row.thumbnailUrl||'')+'"><span>'+e(row.name)+'</span></button>').join('')+'</div></div>';};
  let pollTimer=0;

  function open({setId=''}){
    Object.assign(s,{setId,plan:null,planState:'idle',points:{},name:'',error:'',requestId:crypto.randomUUID(),sending:false});
    if(setId)loadPlan();
    if(!s.characters)fetch('/api/character-assets?limit=60',{signal}).then(r=>r.json()).then(v=>{s.characters=((v.data??v).items||[]).filter(c=>!c.deletedAt&&!c.archived);repaint();}).catch(()=>{s.characters=[];});
  }
  function cast(id){
    s.characterId=id;s.outfitId='';loadOutfits(id);const known=id&&castMemory()[id];
    if(known){s.physique=known.physique;s.heightCm=known.heightCm;}
    s.requestId=crypto.randomUUID();repaint();
  }
  const standIn=()=>s.presets.find(a=>a.name===presetName(s.physique));
  function close(){clearTimeout(pollTimer);}

  async function loadPlan(){
    clearTimeout(pollTimer);
    const id=s.setId;if(!id)return;
    s.planState='loading';s.plan=null;s.stageCameras=[];s.wideCamera='';repaint();
    // The wide can be one of the set's stage cameras (its pictures line up), not the Blender scene's working cameras.
    api('/'+encodeURIComponent(id)+'/stage',signal).then(v=>{if(id!==s.setId)return;s.stageCameras=(v.cameras||[]).filter(c=>!c.tall).map(c=>c.name);repaint();}).catch(()=>{});
    try{
      let data=await api('/'+encodeURIComponent(id)+'/plan',signal);
      if(!data.ready&&!data.running)data=await api('/'+encodeURIComponent(id)+'/plan',signal,{});
      if(id!==s.setId)return;
      if(data.ready){s.plan=data.plan;s.planState='ready';}
      else{s.planState='running';pollTimer=setTimeout(loadPlan,2500);}
    }catch(err){if(!signal.aborted&&id===s.setId){s.planState='error';s.error=err.message;}}
    repaint();
  }

  // ---------- geometry ----------
  const P=()=>s.plan;
  function toWorld(fx,fy){const [x0,y0,x1,y1]=P().bounds;return [x0+fx*(x1-x0),y1-fy*(y1-y0)];}
  function toImage([x,y]){const [x0,y0,x1,y1]=P().bounds,[w,h]=P().image;return [(x-x0)/(x1-x0)*w,(y1-y)/(y1-y0)*h];}
  function heightAt([x,y]){
    const {step,cols,rows,heights}=P().grid,[x0,y0]=P().bounds;
    const i=Math.floor((x-x0)/step),j=Math.floor((y-y0)/step);
    if(i<0||j<0||i>=cols||j>=rows)return null;
    return heights[j*cols+i];
  }
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function checks(){
    const {start,seat,face,partner}=s.points,out=[];
    if(partner&&s.partner.on){const h=heightAt(partner);
      if(s.partner.pose==='sit'&&(h===null||h<.2||h>.85))out.push(t('함께 있는 사람이 앉을 곳은 높이 20~85cm의 의자나 소파 위여야 해요'+(h!=null?' (지금 '+Math.round(h*100)+'cm)':'')+'.','The second person must sit on a chair or sofa 20–85 cm high'+(h!=null?' (here '+Math.round(h*100)+' cm)':'')+'.'));
      if(s.partner.pose==='stand'&&!walkable(partner))out.push(t('함께 있는 사람이 설 곳은 가구가 없는 바닥이어야 해요.','The second person must stand on open floor.'));
      const pTo=s.points.partnerTo;
      if(partnerMoves()&&pTo){if(!walkable(pTo))out.push(t('함께 있는 사람이 갈 곳은 가구가 없는 바닥이어야 해요.','The second person must walk to open floor.'));if(dist(partner,pTo)>6)out.push(t('함께 있는 사람의 이동은 6m 안이어야 해요.','Keep the second person within 6 m.'));if(!(s.partner.until>s.partner.from+.4)||s.partner.until>takeSeconds()-.2)out.push(t('함께 있는 사람의 움직임은 시작보다 끝이 늦고, 촬영 길이 안에 있어야 해요.','The second person must finish after starting and inside the take.'));}
      if(seat&&dist(seat,partnerMoves()&&pTo?pTo:partner)<.45)out.push(t('함께 있는 사람은 걷기가 끝나는 곳에서 45cm 이상 떨어져야 해요.','Keep the second person at least 45 cm from where the walk ends.'));}
    if(start&&s.begin==='stand'){const h=heightAt(start);if(h===null||h>.15)out.push(t('출발점은 가구가 없는 바닥이어야 해요.','The start must be open floor.'));}
    if(start&&s.begin==='sit'){const h=heightAt(start);if(h===null||h<.2||h>.95)out.push(t('일어날 자리는 의자나 소파 위여야 해요.','The seat to get up from must be a chair or a sofa.'));}
    if(seat&&s.end==='stand'&&!walkable(seat))out.push(t('멈출 곳은 가구가 없는 바닥이어야 해요.','The spot to stop at must be open floor.'));
    if(seat&&s.end==='sit'){const h=heightAt(seat);if(h===null||h<.2||h>.85)out.push(t('앉을 곳은 높이 20~85cm의 의자나 소파 위여야 해요'+(h!=null?' (지금 '+Math.round(h*100)+'cm)':'')+'.','The seat must be a chair or sofa 20–85 cm high'+(h!=null?' (here '+Math.round(h*100)+' cm)':'')+'.'));}
    if(start&&seat){const r=route(),d=r?length(r.points):dist(start,seat);if(walkTime(d)>takeSeconds()-.4)out.push(t('이 동선은 '+walkTime(d).toFixed(1)+'초쯤 걸려요. 촬영 길이를 늘리거나 더 빠르게 걷게 해 주세요 (최대 '+MAX_SECONDS+'초).','This walk takes about '+walkTime(d).toFixed(1)+' s: make the shoot longer or the walk quicker (at most '+MAX_SECONDS+' s).'));}
    if(start&&seat){const d=dist(start,seat);if(d>9)out.push(t('걷는 거리는 9m 안이어야 해요 (지금 '+d.toFixed(2)+'m).','Keep the walk within 9 m (now '+d.toFixed(2)+' m).'));}
    if(seat&&face&&dist(seat,face)<.2)out.push(t('바라볼 곳을 앉을 곳에서 조금 떨어뜨려 찍어 주세요.','Click the facing point a little away from the seat.'));
    return out;
  }
  // ---------- walking route ----------
  // The take walks a cubic curve from the start to the spot in front of the seat. This mirrors the
  // curve in blender-actor-take.py; when it would cross furniture, a via point is searched on the
  // height grid so the curve passes through open floor (with both inner control points at
  // C=(8V-P0-P3)/6 the curve passes through V halfway).
  const add=(a,b,k=1)=>[a[0]+b[0]*k,a[1]+b[1]*k];
  function bezier(p0,p1,p2,p3,u){const v=1-u;return [0,1].map(i=>p0[i]*v*v*v+3*p1[i]*v*v*u+3*p2[i]*v*u*u+p3[i]*u*u*u);}
  function frame(){
    const {start,seat,face}=s.points,len=dist(seat,face)||1,fw=[(face[0]-seat[0])/len,(face[1]-seat[1])/len];
    const away=dist(start,seat)||1,from=s.begin==='sit'?add(start,[(seat[0]-start[0])/away,(seat[1]-start[1])/away],.46):start;
    return {start:from,stand:s.end==='stand'?seat:add(seat,fw,.46),fw,side:[-fw[1],fw[0]]};
  }
  function defaultCurve(){
    const {start,stand,fw,side}=frame(),lerp=k=>[start[0]+(stand[0]-start[0])*k,start[1]+(stand[1]-start[1])*k];
    const lateral=(start[0]-stand[0])*side[0]+(start[1]-stand[1])*side[1],clear=s.end==='stand'?0:Math.min(Math.abs(lateral)*.49,.83);
    return [start,add(lerp(1/3),fw,clear),add(lerp(2/3),fw,clear*.87),stand];
  }
  const viaCurve=v=>{const {start,stand}=frame(),c=[(8*v[0]-start[0]-stand[0])/6,(8*v[1]-start[1]-stand[1])/6];return [start,c,c,stand];};
  const sample=(curve,n=60)=>Array.from({length:n+1},(_,k)=>bezier(...curve,k/n));
  // Body clearance: a point is open floor when nothing within 0.15 m stands higher than 15 cm.
  // When the walk is done (seated, or stopped and turned): getting up first takes about a second and a half.
  const speed=()=>(PACES.find(p=>p[0]===s.pace)||PACES[1])[1];
  // The take is the shortest 5+17k frames that holds the asked seconds (blender-actors.mjs takeFrames).
  // The video model makes no fewer than 124 frames (5.2 s): a shorter cut is filmed at that length and trimmed in the edit.
  function takeSeconds(){const most=Math.floor((MAX_SECONDS*24-5)/17)*17+5,want=Math.round(Math.max(2,s.seconds)*24);let f=124;while(f<want&&f+17<=most)f+=17;return f/24;}
  function walkTime(d){return (s.begin==='sit'?1.9:0)+(s.end==='stand'?.6:1.4)+d/speed();}
  function doneAt(d){return Math.min(takeSeconds()-.4,Math.max(s.end==='stand'?1.2:Math.min(3,takeSeconds()-.4),walkTime(d)));}
  function walkable(p){for(const dx of [-.15,0,.15])for(const dy of [-.15,0,.15]){const h=heightAt([p[0]+dx,p[1]+dy]);if(h===null||h>.15)return false;}return true;}
  function clear(points){const end=points.at(-1);return points.every(p=>dist(p,end)<.5||walkable(p));}
  const length=points=>points.slice(1).reduce((n,p,i)=>n+dist(p,points[i]),0);
  let routeKey='',routeMemo=null;
  function route(){
    const {start,seat,face}=s.points;if(!start||!seat||!face||!s.plan)return null;
    const key=JSON.stringify([start,seat,face,s.begin,s.end]);if(key===routeKey)return routeMemo;
    routeKey=key;
    const plain=sample(defaultCurve());
    if(clear(plain))return routeMemo={points:plain,via:null,ok:true};
    // Try via points on a 0.1 m lattice around the room, shortest clear walk first.
    const [x0,y0,x1,y1]=s.plan.bounds;let best=null;
    for(let x=x0+.15;x<x1;x+=.1)for(let y=y0+.15;y<y1;y+=.1){
      const v=[x,y];if(!walkable(v))continue;
      const points=sample(viaCurve(v),48),walk=length(points);
      if(walk>(best?.walk??Infinity)||walk>6)continue;
      if(clear(points))best={points,via:v,walk};
    }
    return routeMemo=best?{points:best.points,via:best.via.map(round),ok:true}:{points:plain,via:null,ok:false};
  }
  function cautions(){
    const r=route();if(!r||r.ok)return [];
    return [t('가구를 피해 갈 길을 찾지 못했어요. 배우가 가구를 통과해 보일 수 있으니 출발점을 옮겨 주세요.','No clear way around the furniture was found; the actor may pass through it. Move the start.')];
  }
  function notes(){const r=route();return r?.via?[t('가구를 피해 돌아가는 길로 걸어요.','The walk bends around the furniture.')]:[];}
  function performance(){
    const {start,seat,face}=s.points;
    const r=route(),d=r?length(r.points):dist(start,seat);
    const heading=Math.atan2(face[1]-seat[1],face[0]-seat[0])*180/Math.PI;
    const sitAt=doneAt(d);
    // The stand-in is a mannequin: expression and speech belong to the realization prompt.
    const out={actorId:standIn()?.id,setId:s.setId,begin:s.begin,end:s.end,start:start.map(round),...(s.end==='stand'?{stop:seat.map(round)}:{seat:[...seat.map(round),round(heightAt(seat))]}),...(s.begin==='sit'?{startSeat:[...start.map(round),round(heightAt(start))]}:{}),heading:round(heading),sitAt:round(sitAt),seconds:s.seconds,...(s.wideCamera?{camera:s.wideCamera}:{}),look:'mannequin',height:s.heightCm/100,...(s.characterId?{characterId:s.characterId}:{}),...(s.characterId&&s.outfitId?{outfitId:s.outfitId}:{})};
    if(r?.via)out.via=r.via;
    const follow={...(s.followAngle!=='auto'?{angle:Number(s.followAngle)}:{}),...(s.followHeight!=='chest'?{height:s.followHeight}:{}),...(s.followDistance!=='normal'?{distance:s.followDistance==='near'?1.4:3}:{})};
    if(Object.keys(follow).length)out.follow=follow;
    if(s.partner.on&&s.points.partner)out.partner={at:s.points.partner.map(round),pose:s.partner.pose,...(partnerMoves()&&s.points.partnerTo?{walk:{to:s.points.partnerTo.map(round),from:s.partner.from,until:s.partner.until,...(s.partner.move==='back'?{backward:true}:{})}}:{}),height:s.partner.heightCm/100,...(s.partner.characterId?{characterId:s.partner.characterId}:{}),...(s.partner.characterId&&s.partner.outfitId?{outfitId:s.partner.outfitId}:{})};
    return out;
  }
  const round=n=>Math.round(n*100)/100;
  // Round the person from the way he faces at the end: 0 his face, 90 his left, -90 his right, 180 his back.
  const FOLLOW_ANGLES=[['auto','자동','Auto'],['20','앞에서','In front'],['75','인물 왼쪽','His left'],['-75','인물 오른쪽','His right'],['165','뒤에서','Behind']];
  const partnerMoves=()=>s.partner.on&&s.partner.pose==='stand'&&s.partner.move!=='still';
  const next=()=>!s.points.start?'start':!s.points.seat?'seat':!s.points.face?'face':s.partner.on&&!s.points.partner?'partner':partnerMoves()&&!s.points.partnerTo?'partnerTo':null;
  // A second person needs a character: the realization draws them from its picture.
  const ready=()=>Boolean(s.setId&&standIn()&&s.heightCm>=150&&s.heightCm<=212&&s.plan&&!next()&&!checks().length&&(!s.partner.on||s.partner.characterId&&s.partner.heightCm>=150&&s.partner.heightCm<=212));

  // ---------- render ----------
  function option(item,on,attr){
    return '<button type="button" class="sh-opt'+(on?' is-on':'')+'" '+attr+'="'+e(item.id)+'"><span class="sh-opt-img"'+(thumbFor(item)?' style="background-image:url(&quot;'+thumbFor(item)+'&quot;)"':'')+'></span><span><strong>'+e(item.name)+'</strong></span></button>';
  }
  function planView(){
    if(!s.setId)return '<div class="sh-plan is-empty">'+e(t('장소를 먼저 골라 주세요.','Choose a place first.'))+'</div>';
    if(s.planState!=='ready')return '<div class="sh-plan is-empty">'+e(s.planState==='error'?s.error:t('블렌더로 평면도를 그리는 중… (처음 한 번만, 보통 10초 안쪽)','Drawing the plan in Blender… (once per place, usually under 10 seconds)'))+'</div>';
    const [w,h]=P().image,{start,seat,face}=s.points;
    const pin=(p,label,cls)=>{const [x,y]=toImage(p);return '<g class="sh-pin '+cls+'"><circle cx="'+x+'" cy="'+y+'" r="11"/><text x="'+(x+16)+'" y="'+(y-14)+'">'+e(label)+'</text></g>';};
    let marks='';
    const r=route();
    if(r)marks+='<polyline class="sh-path'+(r.ok?'':' is-blocked')+'" points="'+[...r.points,seat].map(p=>toImage(p).join(',')).join(' ')+'"/>';
    else if(start&&seat){const a=toImage(start),b=toImage(seat);marks+='<line class="sh-path" x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'"/>';}
    if(seat&&face){const a=toImage(seat),b=toImage(face);marks+='<line class="sh-face" x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'" marker-end="url(#sh-arrow)"/>';}
    if(start)marks+=pin(start,s.begin==='sit'?t('일어나기','Get up'):t('출발','Start'),'is-start');
    if(seat)marks+=pin(seat,s.end==='stand'?t('멈춰 서기','Stop'):t('앉기','Sit'),'is-seat');
    if(s.partner.on&&s.points.partner)marks+=pin(s.points.partner,t('함께','With'),'is-partner');
    if(partnerMoves()&&s.points.partnerTo)marks+=pin(s.points.partnerTo,s.partner.move==='back'?t('뒷걸음 끝','Backs to'):t('함께 · 도착','With · to'),'is-partner');
    const step=next(),hint={start:s.begin==='sit'?t('① 배우가 앉아 있다 일어날 의자나 소파를 클릭하세요','① Click the chair or sofa the actor gets up from'):t('① 배우가 출발할 바닥을 클릭하세요','① Click the floor where the actor starts'),seat:s.end==='stand'?t('② 걸어가서 멈춰 설 바닥을 클릭하세요','② Click the floor where the actor stops'):t('② 앉을 의자나 소파를 클릭하세요','② Click the chair or sofa to sit on'),face:s.end==='stand'?t('③ 멈춰 서서 바라볼 쪽을 클릭하세요','③ Click where the actor faces when stopped'):t('③ 앉아서 바라볼 쪽을 클릭하세요','③ Click where the seated actor faces'),partnerTo:t('⑤ 함께 있는 사람이 '+(s.partner.move==='back'?'뒷걸음질로 물러설':'걸어갈')+' 바닥을 클릭하세요','⑤ Click the floor the second person '+(s.partner.move==='back'?'backs away to':'walks to')),partner:s.partner.pose==='stand'?t('④ 함께 있는 사람이 서 있을 바닥을 클릭하세요','④ Click the floor where the second person stands'):t('④ 함께 있는 사람이 앉아 있을 의자나 소파를 클릭하세요','④ Click the chair or sofa where the second person sits')}[step]||t('동선이 정해졌어요. 다시 찍으려면 지우기를 누르세요.','Blocking set. Use Clear to start over.');
    return '<div class="sh-plan"><div class="sh-plan-frame"><div class="sh-plan-box" style="--r:'+(w/h)+'"><img alt="" src="'+e(fileUrl(s.setId,'plan.png'))+'">'+
      '<svg viewBox="0 0 '+w+' '+h+'" data-plan-click><defs><marker id="sh-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>'+marks+'</svg></div></div>'+
      '<div class="sh-plan-bar"><span class="sh-hint">'+e(hint)+'</span><button type="button" class="button" data-shoot="clear"'+(start?'':' disabled')+'>'+t('지우기','Clear')+'</button></div></div>';
  }
  function render(places,actors){
    s.presets=actors;
    const problems=s.plan?checks():[];
    const walk=route(),d=walk?length(walk.points):s.points.start&&s.points.seat?dist(s.points.start,s.points.seat):0;
    const chip=(name,value,label)=>'<button type="button" class="ss-chip'+(s[name]===value?' is-on':'')+'" data-shoot-'+name+'="'+e(value)+'">'+e(label)+'</button>';
    return '<div class="ss-detail-head"><button type="button" class="ss-back" data-act="back">← '+t('세트장','Set studio')+'</button><h2>'+t('새 촬영','New shoot')+'</h2><span class="ss-grow"></span></div>'+
      '<div class="sh"><div class="sh-steps">'+
        '<section><h3><b>1</b>'+t('어디서','Where')+'</h3><div class="sh-opts">'+(places.length?places.map(p=>option(p,p.id===s.setId,'data-shoot-set')).join(''):'<p class="ss-empty">'+t('준비된 장소가 없어요.','No finished places.')+'</p>')+'</div></section>'+
        '<section><h3><b>2</b>'+t('누가','Who')+'</h3>'+castView()+'</section>'+
        '<section><h3><b>+</b>'+t('함께 있는 사람','Also there')+'</h3>'+partnerView()+'</section>'+
        '<section><h3><b>3</b>'+t('동선','Blocking')+'</h3><div class="rz-chips">'+chip('begin','stand',t('서서 시작','Begin standing'))+chip('begin','sit',t('앉아 있다 일어나기','Get up from a seat'))+'</div><div class="rz-chips">'+chip('end','sit',t('앉으며 끝','End seated'))+chip('end','stand',t('멈춰 서며 끝','End standing'))+'</div>'+
          '<div class="sh-cast-row"><span>'+t('걷는 속도','Pace')+'</span><div class="rz-chips">'+PACES.map(([v,,ko,en])=>chip('pace',v,t(ko,en))).join('')+'</div></div>'+
          '<div class="sh-cast-row"><span>'+t('촬영 길이','Length')+'</span><label class="sh-height"><input type="number" min="2" max="'+MAX_SECONDS+'" step="0.5" data-shoot-seconds value="'+s.seconds+'"> '+t('초 (최대 ','s (at most ')+MAX_SECONDS+t('초)',' s)')+'</label></div>'+(s.seconds<5.2?'<p class="sh-note">'+e(t('영상은 가장 짧은 5.2초로 만들고, 편집에서 '+s.seconds+'초로 잘라 써요.','The video is made at its shortest, 5.2 s, and cut to '+s.seconds+' s in the edit.'))+'</p>':'')+'<p class="sh-note">'+e(t('오른쪽 평면도에서 '+(s.begin==='sit'?'일어날 자리':'출발')+' → '+(s.end==='stand'?'멈출 곳':'앉을 곳')+' → 바라볼 쪽 순서로 클릭해요. 일어나기·걷기·돌기·앉기 동작은 실제 모션 캡처로 자동으로 이어져요.','Click '+(s.begin==='sit'?'the seat to get up from':'start')+' → '+(s.end==='stand'?'the stop':'seat')+' → facing on the plan. Getting up, walking, turning and sitting come from real motion capture.'))+'</p>'+
          (d?'<p class="sh-note">'+e(t('걷는 거리 '+d.toFixed(1)+'m · 약 '+Math.round(doneAt(d))+(s.end==='stand'?'초에 멈춰 서요':'초에 앉아요'),'Walk '+d.toFixed(1)+' m · '+(s.end==='stand'?'stops':'sits')+' at about '+Math.round(doneAt(d))+' s'))+'</p>':'')+
          problems.map(p=>'<p class="ss-error">'+e(p)+'</p>').join('')+(s.plan?cautions():[]).map(p=>'<p class="sh-caution">'+e(p)+'</p>').join('')+(s.plan?notes():[]).map(p=>'<p class="sh-note sh-ok">'+e(p)+'</p>').join('')+'</section>'+
        '<section><h3><b>4</b>'+t('카메라','Cameras')+'</h3><p class="sh-note">'+e(t('방 전체를 고정해서 찍는 와이드와, 걷는 사람 곁에 붙어 같이 움직이는 따라가기(트래킹) 2대예요. 와이드는 세트의 무대 카메라를 고르면 그 자리에서 찍고(장소 사진과 맞아요), 자동이면 동선에 맞춰 자리를 잡아요. 따라가기 카메라의 자리는 컷에 맞게 고르고, 자동이면 벽이나 다른 사람에 가리지 않는 쪽을 찾아요.','A fixed wide camera for the whole room and a follow (tracking) camera that moves alongside the walker. Pick one of the set\'s stage cameras for the wide (it lines up with the place pictures), or auto places it from the walk. Choose where the follow camera stands for the cut; on auto it finds a side no wall or other person blocks.'))+'</p>'+
          (s.stageCameras?.length?'<div class="sh-cast-row"><span>'+t('와이드','Wide')+'</span><div class="rz-chips">'+chip('wideCamera','',t('자동','Auto'))+s.stageCameras.map(n=>chip('wideCamera',n,n)).join('')+'</div></div>':'')+
          '<div class="sh-cast-row"><span>'+t('따라가기 방향','Follow from')+'</span><div class="rz-chips">'+FOLLOW_ANGLES.map(([v,ko,en])=>chip('followAngle',v,t(ko,en))).join('')+'</div></div>'+
          '<div class="sh-cast-row"><span>'+t('높이','Height')+'</span><div class="rz-chips">'+chip('followHeight','low',t('낮게','Low'))+chip('followHeight','chest',t('가슴','Chest'))+chip('followHeight','high',t('높게','High'))+'</div></div>'+
          '<div class="sh-cast-row"><span>'+t('거리','Distance')+'</span><div class="rz-chips">'+chip('followDistance','near',t('가깝게','Near'))+chip('followDistance','normal',t('보통','Normal'))+chip('followDistance','far',t('멀리','Far'))+'</div></div></section>'+
        '<label class="sh-name"><span>'+t('촬영 이름','Shoot name')+'</span><input data-shoot-name maxlength="80" value="'+e(s.name)+'" placeholder="'+e(t('예: 창가에서 소파로','e.g. Window to sofa'))+'"></label>'+
        (s.error&&s.planState!=='error'?'<p class="ss-error">'+e(s.error)+'</p>':'')+
        '<button type="button" class="button is-primary sh-go" data-shoot="film"'+(ready()&&s.name.trim()&&!s.sending?'':' disabled')+'>'+t('블렌더로 촬영','Film in Blender')+'</button>'+
      '</div>'+planView()+'</div>';
  }

  function castView(){
    const person=c=>'<button type="button" class="rz-char'+(c.id===s.characterId?' is-on':'')+'" data-shoot-character="'+e(c.id)+'">'+(c.canonical?.thumbnailUrl?'<img alt="" src="'+e(c.canonical.thumbnailUrl)+'">':'')+e(c.name)+'</button>';
    const people=s.characters===null?'<span class="ss-empty">'+t('불러오는 중…','Loading…')+'</span>':
      '<button type="button" class="rz-char'+(!s.characterId?' is-on':'')+'" data-shoot-character="">'+t('정하지 않음','Not yet')+'</button>'+s.characters.map(person).join('');
    const body=PHYSIQUES.map(([v,ko,en])=>{const ok=s.presets.some(a=>a.name===presetName(v));return '<button type="button" class="ss-chip'+(s.physique===v?' is-on':'')+'" data-shoot-physique="'+v+'"'+(ok?'':' disabled title="'+e(t('이 체형 마네킹을 준비하는 중이에요','This body type is still being prepared'))+'"')+'>'+e(t(ko,en))+'</button>';}).join('');
    return '<div class="sh-cast"><div class="sh-cast-row"><span>'+t('캐릭터','Character')+'</span><div class="rz-chips">'+people+'</div></div>'+outfitChips(s.characterId,s.outfitId,'data-shoot-outfit')+
      '<div class="sh-cast-row"><span>'+t('체형','Body')+'</span><div class="rz-chips">'+body+'</div></div>'+
      '<div class="sh-cast-row"><span>'+t('키','Height')+'</span><label class="sh-height"><input type="number" min="150" max="212" step="1" data-shoot-height value="'+s.heightCm+'"> cm</label></div>'+
      '<p class="sh-note">'+e(t('촬영에는 회색 마네킹이 서요. 캐릭터는 실사화할 때 사진으로 입혀지고, 고른 체형과 키는 이 캐릭터에 기억돼요.','A gray mannequin stands in for the shoot. The character is put on from pictures at realization; the body type and height are remembered for this character.'))+'</p></div>';
  }
  // The second person: who, seated or standing, height. Where comes from the plan (step ④).
  function partnerView(){
    const p=s.partner,chip=(on,attr,value,label)=>'<button type="button" class="ss-chip'+(on?' is-on':'')+'" '+attr+'="'+value+'">'+e(label)+'</button>';
    const toggle='<div class="rz-chips">'+chip(!p.on,'data-shoot-partner','off',t('없음','None'))+chip(p.on,'data-shoot-partner','on',t('한 명 더','One more person'))+'</div>';
    if(!p.on)return '<div class="sh-cast">'+toggle+'<p class="sh-note">'+e(t('걸어오는 사람 말고 한 명 더 둘 수 있어요. 앉아 있거나 서 있고, 서 있으면 걸어가거나 뒷걸음질로 물러설 수도 있어요.','Add one more person, seated or standing; standing, he can also walk or back away.'))+'</p></div>';
    const person=c=>'<button type="button" class="rz-char'+(c.id===p.characterId?' is-on':'')+'" data-shoot-partner-character="'+e(c.id)+'">'+(c.canonical?.thumbnailUrl?'<img alt="" src="'+e(c.canonical.thumbnailUrl)+'">':'')+e(c.name)+'</button>';
    const people=s.characters===null?'<span class="ss-empty">'+t('불러오는 중…','Loading…')+'</span>':s.characters.filter(c=>c.id!==s.characterId).map(person).join('');
    return '<div class="sh-cast">'+toggle+
      '<div class="sh-cast-row"><span>'+t('캐릭터','Character')+'</span><div class="rz-chips">'+people+'</div></div>'+
      outfitChips(p.characterId,p.outfitId,'data-shoot-partner-outfit')+
      '<div class="sh-cast-row"><span>'+t('자세','Pose')+'</span><div class="rz-chips">'+chip(p.pose==='sit','data-shoot-partner-pose','sit',t('앉아 있음','Seated'))+chip(p.pose==='stand','data-shoot-partner-pose','stand',t('서 있음','Standing'))+'</div></div>'+
      (p.pose==='stand'?'<div class="sh-cast-row"><span>'+t('움직임','Moves')+'</span><div class="rz-chips">'+chip(p.move==='still','data-shoot-partner-move','still',t('제자리','Stays'))+chip(p.move==='walk','data-shoot-partner-move','walk',t('걸어가기','Walks'))+chip(p.move==='back','data-shoot-partner-move','back',t('뒷걸음질','Backs away'))+'</div></div>'+
        (p.move!=='still'?'<div class="sh-cast-row"><span>'+t('언제','When')+'</span><label class="sh-height"><input type="number" min="0" max="7.5" step="0.5" data-shoot-partner-from value="'+p.from+'"> '+t('초부터','s to')+' <input type="number" min="0.5" max="8" step="0.5" data-shoot-partner-until value="'+p.until+'"> '+t('초까지','s')+'</label></div>':''):'')+
      '<div class="sh-cast-row"><span>'+t('키','Height')+'</span><label class="sh-height"><input type="number" min="150" max="212" step="1" data-shoot-partner-height value="'+p.heightCm+'"> cm</label></div>'+
      (!p.characterId?'<p class="sh-caution">'+e(t('함께 있는 사람의 캐릭터를 골라 주세요. 실사화할 때 그 사진으로 그려져요.','Choose the second person\'s character; the realization draws them from its picture.'))+'</p>':'')+
      '<p class="sh-note">'+e(t('촬영 안내 영상에는 회색 기둥이 하나 더, 그 자리에 가만히 서 있어요. 실사화는 화면 왼쪽·오른쪽 자리로 두 사람을 구분해요.','The blocking guide shows a second gray pillar standing still there; the realization tells the two apart by their side of the frame.'))+'</p></div>';
  }
  // ---------- events ----------
  function click(el,ev){
    if(el.dataset.shootSet!==undefined){s.setId=el.dataset.shootSet;s.points={};loadPlan();return true;}
    if(el.dataset.shootCharacter!==undefined){cast(el.dataset.shootCharacter);return true;}
    if(el.dataset.shootPhysique){s.physique=el.dataset.shootPhysique;if(s.characterId)remember(s.characterId,{physique:s.physique,heightCm:s.heightCm});s.requestId=crypto.randomUUID();repaint();return true;}
    if(el.dataset.shoot==='clear'){s.points={};s.requestId=crypto.randomUUID();repaint();return true;}
    if(el.dataset.shootBegin){s.begin=el.dataset.shootBegin;s.points={};s.requestId=crypto.randomUUID();repaint();return true;}
    for(const k of ['followAngle','followHeight','followDistance','pace','wideCamera']){const v=el.getAttribute('data-shoot-'+k.toLowerCase());if(v!==null){s[k]=v;s.requestId=crypto.randomUUID();repaint();return true;}}
    if(el.dataset.shootEnd){s.end=el.dataset.shootEnd;s.points={};s.requestId=crypto.randomUUID();repaint();return true;}
    if(el.dataset.shootPartner){s.partner.on=el.dataset.shootPartner==='on';if(!s.partner.on){delete s.points.partner;delete s.points.partnerTo;}s.requestId=crypto.randomUUID();repaint();return true;}
    if(el.dataset.shootOutfit!==undefined){s.outfitId=el.dataset.shootOutfit;s.requestId=crypto.randomUUID();repaint();return true;}
    if(el.dataset.shootPartnerOutfit!==undefined){s.partner.outfitId=el.dataset.shootPartnerOutfit;s.requestId=crypto.randomUUID();repaint();return true;}
    if(el.dataset.shootPartnerCharacter!==undefined){s.partner.characterId=el.dataset.shootPartnerCharacter;s.partner.outfitId='';loadOutfits(s.partner.characterId);const known=castMemory()[s.partner.characterId];if(known)s.partner.heightCm=known.heightCm;s.requestId=crypto.randomUUID();repaint();return true;}
    if(el.dataset.shootPartnerMove){s.partner.move=el.dataset.shootPartnerMove;delete s.points.partnerTo;s.requestId=crypto.randomUUID();repaint();return true;}
    if(el.dataset.shootPartnerPose){s.partner.pose=el.dataset.shootPartnerPose;delete s.points.partner;delete s.points.partnerTo;s.requestId=crypto.randomUUID();repaint();return true;}
    if(el.dataset.shoot==='film'){film();return true;}
    return false;
  }
  function planClick(svg,ev){
    if(!s.plan)return;
    const box=svg.getBoundingClientRect(),p=toWorld((ev.clientX-box.left)/box.width,(ev.clientY-box.top)/box.height);
    const step=next();if(!step)return;
    s.points[step]=p;s.requestId=crypto.randomUUID();repaint();
  }
  function input(target){
    if(target.matches('[data-shoot-height]')){const v=Math.round(Number(target.value));if(v>=150&&v<=212){s.heightCm=v;if(s.characterId)remember(s.characterId,{physique:s.physique,heightCm:v});s.requestId=crypto.randomUUID();}const go=target.closest('.sh')?.querySelector('[data-shoot="film"]');if(go)go.disabled=!(ready()&&s.name.trim()&&!s.sending);return true;}
    for(const k of ['from','until'])if(target.matches('[data-shoot-partner-'+k+']')){const v=Number(target.value);if(Number.isFinite(v)){s.partner[k]=v;s.requestId=crypto.randomUUID();repaint();}return true;}
    if(target.matches('[data-shoot-partner-height]')){const v=Math.round(Number(target.value));if(v>=150&&v<=212){s.partner.heightCm=v;s.requestId=crypto.randomUUID();}const go=target.closest('.sh')?.querySelector('[data-shoot="film"]');if(go)go.disabled=!(ready()&&s.name.trim()&&!s.sending);return true;}
    if(target.matches('[data-shoot-seconds]')){const v=Number(target.value);if(v>=2&&v<=MAX_SECONDS){s.seconds=v;s.requestId=crypto.randomUUID();repaint();}return true;}
    if(target.matches('[data-shoot-name]')){s.name=target.value;s.requestId=crypto.randomUUID();const go=target.closest('.sh')?.querySelector('[data-shoot="film"]');if(go)go.disabled=!(ready()&&s.name.trim()&&!s.sending);return true;}return false;}
  async function film(){
    if(!ready()||!s.name.trim()||s.sending)return;
    s.sending=true;s.error='';repaint();
    try{
      await api('/performances',signal,{requestId:s.requestId,name:s.name.trim().slice(0,80),performance:performance()});
      onFilmed(s.requestId);
    }catch(err){if(!signal.aborted){s.error=err.message;}}
    finally{s.sending=false;repaint();}
  }
  return {state:s,open,close,render,click,planClick,input};
}
