// A reading of the current request only. Offsets address the trimmed Idea in
// UTF-16, just like String.slice. No profile, defaults, draft or review scores.
export const hintSchema = Object.freeze({type:'array',items:{type:'string'}});
export const hintInstruction = '\nIn optional intentHints, list up to 8 short exact phrases copied from Idea in its original language, each prefixed with time|, weather|, place|, object|, subject|, style| or sound|. Keep modifiers, materials and actions together. Omit quoted lines, exclusions, guesses and defaults.';

const quoted=/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'(?:[^']|(?<=\w)'(?=\w))*'(?!\w)|「[^」]*」|『[^』]*』/g;
const separator=/[,，、;；!?。！？\n]+|\.(?!\d)/g;
// 을/를 marks an object only when it agrees with the syllable before it: the last syllable of 마을 or 노을 is part of the noun.
const marks=(last,particle)=>!/[가-힣]/.test(last) || particle===((last.charCodeAt(0)-0xac00)%28===0?'를':'을');
const prefix=/^(?:(?:please\s+)?(?:make|create|generate|draw|show|give me|read|say)(?:\s+me)?\s+)?(?:(?:a|an|the|of|and|to|영상으로|사진으로|그림으로|이?라고|을|를)\s+)?(?:sound effect of\s+)?/i;
const command=/(?:만들어|그려|담아|해|읽어|말해|표현해)\s*(?:줘요?|주세요|줄래요?)$/;
const time=/(?:이른|늦은|깊은|한창인)?\s*(?:해\s*질\s*녘|동틀\s*녘|한밤중|새벽|아침|한낮|정오|오후|저녁|밤|황혼|일몰|일출)(?:\s*\d+시)?(?=\s|에|의|$)|\b(?:(?:at|in the)\s+)?(?:(?:early|late|deep)\s+(?:at\s+)?)?(?:dawn|morning|noon|afternoon|sunset|dusk|evening|midnight|night)\b/gi;
const weather=/(?:비|눈|소나기|안개|바람|폭풍)(?:이|가)?\s*(?:(?:온|내린)\s*(?:직후|뒤|후)|(?:그친|멎은|오는|내리는|쏟아지는|부는|갠|낀|깔린|걷힌|사라진|지난)(?:\s*(?:직후|뒤|후))?)|\b(?:(?:just\s+)?after\s+(?:the\s+)?(?:rain|snow|storm)(?:\s+(?:has )?(?:stopped|cleared))?|rainy|foggy|snowy|windy|overcast)\b/gi;
const setting=/(?<!\d)\d+(?:\.\d+)?(?:\s*[- ]?\s*(?:seconds?\b|secs?\b|s\b|minutes?\b|mins?\b|초|분|bpm\b))|(?<![가-힣])(?:세로(?:형)?|가로(?:형)?|정사각형)|\b(?:vertical|horizontal|portrait|landscape|(?<!station |town |city |village |market |public )square)\b/gi;
const style=/(?:처럼|느낌으로|풍으로|스타일로|화풍|색감|채도|대비|조명)|\b(?:cinematic|style|lighting|contrast|saturation|palette)\b/i;
const action=/(?:는|던|고 있는)\s+\S+|혼자|(?:하며|면서|하는)\s*|\b(?:alone|someone|person|woman|man|people|\w+ing)\b/i;
const sound=/(?:소리|효과음|오디오|음성|연주곡|음악|보컬|가사|목소리|노래)|\b(?:sound|audio|voice|music|lyrics|vocals?|instrumental)\b/i;

// Label only verbatim, unambiguous fragments. The writer never supplies
// offsets or text to display, and cannot override a quote, exclusion or
// recognized constraint. Keep the rest even when the writer misses it.
function writerHints(text, hints) {
  const spans=[];
  for(const hint of Array.isArray(hints)?hints.slice(0,8):[]){
    if(typeof hint!=='string'||hint.length>140)continue;
    const match=/^(time|weather|place|object|subject|style|sound)\|([^|]+)$/.exec(hint);
    if(!match)continue;
    const [,type,phrase]=match, start=text.indexOf(phrase), end=start+phrase.length;
    if(start<0||start!==text.lastIndexOf(phrase)||!phrase.trim()||phrase!==phrase.trim())continue;
    if((start && /[\p{L}\d]/u.test(text[start-1])) || /[a-z0-9]/i.test(text[end]||''))continue;
    spans.push({type,start,end});
  }
  return spans.sort((a,b)=>a.start-b.start||b.end-a.end);
}

