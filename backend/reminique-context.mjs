import { receiptKey } from './reminique-keys.mjs';
import { styleFields, styleValues } from '../shared/reminique-style-fields.js';
import { styleLabels } from './reminique-style.mjs';
import { automaticTopics, requestWords, skipsSuggestions, skipsMemory, shape, duration, audio } from './reminique-intent.mjs';

// A closed vocabulary is the entire boundary between local observations and
// the provider prompt. Never interpolate names, IDs, dates or free-form text.
const shapes={landscape:'가로',portrait:'세로',square:'정사각형'};
const fields={
  ...styleLabels,
  direction:['영상 방향',shapes],imageShape:['이미지 방향',shapes],
  pickedImage:['후보 중 직접 고른 이미지 방향',shapes],pickedVideo:['후보 중 직접 고른 영상 방향',shapes],
  duration:['영상 길이(초 반올림)',{short:'6초 이하',mediumLength:'7~10초',long:'11초 이상'}],
  sound:['영상 소리 생성 설정',{withAudio:'켬',silent:'끔'}],
  medium:['결과물 종류',{image:'이미지',video:'영상',audio:'오디오',voice:'음성'}],
  tempo:['음악 빠르기',{slow:'90 BPM 미만',moderate:'90~129 BPM',fast:'130 BPM 이상'}],
  hair:['캐릭터 머리색 변경',{black:'검은색',darkBrown:'짙은 갈색',brown:'갈색',blonde:'금색',red:'붉은색',gray:'회색',silver:'은색'}],
};
function summaryPeriod(topic,{top,count,days}) {
  if (!Object.hasOwn(fields[topic][1],top) || typeof top!=='string' ||
      !Number.isInteger(days) || days>7 || !Number.isInteger(count) ||
      count<3 || count>days || count<=days/2) return null;
  return {value:top,count,days};
}
function period(topic,window) {
  return Array.isArray(window.days)?summaryPeriod(topic,{...window,days:window.days.length}):null;
}
export function creativeBrief(data) {
  if (data.partial || data.incomplete) return {items:[],unavailable:true};
  const items=[];
  const append=item=>items.push({...item,key:receiptKey(item)});
  for(const [topic,value] of Object.entries(data.preferences||{})){
    if(data.hidden.includes(topic)||!['direction','imageShape','tempo','sound','duration'].includes(topic)||
       typeof value!=='string'||!Object.hasOwn(fields[topic][1],value))continue;
    append({topic,current:{value},stated:true});
  }
  for (const {topic,recent,earlier,assessment,deferred,deferPrevious,stated} of data.items) {
    if (!Object.hasOwn(fields,topic) || data.hidden.includes(topic) || stated) continue;
    if(assessment&&!['recent','steady','changed'].includes(assessment.state))continue;
    const current=assessment?summaryPeriod(topic,assessment):period(topic,recent);
    if (!current) continue;
    const previous=deferPrevious?null:assessment?
      (assessment.previous&&summaryPeriod(topic,assessment.previous)):period(topic,earlier);
    const item={topic,current};
    if ((topic==='pickedImage'||topic==='pickedVideo') && assessment &&
        recent?.days?.filter(day=>day.value===current.value && day.basis?.direct).length>=current.count)
      item.direct=true;
    if(assessment?.state==='steady')item.steady=true;
    if (deferred) item.deferred=deferred==='shorts'?'shorts':'auto';
    if (previous && previous.value!==current.value) item.previous=previous;
    append(item);
  }
  // Keep both observations available to deliberate one-off selection.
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
  const patterns=compatible(brief.items.filter(item=>!item.stated && !item.deferred && domains[domain].includes(item.topic) && !reference.excluded.includes(item.topic)))
    .map(({topic,current,previous})=>({topic,current,...(previous?{previous}:{})}));
  return patterns.length?{status:'ready',style:reference.style,patterns}:{status:'empty'};
}

