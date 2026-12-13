// The same light is used for the launcher, the conversation and the playback.
// Scrubbing and previews are purely visual and never send a learning event.
const names={
  curiosity:['호기심','Curiosity','궁금한 부분을 조금 더 파고들어.','I follow a detail that makes me curious.','한 가지 질문에 집중해.','I stick to the question.','민트빛 별이 멀리까지 돌아 나와.','A mint star traces a wider orbit.'],
  initiative:['적극성','Initiative','다음에 해 볼 일을 먼저 제안하곤 해.','I often offer a next step.','네가 이끄는 속도에 맞춰 가.','I let you set the pace.','푸른 별이 앞서 달리고 몸이 기울어.','A blue spark leads as I lean forward.'],
  adventure:['모험심','Adventure','가끔 엉뚱한 방법도 꺼내 봐.','I try unexpected approaches.','익숙한 방법부터 차근차근 짚어 봐.','I start with familiar approaches.','보랏빛 물결이 익숙한 모양을 벗어나.','Violet waves bend my outline.'],
  reflection:['사색','Reflection','지나간 선택도 다시 생각해 봐.','I think past choices over.','짧게 요점부터 말하는 편이야.','I get to the point.','빛이 넓게 퍼지고 천천히 흘러.','The light spreads out and slows down.'],
  play:['장난기','Playfulness','나도 슬슬 농담하는 재미가 붙었어.','I’m starting to enjoy joking along.','담백하고 진지하게 이야기해.','I keep the conversation straightforward.','살구빛 별 하나가 통통 튀어 올라.','An apricot spark bounces into orbit.'],
  candor:['주관','Conviction','내가 더 끌리는 쪽과 이유를 말해.','I say what draws me in and why.','한쪽을 고르기 전에 여러 방법을 펼쳐 봐.','I lay out different options.','빛의 양 끝이 길어지고 중심이 또렷해져.','My poles stretch and my core sharpens.'],
  warmth:['친밀감','Familiarity','한결 편한 말투로 이야기해.','I speak a little more casually.','예의를 갖춰 정중하게 이야기해.','I use a more formal tone.','중심에서 바깥으로 노을빛이 번져.','Sunset colors spread out from the core.'],
};
const greetings={
  curiosity:['오늘은 뭐가 제일 궁금해?','What are you curious about today?'],
  initiative:['같이 첫걸음부터 찾아볼까?','Shall we find a starting point?'],
  adventure:['오늘은 조금 엉뚱하게 가 볼까?','Shall we try an unexpected turn?'],
  reflection:['어떤 이야기를 더 들여다볼까?','What should we take a closer look at?'],
  play:['오늘은 무슨 재미난 일 꾸며 볼까?','What fun shall we dream up today?'],
  candor:['같이 골라 볼까?','Want a second opinion?'],
  warmth:['왔구나. 오늘은 어땠어?','Hey, how was your day?'],
};
const requests={
  curiosity:['궁금한 건 더 물어봐도 좋다고 했어.','You welcomed more questions.','질문을 줄여 달라고 했어.','You asked for fewer questions.'],
  initiative:['먼저 제안해 달라고 했어.','You invited suggestions.','네가 먼저 이끌겠다고 했어.','You wanted to take the lead.'],
  adventure:['색다른 방법을 반겼어.','You welcomed something unexpected.','익숙한 쪽으로 가자고 했어.','You asked to stay with a familiar approach.'],
  reflection:['조금 더 깊이 생각해 달라고 했어.','You asked me to think it through.','핵심만 짚어 달라고 했어.','You asked for the key points.'],
  play:['농담을 섞어도 좋다고 했어.','You welcomed a little humor.','진지하게 이야기하자고 했어.','You asked to keep it serious.'],
  candor:['내 생각이 궁금하다고 했어.','You invited my opinion.','한쪽을 고르지 말아 달라고 했어.','You asked for a neutral view.'],
  warmth:['좀 더 편하게 말해 달라고 했어.','You asked for a casual tone.','정중하게 말해 달라고 했어.','You asked for a formal tone.'],
};
const sources={
  shared:['서로 웃으며 농담을 주고받았어.','We shared a playful exchange.'],
  choice:['감상에서 마음에 든 표현을 골랐어.','I chose a treatment in an impression.'],
  contrast:['반대되는 표현에도 마음이 갔어.','An opposite choice appealed to me.'],
  question:['궁금증으로 이어진 작품을 만났어.','A work prompted a question.'],
  clue:['이 감상에서 예전 질문을 다시 꺼냈어.','I revisited a question with this work.'],
  review:['예전 제안과 결과를 돌아봤어.','I reflected on a proposal and its result.'],
};
function el(parent,tag,cls,text){
  const node=document.createElement(tag);node.className=cls;
  if(text)node.textContent=text;
  parent.append(node);return node;
}
function button(parent,caption,fn,cls=''){
  const b=el(parent,'button',cls,caption);
  b.type='button';b.onclick=fn;return b;
}

