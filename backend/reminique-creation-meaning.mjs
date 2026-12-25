import { receiptKey } from './reminique-keys.mjs';
import { fitsCreationRole } from '../shared/reminique-creation-role.js';
import { contextOf, preferenceContext } from './reminique-preference-scope.mjs';
import { parseLine } from './reminique-voice.mjs';
import { voiceCues } from '../shared/reminique-voice-line.js';
import { effectSources } from './reminique-sfx.mjs';
import { automaticTopics, requestWords, skipsSuggestions } from './reminique-intent.mjs';

// Only the current short prompt and fixed examples go to the local worker.
// The last two examples are competitors, never destinations. An unavailable
// winning category must not promote the runner-up.
const banks={
  image:{
    keys:['scenery','people','peopleDance'],
    examples:Object.freeze(['산과 호수가 있는 자연 풍경','한 사람의 얼굴을 담은 초상 사진','무대 위에서 안무를 선보이는 댄서',
      '광고에 쓸 제품의 접사 사진','글자와 로고를 배치한 그래픽 디자인'])
  },
  video:{
    keys:['opening','ending','trailer'],
    examples:Object.freeze(['영화의 시작을 알리는 도입부 영상','영화가 끝나고 제작진 이름이 흐르는 마무리 영상','본편의 흥미를 끌어낼 짧은 예고 영상',
      '본편 중간에 삽입할 일상적인 장면','영화 제작 현장의 인터뷰 영상'])
  },
  music:{
    keys:['jazz','rock','classical'],
    examples:Object.freeze(['재즈 클럽의 스윙 리듬과 즉흥 연주','강렬한 일렉 기타 리프가 있는 록 음악','고전 클래식 오케스트라 연주곡',
      '한국 전통 국악 합주','전자음악과 힙합 리듬'])
  }
};
const unclear=/말고|대신|제외|없이|아니|아닌|않|빼고|하지 마|금지|참고|배경으로|섞|혼합|각각|결합|나눠|전환|효과음|소리만|대사|가사|연습 중|\b(?:no|not|without|never|except|rather than|instead|avoid|exclude|mix|combine|reference|lyrics|sfx)\b/i;

export function meaningPlan({surface,idea,work,canvas}){
  const bank=banks[surface];
  if(!bank||!work||canvas||skipsSuggestions(idea))return;
  const text=requestWords(idea);
  if(text.length<5||text.length>120||!/^[\p{L} ]+$/u.test(text)||unclear.test(text))return;
  // Instrument noise can be acoustically similar to a genre example.
  // Without a clear music-only request do not infer tempo or duration.
  if(surface==='music'&&/소리|소음|잡음|음향|\b(?:noise|sounds?|foley|ambience)\b/i.test(text))return;
  const context=preferenceContext(surface,idea);
  if(!context||context.includes(':')||surface!=='video'&&context!=='general')return;
  const scenes=bank.keys.map(key=>{
    if(!fitsCreationRole(surface,key,text))return;
    return surface==='image'?key:contextOf(context,surface==='video'?'+'+key:key);
  });
  return {text,scenes,examples:bank.examples};
}

const voice=Object.freeze(['힘들었지 괜찮아 위로해 줄게','축하해 드디어 해냈구나','내가 잘못했어 미안해',
  '당장 도망쳐 위험해','오늘은 수요일이야']);
const effects=Object.freeze(['지붕을 두드리는 비와 빗방울','버튼을 누르는 짧은 딸깍 소리','복도를 걷는 발걸음',
  '문이 열리고 자물쇠가 잠기는 소리','키보드로 글자를 입력하는 소리']);
export function reviewText(kind,idea){
  if(kind!=='voice'&&kind!=='sfx')return requestWords(idea);
  return (kind==='voice'?parseLine(idea).line??'':requestWords(idea).replace(/효과음|\bsfx\b/gi,' ')).trim().replace(/[.!。]+$/,'');
}

export function audioMeaningPlan(idea,{kind,prompt,model},task){
  if(task?.task!=='home-'+kind||skipsSuggestions(idea))return;
  const speech=kind==='voice';
  if(speech){
    if(model!=='voxcpm2'||task.directed||parseLine(idea).line!==prompt||voiceCues(prompt).length)return;
  }else if(kind!=='sfx'||effectSources(idea).length||!automaticTopics(['duration'],idea).has('duration')||
    /루프|반복|단발|원샷|한\s*번만|동시에|함께|그리고|\b(?:loop|one[- ]shot|together|and|shorter|longer)\b/i.test(idea))return;
  const text=reviewText(kind,idea);
  if(text.length<5||text.length>120||!/^[\p{L} ]+$/u.test(text)||unclear.test(text)||/없|절대|안 돼|못해|못하/.test(text))return;
  if(speech)return {text,scenes:['comfort','celebrate','apology'].map(key=>fitsCreationRole(kind,key,text)?key:undefined),examples:voice};
  const named=effectSources(prompt);
  if(named.length>1)return;
  const scenes=['rain','click','footsteps'].map(key=>(!named.length||named[0]===key)&&fitsCreationRole(kind,key,text)?contextOf('general',key):undefined);
  return {text,scenes,examples:effects};
}

export async function verifyMeaning(plan,source,signal){
  if(!source?.compareExamples||!source.current()||signal?.aborted)return;
  const scores=await source.compareExamples(plan.text,plan.examples,signal);
  if(signal?.aborted||!source.current()||!Array.isArray(scores)||scores.length!==plan.examples.length||
     !Array.from(scores).every(n=>Number.isFinite(n)&&Math.abs(n)<=1))return;
  const [first,second]=scores.slice().sort((a,b)=>b-a);
  if(first<0.60||first-second<0.09)return;
  return plan.scenes[scores.indexOf(first)];
}

// Only a server-selected scene can yield a preview. Bind both the meaning
// and the source revision, never the user's text or the model's score.
export function decisionKey(kind,scene,source,paceRevision){
  return receiptKey([kind,scene,source.model,source.revision,paceRevision]);
}

export async function judgeCreationMemory({kind,plan,paceRevision,active,candidates,filter,source,read,signal}){
  if(!plan||!source)return;
  const budget=signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000);
  const allowed=()=>!budget.aborted&&active();
  try{
    if(!allowed())return;
    const recent=candidates();
    const eligible=plan.scenes.filter(scene=>scene&&recent.has(scene));
    if(!eligible.length)return;
    const initial=filter?await filter(eligible):eligible;
    if(!initial.length||!allowed())return;
    const engine=await source();
    if(!engine?.current()||!allowed())return;
    const {model,revision}=engine;
    const scene=await verifyMeaning(plan,engine,budget);
    if(!scene||!eligible.includes(scene)||!initial.includes(scene)||!allowed())return;
    // An excluded winner never promotes a weaker match. Re-read actual
    // evidence and restrictions after scoring, including any async I/O.
    const value=await read(scene);
    if(value==null||!allowed()||!engine.current()||engine.model!==model||
       engine.revision!==revision||!candidates().has(scene))return;
    const key=decisionKey(kind,scene,engine,paceRevision);
    const review={kind,scene,key,paceRevision,prior:plan.examples[plan.scenes.indexOf(scene)],question:receiptKey([plan.text])};
    return {scene,value,key,review};
  }catch{ return; } // Offline evidence cannot prevent the original creation.
}
