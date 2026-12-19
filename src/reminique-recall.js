import { stepLabel } from '../shared/reminique-work-steps.js';
// This panel only uses the companion's local journal. Navigating or reading
// a memory does not count as another use.
export function recallIntent(line){
  const text=line.replace(/[?？!ㅋㅎ~ ]+$/,'');
  if(/^(?:(?:요즘|지금|너한테|너는)\s*){0,2}(?:(?:어떤|무슨)\s*기억이\s*(?:제일|가장)?\s*(?:선명해|또렷해|먼저\s*떠올라|기억에\s*남아)|(?:제일|가장)?\s*(?:선명한|또렷한|떠오르는|중요한)\s*기억(?:을|이)?\s*(?:뭐야|보여\s*줘|있어|알려\s*줘)?|뭐가\s*(?:제일|가장)?\s*기억에\s*남아|what stands out in your memory|show (?:my |your )?(?:strongest|vivid) memories)$/i.test(text))
    return {action:'recall'};
  if(/^(?:(?:요즘\s*)?(?:희미해진|희미한|흐릿해진|흐려진|잠든|쉬는|쉬고 있는)\s*기억(?:을|이)?\s*(?:보여\s*줘|있어|뭐야|알려\s*줘)?|show (?:my |your )?(?:faded|resting) memories)$/i.test(text))
    return {action:'recall',resting:true};
}

export const byRecall=(a,b)=>(b.recall?.rank??1000)-(a.recall?.rank??1000)||
  (b.recall?.lastAt??b.at)-(a.recall?.lastAt??a.at);
