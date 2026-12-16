// Only narrow, direct instructions about an axis the candidate profiles
// actually measure. A scene description, quotation or question never
// serves as a command to prefer one candidate. No AI may override it.
const visual=['image','video'];
const targets={화면:visual,사진:['image'],이미지:['image'],영상:['video'],음악:['music'],음성:['voice'],효과음:['sfx']};
const timed=['video','music','voice','sfx'];
const axes=[
  [visual,3,/^(?:밝은|밝게|brighter)$/, /^(?:어두운|어둡게|darker)$/],
  [visual,4,/^(?:채도(?:가|를)? 높은|채도를 높여|more saturated)$/, /^(?:채도(?:가|를)? 낮은|채도를 낮춰|less saturated)$/],
  [visual,6,/^(?:가로로 긴|가로형|wider)$/, /^(?:세로로 긴|세로형|taller)$/],
  [timed,'duration',/^(?:긴|길게|longer)$/, /^(?:짧은|짧게|shorter)$/],
  [['voice'],0,/^(?:높은 (?:음역|목소리|톤)|higher pitched)$/, /^(?:낮은 (?:음역|목소리|톤)|lower pitched)$/],
  [['music'],0,/^(?:빠른 템포|faster tempo)$/, /^(?:느린 템포|slower tempo)$/],
  [['sfx'],1,/^(?:넓은 공간감|wider stereo)$/, /^(?:좁은 공간감|narrower stereo)$/],
];

export function requestedDirection(words,domain){
  if(!words||words.length>160||/[?？"“”‘’'「」\x60]/.test(words))return;
  const text=words.toLowerCase().replace(/[.!~\s]+$/,'').trim();
  // Anchor a directive to a full clause. Keep descriptive adjectives
  // like "a brighter street at night" out of this decision entirely.
  const ko=/^(?:(?:이번엔|이번에는|이번|지금은|후보 중에서|둘 중에(?:서)?)\s*[, ]*)?(?:(화면|사진|이미지|영상|음악|음성|효과음|길이)(?:은|는|을|를)?\s+)?(?:가장|제일|더)\s*(.+?)(?:\s*(?:(?:쪽|것|거|걸|버전|후보|편)(?:을|를|으로|로)?|으로|로))?(?:\s*(?:추천해|골라|보여|해|만들어)\s*(?:줘|주세요))?$/;
  const en=/^(?:(?:please )?(?:choose|pick|prefer|show|use|make it) )?(?:the |a )?(?:much )?(.+?)(?: one| option| version)(?: please)?$/;
  const match=ko.exec(text);
  const target=match?.[1];
  if(target&&!(target==='길이'?timed:targets[target]).includes(domain))return;
  const phrase=match?.[2]??en.exec(text)?.[1];
  if(!phrase)return;
  for(const [domains,axis,more,less] of axes){
    if(!domains.includes(domain)||(target==='길이'&&axis!=='duration'))continue;
    const sign=more.test(phrase)?1:less.test(phrase)?-1:0;
    if(sign)return {axis:axis==='duration'?(domain==='video'?9:6):axis,sign};
  }
}

export function agreesWithDirection(direction,list,pick){
  if(!direction)return true;
  const values=list.map(x=>x.values[direction.axis]*direction.sign);
  if(!values.every(Number.isFinite)||!Number.isInteger(pick))return false;
  // The measured leader must be clear. A tie cannot justify a preference.
  return values.every((v,i)=>i===pick||values[pick]-v>=8);
}
