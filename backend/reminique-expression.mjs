import { expressionFields,isExpression,varyExpression,withExpression } from '../shared/reminique-expression-fields.js';
import { requestIntent,requestWords } from './reminique-intent.mjs';
import { parseLine } from './reminique-voice.mjs';
import { styleFields } from '../shared/reminique-style-fields.js';
import { openStyleTopics,styleCues } from './reminique-style.mjs';
import { preferenceContext } from './reminique-preference-scope.mjs';
import { paletteOf } from './reminique-palette.mjs';

// These describe a work's direction. Model prose alone, a character's line
// or the user's state of mind is never evidence for a creative preference.
const quoted=/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)|「[^」]*」|『[^』]*』/g;
const negative=/말고|말아|제거|없는|아니|아닌|제외|빼|없이|없게|없어|않|싫|금지|피해|피하|대신|반대|안\s*(?:쓰|넣|하|되)|하지\s*마|\b(?:no|not|never|avoid|except|remove|reject|without|exclude|instead|negative|don't|do not)\b/i;
const patterns={
  serene:/차분|평온|고요한|잔잔한|\b(?:calm|serene|tranquil|peaceful)\b/i,
  dreamlike:/몽환|꿈결\s*같|꿈\s*같은|\b(?:dreamy|dreamlike|ethereal)\b/i,
  wistful:/아련|애틋|쓸쓸|애잔|\b(?:wistful|nostalgic|melanchol(?:y|ic))\b/i,
  tense:/긴장감|긴박|불안한\s*분위기|\b(?:tense|tension|suspenseful)\b/i,
  joyful:/경쾌|명랑|유쾌|\b(?:joyful|cheerful|playful)\b/i,
  ...styleCues,
  piano:/피아노|\bpiano\b/i,guitar:/기타\s*(?:연주|소리|선율|멜로디)|(?:통|일렉|어쿠스틱)\s*기타|\bguitars?\b/i,
  violin:/바이올린|\bviolins?\b/i,cello:/첼로|\bcellos?\b/i,
  saxophone:/색소폰|\bsax(?:ophone)?\b/i,flute:/플루트|플룻|\bflutes?\b/i,
  gentle:/다정|상냥|부드럽게|\b(?:gentle|gently|caring|tenderly)\b/i,
  trembling:/떨리는|떨리듯|\b(?:trembling|shaky|quivering)\b/i,
  cheerful:/밝고|밝게|경쾌|명랑|\b(?:cheerful(?:ly)?|upbeat)\b/i,
  solemn:/진중|엄숙|\bsolemn(?:ly)?\b/i,
  whisper:/속삭|\bwhisper(?:ed|ing|s)?\b/i,
  near:/가까이|바로\s*옆|\b(?:close to (?:the )?listener|close[- ]up|nearby)\b/i,
  distant:/멀리서|멀리\s*들리|먼\s*곳|\b(?:distant|in the distance|far away|far from)\b/i,
};
const occupied={
  atmosphere:/분위기|무드|감성|정서|우울|공포|무서|무섭|로맨틱|슬프|신나|신나게|신비|어두운|활기|따스|포근|따뜻|차가운|웅장|밝은|\b(?:mood|atmosphere|dark|gloomy|sad|haunting|horror|uplifting|energetic|romantic|dramatic|somber|bright|eerie|mysterious)\b/i,
  instrument:/악기|기타|드럼|건반|트럼펫|베이스|현악|관악|오케스트라|신스|무반주|\b(?:instrumentation|solo|bass|strings|brass|trumpet|synth|drums?|orchestral|a cappella)\b/i,
  delivery:/말투|목소리로|화난|슬프|슬픈|무뚝뚝|조용|감정|활기|단호|진지|차분|\b(?:tone|whisper|softly|angry|emotion|calm|sad|firmly|expressionless|excited)\b/i,
  distance:/거리|근접|원거리|\b(?:distance|foreground|background|close|near|far)\b/i,
};
const styleKeys=Object.keys(expressionFields);
const grades=styleKeys.filter(field=>styleFields[field]?.source==='edit');
const styleTopic={palette:'pickedImagePalette',light:'pickedLighting',shot:'pickedShot',camera:'pickedMotion',dynamics:'pickedMusicArc',
  ...Object.fromEntries(grades.map(field=>[field,field]))};
export function openGradeEdits(kind,idea,blocked){
  const text=directive(kind,idea);
  if(!text||negative.test(text)||personal.test(text))return false;
  const open=openStyleTopics([kind==='video'?'direction':'imageShape'],text);
  return grades.some(field=>open.includes(field)&&expressionAllowed(kind,field,blocked));
}
const values=(key,text)=>Object.keys(expressionFields[key].values).filter(v=>patterns[v]?.test(text));
const tone=/따뜻한\s*(?:색|톤)|웜톤|난색|붉은|붉게|주황|빨간|\b(?:warm (?:colou?rs?|tones?|palette)|orange|red)\b/i;
const cold=/차가운\s*(?:색|톤)|쿨톤|한색|푸른|파란|파랑|청색|\b(?:cool (?:colou?rs?|tones?|palette)|blue)\b/i;
const removeQuotes=text=>requestWords(String(text||'').replace(quoted,' '));
const personal=/(?:내|제|저의|나의|오늘|지금)\s*(?:기분|감정|마음)|(?:나는|내가|난|저는|제가|오늘은|지금은).{0,12}(?:차분|평온|경쾌|명랑|긴장|몽환|아련)|\b(?:i feel|i'm feeling|my mood|my emotions?)\b/i;
const content=/(?:가사|대사|문구|자막|노랫말|제목|lyrics?|subtitles?|title|dialogue)\s*[:：]/i;
export const distances=text=>values('distance',text);
export function directive(kind,idea){
  if(kind==='voice'){
    const {line,direction}=parseLine(idea);
    return line?removeQuotes(direction):'';
  }
  const text=removeQuotes(idea);
  return content.test(text)?'':text;
}
export const expressionText=plan=>plan.kind==='voice'?plan.instruction||'':plan.prompt||'';
export function expressionAllowed(kind,field,blocked){
  if(!isExpression(field)||!expressionFields[field].kinds.includes(kind)||blocked.has('medium')||blocked.has('expression'))return false;
  const privacy={image:['pickedImage','imageShape'],video:['pickedVideo','direction'],music:['tempo','sound'],voice:['voiceRequest','voiceSpeaker','voiceTone','voiceSignal','sound'],sfx:['sound','sfxSignal','sfxSource']};
  if(privacy[kind].some(t=>blocked.has(t))||blocked.has(field))return false;
  if(field==='palette')return !(kind==='image'?['photoTemperature','pickedImagePalette']:['pickedVideoPalette','videoSaturation']).some(t=>blocked.has(t));
  return !blocked.has(styleTopic[field]);
}

// Evidence of a requested direction requires agreement between two sources:
// the person's unquoted words and the final retained production instruction.
export function expressionIntent(kind,idea,draft,blocked){
  const scene=preferenceContext(kind,idea);
  if(!scene||requestIntent(requestWords(idea))!=='standard')return;
  const request=directive(kind,idea),sent=removeQuotes(expressionText(draft));
  if(!request||personal.test(request)||content.test(sent))return;
  if(negative.test(request)||negative.test(sent))return;
  const cues=[];
  for(const field of styleKeys){
    if(!expressionAllowed(kind,field,blocked)||field==='palette')continue;
    const asked=values(field,request),actual=values(field,sent);
    if(asked.length===1&&actual.length===1&&asked[0]===actual[0])cues.push({field,value:asked[0]});
  }
  const palette=expressionAllowed(kind,'palette',blocked);
  if(!palette&&!cues.length)return;
  const text=request+' '+sent;
  return {kind,scene,cues,palette,warm:tone.test(text),cool:cold.test(text)};
}

export function deliveredExpressions(info,review){
  if(!info||review?.unavailable||!review?.checks?.length||(review.kind||'image')!==info.kind)return [];
  const {kind,cues,warm,cool}=info;
  const matched=topic=>review.checks.some(c=>c.topic===topic&&c.state==='match');
  if(kind==='voice'&&(!matched('voiceRequest')||!matched('voiceSignal')))return [];
  if(kind==='sfx'&&!matched('sfxSignal'))return [];
  if(kind==='music'&&!review.checks.some(c=>['musicLength','musicLimit'].includes(c.topic)&&c.actual>0))return [];
  if(['image','video'].includes(kind)&&!(review.width>0&&review.height>0))return [];
  const rows=[...cues],value=paletteOf(review);
  if(info.palette&&value&&!(warm&&value!=='warmPalette'||cool&&value!=='coolPalette'))rows.push({field:'palette',value});
  return rows;
}

// Neighbouring directions, not estimates of what a person will like.
// The original suggestion always remains available.
const alternatives={
  warmPalette:'coolPalette',coolPalette:'warmPalette',
  serene:'dreamlike',dreamlike:'wistful',wistful:'serene',tense:'wistful',joyful:'dreamlike',
  diffuse:'backlight',backlight:'diffuse',hardLight:'diffuse',
  fullBody:'closeUp',closeUp:'wideShot',wideShot:'closeUp',
  staticCamera:'slowCamera',slowCamera:'staticCamera',fastCamera:'slowCamera',
  piano:'guitar',guitar:'piano',violin:'cello',cello:'violin',saxophone:'flute',flute:'violin',
  build:'fade',fade:'build',even:'build',
  gentle:'whisper',whisper:'gentle',trembling:'solemn',solemn:'gentle',cheerful:'gentle',
  near:'distant',distant:'near',
};
const keep=/평소(?:처럼|대로|와\s*같이)|늘\s*하던|그대로|똑같이|바꾸지|변화\s*없이|유지해|\b(?:as usual|same as (?:usual|always)|unchanged|keep (?:it|the same)|stick to)\b/i;

export function expressionHints(rows,kind,idea,draft,blocked,prior={}){
  if(!rows?.length||requestIntent(requestWords(idea))!=='standard')return [];
  const request=directive(kind,idea);
  if(idea&&(!request||personal.test(request)))return [];
  const text=request+' '+removeQuotes(expressionText(draft));
  if(negative.test(text))return [];
  const open=openStyleTopics(['imageShape','direction','tempo'],text);
  const hints=[],limit=kind==='voice'?500:4000;
  for(const field of styleKeys){
    const row=rows.find(r=>r.field===field&&r.state==='suggest');
    if(!row||!expressionAllowed(kind,field,blocked)||values(field,text).length||occupied[field]?.test(text))continue;
    const topic=field==='palette'&&kind==='video'?'pickedVideoPalette':styleTopic[field];
    if(topic&&(!open.includes(topic)||prior[topic]!=null))continue;
    if(field==='palette'&&(prior.photoTemperature||prior.videoSaturation))continue;
    if(field==='photoTemperature'&&(prior.pickedImagePalette||hints.some(h=>h.field==='palette')||tone.test(text)||cold.test(text)))continue;
    if(field==='delivery'&&(prior.voiceTone||expressionText(draft).trim()))continue;
    const item={field,value:row.value,automatic:false};
    if(withExpression(kind,expressionText(draft),[...hints,item]).length>limit)continue;
    hints.push(item);
    if(hints.length===3)break;
  }
  if(!keep.test(text))for(const hint of hints){
    const value=grades.includes(hint.field)
      ?styleFields[hint.field].values.find(v=>v!==hint.value):alternatives[hint.value];
    const variant=hints.map(c=>c===hint?{...c,value}:c);
    if(value&&withExpression(kind,expressionText(draft),variant).length<=limit)hint.alternative=value;
  }
  return hints;
}

// Strip only an exact suffix we offered, before the usual server-side
// fingerprint check. Never credit an appended phrase to the original writer.
export function beforeExpressions(final,fields,hints){
  const key=final.kind==='voice'?'instruction':'prompt';
  if(!hints?.length||hints.length>3||!Array.isArray(fields)||!fields.includes(key))return {original:final,fields};
  const text=expressionText(final);
  for(let i=(1<<hints.length)-1;i>0;i--){
    const items=hints.filter((_,index)=>i&(1<<index));
    for(const change of [null,...items.filter(item=>item.alternative)]){
      const appended=varyExpression(items,change?.field);
      const suffix=withExpression(final.kind||'image','',appended);
      if(!suffix||!text.endsWith(suffix))continue;
      const base=text.slice(0,-suffix.length).replace(/,? $/,'');
      if(withExpression(final.kind||'image',base,appended)===text)
        return {original:{...final,[key]:base},fields:fields.filter(f=>f!==key),appended};
    }
  }
  return {original:final,fields};
}
