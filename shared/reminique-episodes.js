import { asksWorkEdits } from './reminique-work-activity.js';
import { asksStop, step, workQuestionText, workTarget } from './reminique-work-steps.js';
import { workQuestion, workRecallScope } from './reminique-work-questions.js';

// Strip one local calendar expression wherever it occurs, before asking
// the same task and subject parsers used for a current-state question.
const dateWord=/(?:^| )((?:(?:지지난|지난|저번|이번) ?주 ?)?[월화수목금토일]요일|어제|그제|그저께|오늘|(?:지지난|지난|저번|이번) ?주|지난번|저번|그때|(?:\d{4}년 ?)?\d{1,2}월 ?\d{1,2}일|\d{4}-\d{2}-\d{2})(?:에|에는|엔|은|는|과|와|이?랑|하고|부터|까지|날)?,?(?= |$)/g;
export const previousOccasion=when=>['지난번','저번','그때'].includes(when);

// A failed retrospective lookup must not silently become a request for
// today's summary. Explicit references in a new brief still allow context.
export function unresolvedHistory(text){
  const line=workQuestionText(text);
  if(/(?:기록|이력|내역|일지|과정)(?:을|를|은|는)? (?:참고|참조|활용|반영|바탕|기반|보면서|보고)/.test(line))return false;
  if(/작업 ?(?:기록|이력|일지|내역|과정|히스토리)|언제 .{0,30}했는지|날짜별|(?:시간|날짜) ?순|\bwork history\b/i.test(line))return true;
  return !!line.match(dateWord)&&/왜|어디서|어떻|어떤|뭘|뭐|무슨|이유|원인|까닭|경위|정했|결정|비교|했지|더라|해결했/.test(line);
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
  const dates=[];
  line=line.replace(dateWord,(_,date)=>{
    dates.push(date.replaceAll(' ','').replace(/^저번주/,'지난주'));
    return '';
  }).trim();
  const [when]=dates;
  const unclear={mode:'unclear'};
  if(!workRecallScope(line))return;
  const mixed=dates.length>1||when&&/(?:^| )(?:지금|현재)(?:은|는)? /.test(line);
  if(mixed||/(?:^| )(?:지난 ?달|작년|\d+ ?(?:일|주|개월) 전)/.test(line))
    return workQuestion(line)||asksWorkEdits(line)?unclear:undefined;
  if(/^(?:(?:작업 )?(?:과정|기록|이력|흐름|히스토리|내역)|(?:이거 )?작업한 거)(?:을|를)? (?:처음부터 )?(?:날짜별로|(?:날짜|시간) ?순으로|순서대로|처음부터) (?:쭉 )?(?:보여|알려|정리해) ?(?:줘|줄래|주세요)$/.test(line))
    return {mode:'trace',when};
  // An undated asset replacement asks for the most recent link on this work.
  if(when&&asksWorkEdits(line)&&!(previousOccasion(when)&&/교체/.test(line)))return {mode:'edits',when};

  // Preserve the target in both “왜 X를 중단했지” and “X를 왜 중단했지”.
  const why=line.startsWith('왜 ');
  const taskLine=line.replace(/^왜 /,'').replace(/[이가] (?=왜 문제였)/,' ');
  const target=workTarget(taskLine);
  const rest=(target?.rest??taskLine).replace(/^(?:(?:그 )?문제(?:를|는|에서)?|(?:손보|만지|다듬|고치|작업하)다가|고칠 때|결국) /,'');
  const problem=when&&asksStop(why?'왜 '+rest:rest);
  const how=/(?:^| )(?:(?:어떻게|뭘로|뭘 해서) (?:(?:해결했|고쳤|풀었|손봤|살렸)(?:지|더라|어|었지|었더라|나요)|(?:고친|해결한) 거야)|(?:해결|효과 본) (?:방법|과정)(?:이 뭐였지| 알려 ?줘))$/.exec(rest);
  if(problem||how){
    if(!target&&!when)return;
    if(how&&(how.index||why||!target&&previousOccasion(when)))return when?unclear:undefined;
    return {mode:problem?'cause':'solution',when,key:target?step('stopped',target.task).key:undefined};
  }
  if(!when)return;
  const lookup=workQuestion(line);
  // “지난번” and “저번” name the last matching choice, even if it
  // has faded. “그때” alone gives no date for a decision.
  if(when==='그때')return lookup?.subject?unclear:undefined;
  if(lookup?.action==='decisions'&&lookup.subject)
    return {mode:'decision',when,subject:lookup.subject,why:lookup.why};
  if(lookup?.focus==='purpose')return {mode:'decision',when,subject:'purpose'};
  if(lookup?.focus==='order'&&!lookup.after)return {mode:'decision',when,subject:'next'};
  // An unresolved historical lookup must not fall through to the latest snapshot.
  if(previousOccasion(when))return;
  if(lookup||workQuestion(text))return unclear;
}

const stages={purpose:'작품 목표',next:'당시 계획',completed:'완료',pending:'보류',stopped:'중단',resumed:'재개',solution:'해결 방법',
  edited:'저장 변경',incomplete:'미완료',cancelled:'취소',withdrawn:'철회',decision:'결정'};
export function episodeText(rows,{mode,from,why}){
  if(mode==='unclear')return '어느 시점의 어떤 작업인지 하나씩 짚어 줘.';
  if(mode==='older'&&!rows.length)return '이어 볼 기록이 없어. 작품과 기간을 다시 짚어 줘.';
  if(!rows.length)return mode==='edits'?'해당 기간에 확인되는 편집 기록이 없어.':'해당하는 작업 기록을 찾지 못했어.';
  const lines=rows.map(r=>{
    const text=r.date+' · '+stages[r.stage]+' · '+r.text;
    return r.problemDate?text+' (관련 중단 · '+r.problemDate+' · '+r.problem+')':text;
  });
  if(rows[0].more){
    lines.push('더 오래된 기록이 있어. “이전 기록 더 보여줘”라고 하면 이어서 볼 수 있어.');
    return lines.join('\n');
  }
  if(mode==='older')lines.push('여기까지가 이 질문에 해당하는 첫 기록이야.');
  if(why&&!rows.some(r=>r.why))lines.push('이 결정의 이유는 해당 기록에서 확인되지 않아.');
  if(from&&!rows.some(r=>r.stage==='stopped'))lines.push('해당 기간의 중단 기록이나 중단 사유는 확인되지 않아.');
  if((mode==='solution'||from)&&!rows.some(r=>r.stage==='solution'))lines.push('해결 방법은 기록에서 확인되지 않아.');
  return lines.join('\n');
}
