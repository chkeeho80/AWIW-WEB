// Only an explicit user statement about a recognizable creative task can
// change its state. Keep the original wording for recall and normalize only
// the target used to compare two records.
const order={첫:1,한:1,두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10,열한:11,열두:12};
export const ordinal='(?:'+Object.keys(order).join('|')+')';
const number='(?:제? ?[0-9]{1,3}(?: ?번째|번)?|'+ordinal+' ?번째|첫|마지막)';
const task='(?:'+number+' ?)?(?:장면|컷|오프닝|인트로|엔딩|배경|주인공|인물|표정|캐릭터|영상|음악|대사|자막|보컬|반주|후렴|목소리|나레이션|색감|조명|음성|내레이션|효과음|콘티|스토리보드|편집|이미지|녹음|믹싱|예고편|포스터)(?: ?(?:[0-9]{1,3}|장면|컷|편집|음악|작업|녹음|믹싱|디자인|색보정|조명|촬영|생성|제작|자막|대사|수정)){0,2}';
const intro='(?:내가 |우리 |이번에 |아까 |아까 정한 |전에 정한 |아까 말한 |보류한 |보류했던 |중단했던 )?';
const named=new RegExp('^'+intro+'('+task+')(?: ?(계획|일정))?(까지만|까지는|까지|만|은|는|을|를|이|가|도|부터)? *(.*)$');
const planned=new RegExp('^다음(?:에는|엔|에|은|으로는|으로) +(?:(?:다시 )?(?:켜면|열면) +)?('+task+')(?:을|를|부터|으로|로)? *(하자|진행하자|만들자|다듬자|손보자|수정하자|작업하자|넣자|추가하자|편집하자|녹음하자|확인하자|넘어가자|해 보자|해보자|하기로 했어)$');
const english=/^(I finished|we completed|next,? let's (?:edit|make|work on|finish)|(?:I |we )?(?:cancelled|canceled|paused|resumed)|cancel|pause|resume) (?:the )?((?:opening|ending|scene|shot|clip|music|lighting|voiceover|subtitles|storyboard|dialogue|mix|color grade)(?: [0-9]{1,3}| music| edit)?)$/i;
const koNumber=new RegExp('^('+ordinal+')번째');
export function workTarget(line){
  const match=named.exec(line);
  if(match&&!match[2]&&!/^[이가]$/.test(match[3]))return {task:match[1],rest:match[4].replace(/^에서 */,'')};
}
// Keep the grammatical role when each member gets its own journal entry.
export function taskPhrase(name,particle){
  const pair=/[을를]/.test(particle)?'을를':/[은는]/.test(particle)?'은는':/[이가]/.test(particle)?'이가':'';
  if(!pair||!/[가-힣]$/.test(name))return name;
  return name+pair[(name.charCodeAt(name.length-1)-0xac00)%28?0:1];
}

// “자막 그리고 음악” joins names. “자막을 끝냈어 그리고 …” joins statements.
const andNames=new RegExp('('+task+'),? +그리고 +(?='+task+')','g');
export const joinTaskNames=text=>text.includes('그리고 ')?text.replace(andNames,'$1, '):text;
const member=new RegExp('^('+task+'|'+number+') *(과|와|이랑|랑|하고|및|,|·|도(?= +(?:'+task+'|'+number+'))|이나 |나 |또는 |혹은 ) *');
const numbered=new RegExp('^'+number+'$');
const lastUnit=new RegExp('^'+number+' *(장면|컷)$');
const start=new RegExp('^'+intro);
// Parse the names independently of the predicate. A malformed list (false)
// must not fall through to a single unnamed status.
export function taskClause(text){
  const statement=correctionText(text);
  let rest=statement.replace(start,'');
  const names=[];
  let part,also=false;
  while((part=member.exec(rest))){
    if(/이나|나 |또는|혹은/.test(part[2]))return false;
    names.push(part[1]);
    also||=part[2]==='도';
    rest=rest.slice(part[0].length);
  }
  const last=named.exec(rest);
  if(!last||!rest.startsWith(last[1])||last[2]||/까지|부터/.test(last[3]))return names.length?false:undefined;
  const verb=last[4];
  if(also&&last[3]!=='도')return false;
  // “4번과 5번 장면” shares the final unit. Never infer a missing unit.
  const unit=lastUnit.exec(last[1])?.[1];
  for(const [i,name] of names.entries()){
    if(!numbered.test(name))continue;
    if(!unit)return false;
    names[i]=name+' '+unit;
  }
  names.push(last[1]);
  return {names,verb,particle:last[3],prefix:text.slice(0,text.length-statement.length)};
}

export function taskStatements({names,particle,prefix,verb}){
  const all=/^(둘 ?다|모두|전부|다) (.+)$/.exec(verb);
  if(all){
    // “Not all completed” doesn't identify which ones remain.
    if((all[1].startsWith('둘')&&names.length!==2)||/아니|하진|하지는|않았/.test(verb))return [];
    if(!/^다 (?:했어|됐어)/.test(verb))verb=all[2].replace(/^다 (?=완료|끝냈|마쳤)/,'');
  }
  return names.map(name=>prefix+(names.length===1&&particle==='만'?name+'만':taskPhrase(name,particle))+' '+verb);
}

export function step(type,task,verb='',plan=false){
  let key=task.toLowerCase().replace(/\s/g,'').replace(koNumber,(_,n)=>order[n])
    .replace(/^첫(?=장면|컷)/,'1').replace(/^제?(\d+)(?:번째|번)?/,(_,n)=>String(Number(n)))
    .replace(/^(장면|컷)(\d+)/,'$2$1').replace(/작업$/,'');
  let action='';
  if(/수정$|생성$|제작$/.test(key)){
    action=key.endsWith('수정')?'revise':'make';
    key=key.slice(0,-2);
  }else if(/수정|다듬|손보| edit$/i.test(verb))action='revise';
  else if(/만들|생성|제작| make$/i.test(verb))action='make';
  else if(/넣|추가/.test(verb))action='insert';
  // Checking or recording a target does not complete its planned edit.
  if(/확인/.test(verb))action='check';
  else if(/녹음/.test(verb))action='record';
  else if(/편집/.test(verb))action='edit';
  else if(/촬영/.test(verb))action='shoot';
  else if(/믹싱/.test(verb))action='mix';
  return {type,task,key,action,plan};
}
// A withdrawn completion is not a cancelled task or evidence of unfinished work.
export const correctsCompletion=type=>type==='incomplete'||type==='unconfirmed';
export const correctionText=line=>line.replace(/^(?:아|아니|아니다|아니야|정정할게|방금 말은 잘못했어)[, ]+/,'');
export function completionChange(verb){
  if(/^(?:아직 ?)?(?:(?:완료|완성|시작|착수)(?:도)? ?(?:(?:하지|하진) ?(?:못했어|않았어)|(?:안|못) ?했어)|안 끝났어|못 끝냈어|끝내지 못했어|끝나지 않았어|미완료(?:야|예요)?|미완성이야|시작 전(?:이야|이에요)?|완료한 게 아니야|준비만 (?:했어|마쳤어)|완료(?:를|는)? 취소했어)(?:요)?$/.test(verb))
    return 'incomplete';
  if(/^(?:완료(?:했다는 (?:말|거|건)| 보고| 발언)(?:을|를|은|는)? (?:철회|취소)|완료(?:를|는)? 철회)(?:할게|했어|해)(?:요)?$/.test(verb))
    return 'unconfirmed';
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
  const statement=correctionText(line).replace(/^(?:아까|방금) (?:제외한|뺀) /,'');
  const match=named.exec(statement);
  if(!match)return;
  const [,name,plan,particle]=match;
  const verb=match[4].replace(/^(?:방금|이제) /,'');
  if(!plan){
    const correction=/^(?:(?:의 )?(확인|추가|녹음|편집)(?:을|를|은|는)? )?(.+)$/.exec(verb);
    const change=correction&&(completionChange(correction[2])||
      (correction[1]&&/^(?:아직 )?(?:하지 (?:못했어|않았어)|(?:안|못) 했어)(?:요)?$/.test(correction[2])?'incomplete':undefined));
    if(change)return step(change,name,correction[1]);
  }
  // “영상이 멈췄어” reports a playback problem, not an editing decision.
  if(/^[이가]$/.test(particle)&&/멈췄|멈춰|중단/.test(verb))return;
  if(/^(?:작업하다가 |작업 중에 )?(?:일단 |잠시 |잠깐 |다시 )?(?:보류(?: ?중(?:이야|이에요|입니다)?)?|(?:보류|중단|일시 ?중지)(?:야|하자|했어|할게|해 ?줘|해)|멈추자|멈췄어)(?:요)?$/.test(verb))
    return step('pending',name,verb,!!plan);
  if(/^(?:일단 )?(?:취소|철회)(?:야|했어|할게|하자|해|해 줘|해줘)(?:요)?$/.test(verb))
    return step('cancelled',name,verb,!!plan);
  if(plan)return;
  // “Through scene 4” reports a moving boundary, unlike “finished scene 4”.
  if(/^(?:다 )?(?:다듬었어|수정했어|손봤어|넣었어|추가했어|만들었어|생성했어|녹음했어|편집했어|확인했어)(?:요)?$/.test(verb)||
     /^(?:완료(?:했어|됐어|했습니다|됐습니다)?|끝냈어|끝났어|마쳤어|완성했어|다 됐어|다 했어|마무리했어|마무리해 놨어)(?:요)?$/.test(verb)){
    const result=step('completed',name,verb);
    if(particle?.startsWith('까지')&&/^\d/.test(result.key))result.through=true;
    return result;
  }
  if(/(?:작업|수정)$/.test(name)&&/^중(?:이야|이에요|입니다)?$/.test(verb))return step('resumed',name);
  if(/^(?:(?:다시 )?재개(?:했어|하자|할게|해 줘)|(?:(?:다시|아직) )?(?:수정|진행|작업|녹음|확인|편집)(?: ?중(?:이야|이에요|입니다)?|하고 있어)|다시 (?:(?:시작|진행|작업|수정) ?)?(?:했어|하자|할게|해 ?줘)|다시 만들(?:자|었어))(?:요)?$/.test(verb))
    return step('resumed',name,verb);
}


// Synavique normalizes ㅋ and ㅎ to leading jamo. Treat both spellings
// alike when reading a question, without changing the stored statement.
export function workQuestionText(text){
  return text.trim().replace(/[?？.!。~ㅋㅎ\u110f\u1112 ]+$/,'')
    .replace(/^(?:레미(?:니크)?(?:야)?|reminique)[, ]+/i,'').replace(/\s+/g,' ');
}

export function asksStop(rest){
  return /^(?:(?:왜|어디(?:에서|서)?(?: 왜)?|뭐 때문에) (?:작업을 )?(?:멈췄|멈춰 뒀|중단했|보류했|막혔|문제였|멈춘 거였|중단한 거였)(?:지|더라|어|었지|었더라|나요)|(?:멈춘|막힌|중단한|보류한) 이유(?:가|는)? (?:뭐였지|뭐야|뭐였더라|알려 ?줘)|(?:why|where) did we (?:stop|pause))$/i.test(rest);
}

// Both the star and a linked room answer these narrow questions from the
// same current work. A new request or a reference to another work must fall
// through rather than consulting an unrelated journal.
export function workContextQuestion(text){
  if(text.length>110)return;
  const line=workQuestionText(text).replace(/^(?:(?:내가|우리가?|지난번에?|어제|아까|그때|이 작품에서) +){0,3}/,'');
  if(/^(?:(?:이|이번|우리) ?(?:작품|영상|그림|곡|프로젝트|작업)(?:의|은|는)? )?(?:작품의 |작업의 )?(?:목표|목적|의도|주제)(?:는|가|은|이)? (?:뭐(?:였지|였더라|야|지|더라|였어|였나요)|알려 ?줘)$/.test(line)||
     /^(?:(?:이걸|이거|이 (?:작품|영상|그림|곡)(?:을|를)) )?(?:왜|어떤 목적으로|누구(?:를 위해|한테 보여 주려고)) (?:(?:이걸|이거|이 (?:작품|영상|그림|곡)(?:을|를)) )?(?:하고 있었|만들고 있었|만들기로 했|만들려고 했|만들었|만들던 거였|만드는 거였|하는 거였|그렸)(?:지|더라|어|나요)$/.test(line)||
     /^(?:what (?:is|was) (?:the|our) (?:goal|purpose)(?: of this (?:work|project))?|why (?:are|were) we making this)$/i.test(line))return {focus:'purpose'};
  if(/^(?:(?:남은 |다음 )?(?:작업 |진행 )?순서(?:가|는|를)? (?:뭐였지|뭐야|어떻게 돼|어떻게 되지|알려 ?줘|보여 ?줘)|(?:다음엔|다음에|이제|먼저) (?:뭘|뭐|무엇을|뭐부터|어떤 작업부터) (?:해야 (?:돼|하지|하더라)|하기로 했지|하면 돼|하지)|what(?:'s| is) (?:next|the (?:work )?order))$/i.test(line))return {focus:'order'};
  const target=workTarget(line);
  const rest=target?.rest??line;
  if(asksStop(rest))
    return {focus:'stop',reason:/왜|때문|이유|^why/i.test(rest),...(target?{key:step('stopped',target.task).key}:{})};
}
export function matchesWorkContext(row,query){
  if(query.focus==='order'){
    if(!query.after&&row.phase==='resumed'&&row.outsideOrder)return true;
    if(row.subject!=='next'||!query.after)return row.subject==='next';
    // A named step must still belong to the visible sequence.
    return !!row.sequence?.some(({label})=>{
      const task=workTarget(label)?.task;
      return task&&step('next',task).key===query.after;
    });
  }
  if(query.focus==='purpose')return row.phase==='purpose'||row.phase==='withdrawn';
  return (row.phase==='stopped'||row.phase==='pending')&&(!query.key||row.taskKey===query.key);
}

export function stepLabel(type,L){
  switch(type){
    case 'purpose':return L('작품 목표','Creative goal');
    case 'withdrawn':return L('목표 철회','Goal withdrawn');
    case 'stopped':return L('중단','Stopped');
    case 'completed':return L('완료','Done');
    case 'waiting':return L('순서 대기','Waiting');
    case 'next':return L('다음','Next');
    case 'pending':return L('보류','On hold');
    case 'cancelled':return L('취소','Cancelled');
    case 'incomplete':return L('미완료','Unfinished');
    case 'unconfirmed':return L('완료 철회','Completion withdrawn');
    case 'resumed':return L('재개·진행','Resumed or in progress');
  }
}
