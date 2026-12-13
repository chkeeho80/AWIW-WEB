// Creative prompts stay separate from the two verbatim pieces of evidence.
const themes={
  fade:['서서히 사라지는 끝','A slow fade','빛이 꺼지는 순간에 마지막 음도 함께 사라지면 어떨까?','What if the last note faded with the light?'],
  echo:['한 번 더 남는 흔적','A lingering echo','같은 장면을 한 박자 늦게, 조금 더 흐리게 겹쳐 볼까?','Try the same image again, a beat later and a little fainter.'],
  pulse:['깜빡이는 박자','A pulse','빛이 깜빡이는 박자에 맞춰 다음 장면을 열어 볼까?','What if the next cut followed the pulse of the light?'],
  pause:['잠깐의 고요','A quiet pause','가장 중요한 순간 직전에 한 박자를 비워 볼까?','Leave a beat of silence before the moment that matters.'],
  rain:['비가 남긴 리듬','The rhythm of rain','빗방울 하나가 떨어질 때마다 다른 장면을 비춰 보면 어때?','Could each falling drop reveal a different scene?'],
  sea:['밀려오는 물결','Rolling waves','파도가 밀려왔다 돌아가는 만큼 천천히 호흡을 잡아 볼까?','Let the timing follow the rise and retreat of a wave.'],
  dusk:['해가 지는 시간','At dusk','두 작품을 해가 지기 직전과 직후로 이어 볼까?','Place the two pieces on either side of sunset.'],
  moon:['달이 뜬 밤','Under the moon','두 장면에서 달의 위치만 그대로 두고 배경을 바꿔 볼까?','Keep the moon in place while the world around it changes.'],
  window:['창 너머의 풍경','Through a window','같은 창을 안팎에서 한 번씩 바라보면 어떨까?','What if you looked through the same window from both sides?'],
  piano:['피아노가 있는 자리','A piano returns','한쪽에서 멈춘 피아노 선율을 다른 쪽에서 이어 볼까?','Let one piece finish the piano phrase the other began.'],
  rim:['빛으로 그린 윤곽','Outlined in light','윤곽만 남는 순간에 두 장면을 바꿔 볼까?','Try a cut when only the outlines remain.'],
  warm:['따스한 빛','Warm light','같은 불빛이 두 공간을 비추는 것처럼 이어 보면 어때?','What if the same light reached both places?'],
  blur:['초점 밖의 풍경','Beyond the focus','흐릿한 배경에 초점이 맞을 때 다음 장면이 보이면 어떨까?','Bring the background into focus to reveal the next scene.'],
  contrast:['어둠 속의 대비','Light against dark','어두운 부분을 포개서 한 장면이 다른 장면으로 번지게 해 볼까?','Let the shadows meet and one scene dissolve into the next.'],
  soft:['부드러운 빛','Soft light','빛이 가장 부드러운 두 순간을 나란히 놓아 볼까?','Place the two moments of softest light side by side.'],
  close:['가까이 다가간 시선','A closer look','비슷한 구도로 가까이 다가간 뒤에야 장소를 보여 주면 어때?','Try matching close-ups before revealing the two settings.'],
};
const title=(theme,L)=>L(themes[theme][0],themes[theme][1]);
export const propose=(scope,language,signal,id)=>request({...scope,action:'propose',language,auto:!id,...(id?{id}:{})},signal);
export const discoverMeaning=(scope,language,auto,signal)=>request(auto&&scope?
  {...scope,action:'associateIdle',language}:{...scope,action:'discover',language,auto},signal);
export async function associationPreview(scope,L,signal){
  const data=await request({...scope,action:'association'},signal);
  if(data.count)return {hint:data.mayHint,title:data.title||title(data.theme,L)};
}
export async function request(body,signal){
  const response=await fetch('/api/reminique/connections',{signal,method:'POST',cache:'no-store',
    headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)});
  if(!response.ok)throw new Error(String(response.status));
  return response.json();
}

