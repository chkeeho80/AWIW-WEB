import { skipsMemory } from './reminique-reference.js';
import { asksWorkEdits } from './reminique-work-activity.js';
import { asksStop, ordinal, step, workQuestionText, workTarget } from './reminique-work-steps.js';
import { outsideLinkedWork, questionWord, workQuestion, workRecallScope } from './reminique-work-questions.js';

// A request to use the method just discussed is distinct from a history
// question. This cue alone grants neither access to a work nor a method.
const methodCue=/(?<![가-힣])(?:(?:(?:그 ?때|방금|아까|바로 전(?:에)?|앞서) *(?:와 같은 |(?:말해 ?준|말한|알려 ?준|보여 ?준|확인한|봤던|본|쓴|썼던|쓰던|했던|사용한|사용했던|적용한|해결한|제안한) *)?(?:그 *)?|그 *)(?:방법|방식|해결법|해결책)|(?:그 ?때|방금) *(?:(?:말해 ?준|말한|알려 ?준|했던|한) *(?:것|거)? *(?:처럼|대로)|처럼|(?:와|랑) ?똑같이))/;
export function solutionReference(text){
  if(typeof text!=='string'||text.length>180||!/(?:고쳐|수정|다듬|만들|적용|써|쓰자|사용|활용|반영|하되|부탁|해결해|해 ?(?:줘|주|줄|볼|보)|바꿔|해도 될|해봐|진행)/.test(text))return;
  const match=methodCue.exec(text);
  if(!match||skipsMemory(text)||outsideLinkedWork(text)||/["“”‘’「」『』<>]|예시|인용|번역/.test(text))return;
  return match[0];
}

// The last dated history view may supply a day for a named exception swap.
// The server separately verifies the view, work, visible IDs and exact tasks.
export function reportReference(text){
  if(typeof text!=='string'||text.length>180||/[?？]/.test(text))return;
  const tail=text.replace(/^(?:방금 본 )?그날 (?:보고|기록)(?:를|을)? 정정할게[.!。] +/,'');
  if(/^아니[, ]+.+ (?:말고|대신) .+만 (?:빼고|제외해 ?줘)[.!。~ㅋㅎ ]*$/.test(tail))return tail;
}

// Strip one local calendar expression wherever it occurs, before asking
// the same task and subject parsers used for a current-state question.
const dateWord=/(?:^| )((?:(?:지지난|지난|저번|이번) ?주 ?)?[월화수목금토일]요일|어제|그제|그저께|오늘|(?:지지난|지난|저번|이번) ?주|지난번|저번|그때|(?:\d{4}년 ?)?\d{1,2}월 ?\d{1,2}일|\d{4}-\d{2}-\d{2})(?:에|에는|엔|은|는|과|와|이?랑|하고|부터|까지|날)?,?(?= |$)/g;
export const previousOccasion=when=>when==='지난번'||when==='저번';

// A past report is a different write target. Recognize the whole request
// before splitting off statements without their own date. This grants no
// access to the referenced work and never guesses a historical record ID.
const pastReference=/(?:며칠|몇 일|하루|이틀|사흘|나흘|일주일|\d+ ?(?:일|주|개월)) ?전|엊그제|그 ?(?:날|때)|당시|지난 ?(?:달|번)|작년|(?:과거|예전|이전|옛날|지난|저번|전에|(?:방금|아까) (?:본|조회한|확인한|읽은|보여 ?준)) ?(?:의 |작업 )?(?:보고|기록|이력|기억|내역|일지|발언|말)/;
const shortDate=/(?:^| )(?:\d{1,2}일|(?:\d{4}[./])?\d{1,2}[./]\d{1,2})(?:일|자|에|의)?(?= |$)/;
const correction=/정정|바로 ?잡|번복|철회|(?:잘못|틀리게) ?(?:말|보고|기록|기억|저장)|틀렸|(?:기록|보고|이력|일지)에[^.!?]{0,32}잘못[됐되]/;
// Bind edits to a report, not to creative work done using it for reference.
const recordChange=/(?:보고|기록|이력|기억|내역|일지|발언|(?:했|냈)다는 말|했던 말|(?:말|보고|얘기)(?:한|했던) ?(?:거|걸|것|내용))(?: ?내용)?(?:만|을|를|은|는|에서|가|이)? ?(?:다시 |이렇게 )?(?:고[치칠쳐]|수정|바꿔|바꿀|변경|취소|제외|빼고|아니라|잘못)/;
// A time or ordinal must describe a report, not e.g. “첫 번째 장면”.
// This protects current work without guessing which earlier report to edit.
const slotNumber=String.raw`(?:\d+|${ordinal})`;
const clockTime=String.raw`(?:(?:오전|오후) ?)?(?:\d{1,2}:\d\d|${slotNumber} ?시(?: ?\d{1,2}분| ?반)?)`;
const reportSlot=String.raw`(?:${clockTime}|${slotNumber} ?(?:번째|(?:분|시간) ?전)|오전|오후|아침|점심|저녁|새벽|정오|자정|낮|밤|처음|먼저|나중|마지막|첫|\d+차)`;
const namedReport=/(?:(?:했던|한|남긴|적은|올린|보낸|쓴) )?(?:작업 )?(?:보고(?!서)|기록|이력|기억|내역|일지|발언|(?:말|얘기|이야기)(?:한|했던)|했던 말)/;
const earlierReport=new RegExp(
  /(?:^|[ ,.!。])(?:(?:오늘|금일|당일) ?)?/.source+reportSlot+
  /(?:쯤|경| ?전| ?후)?(?:에(?:는)?|엔|의)? *(?:내가 )?/.source+
  '(?:'+namedReport.source+'|(?:잘못|틀리게) ?(?:말|보고|기록))'+
  '|(?:^| )아까 (?:내가 )?'+namedReport.source);
export function historicalCorrection(text){
  if(typeof text!=='string')return false;
  const line=text.replace(/\s+/g,' ');
  if(!correction.test(line)&&!recordChange.test(line))return false;
  if(pastReference.test(line)||shortDate.test(line)||earlierReport.test(line))return true;
  const dated=line.replace(/(?<=[일제께주번\d])(?:의|자)(?= |$)/g,'');
  for(const [,when] of dated.matchAll(dateWord))if(when!=='오늘')return true;
  return false;
}

// A failed retrospective lookup must not silently become a request for
// today's summary. Explicit references in a new brief still allow context.
export function unresolvedHistory(text){
  const line=workQuestionText(text);
  if(/(?:기록|이력|내역|일지|과정)(?:을|를|은|는)? (?:참고|참조|활용|반영|바탕|기반|보면서|보고)/.test(line))return false;
  if(/작업 ?(?:기록|이력|일지|내역|과정|히스토리)|언제 .{0,30}했는지|날짜별|(?:시간|날짜) ?순|\bwork history\b/i.test(line))return true;
  return !!line.match(dateWord)&&/왜|어디서|어떻|어떤|뭘|뭐|무슨|이유|원인|까닭|경위|정했|결정|비교|했지|더라|해결했/.test(line);
}

// This is a read request, not a search across works. Bind the time and
// task here; a score can never choose a work, relax a date or invent a key.
function meaningQuestion(text,line,when){
  if(previousOccasion(when)||!workRecallScope(workQuestionText(text))||
     !/^[가-힣A-Za-z0-9 ,?.!？~ㅋㅎ-]+$/.test(text)||/예를|가정|상상|추측|대사로|대사를|물어보|내일|비교|정하기|새로|필요 없|하지 마|안 (?:궁금|물어)|(?:^| )이미 |알겠|알고 있|기억하고|했는지는|했는진|짐작|예로|(?:다음|앞으로).{0,8}할 |(?:요청|말)하는|[월화수목금토일]요일|\d+월/.test(line))return;
  // The comparison resolves one question. Reported speech, combined
  // questions and requests for a subset cannot authorize a wider read.
  if(/고 하더라|(?:이유|원인|까닭|방법|해결책)(?:과|와|랑|하고| 및)|(?:빼고|제외|일부|중에서|만(?: |$))/.test(line))return;
  line=line.replace(/,$/,'');
  const asking=/(?:알려|보여|정리해|설명해|짚어|훑어) ?(?:줘|주세요|줄래)$|(?:기억나|보고 싶어|궁금해)$/.test(line);
  const phrase=text.replace(/[^\p{L} ]/gu,' ').replace(/ +/g,' ').trim();
  if(!phrase||phrase.length>120)return;
  // Subject particles are valid in a question, although they do not
  // identify the object of a new instruction in workTarget.
  const parts=line.replace(/(?:이랑|랑|[이가])(?= )/g,'').split(' ');
  if(!when){
    // Only a direct request for the whole sequence can see a timeline.
    if(parts.some(word=>workTarget(word)))return;
    if(asking&&/(?:작업|했던 일|한 일|있었던 일|해 ?온 일|시작했)/.test(line)&&
       /날짜별|(?:날짜|시간) ?순|처음부터|순서대로/.test(line)&&
       /이력|내역|과정|기록|일지|했|한 작업|해 ?온|있었던|시작했/.test(line)&&
       !/계획|예정|양식|앞으로|어제|지난|특정|방법|부분|실패|성공|중단|멈춘|해결/.test(line))
      return {mode:'meaning',phrase};
    return;
  }
  // A past-tense statement by itself must not turn into a question.
  const asksWhyOrHow=questionWord.test(line)||/어디|(?:까닭|이유|원인)(?:은|는)$/.test(line);
  if(!asking&&!(asksWhyOrHow&&/(?:더라|던가|나요|[였했썼]어|[였혔갔었했랬았]지|거야|뭐야|까닭은|이유는|원인은)$/.test(line)))return;
  if(!/막[혀혔힌히]|멈[추췄춘]|그만[두뒀]|중단|문제|해결|까닭|못 |풀었|고쳤|고친|손봤/.test(line))return;
  const keys=new Set();
  for(let i=0;i<parts.length;i++){
    const target=workTarget(parts.slice(i).join(' '));
    if(!target)continue;
    const joined=target.rest.replace(/^(?:이?랑|과|와|하고|및) */,'');
    if(joined!==target.rest&&workTarget(joined))return;
    keys.add(step('stopped',target.task).key);
  }
  if(keys.size===1)return {mode:'meaning',when,key:keys.values().next().value,phrase};
}

// Remove just the reference, leaving task and question parsing shared with
// dated requests. “지난번” by itself still means the last verified occurrence.
const pointing=/^(?:(?:전에 했던 (?:것|거) 중에? )?(?:방금|아까) (?:말한|본|얘기한|보여준) |전에 했던 |그땐 |그(?:거|걸|건|거는|거를|것|것은|것을) |그 (?=문제|작업|편집|사건))/;
function relativeText(line){
  return line.replace(pointing,'').replace(/^(?:그 ?)?(?:건|거|걸|것|사건|작업)(?:은|는|을|를)? /,'')
    .replace(/^그 (?=문제|편집)/,'');
}

// A stop or its remedy is the reference, never the most recent work state.
// Limit the question to one recognized target and a retrospective ending.
const afterEvent=/^(?:그 ?(?:뒤|후|다음|이후)|이후)(?:에|엔|에는|은|는)? /;
const afterFix=/^(?:문제(?:를|는)? )?(?:해결한|고친|해결하고|고치고) (?:뒤|후|다음|나서)(?:에|엔|에는|은|는)? /;
const afterStop=/^(?:멈춘|중단한|막힌) (?:뒤|후|다음)(?:에|엔|에는|은|는)? /;
const statusEnd=/^(?:(?:결국|끝까지|다시|다|최종적으로) )?(?:어떻게 (?:됐|되었|끝났|마무리됐|마무리했|끝냈)|시작했|재개했|마쳤|끝냈|완료했|취소했|보류했)(?:어|지|더라|었지|었더라|나요)$/;
const statusAsk=/^(?:(?:완료했는지 보류했는지|(?:다시 )?시작했는지|마쳤는지|어떻게 (?:됐|끝났)는지) (?:알려 ?줘|기억나)|(?:진행 )?상태(?:는|가)? (?:어땠지|뭐였지))$/;
const choiceAsk=/^(?:고친 결과 중에 )?(?:(?:뭘|뭐를|어떤 (?:버전|이미지|결과물)(?:을|를)?) (?:최종본으로 |최종적으로 )?(?:골랐|채택했|선택했)(?:어|지|더라|는지 알려 ?줘)|(?:최종본|최종 결과물)(?:은|이|으로 고른 건)? (?:뭐야|뭐였어|뭐였지|뭐였더라|뭘로 정했지))$/;
const storyAsk=/^(?:(?:원인|중단 이유)부터 (?:해결,? )?(?:재개,? )?(?:최종 결과까지 )?|최종 결과까지 |왜 (?:멈췄|막혔)고 (?:그 뒤에 )?어떻게 (?:해결하고 )?마무리했는지 )(?:작업 )?(?:과정(?:을)? )?(?:순서대로 |날짜별로 )?(?:알려|보여|정리해) ?(?:줘|줄래|주세요)$/;
function outcomeQuestion(text,line,when,relative){
  const later=afterEvent.test(line);
  if((!relative&&!later&&!when)||previousOccasion(when)||!workRecallScope(workQuestionText(text)))return;
  const follow=(relative||later)&&(!when||when==='그때');
  line=line.replace(afterEvent,'').replace(/^(?:멈춘|중단한|막혔던) /,'');
  const target=workTarget(line.replace(afterFix,'').replace(/[이가] (?=어떻게)/,' '));
  const key=target&&step('stopped',target.task).key;
  if(!follow&&!key)return;
  const rest=target?target.rest.replace(/^의 /,''):line;
  const byFix=afterFix.test(rest)||afterFix.test(line);
  const tail=rest.replace(afterFix,'').replace(afterStop,'').replace(/^(?:작업|문제|일|최종 결과|결과)(?:은|는|을|를|이|가)? /,'');
  // “마쳤어.” and “다시 시작했어.” are reports when not asking.
  if(!questionWord.test(tail)&&/어$/.test(tail)&&!/[?？]/.test(text))return;
  let focus;
  if(statusEnd.test(tail)||statusAsk.test(tail))focus='status';
  else if(asksWorkEdits(tail)||/^(?:어떻게|뭐가|무엇이) (?:바뀌(?:었)?|달라졌)(?:어|지|더라|는지 알려 ?줘)$/.test(tail))focus='changes';
  else if(choiceAsk.test(tail))focus='final';
  else if(storyAsk.test(tail))focus='story';
  if(!focus)return;
  return {mode:'outcome',focus,key,byFix,after:later||byFix,...(follow?{relative:true}:{when})};
}

export function episodeDates(line){
  const dates=[];
  let leading=false;
  const rest=line.replace(dateWord,(_,date,index)=>{
    if(!index)leading=true;
    dates.push(date.replaceAll(' ','').replace(/^저번주/,'지난주'));
    return '';
  }).trim();
  return {dates,rest,leading};
}

// Only explicit retrospectives use history. Keep ordinary “what's next?”
// and “why did we stop?” on the current-state path.
export function episodeQuestion(text){
  if(typeof text!=='string'||text.length>150)return;
  let line=workQuestionText(text);
  if(/^(?:이전|앞선|더 오래된) (?:작업 )?(?:기록|이력)(?:을)? (?:더 |이어서 )?(?:보여|알려) ?(?:줘|줄래|주세요)$/.test(line))
    return {mode:'older'};
  line=line.replace(/^(?:이|이번|우리|같은|내|현재) (?:작품|프로젝트|작업)(?:에서|의)? /,'');
  const span=/^([월화수목금토일]요일)에? (?:세운 |정한 )?(?:작업 )?계획부터 (?:[월화수목금토일]요일에? )?(?:멈춘|중단한) 이유[,와 ]+([월화수목금토일]요일)에? 해결한 방법까지 (?:순서대로 |날짜별로 )?알려 ?줘$/.exec(line);
  if(span)return {mode:'trace',from:span[1],when:span[2]};
  const {dates,rest:undated}=episodeDates(line);
  line=undated;
  const [when]=dates;
  const unclear={mode:'unclear'};
  if(!workRecallScope(line))return;
  const mixed=dates.length>1||when&&/(?:^| )(?:지금|현재)(?:은|는)? /.test(line);
  if(mixed||/(?:^| )(?:지난 ?달|작년|\d+ ?(?:일|주|개월) 전)/.test(line))
    return workQuestion(line)||asksWorkEdits(line)?unclear:undefined;
  if(!when&&/^(?:그럼 )?(?:그|바로) 전(?:에|에는|엔) (?:정했던|정한|결정했던) (?:건|게|것은) (?:뭐였지|뭐였더라|뭐야)$/.test(line))
    return {mode:'decision',relative:true,direction:'previous'};
  if(!when&&/^(?:그거|그건|그 결정은) (?:지금도|아직도) 그대로(?:야|인가|지|인가요)$/.test(line))
    return {mode:'decision',relative:true,direction:'current'};
  const relative=when==='그때'||!when&&pointing.test(line);
  if(relative){
    if(!workRecallScope(workQuestionText(text)))return;
    line=relativeText(line);
    if(asksWorkEdits(line.replace(/ 다시 (?=보여|알려)/,' '))||/^바꾼 게 뭐였(?:지|더라)$/.test(line))
      return {mode:'edits',relative:true};
  }
  const outcome=outcomeQuestion(text,line,when,relative);
  if(outcome)return outcome;
  if(!relative&&/^(?:(?:작업 )?(?:과정|기록|이력|흐름|히스토리|내역)|(?:이거 )?작업한 거)(?:을|를)? (?:처음부터 )?(?:날짜별로|(?:날짜|시간) ?순으로|순서대로|처음부터) (?:쭉 )?(?:보여|알려|정리해) ?(?:줘|줄래|주세요)$/.test(line))
    return {mode:'trace',when};
  // An undated asset replacement asks for the most recent link on this work.
  if(!relative&&when&&asksWorkEdits(line)&&!(previousOccasion(when)&&/교체/.test(line)))return {mode:'edits',when};

  // Preserve the target in both “왜 X를 중단했지” and “X를 왜 중단했지”.
  const why=line.startsWith('왜 ');
  const taskLine=line.replace(/^왜 /,'').replace(/[이가] (?=왜 문제였)/,' ');
  const target=workTarget(taskLine);
  const rest=(target?.rest??taskLine).replace(/^(?:(?:그 )?문제(?:를|는|에서)?|(?:손보|만지|다듬|고치|작업하)다가|고칠 때|결국) /,'');
  const problem=(when||relative)&&asksStop(why?'왜 '+rest:rest);
  const how=/(?:^| )(?:(?:어떻게|뭘로|뭘 해서) (?:(?:해결했|고쳤|풀었|손봤|살렸)(?:지|더라|어|었지|었더라|나요)|(?:고친|해결한) 거야)|(?:해결|효과 본) (?:방법|과정)(?:이 뭐였지| 알려 ?줘))$/.exec(rest);
  if(relative){
    if(problem||how?.index===0&&!why)
      return {mode:problem?'cause':'solution',relative:true,key:target?step('stopped',target.task).key:undefined};
    // Never reinterpret a failed reference as a request for current facts.
    if(how||workQuestion(line)||workQuestion(text)||/(?:어떻게 됐지|뭐였더라)$/.test(line))return unclear;
    return;
  }
  if(problem||how){
    if(!target&&!when)return;
    if(how&&(how.index||why||!target&&previousOccasion(when)))return when?meaningQuestion(text,line,when)??unclear:undefined;
    // A named task without a date can continue that same task. A new
    // task or an explicit “지난번” keeps its independent lookup.
    return {mode:problem?'cause':'solution',when,key:target?step('stopped',target.task).key:undefined,
      ...(!when&&target?{repeatTask:true}:{})};
  }
  if(!when)return meaningQuestion(text,line);
  const lookup=workQuestion(line);
  // “지난번” and “저번” name the last matching choice even if it has faded.
  if(lookup?.action==='decisions'&&lookup.subject)
    return {mode:'decision',when,subject:lookup.subject,why:lookup.why};
  if(lookup?.focus==='purpose')return {mode:'decision',when,subject:'purpose'};
  if(lookup?.focus==='order'&&!lookup.after)return {mode:'decision',when,subject:'next'};
  // An unresolved historical lookup must not fall through to the latest snapshot.
  if(previousOccasion(when))return;
  const candidate=meaningQuestion(text,line,when);
  if(candidate)return candidate;
  if(lookup||workQuestion(text))return unclear;
}

const stages={purpose:'작품 목표',next:'당시 계획',completed:'완료',pending:'보류',stopped:'중단',resumed:'재개',solution:'해결 방법',
  adopted:'이미지 채택',edited:'저장 변경',incomplete:'미완료',unconfirmed:'완료 철회',cancelled:'취소',withdrawn:'철회',decision:'결정'};
export function episodeText(rows,{mode,from,why,relative,direction,focus}){
  if(direction&&!rows.length)return '같은 항목에서 확실히 연결되는 결정을 찾지 못했어. 어떤 결정인지 짚어 줘.';
  if(relative&&!rows.length)return '앞에서 말한 기록을 하나로 좁히지 못했어. 어느 시점에 어떤 작업을 했는지 짚어 줘.';
  if(mode==='meaning'&&!rows.length)return '질문에 맞는 기록을 확인하지 못했어. 날짜와 작업을 짚어서 다시 물어봐 줘.';
  if(mode==='unclear')return '어느 시점의 어떤 작업인지 하나씩 짚어 줘.';
  if(mode==='older'&&!rows.length)return '이어 볼 기록이 없어. 작품과 기간을 다시 짚어 줘.';
  if(!rows.length)return mode==='edits'?'해당 기간에 확인되는 편집 기록이 없어.':'해당하는 작업 기록을 찾지 못했어.';
  const lines=rows.map(r=>{
    const text=r.date+' · '+stages[r.stage]+' · '+r.text;
    return r.problemDate?text+' (관련 중단 · '+r.problemDate+' · '+r.problem+')':text;
  });
  if(mode==='outcome'||rows.some(r=>r.stage==='edited')&&rows.some(r=>r.stage==='stopped')&&relative){
    if(!rows[0].more&&!rows.some(r=>r.stage==='solution'))lines.push('해결 방법은 기록에서 확인되지 않아.');
    if(rows.some(r=>r.stage==='resumed'))lines.push('재개 기록에는 다시 시작하자는 의사 표시도 포함돼.');
    if(rows.some(r=>r.stage==='edited'))lines.push('저장 변경은 같은 기간의 작품 기록이야. 문제와 직접 관련됐는지는 확인되지 않아.');
    if(rows.some(r=>r.stage==='adopted'))lines.push('이 작품에 연결했던 이미지의 선택 기록이야. 이 작업 자체의 최종본인지는 별도 확인이 필요해.');
    else if(focus==='final'||focus==='story')lines.push('이 사건에 연결해 확인할 수 있는 이미지 채택 기록은 없어.');
    if(!rows[0].more&&!['completed','cancelled','incomplete','unconfirmed','pending'].includes(rows.findLast(r=>!['edited','adopted'].includes(r.stage))?.stage))
      lines.push('이 단계에서 작업이 완료되거나 취소됐는지는 확인되지 않아.');
  }
  if(direction)lines.unshift(direction==='current'?'현재 확인되는 결정이야.':'그 직전에 확인되는 결정이야.');
  if(rows[0].more){
    lines.push('더 오래된 기록이 있어. “이전 기록 더 보여줘”라고 하면 이어서 볼 수 있어.');
    return lines.join('\n');
  }
  if(mode==='older')lines.push('여기까지가 이 질문에 해당하는 첫 기록이야.');
  if(why&&!rows.some(r=>r.why))lines.push('이 결정의 이유는 해당 기록에서 확인되지 않아.');
  if(from&&!rows.some(r=>r.stage==='stopped'))lines.push('해당 기간의 중단 기록이나 중단 사유는 확인되지 않아.');
  if(mode==='meaning'&&rows.every(r=>r.stage==='stopped'))lines.push('여기서는 중단 기록만 확인돼.');
  if((mode==='solution'||from)&&!rows.some(r=>r.stage==='solution'))lines.push('해결 방법은 기록에서 확인되지 않아.');
  return lines.join('\n');
}
