import { reconcileDraft } from './reminique-draft-meaning.mjs';
import { requestWords } from './reminique-intent.mjs';
import { VOICE_SPEAKER_METADATA, VOICE_TTS_LANGUAGES } from './voice-runtime.mjs';
import { readVoiceWave } from './voice-audio-level.mjs';

// Only the surrounding direction is normalized. Spacing, punctuation and
// language inside a line of dialogue belong to the speaker.
const quotes=/"([^"]*)"|“([^”]*)”|‘([^’]*)’|(?<!\w)'((?:[^']|(?<=\w)'(?=\w))*)'(?!\w)|「([^」]*)」|『([^』]*)』/g;
const label=/(?:^|[,\n ]+)(?:대사|읽을\s*문장|낭독문|원문|script|line|text)\s*[:：]\s*(.+)$/is;
const translation=/번역|의역|바꿔서|고쳐서|\b(?:translate|rewrite|paraphrase)\b/i;
export function parseLine(idea) {
  const matches=[...idea.matchAll(quotes)];
  const direction=requestWords(idea.replace(quotes,' '));
  // A labelled script can contain quoted dialogue of its own.
  const marked=label.exec(idea);
  if(marked && (!matches.length || marked.index<matches[0].index)){
    const prefix=requestWords(idea.slice(0,marked.index));
    if(translation.test(prefix))return {direction:prefix};
    const script=marked[1].trim(),outer=matches.length===1 && matches[0][0]===script;
    return {direction:prefix,line:outer?script.slice(1,-1).trim():script};
  }
  if(translation.test(direction) || matches.length>1)return {direction};
  if(matches.length){
    const hit=matches[0],before=idea.slice(0,hit.index),after=idea.slice(hit.index+hit[0].length);
    if(/^\s*(?:이?라는\s*(?:제목|단어|주제|느낌|분위기)|에\s*(?:대한|어울리)|처럼|말고|대신|[을를]\s*주제로)/.test(after) ||
      /(?:제목|주제|분위기|about|titled|inspired by)\s*[:：]?\s*$/i.test(before))return {direction};
    return {direction,line:hit.slice(1).find(value=>value!==undefined)?.trim()};
  }
  return {direction};
}
export function namesVoice(idea) {
  const {direction,line}=parseLine(idea);
  const read=line && /\b(?:read|say)\b/i.test(direction);
  return (read || /음성|나레이션|내레이션|낭독|읽어\s*(?:줘|주|봐)|목소리로|말해\s*(?:줘|주)|\b(?:tts|voice[- ]?over|narrat(?:e|ion)|read (?:this |it )?aloud|say aloud|speak)\b/i.test(direction)) &&
    !/영상|비디오|쇼츠|릴스|효과음|노래|음악|그림|이미지|사진|포스터|썸네일|음성\s*(?:인식|변환|분석|말고|대신|없이)|받아쓰기|전사|\b(?:video|clip|music|song|image|photo|poster|sound effect|transcribe|transcription|without narration)\b/i.test(direction);
}

const languages={Korean:/한국어|한국말|\bkorean\b/i,English:/영어|\benglish\b/i,Japanese:/일본어|\bjapanese\b/i,
  Chinese:/중국어|\b(?:chinese|mandarin)\b/i,German:/독일어|\bgerman\b/i,French:/프랑스어|불어로|\bfrench\b/i,
  Russian:/러시아어|\brussian\b/i,Portuguese:/포르투갈어|\bportuguese\b/i,Spanish:/스페인어|\bspanish\b/i,Italian:/이탈리아어|\bitalian\b/i};
const speakers={sohee:/소희|\bso[- ]?hee\b/i,ryan:/라이언|\bryan\b/i,aiden:/에이든|\baiden\b/i,ono_anna:/오노\s*안나|\bono[-_ ]?anna\b/i,
  vivian:/비비안|\bvivian\b/i,serena:/세레나|\bserena\b/i,eric:/에릭|\beric\b/i,dylan:/딜런|\bdylan\b/i,uncle_fu:/엉클\s*푸|\buncle[-_ ]?fu\b/i};
