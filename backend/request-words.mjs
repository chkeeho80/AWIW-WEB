// What a sentence says in so many words: its numbers and lengths.
export const requestWords=text=>text.normalize('NFKC').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
export const tempoBand=bpm=>bpm<90?'slow':bpm<130?'moderate':'fast';

// Normalize only numbers attached to a unit. Never rewrite the prompt, a
// quoted script or the stored source.
const ones=['','한','두','세','네','다섯','여섯','일곱','여덟','아홉'];
const tens=['','열','스물','서른','마흔','쉰','예순','일흔','여든','아흔'];
const digits='영일이삼사오육칠팔구';
function number(word){
  if(/^\d+$/.test(word))return Number(word);
  for(const [i,prefix] of tens.entries()){
    if(word.startsWith(prefix)){
      const unit=ones.indexOf(word.slice(prefix.length));
      if(unit>=0)return i*10+unit;
    }
  }
  const m=/^(?:([일이삼]?)백)?(?:([일이삼사오육칠팔구]?)십)?([일이삼사오육칠팔구]?)$/.exec(word);
  if(m)return (m[1]===undefined?0:digits.indexOf(m[1]||'일')*100)+
    (m[2]===undefined?0:digits.indexOf(m[2]||'일')*10)+digits.indexOf(m[3]);
}
export function quantities(text){
  return text.replace(/분당\s*([가-힣\d]{1,6}?)\s*박(?!물|수)/g,(raw,n)=>{
    const bpm=number(n);
    return bpm==null?raw:bpm+' BPM';
  }).replace(/(?<![가-힣\d.])([가-힣\d]{1,6}?)\s*초(?=$|[^가-힣]|로|간|만|씩|짜리|동안|마다|정도|이상|이하|이내|미만|반|부터|까지|에|의|를|는|후|뒤|전|인)(\s*반)?/g,(raw,n,half)=>{
    const seconds=number(n);
    return seconds==null?raw:(seconds+(half?0.5:0))+'초';
  });
}

// A single full clip length, not a timestamp, time range or repeated interval.
export function exactLength(text) {
  const hits=[...text.matchAll(/(?<![\d.:])(?:(\d+(?:\.\d+)?)\s*(?:분(?!위기)|-?min(?:ute)?s?\b)(?:\s*(\d+(?:\.\d+)?)\s*(?:초|-?sec(?:ond)?s?\b|s\b))?|(\d+(?:\.\d+)?)\s*(?:초(?!록|점|원|상|보)|-?sec(?:ond)?s?\b|s\b))/gi)];
  if(hits.length!==1)return;
  const [raw,min,sec,only]=hits[0];
  const index=hits[0].index;
  if(/(?:처음|마지막|최대|최소|인트로|전주|후렴|간주|도입부|뒤|첫|\d\s*[-~〜–]|\b(?:at|after|first|last|under|over|intro|outro|every))\s*$/i.test(text.slice(0,index)) ||
    /^\s*(?:후|뒤|간격|부터|마다|이내|이상|이하|말고|대신|에|인트로|전주|후렴|간주|도입부|[~–-]|\b(?:intro|outro|later|before|after|into)\b)/i.test(text.slice(index+raw.length)))return;
  return only?Number(only):Number(min)*60+Number(sec||0);
}
