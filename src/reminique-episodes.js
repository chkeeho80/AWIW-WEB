import { step, workTarget } from './reminique-work-steps.js';

// Only explicit retrospectives use history. Keep ordinary “what's next?”
// and “why did we stop?” on the current-state path.
export function episodeQuestion(text){
  if(typeof text!=='string'||text.length>150)return;
  let line=text.trim().replace(/^(?:레미(?:니크)?야?)[, ]+/,'').replace(/[?？.!~ㅋㅎ ]+$/,'').replace(/\s+/g,' ');
  line=line.replace(/^(?:이|이번|우리) (?:작품|프로젝트|작업)(?:에서|의)? /,'');
  const span=/^([월화수목금토일]요일)에? (?:세운 |정한 )?(?:작업 )?계획부터 (?:[월화수목금토일]요일에? )?(?:멈춘|중단한) 이유[,와 ]+([월화수목금토일]요일)에? 해결한 방법까지 (?:순서대로 |날짜별로 )?알려 ?줘$/.exec(line);
  if(span)return {mode:'trace',from:span[1],when:span[2]};
  const prefix=/^((?:(?:지난|이번) ?주 )?[월화수목금토일]요일|어제|그제|그저께|오늘|지난 ?주|이번 ?주|지난번|저번|그때)(?:에|에는|엔)? /.exec(line);
  const when=prefix?.[1].replaceAll(' ','');
  if(prefix)line=line.slice(prefix[0].length);
  if(/^(?:작업 )?(?:과정|기록|이력|흐름|히스토리|내역)(?:을|를)? (?:날짜별로|시간순으로|순서대로|처음부터) (?:보여|알려) ?줘$/.test(line))
    return {mode:'trace',when};
  if(when&&/^(?:(?:뭘|무엇을|뭐) (?:수정|편집|변경)했(?:지|어|더라)|(?:뭘|뭐) 바꿨(?:지|어|더라)|(?:수정|편집|변경)한 (?:내용|거) 알려 ?줘)$/.test(line))
    return {mode:'edits',when};
  const problem=/^(?:(.+?) )?(?:왜 (?:멈췄|중단했|막혔)(?:지|더라|어)|(?:멈춘|중단한) 이유(?:가 뭐였지| 알려 ?줘))$/.exec(line);
  if(problem&&!when)return;
  const how=/^(?:(.+?) )?(?:어떻게 (?:해결했|고쳤|풀었)(?:지|더라|어)|해결 (?:방법|과정)(?:이 뭐였지| 알려 ?줘))$/.exec(line);
  if(!problem&&!how)return;
  const name=(problem||how)[1]?.replace(/^(?:문제|그 문제)(?:를|는)?$/,'').replace(/(?: 작업| 문제)(?:을|를|는|은|에서)?$/,'');
  const target=name&&workTarget(name);
  if(name&&(!target||target.rest))return;
  if(!name&&!when)return;
  return {mode:problem?'cause':'solution',when,key:target?step('stopped',target.task).key:undefined};
}

const stages={purpose:'작품 목표',next:'당시 계획',completed:'완료',pending:'보류',stopped:'중단',resumed:'재개',solution:'해결 방법',
  edited:'저장 변경',incomplete:'미완료',cancelled:'취소',withdrawn:'철회',decision:'결정'};
export function episodeText(rows,{mode,from}){
  if(!rows.length)return mode==='edits'?'해당 기간에 확인되는 편집 기록이 없어.':'해당하는 작업 기록을 찾지 못했어.';
  const lines=rows.map(r=>r.date+' · '+stages[r.stage]+' · '+r.text);
  if(from&&!rows.some(r=>r.stage==='stopped'))lines.push('해당 기간의 중단 기록이나 중단 사유는 확인되지 않아.');
  if((mode==='solution'||from)&&!rows.some(r=>r.stage==='solution'))lines.push('해결 방법은 기록에서 확인되지 않아.');
  return lines.join('\n');
}
