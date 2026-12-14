import { requestWords } from './reminique-intent.mjs';
import { musicBpmPattern as bpmPattern, plainLyricLines, SUNG_SECONDS, sungSeconds } from './home-media.mjs';

// Read production instructions, never words inside a quoted title or lyric.
const words=idea=>requestWords(idea.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)|「[^」]*」/g,' '));
export function namesMusic(idea) {
  const text=words(idea);
  return /음악|노래|작곡|연주곡|배경음|사운드트랙|(?:재즈|팝|발라드|힙합)\s*곡|\b(?:music|songs?|soundtrack|instrumental|bgm)\b/i.test(text)
    && !/이미지|그림|포스터|사진|커버\s*(?:아트|그림)|영상|동영상|비디오|뮤비|효과음|낭독|나레이션|내레이션|(?:음악|노래|연주곡)\s*(?:말고|대신|없이)|\b(?:image|picture|poster|photo|cover art|video|reel|clip|voiceover|sfx|sound effect|no music|without music)\b/i.test(text);
}

const tempos={slow:80,moderate:110,fast:140};
const tempoBand=bpm=>bpm<90?'slow':bpm<130?'moderate':'fast';
const validBpm=value=>Number.isInteger(value) && value>=10 && value<=300;
const genres=[
  ['jazz',/재즈|재즈풍|재즈곡|\bjazz\b/i],['lo-fi',/로우?파이|\blo[- ]?fi\b/i],
  ['hip hop',/힙합|\bhip[- ]?hop\b/i],['ballad',/발라드|\bballad\b/i],
  ['rock',/록\s*(?:음악|밴드|스타일|곡)|락\s*(?:음악|밴드|스타일|곡)|\brock\b/i],
  ['classical',/클래식|\bclassical\b/i],['ambient',/앰비언트|\bambient\b/i],
  ['electronic',/전자\s*음악|\belectronic\b/i],['pop',/(?<![가-힣])팝(?:송|음악)?|\bpop\b/i],
];
const instrumental=/연주곡|기악곡|인스트루멘털|(?:가사|보컬|노랫소리|목소리|노래)\s*(?:는|은|를|을|이|가)?\s*(?:없이|없는|빼|없게|제외|금지|넣지\s*마)|\b(?:instrumental|(?:no|without)(?: any)? (?:vocals?|lyrics?|singing))\b/i;
const sung=/(?:남성|여성|여자|남자|혼성)\s*보컬|(?:가사|보컬)\s*(?:는|은|를|을|이|가)?\s*(?:포함|넣|있|있는|부르|추가|써|함께)|불러\s*줘|\b(?:sung|singing|(?:female|male|with|include|add)\s+(?:vocals?|lyrics?))\b/i;
function explicitVocals(text) {
  if(/(?:연주곡|보컬|가사|무보컬)\s*(?:이|은|는)?\s*(?:말고|대신|아니|아닌)|\b(?:not|avoid) (?:an )?instrumental\b/i.test(text))return;
  const off=instrumental.test(text),on=sung.test(text.replace(instrumental,' '));
  if (on!==off) return on?'sung':'instrumental';
}
function exactLength(text) {
  const hits=[...text.matchAll(/(?<![\d.:])(?:(\d+(?:\.\d+)?)\s*(?:분(?!위기)|-?min(?:ute)?s?\b)(?:\s*(\d+(?:\.\d+)?)\s*(?:초|-?sec(?:ond)?s?\b|s\b))?|(\d+(?:\.\d+)?)\s*(?:초(?!록|점|원|상|보)|-?sec(?:ond)?s?\b|s\b))/gi)];
  if(hits.length!==1)return;
  const [raw,min,sec,only]=hits[0];
  const index=hits[0].index;
  if(/(?:처음|마지막|최대|최소|인트로|전주|후렴|간주|도입부|뒤|첫|\d\s*[-~〜–]|\b(?:at|after|first|last|under|over|intro|outro|every))\s*$/i.test(text.slice(0,index)) ||
    /^\s*(?:후|뒤|간격|부터|마다|이내|이상|이하|말고|대신|에|인트로|전주|후렴|간주|도입부|[~–-]|\b(?:intro|outro|later|before|after|into)\b)/i.test(text.slice(index+raw.length)))return;
  return only?Number(only):Number(min)*60+Number(sec||0);
}
function tempoOf(text) {
  const hits=[...text.matchAll(bpmPattern)];
  if(hits.length===1) {
    const hit=hits[0],before=text.slice(0,hit.index),after=text.slice(hit.index+hit[0].length);
    if(!/(?:\d\s*[-~〜–]|\b(?:not|between|under|over|above|below|from|to))\s*$/i.test(before) &&
      !/^\s*(?:말고|이상|이하|미만|[-~〜–]\s*\d|\b(?:to|and)\s+\d+\s*bpm)/i.test(after))return Number(hit[1]||hit[2]);
  }
  if(hits.length || /말고|대신|아닌|바뀌|변하|\b(?:not|avoid|instead|changing)\b/i.test(text))return;
  const slow=/느린|느리게|슬로우?\s*템포|\bslow(?:[- ]tempo)?\b/i.test(text);
  const fast=/빠른|빠르게|\b(?:fast|uptempo)\b/i.test(text);
  if(slow!==fast)return slow?'slow':'fast';
}
function targetsFor(text) {
  const genre=genres.filter(([,pattern])=>{
    const hit=text.match(pattern);
    return hit && !/\b(?:not|avoid|without|no|instead of)\s+$/i.test(text.slice(0,hit.index)) &&
      !/^\s*(?:은|는|를|을)?\s*(?:말고|제외|대신|아닌|없이|빼고)/.test(text.slice(hit.index+hit[0].length));
  });
  const targets={musicLength:exactLength(text),musicVocals:explicitVocals(text),tempo:tempoOf(text)};
  if(genre.length===1)targets.musicGenre=genre[0][0];
  return Object.fromEntries(Object.entries(targets).filter(([,v])=>v!==undefined));
}
const fits=(value,target)=>typeof target==='string'?tempoBand(value)===target:value===target;
const promptBpm=text=>[...text.matchAll(bpmPattern)].map(m=>Number(m[1]||m[2]));
const hasLyrics=text=>plainLyricLines(text||'').some(line=>/[\p{L}\p{N}]/u.test(line.text));
function assess(draft,targets) {
  const checks=[];
  for(const [topic,target] of Object.entries(targets)){
    let state;
    if(topic==='tempo'){
      const values=promptBpm(draft.prompt);
      if(draft.bpm!=null)values.push(draft.bpm);
      state=!values.length?'missing':values.some(value=>!validBpm(value)||!fits(value,target))?'different':
        draft.model==='ace-step-1.5' && !draft.bpm?'missing':draft.model==='yue2' && !promptBpm(draft.prompt).length?'missing':'match';
    }
    if(topic==='musicLength')state=draft.seconds==null?'missing':draft.seconds===target?'match':'different';
    if(topic==='musicVocals'){
      const lyrics=hasLyrics(draft.lyrics);
      if(target==='instrumental')state=lyrics || sung.test(draft.prompt.replace(instrumental,' '))?'different':instrumental.test(draft.prompt)?'match':'missing';
      else state=instrumental.test(draft.prompt)?'different':lyrics?'match':'missing';
    }
    if(topic==='musicGenre'){
      const found=genres.filter(([,pattern])=>pattern.test(draft.prompt));
      state=found.some(([id])=>id===target)?'match':found.length?'different':'missing';
    }
    checks.push({topic,state});
  }
  return checks;
}
function styleFor(prompt,targets,bpm){
  if(!targets.musicVocals && !targets.musicGenre && !bpm)return prompt;
  const tags=prompt.split(/[,;\n]/).map(t=>t.trim()).filter(Boolean);
  const prefix=[];
  if(targets.musicGenre)prefix.push(targets.musicGenre);
  if(targets.musicVocals==='instrumental')prefix.push('instrumental');
  if(bpm)prefix.push(bpm+' BPM');
  const kept=[];
  for(let tag of tags){
    if(bpm)tag=tag.replace(bpmPattern,'').trim();
    if(targets.musicVocals==='instrumental'){
      tag=tag.replace(/\b(?:(?:with|without|no)\s+)?(?:(?:male|female|lead|backing|soft)\s+)?(?:vocal\w*|voices?|lyrics?|sung|singing|singers?|instrumental|choir|duet)\b/gi,'')
        .replace(/(?:(?:와|과)\s+)?(?:(?:남성|여성|남자|여자|혼성)\s*)?(?:보컬|목소리|가사|합창|듀엣)\s*(?:포함|추가|있는|없는|없이)?|연주곡|기악곡/g,'').trim();
    }
    if(targets.musicVocals==='sung')tag=tag.replace(instrumental,'').trim();
    if(targets.musicGenre){
      for(const [,pattern] of genres)tag=tag.replace(pattern,'').trim();
    }
    if(tag)kept.push(tag);
  }
  return [...prefix,...kept].join(', ')||prompt;
}
const invalid=(message,code)=>Object.assign(new Error(message),{code,statusCode:400});

