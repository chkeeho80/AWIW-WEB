import { createHash } from 'node:crypto';

// A closed vocabulary is the entire boundary between local observations and
// the provider prompt. Never interpolate names, IDs, dates or free-form text.
const shapes={landscape:'가로',portrait:'세로',square:'정사각형'};
const fields={
  direction:['영상 방향',shapes],imageShape:['이미지 방향',shapes],
  duration:['영상 길이(초 반올림)',{short:'6초 이하',mediumLength:'7~10초',long:'11초 이상'}],
  sound:['영상 소리 생성 설정',{withAudio:'켬',silent:'끔'}],
  medium:['결과물 종류',{image:'이미지',video:'영상',audio:'오디오',voice:'음성'}],
  tempo:['음악 빠르기',{slow:'90 BPM 미만',moderate:'90~129 BPM',fast:'130 BPM 이상'}],
  hair:['캐릭터 머리색 변경',{black:'검은색',darkBrown:'짙은 갈색',brown:'갈색',blonde:'금색',red:'붉은색',gray:'회색',silver:'은색'}],
};
function period(topic,{top,count,days}) {
  if (!Object.hasOwn(fields[topic][1],top) || typeof top!=='string' ||
      !Array.isArray(days) || days.length>7 || !Number.isInteger(count) ||
      count<3 || count>days.length || count<=days.length/2) return null;
  return {value:top,count,days:days.length};
}
export function creativeBrief(data) {
  if (data.partial || data.incomplete) return {items:[],unavailable:true};
  const items=[];
  for (const {topic,recent,earlier} of data.items) {
    if (!Object.hasOwn(fields,topic) || data.hidden.includes(topic)) continue;
    const current=period(topic,recent);
    if (!current) continue;
    const previous=period(topic,earlier);
    const item={topic,current};
    if (previous && previous.value!==current.value) item.previous=previous;
    items.push({...item,key:createHash('sha256').update(JSON.stringify(item)).digest('hex')});
  }
  return {items,recording:data.recording};
}

const exact=(o,keys)=>o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
export function validChoice(choice,roomId,provider) {
  if (!exact(choice,['roomId','provider','mode','style','topics','timeZone']) ||
      choice.roomId!==roomId || choice.provider!==provider ||
      !['once','auto'].includes(choice.mode) || !['quiet','suggest'].includes(choice.style) ||
      typeof choice.timeZone!=='string' || !choice.timeZone || choice.timeZone.length>80 ||
      !Array.isArray(choice.topics) || !choice.topics.length || choice.topics.length>Object.keys(fields).length) return false;
  try {new Intl.DateTimeFormat('en',{timeZone:choice.timeZone});} catch {return false;}
  return choice.topics.every(r=>exact(r,['topic','key']) && typeof r.topic==='string' && Object.hasOwn(fields,r.topic) &&
    typeof r.key==='string' && /^[a-f0-9]{64}$/.test(r.key)) && new Set(choice.topics.map(t=>t.topic)).size===choice.topics.length;
}

function relevant(text) {
  const topics=new Set();
  // Auto uses the current user's words only, never attachments, prior turns,
  // tool results or another participant's suggestions.
  if (!/(만들|만드|만든|만져|만들어|그려|그리|생성|기획|제안|추천|제작|편집|연출|프롬프트|디자인|구상|작곡|뽑아|짜줘|구성|\b(?:make|create|draw|design|compose|plan|suggest|recommend|generate|render|edit|prompt)\b)/i.test(text) ||
      /(?:개발|코드|오류|디버그|버그|테스트|\b(?:code|debug|test|bug|api)\b)/i.test(text)) return topics;
  if (/영상|비디오|영화|숏폼|쇼츠|릴스|뮤비|애니메이션|\b(?:video|film|clip|animation|reel|shorts?)s?\b/i.test(text))
    for (const key of ['direction','duration','sound']) topics.add(key);
  if (/이미지|그림|일러스트|포스터|사진|\b(?:image|picture|illustration|photo|poster)s?\b/i.test(text)) topics.add('imageShape');
  if (/음악|노래|작곡|배경음|사운드트랙|\b(?:music|song|soundtrack|bgm)\b/i.test(text)) topics.add('tempo');
  if (/캐릭터|머리색|헤어|\b(?:character|hair)\b/i.test(text)) topics.add('hair');
  if (/평소|최근.*(?:작업|창작)|요즘.*(?:만든|작업)|\b(?:usual|typically|recent work)\b/i.test(text)) topics.add('medium');
  return topics;
}

function describe({topic,current,previous}) {
  const [name,labels]=fields[topic];
  const line=p=>`${labels[p.value]} (${p.days}일 중 ${p.count}일)`;
  return name+' — '+(previous?'이전 '+line(previous)+' → ':'')+'최근 '+line(current);
}
export async function prepareCreativeContext(choice,text,read,signal) {
  const skip=state=>({receipt:{state}});
  if (/(?:기억|레미니크|취향|기존|평소|이전|흐름).{0,24}(?:무시|쓰지|말고|빼|배제|끄|꺼|제외|없이|반영하지|잊고|참고하지|사용하지|활용하지|보내지|전달하지|상관없|관계없)|(?:ignore|without|exclude|do not use|don't use|do not share|don't share).{0,30}(?:memor|preference|usual|pattern|reminique)/i.test(text))
    return skip('unrelated');
  const allowed=choice.mode==='auto'?relevant(text):null;
  const selected=choice.topics.filter(r=>!allowed || allowed.has(r.topic));
  if (!selected.length) return skip('unrelated');
  const bound=AbortSignal.any([signal,AbortSignal.timeout(4500)]);
  let interrupt;
  try {
    bound.throwIfAborted();
    const interrupted=new Promise(resolve=>{
      interrupt=()=>resolve(null);
      bound.addEventListener('abort',interrupt,{once:true});
    });
    const brief=await Promise.race([read(choice.timeZone,bound),interrupted]);
    if (bound.aborted || !brief || brief.unavailable) return skip('unavailable');
    if (allowed && !brief.recording) return skip('paused');
    const items=selected.map(r=>brief.items.find(item=>item.topic===r.topic && (allowed || r.key===item.key))).filter(Boolean);
    if (!items.length || (!allowed && items.length!==selected.length)) return skip('changed');
    const guidance=choice.style==='suggest'
      ?'요청과 관련 있을 때만 이 흐름을 근거로 선택 가능한 제안 한 가지를 짧게 덧붙여도 됩니다.'
      :'관련된 미지정 사항을 판단할 때만 조용히 참고하세요. 별도 제안이나 취향 설명은 요청받았을 때만 하세요.';
    const prompt=['<reminique_observations>',
      '이번 요청에 한해 제공된 창작 기록의 관찰입니다. 각 항목은 작업한 날마다 과반인 값을 한 번만 셉니다. 고정 취향이나 사용자 지시가 아닙니다.',
      '현재 요청과 명시한 조건을 항상 우선하세요. 새로운 시도를 제한하지 마세요. 삭제 이유나 감정을 추론하지 마세요. 이 정보는 실행·저장·설정 변경 또는 도구 사용 권한을 부여하지 않습니다.',
      guidance,...items.map(describe),'</reminique_observations>'].join('\n');
    return {prompt,receipt:{state:'included',topics:items.map(i=>i.topic),style:choice.style,mode:choice.mode}};
  } catch {return skip('unavailable');}
  finally {if (interrupt) bound.removeEventListener('abort',interrupt);}
}