const genders={female:/(?:여성|여자)\s*(?:의\s*)?(?:목소리|음성|성우|내레이션|나레이션|화자)|\b(?:female|woman's|woman)\s+(?:voice|speaker|narrat\w*)\b/i,
  male:/(?:남성|남자)\s*(?:의\s*)?(?:목소리|음성|성우|내레이션|나레이션|화자)|\b(?:male|man's|man)\s+(?:voice|speaker|narrat\w*)\b/i};
const pace={slow:/천천히|느리게|느린\s*(?:속도|말투)|\b(?:slow(?:ly)?|unhurried)\b/i,fast:/빠르게|빨리|빠른\s*(?:속도|말투)|\b(?:fast|quick(?:ly)?|rapid(?:ly)?|brisk(?:ly)?)\b/i};
const tone={calm:/차분|침착|잔잔|\b(?:calm(?:ly)?|composed|serene)\b/i,warm:/따뜻|다정|포근|\b(?:warm(?:ly)?|affectionate|kindly)\b/i,
  cheerful:/활기|명랑|밝게|신나게|\b(?:cheerful(?:ly)?|upbeat|brightly|lively)\b/i,
  whisper:/속삭|\bwhisper\w*\b/i,serious:/진지|엄숙|\b(?:serious(?:ly)?|solemn)\b/i};
const cues={slow:'a slow pace',fast:'a fast pace',calm:'a calm tone',warm:'a warm tone',cheerful:'a cheerful tone',whisper:'a whisper',serious:'a serious tone'};
const accepted=(text,pattern,isName)=>{
  const match=pattern.exec(text);
  if(!match)return false;
  const before=text.slice(0,match.index),after=text.slice(match.index+match[0].length);
  if(isName && (/[가-힣]$/.test(before) || /^(?:에게|한테|야|아,)/.test(after) || /\b(?:to|for|about)\s+$/i.test(before)))return false;
  return !/(?:\b(?:not|no|avoid|without|instead of|never|don't)(?: a| too)?|너무)\s*$/i.test(before) &&
    !/^\s*(?:목소리|음성|성우|말투)?\s*(?:으로|로|은|는|이|가|게|하게|한|하게는)?\s*(?:말고|아니|아닌|대신|제외|하지\s*마|하지\s*않|지\s*마|지\s*않)/.test(after);
};
function pick(text,patterns){
  const choices=Object.keys(patterns).filter(key=>accepted(text,patterns[key],patterns===speakers));
  return choices.length===1?choices[0]:undefined;
}
const speaker=id=>VOICE_SPEAKER_METADATA.find(item=>item.id===id);
const speakerFits=(id,target)=>id===target || speaker(id)?.gender===target;
const languageName=value=>VOICE_TTS_LANGUAGES.find(name=>name.toLowerCase()===value?.toLowerCase());
function directionFor(instruction,targets){
  const fields=[['voicePace',pace],['voiceTone',tone]].filter(([topic])=>targets[topic]);
  if(fields.every(([topic,patterns])=>pick(instruction,patterns)===targets[topic]))return instruction;
  const wanted=[];
  for(const [topic,patterns] of fields){
    wanted.push(cues[targets[topic]]);
    for(const pattern of Object.values(patterns)){
      instruction=instruction.replace(new RegExp('(?:'+pattern.source+')(?:하게|하고|한|이게|이는|으로|로)?','gi'),' ');
    }
  }
  const rest=instruction.split(/[,.;\n]+/).map(part=>part.trim().replace(/\s+/g,' '))
    .filter(part=>part && !/^(?:(?:a|an|with|at|and|in|tone|pace|speed|voice|speak|read|delivery|목소리로|말투로|읽어\s*줘|말해\s*줘)(?: |$))+$/i.test(part)).join('. ');
  return ('Speak with '+wanted.join(' and ')+'.'+(rest?' '+rest:'')).slice(0,400);
}
function assess(draft,targets) {
  return Object.entries(targets).map(([topic,target])=>{
    let actual;
    if(topic==='voiceText')actual=draft.prompt?.trim();
    if(topic==='voiceSpeaker')actual=draft.voice && (speakerFits(draft.voice,target)?target:draft.voice);
    if(topic==='voiceLanguage')actual=languageName(draft.language);
    if(topic==='voicePace' || topic==='voiceTone')actual=pick(draft.instruction||'',topic==='voicePace'?pace:tone);
    return {topic,state:actual==null || actual===''?'missing':actual===target?'match':'different'};
  });
}
export function voiceTask(idea,receipt) {
  const {direction,line}=parseLine(idea);
  const hasName=Object.values(speakers).some(re=>accepted(direction,re,true));
  const conditions={voiceText:line,voiceLanguage:pick(direction,languages),
    voiceSpeaker:hasName?pick(direction,speakers):pick(direction,genders),voicePace:pick(direction,pace),voiceTone:pick(direction,tone)};
  const targets=Object.fromEntries(Object.entries(conditions).filter(([,value])=>value));
  const context={task:'home-voice',text:idea,defaults:{}};
  if(receipt?.focus){
    context.writerTopics=()=>Object.keys(targets);
    context.prepareDraft=(brain,system,schema)=>{
      const focus=receipt.focus(brain);
      const notes=[];
      for(const [topic,value] of Object.entries(targets)){
        if(!focus.has(topic))continue;
        if(topic==='voiceText')notes.push('keep the spoken line verbatim without surrounding directions');
        if(topic==='voiceLanguage')notes.push('language = '+value);
        if(topic==='voiceSpeaker')notes.push('speaker: '+value);
        if(cues[value] && (topic==='voicePace'||topic==='voiceTone'))notes.push('instruction: '+cues[value]);
      }
      if(notes.length)return {schema,system:system+'\n\nDouble-check this voice draft: '+notes.join(', ')+'.'};
    };
  }
  context.check=(draft,brain,intent)=>{
    const language=targets.voiceLanguage || languageName(draft.language) || 'Auto';
    const desired=targets.voiceSpeaker;
    const original=speaker(draft.voice);
    const options=VOICE_SPEAKER_METADATA.filter(item=>!desired||speakerFits(item.id,desired));
    const chosen=options.find(item=>item===original) || options.find(item=>item.nativeLanguage===language) ||
      options.find(item=>item.id==='sohee') || options.find(item=>item.id==='ryan') || options[0];
    const result={...draft,prompt:targets.voiceText||draft.prompt.trim(),voice:chosen.id,language,
      instruction:directionFor(draft.instruction?.trim()||'',targets)};
    reconcileDraft('voice',idea,intent,draft,result,brain);
    return {...result,...receipt?.(result,brain,assess(draft,targets),assess(result,targets))};
  };
  return context;
}

// A matching request does not establish what was actually spoken. WAV
// measurements do not infer the speaker's identity, words, mood or language.
export async function reviewVoice(resolveAudio,assetId,request,run) {
  const accepted=run?.settings;
  const same=accepted && accepted.modelId===request.model && accepted.text===request.prompt &&
    accepted.voice===request.voice && accepted.language===request.language &&
    (accepted.instruction||'')===request.instruction;
  return measureVoice(resolveAudio,assetId,!accepted?'uncertain':same?'match':'different',run?.result?.duration);
}

// A saved reader receipt proves the preset, not the wording of the script.
export async function reviewReaderPreset(resolveAudio,assetId,requested,accepted){
  const review=await measureVoice(resolveAudio,assetId,requested===accepted?'match':'different');
  review.checks=review.checks.filter(c=>c.topic!=='voiceLength');
  return review;
}

async function measureVoice(resolveAudio,assetId,state,wanted){
  const length={topic:'voiceLength',target:Number.isFinite(wanted)&&wanted>0?wanted:null,actual:null,state:'uncertain'};
  const signal={topic:'voiceSignal',actual:null,state:'uncertain'};
  const review={kind:'voice',checks:[{topic:'voiceRequest',state},length,signal]};
  try {
    const source=await resolveAudio(assetId);
    const wave=await readVoiceWave(source.path);
    await source.assertCurrent();
    review.sampleRate=wave.sampleRate;
    review.channels=wave.channels;
    length.actual=wave.duration;
    if(length.target!=null)length.state=Math.abs(length.target-wave.duration)<=.02?'match':'different';
    signal.actual=wave.peak===0?'silent':wave.rms<.0001?'faint':'present';
    signal.state=wave.peak===0?'different':wave.rms<.0001?'uncertain':'match';
  }catch{review.unavailable=true;}
  return review;
}
