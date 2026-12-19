import { skipsMemory } from './reminique-reference.js';
import { decisionQuestion } from './reminique-decisions.js';
import { step, workContextQuestion, workQuestionText, workTarget } from './reminique-work-steps.js';

// A room has exactly one linked work. A different owner or project cannot
// be resolved by consulting that work, even in the absence of a question mark.
const project=/(?:다른|별도(?:의)?|새로운|새|옆(?:쪽)?|저쪽|이전|예전|지난|(?:전|예전|이전)에 (?:하던|만들던|만든))\s*(?:작품|프로젝트|대화(?:방)?|방(?!법|향|식)|작업물)|\b(?:other|another|different|previous|new)\s+(?:project|work|room|chat)\b/i;
const owner=/(?:^|[\s,])(?!(?:내가|제가|우리가|나의|저의|우리의|저희의) )[\p{L}\d]+(?:의 (?:작품|프로젝트)|(?:네|[이가] (?:만든|하던|작업한)) (?:작품|프로젝트|작업 (?:기록|이력|일지|내역)))/u;
// A title in front of "project" is not proof that it is the room's work.
// The reader gets a link key, never an inventory of private project titles.
const named=/(?:^|[\s,])(?!(?:이|이번|같은|지금|현재|우리|내|제|저희|하던|작업하던|어제|오늘|아까|지난번|연결된)(?: |(?=프로젝트|작품|대화방)))\S+ ?(?:프로젝트|작품|대화방)(?:의|에서|에선|에는|에 | (?:작업|기록|이력|이어|계속))/;
const alternateMedia=/(?:다른|새로운|새|옆|저쪽)\s*(?:영상|영화|이미지|그림|편집본)/;
export function outsideLinkedWork(line){
  // Creating a new image inside this project is still an ordinary brief.
  return project.test(line)||owner.test(line)||named.test(line)||alternateMedia.test(line)&&
    /[?？]|기억나|했더라|했었지|였지|(?:기록|이력|과정|내역|결정|진행)\s*(?:을|를|은|는|이|가)?\s*(?:알려|보여|정리)/.test(line);
}
const outside=/(?:다른 ?사람|타인|남)의 |예시|번역|인용|(?:저장|기억|기록|참고)\s*하지|이번만|잊어|추천|제안|만들어\s*줘|어울릴|하면\s*좋|할까|말고|대신/;
export const questionWord=/뭐|뭘|무엇|어떻|어떡|어떤|어느(?!새)|무슨|누구(?!나)|얼마|몇(?!몇)|왜(?!냐)/;
const past=/했|였|었|았|됐|뤘|뒀|췄|넣은|고른|골랐|정한|쓴|뺀|하기로|하자고/;
export function workRecallScope(line){
  if(!line||outside.test(line)||outsideLinkedWork(line)||skipsMemory(line)||alternateMedia.test(line)||/[.。?!？"'“”‘’「」<>]/.test(line))return false;
  if(/\s(?:그리고|그런데|근데) |(?:정했|바꿨|했)고 |(?:하자|가자), /.test(line))return false;
  // A listening or shopping history is not a work decision.
  if(/(?:들은|들었던|듣던|듣고 있는|구매한|구입한|산) (?:노래|곡|음악)/.test(line))return false;
  return true;
}
function recalling(line){
  if(!workRecallScope(line))return false;
  if(/(?:^| )(?:지금|현재)(?:은|는)? /.test(line)&&/(?:결정|정해진|정한|결론)/.test(line)&&
     questionWord.test(line)&&/(?:야|나요|지|더라|어요)$/.test(line))return true;
  if(/기억\s*(?:나|나니|나요|나지|하고 있어)$/.test(line))return true;
  if(/(?:알려 ?(?:줘|줄래|주세요)|상기시켜 ?줘)$/.test(line))
    return /정한|정해|정했던|정했|했던|하기로|기로 한|자고|고른|골랐|그때|지난번|저번|전에|원래|남은/.test(line);
  // "보류했어" and "아직 안 정했어" are statements. Past tense by
  // itself, and a stated cause such as "때문에", are not recall cues.
  if(/(?:던가|았나|었나|였나|했나|아직이야|었지|았지|였지)$/.test(line)&&past.test(line))return true;
  return /(?:지|지요|죠|더라구?|였어|했어|았어|었어|나요|어요|야|니|냐|는지)$/.test(line)&&
    past.test(line)&&(questionWord.test(line)||/(?:이유|때문)(?:이|은|가|에)?\s*(?:었|였)/.test(line));
}

const opening=/인트로|오프닝|도입|첫(?:장면|컷|씬|부분|머리)|처음|시작(?:부|할때|할땐|하자마자|에|이랑|과)/;
const ending=/엔딩|결말|마지막(?!으로)|끝(?:에|부분|장면|컷|씬|자락|이랑)|맨(?:끝|뒤)|아웃트로/;
const ambiguity=topic=>({action:'clarify',topic});

// Compose a position with a medium. A bare song, two positions or two
// incompatible media cannot safely identify a single journal subject.
function choiceTopic(s){
  const first=opening.test(s),last=ending.test(s);
  const theme=/주제곡|테마곡|메인테마|타이틀곡/.test(s);
  const score=/배경음|브금|bgm|(?:배경|뒤에).{0,10}깔/.test(s);
  const music=theme||score||/음악|노래|악기|사운드트랙|(?<![작편왜굴])곡/.test(s);
  const light=/조명|라이팅|빛(?:을|은|이|으로|쓰|주|뭐|어떻|$)/.test(s);
  const narrate=/내레이션|나레이션|해설|내레이터/.test(s);
  const lead=/주인공|주연/.test(s);
  const voice=narrate||/목소리|음성|목청|보이스/.test(s);
  const aspect=/화면비|영상비율|가로(?:랑|와|대)?세로|몇대몇|종횡비/.test(s);
  const grade=/색감|색조|컬러|색깔|무슨색|어떤색|팔레트/.test(s)&&/전체|전반|영상|작품|그림|영화|색감|팔레트/.test(s);
  if([music,light,voice,aspect,grade].filter(Boolean).length>1)return ambiguity('choice');
  if(first&&last)return ambiguity('choice');
  if(music){
    if(theme&&score)return ambiguity('music');
    if(theme)return {subject:'theme'};
    if(first||last)return {subject:first?'openingMusic':'endingMusic'};
    if(score)return {subject:'score'};
    return ambiguity('music');
  }
  if(light)return first||last?{subject:first?'openingLight':'endingLight'}:ambiguity('light');
  if(voice)return lead!==narrate?{subject:lead?'leadVoice':'voice'}:ambiguity('voice');
  if(aspect)return {subject:'aspect'};
  if(grade)return {subject:'grade'};
  if(/소리|사운드|효과음|오디오/.test(s))return ambiguity('sound');
  if(/의상|폰트|글꼴|소품|자막|카메라|배우|렌즈|배경|구도|장소|배역/.test(s))return ambiguity('choice');
  if(/엔딩|결말|마지막(?:장면|컷|씬)|끝내기로|끝맺|마무리하기로/.test(s))return {subject:'ending'};
}

export function workQuestion(text){
  const context=workContextQuestion(text);
  if(context)return {action:'read',...context};
  const exact=decisionQuestion(text);
  if(exact)return exact;
  if(text.length>120)return;
  const line=workQuestionText(text);
  if(!recalling(line))return;
  const s=line.toLowerCase().replace(/[\s,]+/g,'');
  const reason=/왜|이유|때문|뭐가문제/.test(s);
  const task=workTarget(line.replace(/^(?:(?:그때|우리|전에|어제|원래|아까) +){1,3}/,''))?.task;
  if(reason&&/멈췄|멈춘|그만뒀|중단했|중단한|손놓|막혔|보류했/.test(s)){
    return {action:'read',focus:'stop',reason:true,...(task?{key:step('stopped',task).key}:{})};
  }
  if(/순서|(?:다음(?:에는?|엔|은|으로)?|끝내고나면)(?:우리|내가)?(?:무슨작업|어떤작업|뭘|뭐|무엇)/.test(s))
    return {action:'read',focus:'order',...(task?{after:step('next',task).key}:{})};
  if(/작품|작업|영상|이걸|이거|우리/.test(s)&&/목적|목표|의도|표현하(?:고|려)|전하려|보여주(?:고싶|려)|(?:이야기|얘기)를?하고싶/.test(s))
    return {action:'read',focus:'purpose'};
  const topic=choiceTopic(s);
  if(!topic||topic.action)return topic;
  return {action:'decisions',subject:topic.subject,...(reason?{why:true}:{})};
}
