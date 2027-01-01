import { reconcileDraft } from './home-draft-meaning.mjs';
import { requestWords } from './request-words.mjs';

// Only the surrounding direction is normalized. Spacing, punctuation and
// language inside a line of dialogue belong to the speaker.
const quotes=/"([^"]*)"|“([^”]*)”|‘([^’]*)’|(?<!\w)'((?:[^']|(?<=\w)'(?=\w))*)'(?!\w)|「([^」]*)」|『([^』]*)』/g;
const label=/(?:^|[,\n ]+)(?:대사|읽을\s*문장|낭독문|원문|script|line|text)\s*[:：]\s*(.+)$/is;
const translation=/번역|의역|바꿔서|고쳐서|\b(?:translate|rewrite|paraphrase)\b/i;
function parseLine(idea) {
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

const genders={female:/(?:여성|여자)\s*(?:의\s*)?(?:목소리|음성|성우|내레이션|나레이션|화자)|\b(?:female|woman's|woman)\s+(?:voice|speaker|narrat\w*)\b/i,
  male:/(?:남성|남자)\s*(?:의\s*)?(?:목소리|음성|성우|내레이션|나레이션|화자)|\b(?:male|man's|man)\s+(?:voice|speaker|narrat\w*)\b/i};
const pace={slow:/천천히|느리게|느린\s*(?:속도|말투)|\b(?:slow(?:ly)?|unhurried)\b/i,fast:/빠르게|빨리|빠른\s*(?:속도|말투)|\b(?:fast|quick(?:ly)?|rapid(?:ly)?|brisk(?:ly)?)\b/i};
const tone={calm:/차분|침착|잔잔|\b(?:calm(?:ly)?|composed|serene)\b/i,warm:/따뜻|다정|포근|\b(?:warm(?:ly)?|affectionate|kindly)\b/i,
  cheerful:/활기|명랑|밝게|신나게|\b(?:cheerful(?:ly)?|upbeat|brightly|lively)\b/i,
  whisper:/속삭|\bwhisper\w*\b/i,serious:/진지|엄숙|\b(?:serious(?:ly)?|solemn)\b/i};
const cues={slow:'a slow pace',fast:'a fast pace',calm:'a calm tone',warm:'a warm tone',cheerful:'a cheerful tone',whisper:'a whisper',serious:'a serious tone'};
const accepted=(text,pattern)=>{
  const match=pattern.exec(text);
  if(!match)return false;
  const before=text.slice(0,match.index),after=text.slice(match.index+match[0].length);
  return !/(?:\b(?:not|no|avoid|without|instead of|never|don't)(?: a| too)?|너무)\s*$/i.test(before) &&
    !/^\s*(?:목소리|음성|성우|말투)?\s*(?:으로|로|은|는|이|가|게|하게|한|하게는)?\s*(?:말고|아니|아닌|대신|제외|하지\s*마|하지\s*않|지\s*마|지\s*않)/.test(after);
};
function pick(text,patterns){
  const choices=Object.keys(patterns).filter(key=>accepted(text,patterns[key]));
  return choices.length===1?choices[0]:undefined;
}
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
export function voiceTask(idea) {
  const {direction,line}=parseLine(idea);
  const gender=pick(direction,genders);
  const conditions={voiceText:line,voicePace:pick(direction,pace),voiceTone:pick(direction,tone)};
  const targets=Object.fromEntries(Object.entries(conditions).filter(([,value])=>value));
  return {check(draft,brain,intent){
    const {voice:_legacy,language:_language,...plan}=draft;
    let instruction=directionFor(draft.instruction?.trim()||'',targets);
    if(gender&&!(gender==='female'?/\b(?:woman|female)\b|여성|여자/i:/\b(?:man|male)\b|남성|남자/i).test(instruction)){
      const opposite=gender==='female'?/\b(?:male|man)\b|남성|남자/gi:/\b(?:female|woman)\b|여성|여자/gi;
      const person=gender==='female'?'woman':'man';
      instruction=(opposite.test(instruction)?instruction.replace(opposite,word=>({남성:'여성',남자:'여자',여성:'남성',여자:'남자',male:'female',female:'male'}[word.toLowerCase()]||person)):'A '+person+' speaking. '+instruction).trim().slice(0,400);
    }
    const result={...plan,prompt:targets.voiceText||draft.prompt.trim(),instruction};
    reconcileDraft('voice',idea,intent,result,brain);
    return result;
  }};
}