export function readCreativeIntent(idea,kind,hints) {
  const text=idea.trim(), result=[], suggestions=writerHints(text,hints);
  function add(type,start,end,by='source'){
    while(start<end&&/\s/.test(text[start]))start++;
    while(end>start&&/\s/.test(text[end-1]))end--;
    if(end>start)result.push({type,start,end,text:text.slice(start,end),by});
  }
  // Cut out higher-priority spans first. Lower layers see only the gaps.
  function split(start,end,pattern,hit,gap){
    let cursor=start;
    for(const match of text.slice(start,end).matchAll(pattern)){
      const left=start+match.index,right=left+match[0].length;
      if(cursor<left)gap(cursor,left);
      hit(left,right,match);
      cursor=right;
    }
    if(cursor<end)gap(cursor,end);
  }
  function phrase(left,right){
    const part=text.slice(left,right), raw=part.trim(), skip=raw.match(prefix)[0].length;
    const body=raw.slice(skip).replace(command,'').trimEnd();
    const value=body.replace(/이?라고$/,'').replace(/([가-힣])([을를])$/,(all,last,particle)=>marks(last,particle)?last:all).trimEnd();
    if(!value || /^(?:이?라고|(?:영상|동영상|사진|그림|이미지)(?:으로|로)?|video|image|photo|a|an|the|of|and|to|으로|로|에|에서|의|을|를)$/i.test(value))return;
    const start=left+part.indexOf(raw)+skip,end=start+value.length;
    // Korean locative particles delimit noun phrases even with an unfamiliar
    // head noun. A possessive prefix often qualifies the following object.
    const location=/^(.+?)에(?:서)?(?:\s+|$)/.exec(value);
    if(location && !style.test(location[1]) && !sound.test(location[1])){
      const noun=location[1],owner=/^(.+?)의\s+(.+)$/.exec(noun);
      if(owner){
        add('place',start,start+owner[1].length);
        add('object',start+noun.length-owner[2].length,start+noun.length);
      }else add('place',start,start+noun.length);
      return phrase(start+location[0].length,end);
    }
    const prep=/\b(?:on(?: top of)?|at|in(?:side)?|near|under|beside|behind|outside|over|beneath|by)\s+(?:(?:a|an|the)\s+)?/i.exec(value);
    if(prep && !/^(?:in (?:the )?style of|in \w+ style|in (?:English|Korean|Japanese|Chinese))\b/i.test(value.slice(prep.index))){
      const tail=start+prep.index+prep[0].length;
      if(tail<end){
        phrase(start,start+prep.index);
        const stop=text.slice(tail,end).search(/\s+(?:at|inside|near|under|beside|behind|outside|on|in|with)\s+/i);
        const limit=stop<0?end:tail+stop;
        add(/^on\b/i.test(prep[0])?'object':'place',tail,limit);
        if(limit<end)phrase(limit,end);
        return;
      }
    }
    const manner=/\s+(\S+(?:처럼|풍으로|스타일로))$/.exec(value);
    if(manner){
      phrase(start,start+manner.index);
      return add('style',end-manner[1].length,end);
    }
    if(value.endsWith('의') && end<text.length && /\s/.test(text[end]))
      return add(style.test(value)?'style':'place',start,end-1);
    const actor=/^(.+)[을를]\s+(\S.*(?:는|던)\s+.+)$/.exec(value);
    if(actor && marks(actor[1].at(-1),value[actor[1].length])){
      add(/(?:옆|위|아래|사이|곁|앞|뒤)$/.test(actor[1])?'place':'object',start,start+actor[1].length);
      return add('subject',end-actor[2].length,end);
    }
    if(kind==='voice')return add('delivery',start,end);
    if(kind==='sfx'||kind==='music')return add('sound',start,end);
    // A short model label on just the head must not detach a modifier.
    if(style.test(value))return add('style',start,end);
    if(action.test(value))return add('subject',start,end);
    const suggested=suggestions.find(s=>s.start>=start&&s.end<=end);
    if(suggested){
      phrase(start,suggested.start);
      add(suggested.type,suggested.start,suggested.end,'writer');
      return phrase(suggested.end,end);
    }
    const type=sound.test(value)?'sound':'detail';

    add(type,start,end);
  }
  function positive(start,end){
    const carve=(pattern,type,gap)=>(a,b)=>split(a,b,pattern,(i,j)=>add(type,i,j),gap);
    carve(weather,'weather',carve(time,'time',carve(setting,'setting',phrase)))(start,end);
  }
  function clause(start,end){
    const part=text.slice(start,end);
    // Preserve negation with its target, never turn it into a positive cue.
    const en=/\b(?:without|no|exclude|excluding|avoid|do not|don't)\s+.+/i.exec(part);
    if(en){
      if(en.index)clause(start,start+en.index);
      const pivot=en[0].search(/\s+(?:but|instead)\s+/i);
      if(pivot<0)return add('exclude',start+en.index,end);
      add('exclude',start+en.index,start+en.index+pivot);
      return clause(start+en.index+pivot+en[0].slice(pivot).match(/^\s+\S+\s+/)[0].length,end);
    }
    const ko=/(?:없이|없는|빼고|말고|제외하고|넣지\s*마(?:세요)?|하지\s*마(?:세요)?)/.exec(part);
    if(!ko)return positive(start,end);
    const before=part.slice(0,ko.index).trimEnd();
    const target=/(?:^|\s)((?:\S+(?:과|와|하고)\s+)*(?:(?:배경|사람|\S+[진운한간른는])\s+)*\S+)$/.exec(before);
    const from=start+before.length-(target?.[1].length||before.length);
    positive(start,from);
    const after=start+ko.index+ko[0].length;
    add('exclude',from,after);
    if(after<end)clause(after,end);
  }
  const prose=(start,end)=>split(start,end,separator,()=>{},clause);
  const script=kind==='voice'&&/(?:^|[\s,])(?:대사|읽을\s*문장|낭독문|원문|script|line|text)\s*[:：]\s*(?=\S)/i.exec(text);
  const firstQuote=text.search(quoted);
  if(script&&(firstQuote<0||firstQuote>=script.index)){
    prose(0,script.index);
    add('quote',script.index+script[0].length,text.length);
  }else split(0,text.length,quoted,(i,j)=>add('quote',i,j),prose);
  return result;
}
