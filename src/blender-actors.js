export function actorTools({t,e,field,btn,opt}){
  const text=(key,v)=>'<input data-field="'+key+'" required maxlength="80" value="'+e(v)+'">';
  const numeric=(key,v,lo,hi,step)=>'<input data-field="'+key+'" type="number" required min="'+lo+'" max="'+hi+'" step="'+step+'" value="'+e(String(v))+'">';
  function form(draft,rows){
    const actor=draft.kind==='actor',pick=(fieldName,options)=>'<select data-field="'+fieldName+'" required>'+options.map(o=>opt(o.id,o.name,draft[fieldName])).join('')+'</select>';
    const actors=rows.filter(x=>x.category==='actor'&&x.state==='ready');
    const sets=rows.filter(x=>!['actor','actor-take'].includes(x.category)&&x.state==='ready');
    const f=(ko,en,k,lo,hi,step)=>field(t(ko,en),numeric(k,draft[k],lo,hi,step));
    return '<form data-plan><div class="bh-heading"><h2>'+t(actor?'3D 배우':'배우 촬영',actor?'3D actor':'Film a performance')+'</h2>'+btn('cancel',t('닫기','Close'))+'</div><div class="bh-fields">'+
      field(actor?t('배우 이름','Actor name'):t('테이크 이름','Take name'),text('name',draft.name))+
      (actor? f('키 (m)','Height (m)','height',1.5,2.12,.01)+f('체격','Build','build',-1,1,.01)+f('얼굴 폭','Face width','faceWidth',-1,1,.01)+f('턱 폭','Jaw width','jawWidth',-1,1,.01)+field(t('운동복 색상','Training kit'),'<select data-field="wardrobe">'+[['original',t('딥 페트롤','Deep petrol')],['slate',t('슬레이트','Slate')],['umber',t('엄버','Umber')]].map(([k,v])=>opt(k,v,draft.wardrobe)).join('')+'</select>'):
      field(t('저장한 배우','Saved actor'),pick('actorId',actors))+field(t('촬영 세트','Set'),pick('setId',sets))+f('마지막 시선 (좌우)','Final gaze','gaze',-1,1,.01)+f('마지막 미소','Final smile','smile',0,1,.01)+field(t('입 연기','Mouth performance'),'<select data-field="speech">'+opt('murmur',t('작게 중얼거리기','Murmur'),draft.speech)+opt('quiet',t('침묵','Silent'),draft.speech)+'</select>')+f('착석 시점 (초)','Seated contact (seconds)','sitAt',3.5,6.1,.01))+'</div>'+
      (actor?'':'<details class="bh-ai"><summary>'+t('동선과 좌석 좌표','Blocking and seat coordinates')+'</summary><p>'+t('Blender 바닥 기준 미터 단위입니다. 기본 좌표는 코너 살롱 창가 소파에 맞춰져 있습니다.','Metres in Blender world space. The initial marks fit the Corner Salon window sofa.')+'</p><div class="bh-fields">'+f('출발 X','Start X','startX',-500,500,.01)+f('출발 Y','Start Y','startY',-500,500,.01)+f('좌석 X','Seat X','seatX',-500,500,.01)+f('좌석 Y','Seat Y','seatY',-500,500,.01)+f('좌판 높이 (m)','Seat height (m)','seatZ',.2,.85,.001)+f('앉아서 보는 방향 (°)','Seated heading (°)','heading',-360,360,1)+'</div></details><details class="bh-ai"><summary>'+t('외부 얼굴 연기 가져오기 (선택)','Import facial performance (optional)')+'</summary><p>'+t('기본 연기에는 시선·눈 깜빡임·표정이 포함됩니다. ARKit 계수 JSON의 frames에는 frame과 weights를 넣습니다. CSV는 Frame 열과 표정 이름 열, 또는 Live Link Face의 Timecode를 사용합니다.','The take includes authored gaze, blinks and expression. JSON frames contain frame and weights. CSV accepts Frame or Live Link Face Timecode plus named channels.')+'</p><div class="bh-fields">'+field(t('파일','File'),'<input type="file" data-face-file accept=".json,.csv">')+f('CSV 초당 프레임','CSV frame rate','clipFps',1,120,1)+'</div>'+(draft.face?'<p>'+e(draft.clipName||t('이전 테이크의 얼굴 연기','Facial performance from the previous take'))+' · '+draft.face.frames.length+' '+t('샘플','samples')+'</p>'+btn('clear-face',t('기본 연기 사용','Use authored performance')):'')+'</details>')+
      ((!actor&&(!actors.length||!sets.length))?'<p role="status">'+t('촬영하려면 저장한 3D 배우 한 명과 세트 한 개가 필요합니다.','Save one 3D actor and one set to start filming.')+'</p>':'')+
      '<button class="bh-primary" type="submit" '+(!actor&&(!actors.length||!sets.length)?'disabled':'')+'>'+t(actor?'배우 만들기':'두 카메라로 8초 촬영',actor?'Create actor':'Film 8 seconds with two cameras')+'</button></form>';
  }
  function draftFor(take,current,rows){
    if(!take)return {kind:'actor',name:t('새 배우','New actor'),height:1.85,build:.55,faceWidth:.05,jawWidth:.27,wardrobe:'original'};
    const p=current?.interior==='actor-take'?current.author:{};
    const actor=rows.find(x=>x.category==='actor'&&x.state==='ready');
    const sets=rows.filter(x=>!['actor','actor-take'].includes(x.category)&&x.state==='ready');
    return {kind:'actor-take',name:(current?.interior==='actor-take'?current.plan.name.slice(0,62)+t(' · 재촬영',' · retake'):t('창가에서 소파로','From the window to the sofa')),
      actorId:p.actorId||(current?.interior==='actor'?current.id:actor?.id)||'',setId:p.setId||sets.find(x=>x.id===current?.id)?.id||sets[0]?.id||'',
      startX:p.start?.[0]??.55,startY:p.start?.[1]??5.88,seatX:p.seat?.[0]??1.16,seatY:p.seat?.[1]??4.00,seatZ:p.seat?.[2]??.402,heading:p.heading??0,sitAt:p.sitAt??5.45,clipFps:24,smile:p.smile??.2,gaze:p.gaze??.33,speech:p.speech??'murmur',face:p.face};
  }
  return {form,draftFor};
}
export function takePayload(d){
  return {actorId:d.actorId,setId:d.setId,start:[d.startX,d.startY],seat:[d.seatX,d.seatY,d.seatZ],heading:d.heading,sitAt:d.sitAt,smile:d.smile,gaze:d.gaze,speech:d.speech,...(d.face?{face:d.face}:{})};
}
export function readFaceClip(text,name,fps){
  text=text.replace(/^\uFEFF/,'').trim();
  if(!name.toLowerCase().endsWith('.csv'))return JSON.parse(text);
  const [first,...lines]=text.split(/\r?\n/),split=row=>row.split(',').map(cell=>cell.trim().replace(/^"|"$/g,''));
  const heads=split(first),time=heads.findIndex(s=>/^(timecode|frame)$/i.test(s));
  if(time<0)throw Error('CSV requires a Frame or Timecode column.');
  const cols=heads.map((s,i)=>[s.charAt(0).toLowerCase()+s.slice(1),i]).filter(([s])=>/^(eye(Blink|Look|Squint|Wide)|brow|cheek|noseSneer|jaw(Forward|Left|Right|Open)|mouth|tongueOut)/.test(s));
  if(!cols.length)throw Error('No ARKit coefficient columns.');
  let origin;
  const frames=lines.filter(Boolean).map(line=>{
    const row=split(line),stamp=row[time];let frame;
    if(stamp==null)throw Error('Incomplete CSV row.');
    if(heads[time].toLowerCase()==='timecode'){
      const m=/^(\d\d):(\d\d):(\d\d)[:;](\d+(?:\.\d+)?)$/.exec(stamp);
      if(!m)throw Error('Invalid timecode.');
      frame=Math.round((Number(m[1])*3600+Number(m[2])*60+Number(m[3]))*fps+Number(m[4]));
      origin??=frame;frame-=origin;
    }else frame=Number(stamp);
    const weights=Object.fromEntries(cols.map(([k,i])=>{if(!row[i]||!Number.isFinite(Number(row[i])))throw Error('Invalid '+k);return [k,Number(row[i])]}));
    return {frame,weights};
  });
  return {fps,frames};
}