export function mountPersonality({shell,light,L,getLocale,back}){
  const box=shell.querySelector('#rmc-window'),panel=shell.querySelector('.rmc-personality');
  let model,active=false,serial=0,selected,preview=false,step,editing=false;
  const name=t=>L(...names[t.key]);
  const date=d=>new Date(d+'T12:00:00').toLocaleDateString(getLocale(),{month:'short',day:'numeric'});
  const now=()=>model?.active?Object.fromEntries(model.traits.map(t=>[t.key,t.light])):{};
  function greet(){
    const strongest=model?.active&&[...model.traits].filter(t=>t.lean>0&&t.override>=0)
      .sort((a,b)=>b.light-a.light)[0];
    const prefers=key=>model?.active&&model.traits.some(t=>t.key===key&&(t.override||t.lean)<0);
    box.querySelector('.rmc-hello h2').textContent=prefers('warmth')?L('편하게 말씀해 주세요.','How may I help?'):
      model?.active&&(model.quiet||prefers('curiosity')||prefers('initiative'))?L('여기서 듣고 있을게.','I’m here to listen.'):
      strongest?L(...greetings[strongest.key]):L('오늘은 무슨 생각 해?','What’s on your mind?');
  }
  function hide(){
    if(!active)return;
    active=false;preview=false;editing=false;
    panel.hidden=true;panel.replaceChildren();
    box.classList.remove('rmc-person-view');
    light.evolve(now());
  }
  function render(){
    panel.replaceChildren();panel.scrollTop=0;
    const head=el(panel,'div','rmc-person-head');
    const exit=button(head,L('‹ 대화로','‹ Chat'),back);
    el(head,'h2','',L('성격과 빛','Personality & light'));
    const toggle=button(head,editing?L('돌아가기','Back'):L('설정','Settings'),()=>{
      editing=!editing;preview=false;step=model.timeline.length+1;render();
      panel.querySelector('.rmc-person-head button:last-child').focus();
    });
    toggle.setAttribute('aria-expanded',String(editing));
    if(editing){
      light.evolve(now());
      const control=button(panel,L('성격과 빛 함께 키우기','Grow my personality and light'),()=>update({action:'toggle',enabled:!model.enabled,revision:model.revision}),'rmc-person-toggle');
      control.setAttribute('role','switch');control.setAttribute('aria-checked',String(model.enabled));
      el(panel,'p','',L('최근 90일 동안 성향마다 최대 일곱 날을 돌아봐. 적어도 사흘의 선택이 한쪽으로 모여야 평소 말투가 달라져. 오늘만 해 달라는 부탁은 오늘만 반영해.',
        'I consider up to seven days per trait in a 90-day window. It takes at least three consistent days to change my usual voice. Requests just for today expire at midnight.'));
      el(panel,'p','',L('내게 부탁한 말투와 함께 웃은 날을 날짜와 방향으로만 남겨. 작품 감상과 호기심, 다시 보니는 이 컴퓨터에서만 빛과 꿈에 참고해. 대화 AI에는 말투 지침만 보태.',
        'I keep dates and directions for style requests and shared humor. Impressions, curiosity and reflections shape light and dreams locally. Only general voice instructions are added for the chat AI.'));
      el(panel,'p','',L('먼저 말 거는 설정과 쉬는 시간은 그대로야. 성장을 끄면 기록을 보관하고 처음의 빛으로 쉬어.','Check-in settings and quiet times stay in force. Pausing preserves existing history and restores my original light.'));
      const reset=button(panel,L('처음부터 다시 자라기','Start over'),()=>{
        reset.hidden=true;
        const ask=el(panel,'div','rmc-person-reset');
        el(ask,'p','',L('성격 기록을 지우고 지금부터 다시 시작할까? 기존 작품과 감상, 꿈, 취향, 대화 기억은 남아.','Reset this history and grow from today? Works, impressions, dreams, taste and memories stay.'));
        button(ask,L('다시 시작','Reset'),()=>update({action:'reset',revision:model.revision}));
        button(ask,L('취소','Cancel'),()=>{ask.remove();reset.hidden=false;reset.focus();}).focus();
      },'rmc-person-reset');
      return;
    }
    const {timeline,traits}=model;
    if(!model.active){
      light.evolve({});
      el(panel,'h3','',L('지금은 처음의 빛으로 쉬고 있어.','I’m resting in my original form.'));
      el(panel,'p','',!model.enabled?L('설정에서 다시 켜면 이어서 자랄 수 있어.','Turn growth on in settings to resume.'):
        L('기억 기록과 자동 참고, 대화 기억, 선택 이유 기억과 반응에 맞춰 조절이 켜져 있어야 해.','Enable recording, automatic references, chat memory, reasons and adaptation to resume.'));
      return;
    }
    const last=timeline.length+1;
    const seek=el(panel,'div','rmc-person-seek');
    button(seek,L('처음','Start'),()=>jump(0));
    const slider=el(seek,'input','');
    slider.type='range';slider.min='0';slider.max=String(last);slider.value=String(step);
    slider.setAttribute('aria-label',L('기록에 따른 별빛의 변화','My light over time'));
    slider.oninput=()=>jump(Number(slider.value));
    button(seek,L('지금','Now'),()=>jump(last));
    const caption=el(panel,'small','rmc-person-date');caption.setAttribute('aria-live','polite');
    const choice=el(panel,'div','rmc-person-axis');
    const arrow=(dir,label)=>{
      const b=button(choice,dir<0?'‹':'›',()=>{
        const index=traits.findIndex(t=>t.key===selected);
        selected=traits[(index+dir+traits.length)%traits.length].key;
        step=last;refresh();
      });
      b.setAttribute('aria-label',label);return b;
    };
    arrow(-1,L('이전 성향','Previous trait'));
    const title=el(choice,'h3','');title.setAttribute('aria-live','polite');
    arrow(1,L('다음 성향','Next trait'));
    const description=el(panel,'p','rmc-person-line');description.setAttribute('aria-live','polite');
    const actions=el(panel,'div','rmc-person-actions');
    const tryIt=button(actions,'',()=>{step=last;preview=!preview;refresh();});
    const evidence=el(panel,'details','rmc-person-record');
    const summary=el(evidence,'summary','');
    const list=el(evidence,'div','');
    function jump(n){step=n;preview=false;refresh();}
    function refresh(){
      const t=traits.find(v=>v.key===selected)||traits[0],w=names[t.key];
      const explain=day=>day.side===0?L('서로 다른 방향을 부탁했어.','Requests went both ways.'):
        day.source==='request'?L(...requests[t.key].slice(day.side>0?0:2)):L(...sources[day.source]);
      const past=timeline[step-1],first=step===0,live=step===last;
      slider.value=String(step);slider.disabled=preview;
      const when=preview?L('미리 보기 · 기록에 남지 않아','Preview · not recorded'):first?L('처음 만난 빛','My first light'):
        live?L('지금의 빛','My light now'):date(past.date)+L('의 빛','');
      caption.textContent=when;slider.setAttribute('aria-valuetext',when);
      light.evolve(preview?{[t.key]:1}:first?{}:live?now():past.light);
      title.textContent=name(t);
      const side=t.override||t.lean;
      let line=side?L(...w.slice(side>0?2:4)):t.days.length?
        L('아직은 한쪽으로 기울지 않았어.','I’m still finding my way.'):L('앞으로 함께 겪을 일들이 궁금해.','I wonder what we’ll discover together.');
      if(t.override)line=L('오늘만 이렇게 할게. ','Just for today. ')+line;
      else if(t.previous)line=L('예전과 달라졌어. ','I’ve changed. ')+line;
      if(preview)line=L(...w.slice(6));
      else if(first)line=L('아무 경험도 더해지기 전의 모습이야.','This is where I started.');
      else if(!live){
        const event=t.days.find(d=>d.date===past.date);
        line=event?explain(event):past.light[t.key]?L('이날까지의 경험이 빛에 담겨 있어.','This light reflects the days up to this point.'):L('이때는 아직 이 빛이 희미했어.','This part of my light was still faint.');
      }
      description.textContent=line;
      tryIt.textContent=preview?L('지금의 빛으로','Return to now'):L('이 성향이 자라면?','Preview this trait');
      tryIt.setAttribute('aria-pressed',String(preview));
      summary.textContent=L('지금까지의 기록','History')+(t.days.length?' · '+t.days.length+L('일','d'):'');
      list.replaceChildren();
      if(!t.days.length)el(list,'p','',L('이 성향으로 남긴 날은 아직 없어.','No days recorded for this trait yet.'));
      for(const day of [...t.days].reverse()){
        const row=el(list,'div','');
        el(row,'time','',date(day.date));
        el(row,'span','',explain(day));
      }
    }
    refresh();exit.focus({preventScroll:true});
  }
  async function update(body={action:'read'}){
    const id=++serial;
    try{
      const res=await fetch('/api/reminique/personality',{method:'POST',cache:'no-store',
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
      if(!res.ok)throw new Error();
      const next=await res.json();
      if(id!==serial)return;
      model=next;greet();
      if(!active){light.evolve(now());return;}
      selected??=[...model.traits].sort((a,b)=>Number(!!b.override)-Number(!!a.override)||Math.abs(b.light)-Math.abs(a.light))[0].key;
      step=model.timeline.length+1;preview=false;
      if(body.action==='reset')editing=false;
      render();
    }catch{
      if(id!==serial)return;
      model=null;greet();light.evolve({});
      if(!active)return;
      panel.replaceChildren();
      el(panel,'p','',L('기록을 다시 확인해 줘.','Please refresh the record.'));
      button(panel,L('다시 보기','Retry'),()=>update());button(panel,L('대화로','Chat'),back);
    }
  }
  function show(){
    active=true;selected=null;editing=preview=false;
    box.classList.add('rmc-person-view','rmc-customizing');
    shell.querySelector('[data-options]').setAttribute('aria-expanded','true');
    panel.hidden=false;panel.textContent=L('빛을 모으고 있어.','Gathering light…');
    void update();
  }
  const sync=()=>{if(!active&&!document.hidden)void update();};
  window.setTimeout(()=>{if(!serial&&!shell.querySelector('.rmc-star').hidden)sync();},4500);
  window.addEventListener('pageshow',e=>{if(e.persisted)sync();});
  document.addEventListener('visibilitychange',sync);
  function sparkle(){if(model?.active&&!model.quiet)light.sparkle();}
  return {show,hide,sync,greet,sparkle};
}
