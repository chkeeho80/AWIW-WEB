import { fitsCreationRole } from './reminique-creation-role.js';
// The composer sends only these closed categories, never the spoken line.
// A line describes the scene and delivery, not the user's own state.
// Recognize relief from a burden and acknowledgment of effort as speech
// acts. Being alone, effort or fatigue by itself is not reassurance.
const support=/(?:혼자(?:서)?\s*(?:다\s*)?(?:감당|부담|해결|견뎌|견디|버티|짊어지|떠안)(?:하|해|할|을)?\s*(?:필요(?:가|는)?\s*없|지\s*않아도\s*(?:돼|괜찮))|(?:정말|참|많이|무척|오래|잘)\s*(?:버텼|견뎠|애썼|고생했)(?:구나|네|어|어요)|(?:수고|고생)\s*많았(?:어|네|구나))/;
const scenes={
  comfort:/괜찮[아다을]|곁에|옆에\s*있|힘내|걱정\s*(?:마|하지)|무서워하지|울지\s*마|토닥|달래|위로해|\b(?:comfort\w*|reassur\w*|don't worry|it(?:'s| is) okay|i'm here for you|not alone)\b/,
  celebrate:/축하|합격했|해냈|우승했|이겼|경사야|좋은\s*소식|\b(?:congrats|congratulation\w*|celebrat\w*|good news|we won|you did it|i passed)\b/,
  apology:/미안|죄송|사과할|용서해|\b(?:sorry|forgive me|apologi[sz]\w*|apologetic)\b/,
  farewell:/작별|이별|잘\s*가[요라]?(?:[\s.!…]|$)|떠나야|가지\s*마|돌아와\s*줘|\b(?:goodbye|farewell|don't go|please come back)\b/,
  danger:/도망|피해[!요]|어서\s*숨어|위험해|살려\s*줘|긴급|\b(?:run away|get out of here|watch out|danger|emergency|help me)\b/,
  secret:/비밀|너한테만|아무한테도|들키면|숨죽|\b(?:secret\w*|between us|don't tell|they'll hear)\b/,
  affection:/사랑해|좋아해|보고\s*싶|고백할|\b(?:love you|miss you|confess\w*|romantic)\b/,
  gratitude:/고마워|감사합|감사해|덕분에|\b(?:thanks?|grateful|gratitude)\b/,
  story:/옛날|옛이야기|동화|잠자리\s*이야기|\b(?:once upon a time|bedtime|fairy tale|telling an old story)\b/,
  broadcast:/청취자|시청자|방송|라디오|뉴스를|여러분\s*안녕|\b(?:listeners|viewers|radio|broadcast\w*|news anchor)\b/,
  trailer:/예고편|개봉|운명의\s*날|세상의\s*운명|\b(?:movie trailer|coming soon|fate of the world)\b/
};
const moods={
  gentle:/다정|따뜻|부드럽|부드러|포근|상냥|나긋|\b(?:gentl(?:e|y)|soft|tender\w*|warm\w*|sooth\w*|softly)\b/,
  joy:/기뻐|기쁘|기쁨|행복|신나|신난|신이\s*나|들떠|환호|유쾌|경쾌|활기|웃으며|\b(?:joy\w*|happy|excited\w*|cheer\w*|thrilled|upbeat|elated)\b/,
  sorrow:/슬퍼|슬프|슬픈|눈물|울먹|흐느|서럽|비통|그리워|마음이\s*아파|\b(?:sad\w*|sobbing|tearful\w*|crying|grief|sorrow\w*|heartbroken)\b/,
  anger:/화가\s*나|화났|화난|분노|화를\s*꾹|이를\s*악|용서\s*못|감히|당장\s*나가|\b(?:angry|angrily|anger|furious\w*|rage|clenched teeth)\b/,
  fear:/무서워|무섭|두려|겁이\s*나|겁에\s*질|공포|불안|\b(?:afraid|fear\w*|frightened|terrified|scared|panic\w*)\b/,
  calm:/차분|침착|잔잔|담담|평온|느긋|\b(?:calm\w*|relaxed|serene|composed|matter-of-fact)\b/,
  hushed:/속삭|소곤|작은\s*소리|조용히|\b(?:whisper\w*|hushed|quietly)\b/,
  playful:/장난|농담|놀리듯|삐진|메롱|\b(?:teas\w*|joking|playful\w*|mischievous)\b/
};
const typical={comfort:'gentle',celebrate:'joy',apology:'sorrow',farewell:'sorrow',danger:'fear',secret:'hushed',affection:'gentle',gratitude:'gentle',story:'calm'};
const clashes={joy:['sorrow','fear','anger'],gentle:['anger'],calm:['anger'],playful:['sorrow','fear']};
const conflicts=(a,b)=>clashes[a]?.includes(b)||clashes[b]?.includes(a);
const keys=[...Object.keys(scenes),...Object.keys(moods)];
export const validVoiceCues=c=>Array.isArray(c)&&c.length<=keys.length&&c.every((k,i)=>keys.includes(k)&&c.indexOf(k)===i);
export function voiceCues(value){
  const text=String(value||'').normalize('NFKC').toLowerCase().replaceAll('’',"'")
    .replace(/무서워하지\s*마/g,'걱정 마');
  return keys.filter(k=>{
    const hit=(scenes[k]||moods[k]).exec(text) || (k==='comfort'&&support.exec(text));
    if(!hit||!fitsCreationRole('voice',k,text))return false;
    const before=text.slice(0,hit.index),after=text.slice(hit.index+hit[0].length);
    return !/(?:\b(?:not|never|without|avoid|no|isn't|don't|wasn't)(?: a| too| so| very)?|안)\s*$/.test(before)&&
      !/^\s*(?:게|하게|한|다고|하는|워|서|을|할|이|가|은|는)?\s*(?:말고|대신|아니|아닌|하지\s*마|지\s*않|지\s*마|하지\s*않)/.test(after);
  });
}

// Explicit emotion takes precedence over the usual reading of a scene.
// A topic match alone cannot excuse a contradictory performance.
export function voiceFit(cues,line,delivery){
  const topics=cues.filter(k=>Object.hasOwn(scenes,k));
  const explicit=cues.filter(k=>Object.hasOwn(moods,k));
  const wanted=explicit.length?explicit:topics.map(k=>typical[k]).filter(Boolean);
  if(wanted.some(a=>wanted.some(b=>conflicts(a,b))))return 0;
  const previous=voiceCues(line),spoken=voiceCues(delivery);
  const feelings=spoken.some(k=>Object.hasOwn(moods,k))?spoken:previous;
  if(wanted.some(a=>feelings.some(b=>conflicts(a,b))))return 0;
  const hits=(a,b)=>a.filter(k=>b.includes(k)).length;
  const scene=hits(topics,previous)*5+hits(topics,spoken)*3;
  const tone=hits(wanted,feelings);
  if(explicit.length&&!tone)return 0;
  if(!scene&&topics.length&&previous.some(k=>Object.hasOwn(scenes,k)))return 0;
  return scene+tone*(explicit.length?5:2);
}
