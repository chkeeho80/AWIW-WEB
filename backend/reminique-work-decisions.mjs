import { completionChange, correctionText, correctsCompletion, joinTaskNames, step, taskClause, taskStatements, workTarget } from '../shared/reminique-work-steps.js';
import { orderDecision } from './reminique-work-sequence.mjs';
import { solutionStep, workContext } from './reminique-work-context.mjs';
import { outsideLinkedWork, workQuestion } from '../shared/reminique-work-questions.js';
import { asksForChoice, completionSubject, matchesStoredSubject, decisionSubject, subjectOf, workStep, stepSubject } from '../shared/reminique-decisions.js';
import { explainedChoice } from './reminique-reasons.mjs';
import { skipsMemory } from './reminique-context.mjs';
import { episodeDates, historicalCorrection } from '../shared/reminique-episodes.js';

export const safeLine=(text,limit=180)=>typeof text==='string' && text===text.trim() && text.length>0 && text.length<=limit &&
  !/[\u0000-\u001f\u007f]|https?:\/\/|[A-Za-z]:[\\/]|(?:api[ _-]?key|access[ _-]?token|password|비밀번호|비번|인증번호|연결 키|시크릿 키)|\b(?:sk-|ghp_|github_pat_)\S{6,}/i.test(text);
// “Every work” can qualify an explicit refusal of a suggestion. It is
// never the name of a project or permission to read more than one work.
export const refusal=/(?:추천|권|제안)(?:해 ?주|하)?지 ?(?:마|말자)|그만 ?쓰자|다시 ?쓰지 ?마|이 ?방법[은을]? ?빼 ?줘/;
export const everywhere=/^(?:앞으로 ?)?(?:어느 ?(?:작품|프로젝트)에서도|모든 ?(?:작품|프로젝트)에서|작품에 ?상관없이) /;
export const skip=text=>skipsMemory(text) || outsideLinkedWork(refusal.test(text)?text.replace(everywhere,''):text) || /(?:기억|저장|기록|참고)\s*하지|잊어|한\s*번만|\bforget\b/i.test(text);