export const resting=row=>row.recall?.level==='rest'||row.recall?.level==='faint';
export function recallLabel(level,L){
  return {
    clear:L('선명한 기억','Vivid'),
    near:L('가까운 기억','Within reach'),
    held:L('먼저 떠올릴 기억','Kept close'),
    faint:L('희미해진 기억','Faded'),
    rest:L('쉬는 기억','Resting'),
  }[level];
}
export function renderRecall({panel,info,view,L,getLocale,element,button,close,save,insert}){
  const root=element(panel,'div','','rmc-recall');
  panel.scrollTop=0;
  const header=element(root,'div','','rmc-recall-head');
  const exit=button(header,view.chat?L('‹ 대화로','‹ Chat'):L('‹ 기록으로','‹ Journal'),close);
  element(header,'strong',view.resting?L('쉬는 기억','Resting memories'):L('떠오르는 기억','What stands out'));
  const count=element(header,'small');
  const rows=info.memories.filter(row=>row.recall&&!row.paused&&
    (!view.area||(!row.workKey&&row.area===view.area))&&(!view.resting||resting(row)||row.id===view.id)).sort(byRecall);
  if(!rows.length){
    const active=info.enabled&&info.automatic&&info.recording;
    element(root,'p',!active?L('지금은 기억이 꺼져 있어.','Memory is off.'):
      view.scope?.work&&!info.work?L('저장한 작품을 열고 다시 물어봐 줘.','Open a saved work and ask again.'):
      view.resting?L('여기서 쉬고 있는 기억은 아직 없어.','No memories are resting here yet.'):
      L('여기서는 아직 떠오르는 기억이 없어. “기억해 줘, 마지막 장면은 흑백으로”처럼 말을 걸어 봐.','No memories here yet. Try “Remember this, the last scene is in black and white.”'));
    exit.focus({preventScroll:true});return;
  }
  const orbit=element(root,'div','','rmc-recall-orbit');
  const nav=element(root,'div','','rmc-recall-nav');
  const prev=button(nav,'‹',()=>move(-1,prev));
  prev.setAttribute('aria-label',L('이전 기억','Previous memory'));
  const label=element(nav,'strong');
  const next=button(nav,'›',()=>move(1,next));
  next.setAttribute('aria-label',L('다음 기억','Next memory'));
  prev.disabled=next.disabled=rows.length===1;
  const body=element(root,'div','','rmc-recall-body');
  body.setAttribute('aria-live','polite');body.setAttribute('aria-atomic','true');
  const detail=element(root,'details');
  element(detail,'summary',L('기억이 흐려지는 기준','How memories fade'));
  element(detail,'p',L('한 번 남긴 보류는 30일, 메모는 60일, 결정은 90일 뒤부터 먼저 꺼내지 않아. 같은 문장을 다른 날 다시 남기거나 대화에 그대로 보내 답을 받으면 하루당 30일씩, 최대 180일 더 기억해.',
    'After 30 days for open choices, 60 for notes or 90 for decisions, I stop bringing them up. Saving or successfully sending the same line on another day adds 30 days, up to 180 extra days.'));
  element(detail,'p',L('읽기만 해도 기록은 그대로야. 희미해지거나 쉬는 기억도 별에 남아. 직접 찾아볼 수 있고, 새 꿈이나 제안에는 쓰지 않아.','Reading does not change anything. Faded and resting memories stay in the journal and are left out of new dreams and suggestions.'));
  let index=Math.max(0,rows.findIndex(row=>row.id===view.id));
  function move(dir,focus){
    index=(index+dir+rows.length)%rows.length;
    draw();
    (focus||orbit.querySelector('[aria-current]')).focus({preventScroll:true});
  }
  function draw(){
    const row=rows[index],{level,mode,days,lastAt}=row.recall;
    view.id=row.id;
    root.dataset.level=level;
    count.textContent=(index+1)+' / '+rows.length;
    label.textContent=recallLabel(level,L);
    orbit.replaceChildren();
    const size=Math.min(5,rows.length);
    const start=Math.max(0,Math.min(index-Math.floor(size/2),rows.length-size));
    rows.slice(start,start+size).forEach((item,k)=>{
      const offset=k-(size-1)/2;
      const point=button(orbit,'',()=>move(start+k-index),'rmc-recall-point');
      point.style.setProperty('--pos',String(offset));
      point.style.setProperty('--lift',String(offset*offset));
      point.dataset.level=item.recall.level;
      point.setAttribute('aria-label',recallLabel(item.recall.level,L)+' · '+item.text.slice(0,42));
      if(item===row)point.setAttribute('aria-current','true');
      element(point,'i');
    });
    body.replaceChildren();
    const kind=row.kind==='remedy'?L('방법에 대한 반응','Method feedback'):stepLabel(row.phase,L)??(row.kind==='pending'?L('보류','Open'):row.kind==='plan'?L('결정','Decision'):L('메모','Note'));
    const date=new Date(lastAt).toLocaleDateString(getLocale(),{year:'numeric',month:'short',day:'numeric'});
    element(body,'small',[info.work?.title,kind,date].filter(Boolean).join(' · '));
    element(body,'p',row.text,'rmc-recall-quote');
    const why=row.kind==='remedy'&&level==='held'?L('다시 권하지 않도록 계속 기억할게.','I’ll keep this in mind so I don’t suggest it again.'):
      level==='held'?L('네가 먼저 떠올려 달라고 한 기억이야.','You asked me to keep this one close.'):
      level==='rest'?L('다시 깨울 때까지 먼저 꺼내지 않을게.','I’ll leave this one alone until you bring it back.'):
      level==='faint'?L('한동안 다시 쓰지 않아 조용히 간직하고 있어.','We haven’t used this in a while. I still have it.'):
      days>1?L(days+'일에 걸쳐 다시 쓴 기억이야.','You used this on '+days+' different days.'):
      L('처음 남긴 날의 기억이야.','We have one day with this memory.');
    element(body,'p',why,'rmc-recall-why');
    const controls=element(body,'div','','rmc-recall-modes');
    for(const [choice,text] of [['hold',L('먼저 떠올리기','Keep close')],['auto',L('자동','Auto')],['rest',L('쉬게 하기','Let rest')]]){
      const control=button(controls,text,()=>{
        if(mode===choice||panel.getAttribute('aria-busy')==='true')return;
        save({action:'priority',revision:info.revision,id:row.id,mode:choice});
      });
      control.setAttribute('aria-pressed',String(choice===mode));
    }
    button(body,L('입력창에 넣기','Add to draft'),()=>insert(row.text,row.id));
  }
  draw();
  (view.changed?body.querySelector('[aria-pressed=true]'):exit).focus({preventScroll:true});
}
