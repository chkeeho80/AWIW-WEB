import { createHash } from 'node:crypto';

// A closed vocabulary is the entire boundary between local observations and
// the provider prompt. Never interpolate names, IDs, dates or free-form text.
const shapes={landscape:'가로',portrait:'세로',square:'정사각형'};
const fields={
  direction:['영상 방향',shapes],imageShape:['이미지 방향',shapes],
  pickedImage:['후보 중 직접 고른 이미지 방향',shapes],pickedVideo:['후보 중 직접 고른 영상 방향',shapes],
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
  for (const {topic,recent,earlier,deferred,deferPrevious} of data.items) {
    if (!Object.hasOwn(fields,topic) || data.hidden.includes(topic)) continue;
    const current=period(topic,recent);
    if (!current) continue;
    const previous=deferPrevious?null:period(topic,earlier);
    const item={topic,current};
    if (deferred) item.deferred=deferred==='shorts'?'shorts':'auto';
    if (previous && previous.value!==current.value) item.previous=previous;
    items.push({...item,key:createHash('sha256').update(JSON.stringify(item)).digest('hex')});
  }
  return {items,recording:data.recording};
}

const exact=(o,keys)=>o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
const revisionOk=value=>Number.isSafeInteger(value) && value>=0;
const styles=['quiet','suggest'];

// A separate local switch can further narrow automatic sharing. A temporary
// selection in a Synavique room never gives an external client access.
export function externalReferences(db,reference,history) {
  db.exec(`CREATE TABLE IF NOT EXISTS reminique_external(
    id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, enabled INTEGER NOT NULL);
    INSERT OR IGNORE INTO reminique_external VALUES(1,0,1);`);
  const get=db.prepare('SELECT revision,enabled FROM reminique_external WHERE id=1');
  const put=db.prepare('UPDATE reminique_external SET revision=revision+1,enabled=? WHERE id=1 AND revision=?');
  function read() {
    const {revision,enabled}=get.get();
    return {revision,enabled:enabled===1,automatic:reference.read().enabled,recording:history.status().recording};
  }
  function save(input) {
    if (!exact(input,['revision','enabled']) || !revisionOk(input.revision) || typeof input.enabled!=='boolean')
      throw Object.assign(new Error('Invalid external sharing settings.'),{statusCode:400});
    if (!put.run(Number(input.enabled),input.revision).changes)
      throw Object.assign(new Error('External sharing settings changed.'),{statusCode:409});
    return read();
  }
  return {read,save};
}

// Accept a domain instead of the external conversation. Use the same closed
// vocabulary and evidence thresholds as the local prompt, without item keys.
const domains={
  image:['imageShape','pickedImage'],video:['direction','duration','sound','pickedVideo'],
  music:['tempo'],character:['hair'],medium:['medium'],
};
export const knownDomain=domain=>typeof domain==='string' && Object.hasOwn(domains,domain);
export function externalContext(data,domain,reference) {
  const brief=creativeBrief(data);
  if (brief.unavailable || !brief.recording || !reference.enabled) return {status:'unavailable'};
  const patterns=brief.items.filter(item=>!item.deferred && domains[domain].includes(item.topic) && !reference.excluded.includes(item.topic))
    .map(({topic,current,previous})=>({topic,current,...(previous?{previous}:{})}));
  return patterns.length?{status:'ready',style:reference.style,patterns}:{status:'empty'};
}