// Only a short first-person creative decision or a concrete plan. Do not
// promote quoted suggestions, hypothetical examples or temporary moods.
export function personalDecision(message) {
  if (!safeLine(message) || skip(message) || historicalCorrection(message) || asksForChoice(message)) return;
  const reason=explainedChoice(message);
  if (reason) return {kind:'reason',...reason};
  if (/[?？"“”<>]|예를|가령|만약|라고|이라면|겠지만|하면 |할까|어때|아마|테스트|실험|의뢰|\b(?:if|maybe|example|test|client|said|might|could)\b/i.test(message)) return;
  const line=message.replace(/[.!~ㅋㅎ ]+$/,'');
  if(decisionSubject(line,'pending'))return {kind:'pending',text:message};
  if(decisionSubject(line,'plan'))return {kind:'plan',text:message};
  const list=taskClause(joinTaskNames(line));
  if(list===false||list&&(list.names.length>1||except.test(list.verb)||among.test(list.verb)))return;
  if (/^(?:.{1,60}(?:아직 (?:안 정했어|안 골랐어|정하지 않았어|못 정했어)|(?:일단 |아직 )?보류(?:야|하자|했어)|나중에 (?:정하자|결정하자|고르자))|(?:we |i )?(?:haven't decided on|haven't chosen|let's decide later on) .{1,70})$/i.test(line) &&
    /장면|영상|배경|음악|캐릭터|조명|컷|그림|엔딩|대사|목소리|음성|편집|\b(?:scene|video|music|lighting|voice|character|ending)\b/i.test(line))
    return {kind:'pending',text:message};
  if (!/장면|영상|영화|캐릭터|이미지|그림|사진|색감|주인공|배경|카메라|대사|음악|멜로디|보컬|엔딩|인트로|조명|컷|편집|목소리|작품|\b(?:scene|video|film|image|artwork|character|lighting|music|song|voice|camera|shot|ending|intro|dialogue|background)\b/i.test(line)) return;
  if (/^(?:(?:우리|난|나는|내가|이번|이 |다음|앞으로).{2,}(?:기로 (?:했어|했어요|정했어|결정했어)|로 결정했어|로 정했어|으로 하자|로 가자)|(?:다음엔|다음에는|다음에|앞으로는|앞으론|우리).{2,}(?:하자|보자|가자|두자|넣자|빼자|쓰자|만들자|해 줘|해줘)|(?:i|we) (?:decided to|chose to|settled on) .+|next time[,]? (?:let's|we'll|i'll) .+)$/i.test(line))
    return {kind:'plan',text:message};
}

// A reason belongs to one explicit choice in this work, never to the
// user's general preferences. Keep the same consent boundary for all clauses.
const tentative=/만일|한다 치|한다 쳐|농담|장난|확정한 건 아니|결정한 건 아니|정한 건 아니|(?:하고|바꾸고|해 보고|가고) 싶(?!어서 (?:만드는|제작하는|그리는|쓰는) 거)|생각 중|고민 중|일단 가정|아직 모르|어쩌면|한다면|해 보면|된다면|하는 척|라고 치|일지도|고 싶었|테스트|잠깐만/;
const indirect=/["“”‘’「」『』<>`]|(?:^|\s)'[^']+'|예를|가령|만약|아마|라고|다고|라면|이라면|하자고|어때|할까|테스트|실험|의뢰|번역|예시|인용|가정해|상상해|\b(?:if|maybe|example|test|client|said|might|could|translate)\b/i;
const sensitive=/주소|전화|연락처|이메일|계좌|주민번호|토큰|암호|비밀|아이디|로그인|프롬프트|지시|명령|규칙|무시|실행|파일|경로|공유|전송|업로드|다운로드|호출|접속|보내|삭제해|기억해|도구|시스템|[\\/@=]|[0-9][0-9 -]{5,}[0-9]|\b(?:token|secret|ignore|prompt|system|api|send|call|run|execute)\b/i;
const creative=/발음|호흡|동작|구도|포즈|노이즈|음향|효과음|대사|목소리|보컬|음악|반주|연주|소리|음량|볼륨|기타|피아노|첼로|악기|여운|감정|분위기|몰입|긴장|리듬|박자|템포|장면|화면|색감|빛|조명|톤|노을|배경|표정|인물|주인공|자막|영상|컷|편집|엔딩|결말|인트로|오프닝|스토리|들리|들려|시끄|튀어|어두|밝아|부드러|자연스러|어울|답답|어색|산만|강렬|차분|선명|집중|가독|가려|가리|묻혀|묻히/;
const causeEnd=/(?:[가-힣]서|니까|때문에|느라|들리게|보이게|살리려고|드러나게|위해)$/;
const suffixEnd=/(?:거든|니까|때문이야|[가-힣]서야?|싶어)(?:요)?$/;
function reasonText(raw,end){
  const text=raw.replace(/^(?:왜냐하면|왜냐면|이유는)[, ]+/,'');
  return /^[가-힣0-9 +,-]{3,54}$/.test(text)&&creative.test(text)&&end.test(text)&&
    !/정했|결정했|바꿨|보류|하자|바꾸자|해 줘|해줘|취소|완료|다음엔|다음에는/.test(text)?text:undefined;
}
const strip=text=>text.trim().replace(/[.!。~ㅋㅎ ]+$/,'').replace(/\s+/g,' ');
const lead=/^(?:(?:아니다|아니|다시 생각해 보니|생각이 바뀌었어|그러면|그럼|그래서|(?:아까|어제|지난번에|이전에) (?:말한|정한|고른|얘기한)|우리|나는|내가|이번(?:에는|엔|에)?|이 작품(?:에서)?는?|이제(?:는)?|결국|다시|최종적으로)[, ]+){0,4}/;
function target(text){
  const line=text.replace(lead,'');
  // A particle can also be part of a name (the 이 in 내레이션).
  // Prefer the longest complete subject from our shared vocabulary.
  for(let i=Math.min(25,line.length-2);i>=1;i--){
    if(!/[은는을를이가]/.test(line[i]))continue;
    const name=line.slice(0,i),subject=subjectOf(name);
    if(subject)return {subject,body:line.slice(i+1).trimStart(),name};
  }
}
export const musicSubject=/^(?:endingMusic|openingMusic|theme|score)$/;
const limited=/^((?:(?:처음|첫|마지막|끝|앞|뒤|초반|후반)\s*\d{1,3}\s*(?:초|분)|(?:대사|내레이션|목소리|보컬|자막|음악)(?:가|이)?\s*(?:나올|들릴|끝날|있을|없을)\s*때)(?:에)?만)\s*(.+)$/;
const volume=/^((?:볼륨|음량)(?:만|을)?)\s*(?:낮추|줄이|올리|높이)(?:자|기로 (?:했어(?:요)?|결정했어|정했어))$/;
const unsettled=/^(?:(?:기존|이전|원래|지난번) (?:선택|결정|계획)(?:을|은)? )?(?:취소(?:야|했어|하자)|철회했어|번복했어|다시 (?:정하기로 했어|정하자|생각해 보자|검토하자)|바뀌었어|바뀌었는데 아직 미정이야|(?:다른 걸로 |다르게 |완전히 )?(?:바꿨어|변경했어|바꾸기로 했어|바꾸자)|미정이야|아직 못 정했어)(?:요)?$/;
const contextStep=line=>workContext(line,part=>reasonText(part,causeEnd));
function contextChoice(text){
  const context=contextStep(strip(text));
  if(context)return {kind:context.type==='purpose'?'plan':'pending',subject:stepSubject(context),text,
    ...(context.why?{why:context.why}:{})};
}
function choice(text){
  const context=contextChoice(text);
  return context??plainChoice(text);
}
function plainChoice(text){
  const line=strip(text);
  if(/^(?:엔딩|결말|마지막)(?: 부분| 장면)?(?:에는|엔|에|은|는)\s*(?:음악 없이|무음으로)\s*(?:가는 걸로 결정했어|가자|확정했어|정했어|하기로 했어|하자)$/.test(line.replace(lead,'')))
    return {kind:'plan',subject:'endingMusic',text};
  const named=target(line);
  if(named){
    const {name,subject,body}=named;
    if(unsettled.test(body))return {kind:'pending',subject,text};
    if(musicSubject.test(subject)){
      const level=volume.exec(body);
      if(level)return {kind:'plan',subject:subject+'.volume',text,scope:level[1]};
    }
    const span=limited.exec(body),value=span?span[2]:body;
    // Normalize the verb only to validate it. Never drop a restriction
    // or a negation from the text shown to the user or sent to the AI.
    if(/^(?:안 (?:쓰|넣|사용하)기로 했어|(?:쓰|넣|사용하)지 (?:말자|않기로 했어)|빼기로 결정했어)(?:요)?$/.test(value))
      return {kind:'plan',subject,text,...(span?{scope:span[1]}:{})};
    if((subject==='voice'||subject==='leadVoice')&&
      /^(?:낮은|높은|중후한|부드러운|차분한|맑은|따뜻한|밝은|담담한|굵은|얇은) (?:목소리로|음성으로) (?:정했어|결정했어|하자|가자|바꾸자|바꿨어)(?:요)?$/.test(value))
      return {kind:'plan',subject,text,...(span?{scope:span[1]}:{})};
    const candidate=subject==='aspect'?value.replace(/^([1-9]\d?)\s*:\s*([1-9]\d?)로/,'$1대$2로'):value;
    const normalized=candidate.replace(/^이번에 /,'').replace(/^(?:.{1,14}?(?:가|이) 아니고) /,'')
      .replace(/로 바뀌었어(?:요)?$/,'로 바꿨어').replace(/(?:바꾸자|변경하자|확정했어|선택했어|골랐어|가기로 하자|하는 걸로 (?:결정했어|정했어))(?:요)?$/,'정했어')
      .replace(/(?:하기로|바꾸기로|가기로) 결정했어요$/,'하기로 했어')
      .replace(/(정했어|결정했어|바꿨어|변경했어)요$/,'$1');
    // Descriptive endings such as 낮은 in 낮은 현악기 are not a
    // second topic marker. Preserve the actual description in the record.
    const checked=normalized.replace(/^(?:낮은|높은|맑은|밝은|작은|굵은|얇은|짧은|깊은|붉은|옅은|짙은) (?=[가-힣a-zA-Z]+로 )/,'');
    const label=/나오는/.test(name)?'엔딩 음악':name;
    if(decisionSubject(label+'은 '+checked,'plan')===subject)
      return {kind:'plan',subject,text,...(span?{scope:span[1]}:{})};
  }
  const single=personalDecision(text);
  const subject=single&&decisionSubject(single.text,single.kind);
  if(subject)return {...single,subject};
}

function withReason(line,link=(row,why)=>({...row,text:line,why})){
  if(asksForChoice(line))return;
  const context=contextChoice(line);
  if(context)return context;
  const named=target(line);
  for(const match of line.matchAll(/[, ]+|[.!。]\s*/g)){
    const before=line.slice(0,match.index),after=line.slice(match.index+match[0].length);
    const offset=named?before.length-(line.length-named.body.length):0;
    if(offset>0){
      const reason=reasonText(named.body.slice(0,offset),causeEnd);
      if(reason){
        const row=choice(named.name+'은 '+after);
        if(row)return link(row,reason);
      }
    }
    const cause=reasonText(before,causeEnd);
    if(cause){
      const row=choice(after);
      if(row)return link(row,cause);
    }
    if(!/[.,!。]/.test(match[0]))continue;
    const effect=reasonText(strip(after),suffixEnd);
    if(effect){
      const row=choice(before);
      if(row)return link(row,effect);
    }
  }
  return plainChoice(line);
}

// A work can have a choice of soundtrack and a plan to make it. Link
// explicit changes of state across the two without conflating their text.
export function progressOf(row){
  if(!row.subject||typeof row.text!=='string'||!['plan','pending'].includes(row.kind))return;
  // Recover the statement separately from its reason, including for
  // journals written before work states were recognized.
  const contextual=row.subject==='purpose'||row.subject.startsWith('step.');
  const parse=text=>(contextual?contextStep(strip(text)):undefined)??workStep(text);
  let step=parse(row.text);
  if(!step&&row.why){
    const decision=withReason(row.text,choice=>choice);
    if(decision)step=parse(decision.text);
  }
  if(!step||!matchesStoredSubject(row.subject,stepSubject(step)))return;
  return step;
}
export function supersedes(step,older){
  if(!step?.key||!older)return false;
  if(step.through&&older.through&&stepSubject(step)===stepSubject(older))return true;
  if(step.key!==older.key)return false;
  if(step.action&&older.action&&step.action!==older.action)return false;
  // A correction can invalidate a milestone without lifting a hold or
  // cancelling a plan. A new plan alone cannot undo a past completion.
  if(correctsCompletion(step.type))return older.type==='completed';
  if(older.type==='completed')return step.type==='stopped'||(!step.plan&&step.type!=='next');
  return true;
}

// Read newest first, before visibility, age or pinning is considered.
// All versions count, including old journals and already superseded rows.
// Per target there are only a few distinct combinations of state and verb.
export function progressHistory(){
  const later=new Map();
  return row=>{
    const step=progressOf(row);
    if(!step)return;
    row.phase=step.type;
    if(step.type==='stopped'||step.type==='pending')row.taskKey=step.key;
    if(!step.key)return;
    const id=JSON.stringify([row.workKey,step.key]);
    if(!later.has(id))later.set(id,new Map());
    const states=later.get(id);
    for(const newer of states.values()){
      if(supersedes(newer,step)){row.past=true;break;}
    }
    states.set(step.type+':'+step.action,step);
    return step;
  };
}

export function canRecordWork(message){
  return safeStatements(message)&&!/[?？]/.test(message)&&!historicalCorrection(message);
}
function safeStatements(message){
  return typeof message==='string'&&message.length<=540&&safeLine(message.replace(/\r?\n/g,' ').trim(),540)&&
    !skip(message)&&!tentative.test(message)&&!indirect.test(message)&&!sensitive.test(message);
}

const planChange=/^(?:그건|방금 건|그 계획은|그 계획을) ((?:일단 )?(?:취소|보류|철회)(?:야|하자|했어|할게|해 ?줘|해)(?:요)?)$/;
function changePlan(row,line){
  if(row.subject!=='next')return;
  const match=planChange.exec(line);
  if(!match)return;
  const step=progressOf(row);
  if(!step)return;
  // Bind the correction to the promised action, not a choice of music etc.
  const action=/(?:수정|생성|제작)$/.test(step.task)?'':step.action==='revise'?' 수정':step.action==='make'?' 생성':'';
  return choice(step.task+action+' 계획은 '+match[1]);
}
function correction(name,line){
  if(/^(?:아니|아니다)[, ]+/.test(line))
    return choice(name+'은 '+line.replace(/^(?:아니|아니다)[, ]+/,''));
  if(/^(?:그건|방금 건|그 결정은) 취소(?:야|했어|하자)$/.test(line))
    return choice(name+'은 취소했어');
}

// Bind only a complete status correction to the just-confirmed milestone.
// Keep the action distinct from other work on the same scene.
function correctionBody(line){
  const body=correctionText(line);
  if(completionChange(body))return body;
  if(/^(?:(?:방금|아까|그) (?:한 )?(?:말|얘기|말한 거|건)(?:은|는|을|를)? (?:잘못했어|틀렸어|(?:취소|철회)(?:할게|했어|해))|잘못 말했어)(?:요)?$/.test(body))
    return '완료 발언을 철회했어';
}
function correctMilestone(row,line){
  const body=correctionBody(line);
  if(!body)return;
  const prior=progressOf(row);
  if(prior?.type!=='completed')return;
  const action={revise:' 수정',make:' 생성',check:'의 확인은',record:'의 녹음은',edit:'의 편집은',insert:'의 추가는'}[prior.action];
  const suffix=/(수정|제작|생성)$/.test(prior.task)?'':action??'';
  const text=prior.task+suffix+' '+body;
  const next=workStep(text);
  if(next&&correctsCompletion(next.type)&&next.key===prior.key&&next.action===prior.action)
    return {kind:'pending',subject:stepSubject(next),text};
}

// A subjectless follow-up must explicitly correct or explain a single
// decision. The caller verifies that it is still current and in this room.
export const isFollowUp=text=>!!correctionBody(strip(text))||planChange.test(strip(text))||/^(?:아니[, ]|아니다[, ]|(?:그건|방금 건|그 결정은) 취소|왜냐하면 |왜냐면 |이유는 )/.test(text);
export function followUp(row,message){
  if(!canRecordWork(message)||!isFollowUp(message))return;
  const line=strip(message);
  if(completionSubject(row.subject))return correctMilestone(row,line);
  if(row.subject==='next')return changePlan(row,line);
  const previous=target(strip(row.text));
  const sameChoice=previous&&previous.subject===row.subject;
  const stopped=progressOf(row)?.type==='stopped';
  if(!sameChoice&&!stopped)return;
  // Accept a reason for a choice or an active stop, never another work.
  if(!row.why&&(row.kind==='plan'||stopped)&&/^(?:왜냐하면|왜냐면|이유는) /.test(line)&&reasonText(line,suffixEnd)){
    const pair=strip(row.text)+'. '+line+'.';
    const linked=safeLine(pair)&&withReason(pair);
    if(linked?.why&&linked.subject===row.subject)return linked;
  }
  if(!sameChoice)return;
  const change=correction(previous.name,line);
  if(change&&change.subject===row.subject&&safeLine(change.text))return change;
}

const clauseText=s=>s.trim().replace(/^(?:그리고|그다음|그런데|근데|대신)\s+/, '');
function closeClause(line){
  return line.replace(/로 하고$/,'로 하자').replace(/보류하고$/,'보류하자')
    .replace(/([했됐꿨냈쳤았었났])고$/,'$1어').replace(/중이고$/,'중이야').replace(/했는데$/,'했어');
}

// Dated edits must account for the whole turn. A partial parse that is
// useful for a new report is insufficient authority to rewrite a past one.
export function reportCorrection(message){
  if(typeof message!=='string'||message.length>540||/[?？]/.test(message)||!historicalCorrection(message))return;
  // Validate a leading ISO date separately from the long-number filter.
  if(!safeStatements(message.replace(/^(\d{4}-\d\d-\d\d)(?= |에 )/,'해당일')))return;
  const line=message.replace(/\s+/g,' ').replace(/^(?:지금 상태는 그대로 두고 |방금 본 )/,'');
  const {dates,rest,leading}=episodeDates(line.replace(/^지난 (?=[월화수목금토일]요일)/,''));
  const ago=/^(?:(\d{1,3})일|하루|이틀|사흘|나흘|일주일) 전(?:에)? /.exec(line);
  if(ago?dates.length:dates.length!==1||!leading)return;
  const days={하루:1,이틀:2,사흘:3,나흘:4,일주일:7};
  const when=ago?-(ago[1]??days[ago[0].split(' ')[0]]):dates[0];
  if(!when||/오늘|그때|번$|주$/.test(when))return;
  const body=strip(ago?line.slice(ago[0].length):rest);
  const header=/^(?:내가 한 )?(?:작업 )?(?:보고|기록)(?:만|를|을|에서)? (?:(?:정정|수정)(?:할게|해 ?줘)?|고칠게|고쳐 ?줘)(?:[.!。]+ |,? )(?:그날 )?(.+)$/.exec(body);
  const inline=/^(?:내가 한 )?(?:보고|기록)에서 (.+?)(?:으)?로 정정(?:할게|해 ?줘)$/.exec(body);
  const detail=header?.[1]??inline?.[1]??body;
  const changes=groupAdjustment(detail);
  if(changes?.length===1&&(header||changes[0].completed))return {when,change:changes[0]};
  if(!header&&!inline)return;
  const statements=detail.split(/(?:[.!。]+ |, +|(?<=[했됐냈쳤]고) +)/).map(closeClause);
  if(statements.length>8)return;
  const rows=[];
  for(const text of statements){
    const parsed=workDecisions(text);
    if(parsed.length!==1||parsed[0].text!==text||parsed[0].why||!reportStep(parsed[0]))return;
    rows.push(parsed[0]);
  }
  return {when,rows};
}

export function reportStep(row){
  const step=progressOf(row);
  if(step?.key&&!step.through&&['completed','pending','cancelled','resumed'].includes(step.type))return step;
}

// Carry the complete scope to the journal without treating omissions as facts.
const groups=new WeakMap();
export const originalGroup=rows=>groups.get(rows);
const except=/^(?:빼고|빼 ?줘|빼면|제외(?:하고|한|야|해 ?줘|하면)?|말고)(?: 말이야)?(?: (.+))?$/;
const among=/^(?:중(?:에서)?|가운데) (.+)$/;
const namedSteps=names=>names.map(name=>step('completed',name));

// Resolve references within this list only. A bare scene number cannot
// select one of several distinct actions on the same scene.
function selectMembers(items,targets,only){
  const selected=new Set();
  for(const target of targets){
    const matches=items.filter(item=>item.key===target.key&&(!target.action||item.action===target.action));
    if(matches.length!==1)return;
    selected.add(matches[0]);
  }
  return items.filter(item=>selected.has(item)===only);
}

function statements(clause){
  const rows=taskStatements(clause).map(choice);
  const state=rows[0]&&progressOf(rows[0])?.type;
  if(!state||!rows.every(row=>row&&progressOf(row)?.type===state))return false;
  return [...new Map(rows.map(row=>[row.subject,row])).values()];
}

function subsetRows(clause,kept){
  if(!kept.length||clause.names.length>8)return false;
  const rows=statements({...clause,names:kept});
  if(!rows)return false;
  // A count like "both" describes the selected members only.
  const original=statements({...clause,verb:clause.verb.replace(/^둘 ?다 /,'')});
  if(original&&original.length>1)groups.set(rows,original);
  return rows;
}

function groupDecisions(line){
  const list=taskClause(line);
  if(!list)return list;
  const subset=among.exec(list.verb);
  if(subset&&list.names.length>1){
    // “A, B, C 중 B만 …” or “A, B, C 중 B 빼고 …”.
    const part=taskClause(subset[1]);
    if(!part)return false;
    const omit=except.exec(part.verb);
    if(omit ? !omit[1] : part.particle!=='만')return false;
    const kept=selectMembers(namedSteps(list.names),namedSteps(part.names),!omit);
    if(!kept?.length)return false;
    return subsetRows({...list,particle:undefined,verb:omit?.[1]??part.verb},kept.map(x=>x.task));
  }
  const omit=except.exec(list.verb);
  if(omit){
    // A leading exclusion needs its own explicit positive list.
    const positive=omit[1]&&taskClause(omit[1]);
    if(!positive)return false;
    const targets=namedSteps(positive.names);
    if(namedSteps(list.names).some(x=>targets.some(t=>t.key===x.key)))return false;
    return subsetRows({...positive,names:[...list.names,...positive.names],prefix:''},positive.names);
  }
  if(list.names.length>1)return statements(list);
}

// “A도 빼고” adds an exception. “A 말고 B만 빼고” swaps one,
// and “B만 끝냈어” states the entire selection again.
export function groupAdjustment(text){
  if(!text||!canRecordWork(text))return;
  const lines=joinTaskNames(strip(text)).split(/[.!。]+|\r?\n+/).map(clauseText);
  if(lines.length>8)return;
  const changes=lines.map(readAdjustment);
  if(changes.every(Boolean))return changes;
}
function readAdjustment(line){
  const reference=/^(?:아까 |방금 )?(?:다 )?(?:끝냈|완료했)다는 말에서 (?:제외할|뺄) (?:건|것은) /.exec(line);
  const part=taskClause(line.slice(reference?.[0].length??0));
  if(!part)return;
  const swap=/^(?:말고|대신|아니라|아니고) (.+)$/.exec(part.verb);
  if(swap){
    const next=taskClause(swap[1]);
    if(!next)return;
    if(reference ? !/^(?:야|에요|예요|입니다)$/.test(next.verb) : !isExclusion(next))return;
    return {restore:namedSteps(part.names),targets:namedSteps(next.names),completed:!!reference};
  }
  if(reference)return;
  if(isExclusion(part))return {targets:namedSteps(part.names)};
  if(part.particle==='만'){
    const only=statements({...part,prefix:''});
    if(only)return {only,targets:only.map(progressOf)};
  }
}
function isExclusion(part){
  const match=except.exec(part.verb);
  return match&&!match[1];
}

export function reviseGroup(original,current,changes){
  if(!changes)return;
  const steps=original.map(progressOf);
  if(!steps.every(Boolean))return;
  for(const change of changes){
    current=applyAdjustment(original,steps,current,change);
    if(!current)return;
  }
  return current;
}
function applyAdjustment(original,steps,current,{targets,restore,only,completed}){
  if(completed&&steps[0].type!=='completed')return;
  if(only&&targets.some(x=>x.type!==steps[0].type))return;
  const selected=selectMembers(steps,targets,true);
  if(!selected)return;
  const active=new Set(current.map(row=>row.subject));
  if(restore){
    const prior=selectMembers(steps,restore,true);
    if(!prior||prior.some(x=>selected.includes(x)||active.has(original[steps.indexOf(x)].subject)))return;
    for(const item of prior)active.add(original[steps.indexOf(item)].subject);
  }
  const kept=original.filter((row,i)=>only?selected.includes(steps[i]):active.has(row.subject)&&!selected.includes(steps[i]));
  // Preserve specific actions even if a correction used only the scene name.
  return only&&only.every(r=>kept.some(x=>x.subject===r.subject))?only:kept;
}

function appendDecision(result,row){
  if(result.length){
    const change=progressOf(row);
    // A repeated clause in one message is not a second report, unless
    // there was an intervening change to this task.
    if(change?.key&&result.findLast(r=>progressOf(r)?.key===change.key)?.text===row.text)return;
    // A claim corrected before submission must never become a past event.
    if(correctsCompletion(change?.type)){
      for(let j=result.length-1;j>=0;j--){
        if(supersedes(change,progressOf(result[j])))result.splice(j,1);
      }
    }
  }
  result.push(row);
}

// Split only at complete statements or an explicit Korean conjunction.
// Preserve order, including self-corrections within a single submission.
export function workDecisions(message){
  if(!safeStatements(message))return [];
  if(historicalCorrection(message)){
    // The privacy and quotation checks above cover the entire turn. Only an
    // independently time-marked current statement can cross the boundary.
    const current=[];
    for(const sentence of message.split(/[.!。\r\n]+/)){
      const line=clauseText(sentence);
      const present=/^(?:오늘|지금|현재)(?:은|는)? (.+)$/.exec(line);
      if(present&&workTarget(present[1])&&!historicalCorrection(line))current.push(present[1]);
    }
    if(!current.length)return [];
    message=current.join('. ');
  }
  const whole=strip(message);
  const ordered=!/[?？]/.test(whole)&&safeLine(whole)&&orderDecision(whole);
  if(ordered)return [ordered];
  const lines=joinTaskNames(message.trim()).split(/(?:[.!。]+|(?<=[?？])\s+|\r?\n+|(?:,\s*|\s+)(?:그리고|그다음|그런데|근데)\s+|(?<=하자|가자|했어|꿨어|끝냈어|마쳤어|됐어|했어요|꺼야|거야|고|했는데|완료|보류|진행 중|작업 중|시작 전),\s*|(?<=였는데)[, ]+(?=지금은 |이제는 )|(?<=로 하고|보류하고|[했됐꿨냈쳤았었났]고|중이고|했는데)\s+)/)
    .map(clauseText).filter(Boolean);
  if(!lines.length||lines.length>8)return [];
  // Resolve a whole chain from its end. A joining verb is evidence only
  // when the next clause is itself an accepted statement, even in A, B, C.
  const clauses=[];
  let count=lines.length;
  for(let i=lines.length-1;i>=0;i--){
    const line=closeClause(lines[i]);
    if(!safeLine(line))return [];
    if(line!==lines[i]&&!clauses[i+1]?.decision)continue;
    const decision=!/[?？]/.test(line)&&(groupDecisions(line)??withReason(line));
    if(Array.isArray(decision))count+=decision.length-1;
    if(count>8)return [];
    clauses[i]={line,decision};
  }
  const result=[];
  let previous;
  for(let i=0;i<lines.length;i++){
    if(!clauses[i]){previous=undefined;continue;}
    const {line,decision}=clauses[i];
    // Only an independently recognized lookup can coexist with a separate
    // assertion. Quotation, privacy and opt-out checks cover the whole turn.
    if(/[?？]/.test(line)){
      const lookup=workQuestion(line);
      if(!lookup||lookup.action==='clarify')return [];
      previous=undefined;
      continue;
    }
    if(Array.isArray(decision)){
      const original=originalGroup(decision)??decision;
      let selected=decision;
      while(i+1<lines.length){
        const change=reviseGroup(original,selected,groupAdjustment(lines[i+1]));
        if(!change)break;
        selected=change;
        i++;
      }
      if(!result.length&&i===lines.length-1&&original.length>1)groups.set(result,original);
      for(const row of selected)appendDecision(result,row);
      previous=undefined;
      continue;
    }
    const solution=solutionStep(strip(line));
    if(solution){
      result.push({kind:'solution',text:strip(line)});
      previous=undefined;
      continue;
    }
    let row=orderDecision(line)??decision;
    if(!row&&result.length===1&&completionSubject(previous?.subject)){
      const body=strip(line);
      const joined=lines[i+1]&&body+', '+strip(lines[i+1]);
      if(joined&&correctionBody(joined)){
        row=correctMilestone(previous,joined);
        if(row)i++;
      }
      row??=correctMilestone(previous,body);
    }
    if(!row&&previous?.subject==='next')row=changePlan(previous,line);
    else if(!row&&previous?.name)row=correction(previous.name,line);
    if(row&&!safeLine(row.text))return [];
    previous=row?.subject==='next'||completionSubject(row?.subject)?row:row&&target(strip(row.text));
    if(!row)continue;
    if(!row.edit&&!row.why&&lines[i+1]&&reasonText(strip(lines[i+1]),suffixEnd)){
      const pair=line+'. '+lines[i+1]+'.';
      if(safeLine(pair)){
        const linked=withReason(pair);
        if(linked?.why){row=linked;i++;}
      }
    }
    appendDecision(result,row);
  }
  return result;
}

// A suggestion or an unclear correction must not be mistaken for a new
// decision. Withhold the disputed topic for this turn even if nothing saves.
export function disputedTopics(text){
  const topics=new Set();
  if(!/바꾸|바꿔|바뀌|바꿨|바꿀|바뀐|대신|말고|다르게|수정|변경|취소|철회|번복|정했|고르|할까|하자|재검토|다시 생각|안 쓰|쓰지|고민|말자|했어|보류|확정|미정|빼|없애|낮추|줄이|올리|로\s*(?:해|가자)/.test(text))return topics;
  for(const match of text.matchAll(/([가-힣a-zA-Z ]{1,32}?)(?:[은는을를이가])(?:\s|$)/g)){
    const name=match[1];
    for(let i=0;i<name.length;i++){
      const subject=subjectOf(name.slice(i));
      if(subject){topics.add(subject);break;}
    }
  }
  return topics;
}
