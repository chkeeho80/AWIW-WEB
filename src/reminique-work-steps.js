// Only an explicit user statement about a recognizable creative task can
// change its state. Keep the original wording for recall and normalize only
// the target used to compare two records.
const order={첫:1,한:1,두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10,열한:11,열두:12};
const ordinal='(?:'+Object.keys(order).join('|')+')';
const number='(?:제? ?[0-9]{1,3}(?: ?번째|번)?|'+ordinal+' ?번째|첫|마지막)';
const task='(?:'+number+' ?)?(?:장면|컷|오프닝|인트로|엔딩|배경|주인공|캐릭터|영상|음악|대사|자막|보컬|색감|조명|음성|내레이션|효과음|콘티|스토리보드|편집|이미지|녹음|믹싱)(?: ?(?:[0-9]{1,3}|장면|컷|편집|음악|작업|녹음|믹싱|디자인|색보정|조명|촬영|생성|제작|자막|대사|수정)){0,2}';
const named=new RegExp('^(?:내가 |우리 |이번에 |아까 |아까 정한 |전에 정한 |아까 말한 |보류한 |보류했던 |중단했던 )?('+task+')(?: ?(계획|일정))?(?:까지만|까지는|까지|만|은|는|을|를|이|가|부터)? *(.*)$');
const planned=new RegExp('^다음(?:에는|엔|에|은|으로는|으로) +('+task+')(?:을|를|부터|으로|로)? *(하자|진행하자|만들자|다듬자|수정하자|작업하자|넘어가자|해 보자|해보자|하기로 했어)$');
const english=/^(I finished|we completed|next,? let's (?:edit|make|work on|finish)|(?:I |we )?(?:cancelled|canceled|paused|resumed)|cancel|pause|resume) (?:the )?((?:opening|ending|scene|shot|clip|music|lighting|voiceover|subtitles|storyboard|dialogue|mix|color grade)(?: [0-9]{1,3}| music| edit)?)$/i;
const koNumber=new RegExp('^('+ordinal+')번째');
function step(type,task,verb='',plan=false){
  let key=task.toLowerCase().replace(/\s/g,'').replace(koNumber,(_,n)=>order[n])
    .replace(/^첫(?=장면|컷)/,'1').replace(/^제?(\d+)(?:번째|번)?/,(_,n)=>String(Number(n)))
    .replace(/^(장면|컷)(\d+)/,'$2$1').replace(/작업$/,'');
  let action='';
  if(/수정$|생성$|제작$/.test(key)){
    action=key.endsWith('수정')?'revise':'make';
    key=key.slice(0,-2);
  }else if(/수정|다듬| edit$/i.test(verb))action='revise';
  else if(/만들|생성|제작| make$/i.test(verb))action='make';
  return {type,task,key,action,plan};
}
export function workStep(text){
  if(typeof text!=='string'||text.length>100)return;
  const line=text.trim().replace(/[.!~ㅋㅎ ]+$/,'').replace(/\s+/g,' ');
  const next=planned.exec(line);
  if(next)return step('next',next[1],next[2]);
  const en=english.exec(line);
  if(en){
    const verb=en[1];
    const type=/^next/i.test(verb)?'next':/cancel/i.test(verb)?'cancelled':
      /pause/i.test(verb)?'pending':/resume/i.test(verb)?'resumed':'completed';
    return step(type,en[2],verb);
  }
  const match=named.exec(line);
  if(!match)return;
  const [,name,plan,verb]=match;
  if(/^(?:일단 |잠시 |다시 )?(?:(?:보류|중단|일시 ?중지)(?:야|하자|했어|할게|해 ?줘|해)|멈추자|멈췄어)(?:요)?$/.test(verb))
    return step('pending',name,verb,!!plan);
  if(/^(?:일단 )?(?:취소|철회)(?:야|했어|할게|하자|해|해 줘|해줘)(?:요)?$/.test(verb))
    return step('cancelled',name,verb,!!plan);
  if(plan)return;
  if(/^(?:아직 (?:안 끝났어|못 끝냈어|미완성이야)|완료(?:를|는)? 취소했어)(?:요)?$/.test(verb))
    return step('incomplete',name);
  if(/(?:작업|수정)$/.test(name)&&/^중(?:이야|이에요|입니다)?$/.test(verb))return step('resumed',name);
  if(/^(?:완료(?:했어|됐어)?|끝냈어|마쳤어|완성했어|다 했어|마무리했어|마무리해 놨어)(?:요)?$/.test(verb))
    return step('completed',name);
  if(/^(?:(?:다시 )?(?:재개(?:했어|하자|할게|해 줘)|(?:수정|진행|작업) 중(?:이야|이에요|입니다)?)|다시 (?:(?:시작|진행|작업|수정) ?)?(?:했어|하자|할게|해 ?줘)|다시 만들(?:자|었어))(?:요)?$/.test(verb))
    return step('resumed',name,verb);
}

export function stepLabel(type,L){
  switch(type){
    case 'completed':return L('완료','Done');
    case 'next':return L('다음','Next');
    case 'pending':return L('보류','On hold');
    case 'cancelled':return L('취소','Cancelled');
    case 'incomplete':return L('미완료','Unfinished');
    case 'resumed':return L('재개·진행','Resumed or in progress');
  }
}
