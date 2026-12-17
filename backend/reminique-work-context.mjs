import { step, workTarget } from '../src/reminique-work-steps.js';

// Parse only a positive statement of intent for the current work. The
// surrounding message must already have passed the work journal's consent,
// quotation and sensitive-content checks. A wish or past intention is not
// evidence of a current goal.
const medium='(?:작품|작업|프로젝트|영상|영화|그림|이미지|사진|일러스트|포스터|음악|노래|곡|대본|웹툰|애니메이션|단편|예고편|광고|장면)';
const creativeAim=new RegExp(medium+'|카메라|초점|구도|관객|시청자|스토리|멜로디|색감|내레이션|보컬|연출|표현하|그리기|촬영|작곡|편집|제작|보여 ?주|들려 ?주');
const about=new RegExp('^(?:(?:이번|이|지금 만드는|우리|내) ?'+medium+'(?:의|에서)?(?:은|는|을|를)? |(?:이번|지금|현재|이제)(?:에는|엔|은|는)? |우리 )');
const aim=/^(?:목적|목표|의도|주제)(?:는|은|가|이|을|를) (.+?)(?:이야|야|이에요|예요|입니다|(?:으)?로 (?:바꿨어|변경했어|정했어)(?:요)?)$/;
const declared=/^(.+?)(?:이|가| 게) (?:목적|목표|의도|주제)(?:야|이야|예요|입니다)$/;
const express=/(?:보여 ?주|알려 ?주|들려 ?주|느끼게 하|전하|담|그리|살리|표현하|소개하|설명하|가르치|전달하|기록하|만들|남기|연출하|강조하|전달해 주|묘사하|담아내)(?:으?려는|기 위한|고자 하는|(?:으?려고|고 싶어서) (?:만드는|만든|제작하는|제작한|그리는|그린|쓰는|쓴)) (?:거야|거예요|거에요|겁니다)$/;
// Only treat an explicit recipient as the audience. A purpose clause
// ending in '위해' can also describe an effect rather than a person.
const audience=/^(?:주로 )?([가-힣]{2,12})(?:에게|한테) /;
const uncertain=/아니|아닌|않|안 하|싫|일까|싶(?!어서 (?:만드는|제작하는|그리는|쓰는) 거)|같아|원래|이전|예전|처음엔|과거|지난번|했었|였어|했는데|바랐|고민|될지|아마|했지만|했어도|했으면|려고 했다|다른 (?:장면|영상|그림|일)|(?:그|친구|감독|작가|누군가|관객)(?:가|는|이) (?:말|원하|원했)/;
const privateAside=/회사|실명|주민|생년월일|통장|카드번호|개인정보|연락|진단|병원|계정|집 ?주소|사는 곳|입금|보안|사번|인증|내 이름|본명|회원|결제/;
function purpose(line){
  if(!creativeAim.test(line))return;
  const body=line.replace(about,'');
  if(body===line&&!/^(?:작품의 |작업의 )?(?:목표|목적|의도|주제)[는은이가] /.test(line))return;
  const text=body.replace(/^(?:작업|작품)의 /,'');
  if(/^(?:목표|목적|주제|의도)[는은을를] (?:일단 )?(?:취소했어|철회했어|취소하자|없던 걸로 하자|다시 정하자|아직 미정이야)(?:요)?$/.test(text))
    return {type:'withdrawn'};
  if(uncertain.test(text))return;
  const goal=aim.exec(text)?.[1]??declared.exec(text)?.[1]??(express.test(text)?text:undefined);
  if(!goal||goal.length<2||/미정|취소|철회|없어|않는|아직|보류|미루|어떻게|이전|바꾸자|하지 마|제외|대신|뿐이/.test(goal))return;
  const who=audience.exec(goal)?.[1]?.trim();
  return {type:'purpose',...(who?{audience:who}:{})};
}

const stopEnd=/(?:멈췄어|멈춰 ?(?:뒀어|놨어|있어)|중단했어|쉬고 있어|막혔어)(?:요)?$/;
// “잠시 촬영을” and “촬영을 잠시” both qualify the stop. Keep the
// leading task when a word such as 녹음 is itself the subject.
const qualifiers=/(?: (?:일단|잠시|잠깐|우선|(?:작업|편집|제작|촬영|녹음)(?:을|은)?)){1,2}$/;
const partial=/^(?:(?:절반|반|[0-9]{1,2}(?:%|퍼센트))(?: 정도)?(?:만|까지)? ?)?(?:(?:그리|만들|수정하|다듬|편집하|작업하|녹음하|하)다(?:가)?)?$/;
function stopped(line,stopReason){
  const end=stopEnd.exec(line);
  if(!end)return;
  const target=workTarget(line.slice(0,end.index).trimEnd().replace(qualifiers,''));
  if(!target)return;
  const {task,rest}=target;
  const why=stopReason(rest);
  if(!why&&!partial.test(rest))return;
  // Pausing production leaves a separately chosen soundtrack etc. intact.
  return {...step('stopped',task,rest,true),...(why?{why}:{})};
}

export function workContext(line,stopReason){
  if(line.length>110||!/^[가-힣0-9 %,]+$/.test(line)||privateAside.test(line))return;
  return purpose(line)??stopped(line,stopReason);
}