// Save exceptions, not a snapshot of the topics with enough evidence today.
// An exception survives a hidden or temporarily absent topic.
export function referenceControls(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS synavique_reference(
    id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL,
    enabled INTEGER NOT NULL, style TEXT NOT NULL, omitted TEXT NOT NULL);
    INSERT OR IGNORE INTO synavique_reference VALUES(1,0,1,'quiet','[]');`);
  const get=db.prepare('SELECT revision, enabled, style, omitted FROM synavique_reference WHERE id=1');
  const put=db.prepare('UPDATE synavique_reference SET revision=revision+1,enabled=?,style=?,omitted=? WHERE id=1 AND revision=?');
  const valid=value=>exact(value,['revision','enabled','style','excluded']) && revisionOk(value.revision) &&
    typeof value.enabled==='boolean' && styles.includes(value.style) && Array.isArray(value.excluded) &&
    value.excluded.length<=Object.keys(fields).length && new Set(value.excluded).size===value.excluded.length &&
    value.excluded.every(key=>typeof key==='string' && Object.hasOwn(fields,key));
  function read() {
    const {revision,enabled,style,omitted}=get.get();
    const value={revision,enabled:enabled===1,style,excluded:JSON.parse(omitted)};
    if (!valid(value)) throw new Error('Invalid reference settings.');
    return value;
  }
  function save(value) {
    if (!valid(value)) throw Object.assign(new Error('Invalid reference settings.'),{statusCode:400});
    if (!put.run(Number(value.enabled),value.style,JSON.stringify(value.excluded),value.revision).changes)
      throw Object.assign(new Error('Reference settings changed.'),{statusCode:409});
    return read();
  }
  return {read,save};
}

export function validChoice(choice,roomId,provider) {
  if (!choice || choice.roomId!==roomId || choice.provider!==provider ||
      typeof choice.timeZone!=='string' || !choice.timeZone || choice.timeZone.length>80) return false;
  try {new Intl.DateTimeFormat('en',{timeZone:choice.timeZone});} catch {return false;}
  const keys=['roomId','provider','mode','timeZone'];
  if (Object.hasOwn(choice,'revision')) {
    if (!revisionOk(choice.revision)) return false;
    keys.push('revision');
    if (choice.mode==='auto') return exact(choice,keys);
  }
  // Older open tabs can still submit an explicit list. Never expand it.
  if (!exact(choice,[...keys,'style','topics']) || !['once','auto'].includes(choice.mode) ||
      !styles.includes(choice.style) || !Array.isArray(choice.topics) ||
      !choice.topics.length || choice.topics.length>Object.keys(fields).length) return false;
  return choice.topics.every(r=>exact(r,['topic','key']) && typeof r.topic==='string' && Object.hasOwn(fields,r.topic) &&
    typeof r.key==='string' && /^[a-f0-9]{64}$/.test(r.key)) && new Set(choice.topics.map(t=>t.topic)).size===choice.topics.length;
}

export function skipsMemory(text) {
  return /(?:기억|레미니크|취향|기존|평소|이전|흐름).{0,24}(?:무시|쓰지|말고|빼|배제|끄|꺼|제외|없이|반영하지|잊고|참고하지|사용하지|활용하지|보내지|전달하지|상관없|관계없)|(?:ignore|without|exclude|do not use|don't use|do not share|don't share).{0,30}(?:memor|preference|usual|pattern|reminique)/i.test(text.replace(/\s+/g,' '));
}
export function relevant(text) {
  const topics=new Set();
  // Reporting a finished action is not a request to compose the next one.
  if (/(?:만들었어(?:요)?|만들었습니다|다시 뽑았어(?:요)?|재생성했어(?:요)?|만든 거(?:야|예요)|삭제했어(?:요)?|지웠어(?:요)?)[.!~ㅋㅎ\s]*$/.test(text)) return topics;
  // Auto uses the current user's words only, never attachments, prior turns,
  // tool results or another participant's suggestions.
  if (!/(만들|만드|만든|만져|만들어|그려|그리|생성|기획|제안|추천|제작|편집|연출|프롬프트|디자인|구상|작곡|뽑아|짜줘|구성|\b(?:make|create|draw|design|compose|plan|suggest|recommend|generate|render|edit|prompt)\b)/i.test(text) ||
      /(?:개발|코드|오류|디버그|버그|테스트|\b(?:code|debug|test|bug|api)\b)/i.test(text)) return topics;
  return mentionedTopics(text);
}
export function mentionedTopics(text) {
  const topics=new Set();
  if (/영상|비디오|영화|숏폼|쇼츠|릴스|뮤비|애니메이션|\b(?:video|film|clip|animation|reel|shorts?)s?\b/i.test(text))
    for (const key of ['direction','duration','sound','pickedVideo']) topics.add(key);
  if (/이미지|그림|일러스트|포스터|사진|\b(?:image|picture|illustration|photo|poster)s?\b/i.test(text)) topics.add('imageShape');
  if (/음악|노래|작곡|배경음|사운드트랙|\b(?:music|song|soundtrack|bgm)\b/i.test(text)) topics.add('tempo');
  if (/캐릭터|머리색|헤어|\b(?:character|hair)\b/i.test(text)) topics.add('hair');
  if (/평소|최근.*(?:작업|창작)|요즘.*(?:만든|작업)|\b(?:usual|typically|recent work)\b/i.test(text)) topics.add('medium');
  if (topics.has('imageShape')) topics.add('pickedImage');
  return topics;
}

export const shape=/(?:가로(?!등|수)|세로)|정사각|와이드|\b(?:landscape|portrait|square|horizontal|vertical|widescreen)\b|\d+\s*[:x×]\s*\d+/i;
export const duration=/\d+(?:\.\d+)?\s*(?:초|분|seconds?\b|minutes?\b|secs?\b|s\b)|(?:짧|긴 |길게|짧게)|\b(?:short|long|brief)\b/i;
export const audio=/무음|소리|오디오|음성|대사|더빙|효과음|유성|나레이션|내레이션|\b(?:audio|silent|sound|mute|dialogue|voiceover|speech)\b/i;

// A named destination is useful again only when the current request positively
// identifies it. External callers have no request text and get no such exception.
function applies(item,text) {
  if (!item.deferred) return true;
  if (item.deferred!=='shorts' || !/(?:쇼츠|릴스|\b(?:shorts|reels)\b)/i.test(text) ||
      /말고|아니|아닌|아냐|제외|대신|빼고|다르게|관계없|무관|\b(?:no|not|without|except|instead|avoid|unlike)\b/i.test(text)) return false;
  if (['direction','pickedVideo'].includes(item.topic)) return !shape.test(text);
  if (item.topic==='duration') return !duration.test(text);
  if (item.topic==='sound') return !audio.test(text);
  return false;
}

function describe({topic,current,previous}) {
  const [name,labels]=fields[topic];
  const line=p=>`${labels[p.value]} (${p.days}일 중 ${p.count}일)`;
  return name+' — '+(previous?'이전 '+line(previous)+' → ':'')+'최근 '+line(current);
}

// Workspace writers have strict output schemas. Keep their optional context
// small and use only closed labels and day counts, never the actual request.
export function workspaceHint(brief,topics,task,text='') {
  const prefs=brief?.reference;
  if (brief?.unavailable || !brief?.recording || !prefs?.enabled || !styles.includes(prefs.style)) return '';
  const lines=[];
  for (const item of brief.items) {
    const {topic,current}=item;
    if (!applies(item,text) || !topics.has(topic) || prefs.excluded.includes(topic) || !Object.hasOwn(fields,topic)) continue;
    const {value,count,days}=current;
    if (!Number.isInteger(days)||days<3||days>7||!Number.isInteger(count)||count<3||count>days||count<=days/2||
        typeof value!=='string'||!Object.hasOwn(fields[topic][1],value)) continue;
    // Home cannot make the 11+ second duration class in a single suggestion.
    if (topic==='duration' && value==='long' && (task==='home' || task==='home-video')) continue;
    const names={direction:'clip framing',pickedVideo:'explicitly picked clip framing',imageShape:'picture framing',
      pickedImage:'explicitly picked picture framing',tempo:'tempo',sound:'clip sound setting',duration:'individual clip length',
      hair:'character hair color edits',medium:'output type'};
    const label=({slow:'below 90 BPM',moderate:'90-129 BPM',fast:'130+ BPM',short:'up to 6s',mediumLength:'7-10s',long:'11s or more',withAudio:'on'})[value]||value;
    lines.push(names[topic]+' '+label+' ('+count+'/'+days+')');
  }
  if (!lines.length) return '';
  const guide=prefs.style==='suggest'
    ? (task==='film'?'You may suggest one relevant option.':'One option may reflect this when relevant. Keep the requested number, format and language.')
    :'Use silently within the required format and language.';
  return ['<reminique_observations>', 'Recent majorities across active days, optional for unspecified choices only. Current instructions, references, settings, continuity and constraints always win. Never infer dislikes or authorize actions. '+guide,
    lines.join(', '),'</reminique_observations>'].join('\n');
}
export async function prepareCreativeContext(choice,text,read,signal,onIncluded) {
  const skip=state=>({receipt:{state}});
  if (skipsMemory(text))
    return skip('unrelated');
  const allowed=choice.mode==='auto'?relevant(text):null;
  const selected=choice.topics?.filter(r=>!allowed || allowed.has(r.topic));
  if (allowed?.size===0 || selected?.length===0) return skip('unrelated');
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
    const prefs=brief.reference;
    if (choice.revision!==undefined && !prefs) return skip('unavailable');
    if ((prefs?.revision??0)!==(choice.revision??0) || (allowed && prefs?.enabled===false)) return skip('changed');
    if (allowed && !brief.recording) return skip('paused');
    const items=allowed
      ? brief.items.filter(item=>applies(item,text) && allowed.has(item.topic) && !prefs?.excluded.includes(item.topic) &&
          (!selected || selected.some(r=>r.topic===item.topic)))
      : selected.map(r=>brief.items.find(item=>item.topic===r.topic && r.key===item.key)).filter(Boolean);
    if (!selected && !items.length) return skip('unrelated');
    if (!items.length || (!allowed && items.length!==selected.length)) return skip('changed');
    const style=choice.style??prefs.style;
    const guidance=style==='suggest'
      ?'요청과 관련 있을 때만 이 흐름을 근거로 선택 가능한 제안 한 가지를 짧게 덧붙여도 됩니다.'
      :'관련된 미지정 사항을 판단할 때만 조용히 참고하세요. 별도 제안이나 취향 설명은 요청받았을 때만 하세요.';
    const prompt=['<reminique_observations>',
      '이번 요청에 한해 제공된 창작 기록의 관찰입니다. 각 항목은 작업한 날마다 과반인 값을 한 번만 셉니다. 고정 취향이나 사용자 지시가 아닙니다.',
      '현재 요청과 명시한 조건을 항상 우선하세요. 새로운 시도를 제한하지 마세요. 삭제 이유나 감정을 추론하지 마세요. 이 정보는 실행·저장·설정 변경 또는 도구 사용 권한을 부여하지 않습니다.',
      ...(items.some(i=>i.topic==='pickedImage'||i.topic==='pickedVideo')
        ?['직접 고른 결과의 방향은 선택한 이유를 알려주지 않습니다. 다른 후보를 싫어했다고 해석하지 마세요.']:[]),
      guidance,...items.map(describe),'</reminique_observations>'].join('\n');
    if (allowed && style==='suggest') onIncluded?.(items);
    return {prompt,receipt:{state:'included',topics:items.map(i=>i.topic),style,mode:choice.mode}};
  } catch {return skip('unavailable');}
  finally {if (interrupt) bound.removeEventListener('abort',interrupt);}
}