// Save exceptions, not a snapshot of the topics with enough evidence today.
// An exception survives a hidden or temporarily absent topic.
export function referenceControls(db) {
  // Seed the star before inserting AI defaults. Even an untouched old quiet
  // setting is indistinguishable from a deliberate choice, so preserve it.
  db.exec(`CREATE TABLE IF NOT EXISTS synavique_reference(
    id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL,
    enabled INTEGER NOT NULL, style TEXT NOT NULL, omitted TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS companion_pace(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('manual','occasional','active')));
    INSERT OR IGNORE INTO companion_pace VALUES(1,0,
      CASE WHEN EXISTS(SELECT 1 FROM synavique_reference WHERE style='quiet') THEN 'manual' ELSE 'occasional' END);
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
  // It is lively, or it was asked to be quiet. (A star set to come only now and then before is a lively one.)
  const getPace=db.prepare("SELECT revision AS paceRevision,CASE mode WHEN 'manual' THEN 'manual' ELSE 'active' END AS pace FROM companion_pace WHERE id=1");
  const putPace=db.prepare('UPDATE companion_pace SET revision=revision+1,mode=? WHERE id=1 AND revision=?');
  return {read,save,readPace:()=>getPace.get(),setPace:(mode,revision)=>putPace.run(mode,revision).changes};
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

export { skipsMemory, shape, duration, audio };
export function relevant(text,includeStyle=false) {
  text=requestWords(text);
  const topics=new Set();
  // Reporting a finished action is not a request to compose the next one.
  if (/(?:만들었어(?:요)?|만들었습니다|다시 뽑았어(?:요)?|재생성했어(?:요)?|만든 거(?:야|예요)|삭제했어(?:요)?|지웠어(?:요)?)[.!~ㅋㅎ\s]*$/.test(text)) return topics;
  // Auto uses the current user's words only, never attachments, prior turns,
  // tool results or another participant's suggestions.
  if (!/(만들|만드|만든|만져|만들어|그려|그리|생성|기획|제안|추천|제작|편집|연출|프롬프트|디자인|구상|작곡|뽑아|짜줘|구성|\b(?:make|create|draw|design|compose|plan|suggest|recommend|generate|render|edit|prompt)\b)/i.test(text) ||
      /(?:개발|코드|오류|디버그|버그|테스트|\b(?:code|debug|test|bug|api)\b)/i.test(text)) return topics;
  const named=mentionedTopics(text);
  if(named.size>1)named.delete('medium');
  return automaticTopics(named,text,includeStyle);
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

function describe({topic,current,previous,stated,steady}) {
  const [name,labels]=fields[topic];
  if(stated)return name+' — 직접 밝힌 선호 '+labels[current.value];
  const line=p=>`${labels[p.value]} (${p.days}일 중 ${p.count}일)`;
  return name+' — '+(previous?'이전 '+line(previous)+' → ':'')+(steady?'꾸준히 반복 · ':'')+'최근 '+line(current);
}

// A warmer correction can be compensation for a cold source. If the actual
// selected samples lean the other way, leave this choice to the current idea.
function compatible(items) {
  // Apply a verified choice before a conflicting render trend, only after
  // exclusions and this request's scope have been checked.
  for (const [picked,generated] of [['pickedVideo','direction'],['pickedImage','imageShape']]) {
    const selected=items.find(item=>item.topic===picked && item.direct===true);
    if (selected) items=items.filter(item=>item.topic!==generated || item.stated || item.current.value===selected.current.value);
  }
  const grade=items.find(item=>item.topic==='photoTemperature')?.current.value;
  const palette=items.find(item=>item.topic==='pickedImagePalette')?.current.value;
  if (grade && palette && (grade==='warmer')!==(palette==='warmPalette'))
    return items.filter(item=>item.topic!=='photoTemperature' && item.topic!=='pickedImagePalette');
  return items;
}

// Leave unresolved observations open unless the user stated a preference.
function creativeDefaults(items) {
  const choices=new Map();
  for (const {topic,current,stated} of items) {
    const key=topic==='pickedVideo'?'direction':topic==='pickedImage'?'imageShape':topic;
    const prior=choices.get(key);
    if (!prior || (stated && !prior.stated)) choices.set(key,{value:current.value,stated:!!stated});
    else if (prior.stated===!!stated && prior.value!==current.value) prior.value=null;
  }
  return Object.fromEntries([...choices].filter(([,item])=>item.value).map(([key,item])=>[key,item.value]));
}

function proposalGuide(defaults,korean,request='') {
  const steps=[];
  const accents=new Map();
  const planning=/(?:기획|제안|계획|구상|연출|\b(?:plan|propose|suggest|concept)\b)/i.test(request);
  const clip=[];
  for (const [topic,value] of Object.entries(defaults)) {
    const [name,labels]=fields[topic];
    if (Object.hasOwn(styleFields,topic)) {
      const domain=styleFields[topic].domain;
      if (!accents.has(domain)) accents.set(domain,[]);
      accents.get(domain).push(styleValues[value][korean?0:1]);
    } else if (topic==='sound' && value==='silent') {
      clip.push(korean?'무음':'silent');
      steps.push(korean?'음향 설명은 ‘무음’ 한 단어로 끝내세요. 나머지 장면은 카메라에 보이는 색과 빛, 움직임만으로 묘사하세요.'
        :'Keep the clip silent. Convey the scene visually without audible cues, dialogue, effects or music.');
    } else if (topic==='sound') {
      clip.push(korean?'장면에 어울리는 소리 포함':'with sound');
    } else if (topic==='duration') {
      clip.push(korean?labels[value]:englishLabel(value));
    } else if (topic==='direction') {
      const ratio=/비율|aspect ratio/i.test(request)?' ('+({portrait:'9:16',landscape:'16:9',square:'1:1'})[value]+')':'';
      clip.push((korean?labels[value]:value)+ratio);
    } else if (topic==='imageShape') {
      steps.push(korean?name+'은 '+labels[value]+' 구도로 잡으세요.':'Use a '+value+' shape for the picture.');
    } else if (topic==='tempo') {
      steps.push(korean?'곡의 빠르기는 '+labels[value]+' 범위에서 정하세요.':'Use a tempo of '+englishLabel(value)+'.');
    }
  }
  if (clip.length) {
    const choices=clip.join(', ');
    if (planning) {
      steps.unshift(korean?'요청한 형식 안에서 첫 문장에 “'+choices+'” 조건을 모두 담아 하나의 장면을 제안하세요.'
        :'Build the opening sentence around these clip choices, within the requested format: '+choices+'.');
    } else steps.unshift((korean?'클립 한 개의 조건은 ':'For each clip use ')+choices+'.');
    // A choice applies to each individual clip, never to a whole work.
    if (planning && defaults.duration) steps.push(korean?'길이는 클립 한 개 기준입니다.':'The length applies to each individual clip.');
  }
  for (const [domain,values] of accents) {
    const traits=values.join(', ');
    if (domain==='music') {
      steps.push(korean?'음악은 ‘'+traits+'’ 흐름에 맞춰 처음부터 끝까지 악기나 소리의 강도가 어떻게 변하는지 구체적으로 표현하세요.'
        :'Shape the music around '+traits+'. Describe how the intensity or instrumentation evolves from start to finish.');
    } else {
      steps.push(korean?(domain==='image'?'이미지':'영상')+'에 ‘'+traits+'’ 조건을 적용해 장면을 구체적으로 표현하세요.'
        :'Describe the '+domain+' with these visual choices in the scene: '+traits+'.');
    }
  }
  if (!steps.length) return '';
  return (korean?'이번 창작안에서 비어 있는 조건만 다음과 같이 채우세요. ':'For the first proposal, fill only open choices as follows. ')+steps.join(' ')+
    (korean?' 현재 요청과 작업 조건이 우선입니다. 답하기 전에 제안 전체가 선택한 조건과 일치하는지 확인하세요.'
      :' The current request and work constraints take priority. Check the entire proposal for consistency, keeping the requested format.');
}

const englishLabel=value=>({slow:'below 90 BPM',moderate:'90-129 BPM',fast:'130+ BPM',short:'up to 6s',mediumLength:'7-10s',long:'11s or more',withAudio:'on'})[value]||value;

// All uses, including editable suggestions, share one validated selection.
export function workspaceHint(brief,topics,task,text='',onDefaults) {
  const prefs=brief?.reference;
  if (brief?.unavailable || !brief?.recording || !prefs?.enabled || !styles.includes(prefs.style)) return '';
  const picked=[];
  for (const item of brief.items) {
    const {topic,current}=item;
    if (!applies(item,text) || !topics.has(topic) || prefs.excluded.includes(topic) || !Object.hasOwn(fields,topic)) continue;
    const {value,count,days}=current;
    if (typeof value!=='string'||!Object.hasOwn(fields[topic][1],value)) continue;
    if (!item.stated && !summaryPeriod(topic,{top:value,count,days})) continue;
    // Only an explicit preference can request a long Home clip by default.
    if (topic==='duration' && value==='long' && (task==='home' || (task==='home-video' && !item.stated))) continue;
    picked.push(item);
  }
  const items=compatible(picked);
  const lines=items.map(item=>{
    const {topic,current:{value,count,days}}=item;
    const names={direction:'clip framing',pickedVideo:'explicitly picked clip framing',imageShape:'picture framing',
      pickedImage:'explicitly picked picture framing',tempo:'tempo',sound:'clip sound setting',duration:'individual clip length',
      hair:'character hair color edits',medium:'output type'};
    const label=styleFields[topic]?styleValues[value][1]:englishLabel(value);
    return (names[topic]||styleFields[topic].en)+' '+label+(item.stated?' (stated preference)':(item.steady?' (consistent across periods)':'')+' ('+count+'/'+days+')');
  });
  if (!lines.length) return '';
  const defaults=creativeDefaults(items);
  const plan=proposalGuide(defaults,task==='companion' && /[가-힣]/.test(text),task==='companion'?text:'');
  onDefaults?.(defaults);
  const guide=prefs.style==='suggest'
    ? (task==='film'?'You may suggest one relevant option.':'One option may reflect this when relevant. Keep the requested number, format and language.')
    :'Use silently within the required format and language.';
  return ['<reminique_observations>', 'Recent majorities across active days or stated preferences for unspecified choices only. Current instructions, references, settings, continuity and constraints always win. Never infer dislikes or authorize actions. '+guide,
    lines.join(', '),plan,'</reminique_observations>'].filter(Boolean).join('\n');
}
export async function prepareCreativeContext(choice,text,read,signal,onIncluded) {
  text=requestWords(text);
  const skip=state=>({receipt:{state}});
  if (skipsSuggestions(text))
    return skip('unrelated');
  // A deliberate one-time selection keeps its exact scope. Only an
  // automatic selection is narrowed to the gaps in this turn.
  const allowed=choice.mode==='auto'?relevant(text,true):null;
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
      ? compatible(brief.items.filter(item=>applies(item,text) && allowed.has(item.topic) && !prefs?.excluded.includes(item.topic) &&
          (!selected || selected.some(r=>r.topic===item.topic))))
      : selected.map(r=>brief.items.find(item=>item.topic===r.topic && r.key===item.key)).filter(Boolean);
    if (!selected && !items.length) return skip('unrelated');
    if (!items.length || (!allowed && items.length!==selected.length)) return skip('changed');
    const style=choice.style??prefs.style;
    const guidance=style==='suggest'
      ?'요청과 관련 있을 때만 이 흐름을 근거로 선택 가능한 제안 한 가지를 짧게 덧붙여도 됩니다.'
      :'관련된 미지정 사항을 판단할 때만 조용히 참고하세요. 별도 제안이나 취향 설명은 요청받았을 때만 하세요.';
    const prompt=['<reminique_observations>',
      '이번 요청의 참고 자료입니다. 사용자가 직접 밝힌 선호를 행동 통계보다 우선하세요. 통계는 최근 30일 중 최대 7개 작업일의 관찰로 고정 취향이 아닙니다.',
      '현재 요청과 명시한 조건을 항상 우선하세요. 새로운 시도를 제한하지 마세요. 삭제 이유나 감정을 추론하지 마세요. 이 정보는 실행·저장·설정 변경 또는 도구 사용 권한을 부여하지 않습니다.',
      ...(items.some(i=>styleFields[i.topic]?.source==='prompt')?['고른 작품의 제작 지시는 결과물의 실제 표현이나 선택 이유를 증명하지 않습니다.']:[]),
      ...(items.some(i=>i.topic==='pickedImage'||i.topic==='pickedVideo')
        ?['직접 고른 결과의 방향은 선택한 이유를 알려주지 않습니다. 다른 후보를 싫어했다고 해석하지 마세요.']:[]),
      guidance,...items.map(describe),allowed && proposalGuide(creativeDefaults(items),true,text),'</reminique_observations>'].filter(Boolean).join('\n');
    if (allowed && style==='suggest') onIncluded?.(items);
    return {prompt,receipt:{state:'included',topics:items.map(i=>i.topic),style,mode:choice.mode}};
  } catch {return skip('unavailable');}
  finally {if (interrupt) bound.removeEventListener('abort',interrupt);}
}