export async function previewConnections(button,L){
  try{
    const {items}=await request({action:'read'});
    if(items.length&&button.isConnected){
      const hint=document.createElement('span');
      hint.textContent=(items[0].meaning?.title||title(items[0].theme,L))+(items.length>1?'  +'+(items.length-1):'');
      button.append(hint);
    }
  }catch{/* The full view offers retry. */}
}

export function connectionPanel({panel,scope,resume,search,explore,returnTo,close,clear,L,button,add,art,time,current,inspect,proposal,insert}){
  let hidden=!!resume?.hidden,index=0,serial=0,task,notice;
  const scoped=!!(scope?.work||scope?.asset);
  if(proposal?.id)resume={id:proposal.id};
  const read=()=>request({...scope,action:hidden?'hidden':'browse'});
  const active=ticket=>current()&&ticket===serial;
  function head(){
    clear();
    const row=add(panel,'div','','rmc-dream-head rmc-review-head');
    button(row,L('‹ 이전','‹ Back'),()=>{task?.abort();returnTo();});
    const h=add(row,'h2',hidden?L('숨긴 연결','Hidden'):scope?.work||scope?.asset?L('이 작품에서 떠올랐어','This reminds me of…'):L('기억 사이','Connections'));
    h.tabIndex=-1;h.focus({preventScroll:true});
    return row;
  }
  function explain(text,retry=false){
    head();
    add(panel,'p',text,'rmc-link-empty');
    if(retry)button(panel,L('다시 보기','Try again'),()=>load(),'rmc-blue');
  }
  async function open(pair,side){
    task?.abort();
    const ticket=++serial;
    try{
      const data=await read();
      if(!active(ticket))return;
      const source=data.items.find(item=>item.id===pair.id)?.[side];
      if(!source)throw new Error('Changed');
      if(source.origin==='impression')return await inspect(source,{hidden,id:pair.id,proposal});
      const {kind,id}=source;
      const route=({canvas:'director/film',edit:'edit/video',character:'composer/character-studio'})[kind]||'composer/'+kind;
      const query=kind==='canvas'?'board':kind==='video'?'project':'work';
      close();location.hash=route+'?'+query+'='+encodeURIComponent(id);
    }catch{
      if(active(ticket))explain(L('지금은 이 연결을 확인할 수 없어.','This connection is no longer available.'),true);
    }
  }
  function tools(data){
    const row=add(panel,'div','','rmc-meaning');
    const action=button(row,L('의미로 찾기','Find by meaning'),()=>void start(),'rmc-meaning-find');
    const {automatic,revision}=data.meaning;
    const toggle=button(row,L('한가할 때','When idle'),async()=>{
      toggle.disabled=true;
      const ticket=++serial;
      try{
        await request({action:'automatic',revision,automatic:!automatic});
        if(active(ticket))void load();
      }catch{if(active(ticket))explain(L('설정을 새로 확인해 줘.','Check the settings again.'),true);}
    },'rmc-auto');
    toggle.setAttribute('role','switch');toggle.setAttribute('aria-checked',String(automatic));
    toggle.setAttribute('aria-label',L('한가할 때 로컬 AI로 의미가 닮은 두 작품 찾기','Find similar works with local AI while idle'));
    const status=add(panel,'p',notice||'','rmc-meaning-state');
    status.setAttribute('role','status');
    notice='';
    async function start(){
      if(task){task.abort();return;}
      const ticket=++serial;
      const run=task=new AbortController();
      row.classList.add('is-searching');
      if(!data.items.length){
        const motion=add(panel,'div','','rmc-meaning-motion');
        motion.setAttribute('aria-hidden','true');
        for(let i=0;i<3;i++)add(motion,'i');
      }
      toggle.disabled=true;
      action.textContent=L('멈추기','Stop');
      status.textContent=L('이 기기의 AI가 작품에 담긴 뜻을 살펴보고 있어…','Local AI is comparing details across works…');
      let outcome;
      try{outcome=await explore(run);}
      catch{outcome={result:run.signal.aborted?'stopped':'failed'};}
      if(!active(ticket))return;
      task=null;
      if(outcome.result==='found'){
        resume={id:outcome.id};
      }else{
        const messages={
          busy:L('다른 작업이 끝나면 다시 불러 줘.','Try again when the current task is done.'),
          stopped:L('탐색을 멈췄어.','Search stopped.'),
          changed:L('기록이 바뀌어서 새로 살펴봐야 해.','The records changed. Try again.'),
          unavailable:L('로컬 AI 설정에서 글을 읽을 모델을 준비해 줘.','Set up a text model in Local AI settings.'),
          empty:L('지금 비교할 수 있는 새 작품 쌍이 없어.','No new pair of works is available to compare.'),
          none:L('이번에 살펴본 기록에는 뚜렷한 공통점이 없었어.','I found no clear parallel in this group.'),
          unverified:L('두 원문에서 근거를 확인하지 못해 연결하지 않았어.','I couldn’t verify the match against both originals.'),
        };
        notice=messages[outcome.result]||L('지금은 비교를 마치지 못했어.','I couldn’t finish comparing these works.');
      }
      void load();
    }
    if(search){search=false;void start();}
  }
  async function imagine(pair){
    if(task)return;
    const run=task=new AbortController(),ticket=++serial;
    head();
    const sky=add(panel,'div','','rmc-meaning-motion');
    sky.setAttribute('aria-hidden','true');
    for(let i=0;i<3;i++)add(sky,'i');
    const line=add(panel,'p',L('두 기억을 엮어 보고 있어…','I’m weaving the two memories together…'),'rmc-link-empty');
    line.setAttribute('role','status');
    button(panel,L('멈추기','Stop'),()=>run.abort(),'rmc-blue');
    let outcome;
    try{outcome=await explore(run,pair.id);}
    catch{outcome={result:'failed'};}
    if(!active(ticket))return;
    task=null;
    if(run.signal.aborted)outcome={result:'stopped'};
    if(outcome.result==='ready'&&outcome.evidence===pair.evidence)proposal=outcome;
    else{
      const messages={
        stopped:L('제안을 멈췄어.','Stopped.'),
        rest:L('지금은 이 작품에 어울리는 기법을 잠시 쉬고 있어. 대화 설정의 제안 경험에서 바꿀 수 있어.','The available techniques are paused. Check Proposal history in Chat options.'),
        busy:L('다른 작업이 끝나면 다시 불러 줘.','Try again when the current task finishes.'),
        unavailable:L('로컬 AI 설정에서 글을 쓸 모델을 준비해 줘.','Set up a text model in Local AI settings.'),
        changed:L('기억이 달라져서 다시 살펴봤어.','The memories changed. I checked again.'),
      };
      notice=messages[outcome.result]||L('두 기억을 함께 담은 제안을 만들지 못했어.','I couldn’t ground an idea in both memories.');
    }
    resume={id:pair.id};
    void load();
  }
  function showIdea(body){
    const idea=proposal;
    const section=add(body,'div','','rmc-proposal');
    add(section,'small',idea.exercise?L('두 기억으로 해 보는 창작 연습','A creative exercise'):L('이렇게 해 볼까?','What if…'));
    add(section,'p',idea.idea).setAttribute('role','status');
    if(idea.echo){
      const {technique,count}=idea.echo;
      add(section,'div',L('‘'+technique[0]+'’ 얘기를 다른 연결에서도 나눴어 · '+count+'번',
        'We discussed '+technique[1]+' across '+count+' pairs.'),'rmc-echo');
    }
    const use=button(section,L('대화 초안에 담기','Add to chat draft'),async()=>{
      use.disabled=true;
      const ticket=++serial;
      try{
        const live=await read();
        if(!active(ticket))return;
        if(!live.items.some(p=>p.evidence===idea.evidence))throw new Error('Changed');
        insert(idea.idea,undefined,idea.receipt&&{receipt:idea.receipt,scope});
      }catch{
        if(active(ticket))explain(L('기억이 바뀌어 초안에 담지 않았어.','The memories changed, so I left your draft as it was.'),true);
      }
    },'rmc-blue');
    button(section,L('연결로 돌아가기','Back to pair'),()=>{proposal=null;void load();});
  }
  function draw(data,focus=0){
    task?.abort();task=null;
    const {items,hiddenCount}=data;
    const top=head();
    top.classList.add('rmc-link-head');
    if(!data.enabled)return explain(L('지금은 기억을 꺼낼 수 없어. 기록과 자동 참고, 대화 기억, 작업 종류 설정을 확인해 줘.','Check recording, automatic references, chat memory and medium settings.'));
    if(hidden||hiddenCount){
      button(top,hidden?L('연결로','Visible'):L('숨김 ','Hidden ')+hiddenCount,()=>{
        hidden=!hidden;index=0;void load();
      },'rmc-blue');
    }
    if(proposal?.id&&!items.some(p=>p.evidence===proposal.evidence)){
      proposal=null;notice=L('기억이 바뀌어 이전 제안을 접었어.','The memories changed, so I set that idea aside.');
    }
    if(!hidden&&!proposal?.id)tools(data);
    if(!items.length){
      if(task||panel.querySelector('.rmc-meaning-state')?.textContent)return;
      add(panel,'p',hiddenCount?L('지금은 숨겨 둔 연결만 있어.','All current connections are hidden.'):
        scope.work||scope.asset?L('아직 이 작품과 닮은 단서를 다른 작품에서 찾지 못했어.','No other work shares a detail I can point to yet.'):
        L('아직 두 작품에서 함께 짚을 만한 단서가 없어. 작품별 메모와 감상에 같은 빛이나 소리, 리듬이 남으면 여기에 보여 줄게.','I’ll show a connection when two work notes or observations share a detail like light, sound or rhythm.'),'rmc-link-empty');
      return;
    }
    index=Math.min(index,items.length-1);
    const pair=items[index];
    if(proposal?.request){proposal=null;void imagine(pair);return;}
    const inspired=proposal?.evidence===pair.evidence&&!!proposal?.idea;
    const body=add(panel,'div','','rmc-link-orbit');
    if(pair.meaning||inspired)body.classList.add('rmc-meaning-pair');
    const nav=add(body,'div','','rmc-link-nav');
    const step=(delta,label)=>{
      const b=button(nav,delta<0?'‹':'›',()=>{
        index=(index+delta+items.length)%items.length;
        draw(data,delta);
      });
      b.setAttribute('aria-label',label);
      b.disabled=inspired||items.length<2;
      if(focus===delta&&!b.disabled)b.focus({preventScroll:true});
    };
    step(-1,L('이전 연결','Previous connection'));
    const center=add(nav,'div');
    center.setAttribute('aria-live','polite');
    add(center,'h3',pair.meaning?.title||title(pair.theme,L));
    if(!inspired)add(center,'small',(index+1)+' / '+items.length);
    step(1,L('다음 연결','Next connection'));
    const path=add(body,'div','','rmc-link-path');
    path.innerHTML='<svg viewBox="0 0 200 64" preserveAspectRatio="none" aria-hidden="true"><path d="M0 32 Q54 4 100 32 T200 32 M0 32 Q54 60 100 32 T200 32"/><path d="M0 32 Q54 4 100 32 T200 32"/><path d="M200 32 Q146 4 100 32 T0 32"/></svg>';
    const quotes=add(body,'div','','rmc-link-quotes');
    for(const side of ['first','second']){
      const source=pair[side],seen=source.origin==='impression';
      const b=button(path,'',()=>void open(pair,side),'rmc-link-work');
      const orb=add(b,'span','','rmc-link-portrait');
      if(seen)art(orb,source);
      else orb.innerHTML='<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path d="M9 9Q9 6 12 6H24L31 13V31Q31 34 28 34H12Q9 34 9 31ZM24 6V13H31M14 17H25M14 22H22M14 27H19"/><path d="M29 20Q29 26 23 26Q29 26 29 32Q29 26 35 26Q29 26 29 20" fill="currentColor"/></svg>';
      const name=source.name;
      add(b,'span',name);
      b.title=L('열기 · ','Open · ')+name;
      b.setAttribute('aria-label',b.title);
      const quote=add(quotes,'div');
      const label=seen?L('감상','Observed'):source.origin==='plan'?L('결정','Plan'):L('메모','Note');
      const context=(scope.work||scope.asset)?(side==='first'?L('지금','Here'):L('기억','Memory'))+' · ':'';
      add(quote,'small',context+label+(Number.isFinite(source.time)?' '+time(source.time):''));
      const text=add(quote,'span',source.text.slice(0,source.start));
      add(text,'mark',source.text.slice(source.start,source.end));
      text.append(source.text.slice(source.end));
    }
    if(inspired){showIdea(body);return;}
    if(pair.meaning){
      const reason=add(body,'p','','rmc-link-idea rmc-interpretation');
      add(reason,'small',L('내가 찾은 의미','My reading'));
      reason.append(pair.meaning.reason);
    }else if(!scoped)add(body,'p',L(themes[pair.theme][2],themes[pair.theme][3]),'rmc-link-idea');
    if(scoped&&!hidden)button(body,L('이 두 기억으로 아이디어 내 줘','Suggest an idea from this pair'),()=>void imagine(pair),'rmc-inspire');
    const controls=add(body,'div','','rmc-link-actions');
    const help=add(controls,'details');
    add(help,'summary',L('어떻게 찾았어?','How did you find this?'));
    if(scoped)add(help,'p',L('제안 모드에서 질문과 자동 감상, 한가할 때가 켜져 있으면 잠시 쉴 때 이 기기의 AI가 아이디어를 먼저 건넬 수 있어. 초안에 담아도 보내거나 작품을 바꾸지는 않아.','With suggestions, questions, automatic impressions and When idle on, local AI may offer an idea during a pause. Adding it to a draft leaves your work unchanged and sends nothing.'));
    add(help,'p',L('작품별 메모와 결정, 감상한 장면과 소리에서 닮은 표현을 찾아 표시했어. 위의 두 작품을 눌러 확인할 수 있어. 연결을 숨겨도 원본과 취향은 그대로야.','I highlighted similar expressions in work notes, plans and observed images or sounds. Select a work to open it. Hiding a pair leaves your originals and taste unchanged.'));
    add(help,'p',L('의미로 찾기는 이 기기의 AI가 한 번에 최대 10개 작품의 짧은 기록을 비교해. 표시한 문구는 원문이고, 그 사이의 의미는 내 해석이야. 한가할 때를 켜 두면 자동 감상 후 새 기록이 있을 때 살펴봐.','Local AI compares short excerpts from up to ten works at a time. The highlights are original words. Their connection is my interpretation. When idle checks new records after automatic observation.'));
    button(controls,hidden?L('다시 보이기','Restore'):L('이 연결 숨기기','Hide this pair'),()=>void load(pair.id));
  }
  async function load(id){
    task?.abort();task=null;
    const ticket=++serial;
    head();
    if(!scope)return explain(L('먼저 비교할 저장 작품을 열어 줘.','Open a saved work first.'));
    add(panel,'p',L('두 작품을 살펴보고 있어…','Looking for shared details…'));
    try{
      if(id)await request({...scope,action:hidden?'restore':'hide',id});
      if(!active(ticket))return;
      let data=await read();
      if(!active(ticket))return;
      if(hidden&&!data.items.length){
        hidden=false;index=0;data=await read();
        if(!active(ticket))return;
      }
      if(resume){
        index=Math.max(0,data.items.findIndex(item=>item.id===resume.id));
        resume=null;
      }
      draw(data);
    }catch{
      if(active(ticket))explain(L('연결을 확인할 수 없어. 다시 살펴볼까?','I couldn’t check the connection. Try again?'),true);
    }
  }
  void load();
}