export function musicTask(idea,receipt,language='ko') {
  const text=words(idea),specified=targetsFor(text),en=language==='en';
  if(typeof specified.tempo==='number' && !validBpm(specified.tempo))
    throw invalid(en?'Choose an integer tempo from 10 to 300 BPM.':'빠르기는 10~300 BPM 사이의 정수로 정해 주세요.','music-tempo');
  if(specified.musicLength!=null && !(specified.musicLength>=10 && specified.musicLength<=240))
    throw invalid(en?'Home makes music from 10 seconds to 4 minutes.':'홈에서는 10초부터 4분까지 음악을 만들 수 있어요.','music-duration');
  const context={task:'music',text:idea,defaults:{},onDefaults:values=>{context.defaults=values;},
    needsLyrics:specified.musicVocals==='sung'};
  const targets=()=>specified.tempo==null && Object.hasOwn(tempos,context.defaults.tempo) && !/bpm/i.test(text)?
    {...specified,tempo:context.defaults.tempo}:specified;
  if(receipt?.focus){
    context.writerTopics=()=>Object.keys(targets());
    context.prepareDraft=(brain,system,schema)=>{
      const focus=receipt.focus(brain);
      const hints=[];
      for(const [topic,value] of Object.entries(targets())){
        if(!focus.has(topic))continue;
        if(topic==='tempo')hints.push('bpm = '+(tempos[value]||value)+' and the same BPM in style');
        if(topic==='musicLength')hints.push('seconds = '+value);
        if(topic==='musicVocals')hints.push(value==='instrumental'?'instrumental only, empty lyrics':'include sung lyrics');
        if(topic==='musicGenre')hints.push('style includes '+value);
      }
      if(hints.length)return {schema,system:system+'\n\nFor this music draft double-check: '+hints.join(', ')+'.'};
    };
  }
  context.check=(draft,brain)=>{
    const raw=brain.kind==='none',goals=raw?specified:targets();
    const result={...draft,lyrics:draft.lyrics||''};
    const bpm=goals.tempo;
    const tags=promptBpm(draft.prompt);
    const candidate=validBpm(draft.bpm)?draft.bpm:tags.length===1 && validBpm(tags[0])?tags[0]:undefined;
    result.bpm=bpm!=null && (!candidate || !fits(candidate,bpm))?tempos[bpm]||bpm:candidate;
    if(!raw){
      if(goals.musicVocals==='instrumental')result.lyrics='';
      result.prompt=styleFor(draft.prompt,goals,result.bpm);
    }
    if(goals.musicVocals==='sung' && !hasLyrics(result.lyrics))
      throw invalid(en?'The requested lyrics are missing. Generation has not started.':'보컬을 요청했는데 부를 가사가 빠졌어요. 곡을 만들기 전에 멈췄어요.','music-lyrics');
    const count=plainLyricLines(result.lyrics).length;
    const vocal=result.model==='yue2' && count;
    const seconds=draft.seconds>=10 && draft.seconds<=240?draft.seconds:vocal?150:90;
    result.seconds=goals.musicLength??(vocal?Math.min(SUNG_SECONDS.max,Math.max(seconds,sungSeconds(count))):seconds);
    return {...result,...receipt?.(result,brain,assess(draft,goals),assess(result,goals))};
  };
  return context;
}
