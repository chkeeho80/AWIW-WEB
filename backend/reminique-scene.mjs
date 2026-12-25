import { readCreativeIntent } from './reminique-creative-intent.mjs';

// Resolve the subject of this request only. Ignore quoted dialogue and
// excluded spans using the same source reader as draft review, without any
// writer hints. Keep the original request and its setting constraints intact.
function readScene(idea,kind){
  const text=idea.normalize('NFKC').toLowerCase().trim()
    .replace(/(?:대신에?|아니라|아닌|빼\s*줘(?:요)?|(?:나오|보이|등장하|넣|그리|추|나누|하)지\s*(?:않는|않게|않고|마(?:세요)?))(?=\s|[,.!?]|$)/g,'말고')
    .replace(/\b(?:rather than|instead of|not(?! only)|omit|remove)\b/g,'without');
  let cursor=0,visible='';
  const parts=readCreativeIntent(text,kind);
  for(const part of parts){
    if(part.type!=='quote'&&part.type!=='exclude')continue;
    visible+=text.slice(cursor,part.start)+' ';
    cursor=part.end;
  }
  return {text:(visible+text.slice(cursor)).replace(/\s+/g,' ').trim(),parts};
}

// A noun can have a particle but cannot be embedded in an unrelated word
// (참여자, 눈사람, 남성적). English frame orientation is not a subject.
function nouns(ko,en){
  const suffix='(?:들)?(?:에서|에게|으로|처럼|부터|까지|마저|하고|보다|[은는이가을를의에로와과도만랑씩]){0,3}';
  return new RegExp('(?<![가-힣])(?:'+ko+')(?='+suffix+'(?![가-힣]))|\\b(?:'+en+')\\b','g');
}
const people=nouns(
  '인물(?:화|사진|샷)?|초상(?:화|사진)?|셀카|무용수|댄서|사람|행인|남자(?:아이)?|여자(?:아이)?|남성|여성|소녀|소년|아이|어린이|아기|학생|청년|노인|할머니|할아버지|연인|커플|가족|여행자|여행객|승객|관객|관람객|직장인|관광객|가수|배우',
  'people|persons?|(?:lone|human) figures?|men|man|women|woman|boys?|girls?|child(?:ren)?|kids?|bab(?:y|ies)|couples?|students?|travel(?:l)?ers?|passengers?|spectators?|audience|dancers?|musicians?|pedestrians?|selfies?|headshots?|someone|portraits?(?= (?:and|alongside|beside|of (?:him|her|me|us))\\b)');
const landscape=nouns('풍경(?:화|사진)?|경치|경관|자연경관|전경|야경|설경|산수화|파노라마',
  'scenery|landscapes?(?![- ](?:oriented|format|orientation|framing|mode|layout|aspect|frame|video|clip|image|picture|photo|canvas)\\b)|cityscapes?|seascapes?|snowscapes?|vistas?|panoramas?');
const place=nouns(
  '기차역|철도역|지하철역|간이역|시골역|역|승강장|대합실|정거장|거리|골목(?:길)?|밤거리|도심|도시|시골|마을|광장|해변|해안(?:가|선)?|바다|바닷가|항구|호수|강변|강가|산(?:길|맥|속|봉우리)?|설산|숲(?:속|길)?|들판|초원|계곡|폭포|사막|산책로|공원|하늘',
  '(?:train|railway|railroad|subway|empty|deserted|abandoned) station|(?:train|railway|empty|deserted) platform|platform(?= at (?:dawn|sunset|dusk|night)\\b)|streets?|alley(?:way)?s?|cities|city|village|skyline|beach(?:es)?|seaside|coast(?:line)?|ocean|sea|harbou?r|lakes?|river(?:bank)?|mountains?|forests?|meadow|valley|waterfall|desert|park|sky');

function role(text,hit){
  const before=text.slice(Math.max(0,hit.index-44),hit.index);
  const after=text.slice(hit.index+hit[0].length,hit.index+hit[0].length+44);
  // A separate sound instruction does not make the preceding visual a sound.
  if(/^\s+소리\s*(?:포함|켜|끄|없이|넣|빼)/.test(after))return 'present';
  if(/^(?:들)?(?:[의은는이가을를]|으로|로)?\s*(?:목소리|음성|내레이션|나레이션|대사|효과음|사운드|소리|자막|글자|스타일|느낌|없이|제외|금지|없[는게이])/.test(after)||
    /^(?:'s)?\s+(?:voice(?:over)?|narration|sounds?|audio|dialogue|text|style)\b/.test(after))return 'omit';
  if(/^(?:들)?(?:[이가는은을를]|에)?\s*(?:중심|위주|주인공|강조|클로즈업|초점|집중)/.test(after)||
    /(?:focus (?:on|is on)|close[- ]up of|centered on) (?:an? |the )?$/.test(before))return 'focus';
  if(/^(?:들)?(?:[을를은는이가])?\s*(?:배경으로|멀리 작게|작게|배경에만|뒤로|속\s)/.test(after)||
    /^[을를]\s*(?:바라|내려다)(?:보|본|봤)/.test(after)||
    /^ (?:in the (?:background|distance)|as (?:a |the )?(?:background|backdrop))\b/.test(after)||
    /(?:배경에만 |(?:tiny|distant) )$/.test(before))return 'background';
  return 'present';
}

function evidence(text,pattern){
  let present=false;
  for(const hit of text.matchAll(pattern)){
    const use=role(text,hit);
    if(use==='focus')return use;
    if(use==='present')present=true;
  }
  return present?'present':null;
}

// A location can qualify another subject. Use phrase roles, not just
// the presence of a place name. Light, weather and a view of the place
// itself do not introduce a separate foreground subject.
function otherSubject(parts){
  const foreground=s=>s&&!evidence(s,place)&&!evidence(s,landscape)&&
    !/노을|햇살|빛|달빛|일출|일몰|해$|달$|계절|봄|여름|가을|겨울|모습|장면|경관|바라본$|비친$|\b(?:lights?|reflections?|view|scene|shot|sky|mist|rain|snow|clouds?)\b/.test(s);
  const located=parts.some(p=>(p.type==='place'||p.type==='object')&&evidence(p.text,place));
  for(const part of parts){
    if(part.type!=='subject'&&part.type!=='detail')continue;
    if(located&&foreground(part.text))return true;
    for(const hit of part.text.matchAll(place)){
      const tail=part.text.slice(hit.index+hit[0].length);
      if(tail.startsWith('의 ')&&foreground(tail.slice(2)))return true;
    }
  }
  return false;
}

// Match the visible action, not the performer's occupation, the music
// or the subject of the conversation. A cut between actions is not a
// reason to give one of them credit for the whole work.
const dance=/(?<![가-힣])(?:(?:탱고|브레이크댄스|왈츠|팝핀|발레)(?:을|를)?\s*(?:추|선보|공연하)|무용수(?:가|의)?\s*(?:화려한\s*)?(?:회전|도약)|춤(?:을)?\s*(?:[추춘출춰]|선보|보여|연습)|댄스|군무|안무(?!가)|(?:리듬|음악|박자)에 맞(?:춰|추어) (?:스텝(?:을)? 밟|발을 구르며 (?:회전|돌))|춤(?=\s|$))|\b(?:danc(?:e|es|ing|ed)|choreography|(?:performing )?steps to the (?:beat|rhythm))\b/g;
const conversation=/(?<![가-힣])(?:대화|담소|수다|이야기(?:를)?\s*(?:하|나누|주고받)|얘기(?:를)?\s*(?:하|나누|주고받)|대사(?:를)?\s*주고받)|\b(?:conversations?|dialogues?|talking|chatting|conversing|(?:talks?|chats?) (?:to|with|together)|(?:having|have|has) a chat)\b/g;
// A requested photograph and a photograph hanging on a wall have different
// subjects. Mask the depicted actors only when the medium is itself a prop.
const media=/\b(?:photos?|pictures?|posters?|paintings?|videos?) (?:of|showing) (?:[\w'-]+ ){0,5}(?:dancing|talking|chatting|dance|conversation)\b/g;
function foreground(text){
  return text
    .replace(/(?:관객|시청자|관람객|팬)들?(?:의)?\s*(?:반응|한줄평|후기|댓글|평가)[을를]?\s*인용한/g,' ')
    .replace(/(?:춤|댄스|안무|대화|담소|수다)[가-힣 ]{0,24}?(?:사진|영상|포스터|그림|화면)(?=[이가을를은는]?\s*(?:붙|걸려|인쇄|재생|틀어|참고|참조|보며|바라보|담긴))/g,' ')
    .replace(media,(phrase,index,source)=>{
      const before=source.slice(Math.max(0,index-24),index),after=source.slice(index+phrase.length);
      return /\b(?:covered with|looking at|watching) $/.test(before)||
        /^ (?:on (?:a |the )?(?:wall|screen|poster)|as (?:a )?reference)\b/.test(after)?' ':phrase;
    });
}

// Read only the phrase attached to this occurrence. An earlier or observed
// activity must not suppress a later performance of that same activity.
const past=/^[을를이가은는]?\s*(?:(?:공연|연습|수업|무대|영상|장면|시간|촬영)[을를이가은는]?\s*)?(?:마치|마친|끝나|끝난|끝내|끝낸|종료|직후|후에|이후|본 (?:뒤|후)|(?:하|나누)?고 (?:난 )?(?:뒤|후))/;
const observed=/^(?:(?:하|나누)?는 |을 나누는 )?(?:(?:한|두|세|여러) )?[가-힣]*(?:을|를)\s*(?:바라보|구경|지켜보|관람|감상|시청|보고 있)/;
const backdrop=/^(?:(?:하|나누)?는 |을 나누는 )?(?:(?:한|두|세|여러) )?[가-힣]*\s*(?:배경에만|배경으로|배경에 두)/;
function incidental(before,after){
  if(/\b(?:after|before|following|watching|watches|observing|seeing) (?:(?:a|the|an|their|his|her|two|some|group of|people|friends|children|men|women|girls|boys|dancers?|man|woman|boy|girl) ){0,3}$/.test(before))return true;
  const tail=after.trimStart();
  if(past.test(tail)||observed.test(tail)||backdrop.test(tail))return true;
  if(/^(?:하|나누)?던 [가-힣]+ (?:지금|이제|현재)/.test(tail))return true;
  return /(?:뒤에서|배경에서|배경에만) (?:[가-힣]+ ){0,2}$/.test(before)&&/^[^.!?]{0,24}(?:앞에서는|전경에|주인공|초점)/.test(after);
}

function action(text,pattern){
  for(const hit of text.matchAll(pattern)){
    const before=text.slice(Math.max(0,hit.index-36),hit.index);
    const after=text.slice(hit.index+hit[0].length,hit.index+hit[0].length+40);
    if(incidental(before,after))continue;
    if(/(?:\b(?:about|discussing|sound of|listening to|discuss|voiceover with|audio with) |(?:배경음|배경음악|음악|소리)으로 )$/.test(before))continue;
    if(/^(?:에\s*(?:대해|관해|대한)|(?:의|를|을|가|이|은|는)?\s*(?:음악|곡|소리|목소리|사운드|음성|효과음|자막|내레이션|장르|영상만 보|없이|없[는게]|금지|제외))/.test(after)||
       /^[- ](?:music|track|song|floor|hall|studio|shoes?|audio|voice|sound|bubbles?|lights?|flames?|waves?|robot)\b/.test(after))continue;
    if(pattern===dance&&/^(?:화|홀|장르|곡|장(?!면)|음악|\s*배틀에\s*(?:관해|관한|대해|대한))/.test(after))continue;
    if(/^(?:는|하는)\s*(?:사람|인물|남자|여자)(?:들)?(?:은|는|이|가)?\s*배경에만/.test(after))continue;
    if(pattern===conversation&&/^(?:창|방|록|체|형|문)/.test(after))continue;
    if(role(text,hit)==='background')continue;
    return true;
  }
  return false;
}
export const peopleScenes=Object.freeze(['people','peopleDance','peopleDialogue']);

export function sceneFor(kind,idea){
  const scene=preferenceScene(kind,idea);
  return peopleScenes.includes(scene)?'people':scene;
}

// General is a real preference pool. For a mixed scene without a clear
// priority, abstain from both recall and learning instead of voting there.
export function preferenceScene(kind,idea){
  if(kind!=='image'&&kind!=='video')return 'general';
  const {text:visibleText,parts}=readScene(idea,kind);
  const text=foreground(visibleText);
  const human=evidence(text,people),view=evidence(text,landscape);
  const nonhuman=/(?:강아지|고양이|동물|로봇|불꽃|빛줄기|파도)|\b(?:dog|cat|robot|flames?|lights?|waves?)\b/.test(text);
  const visible=!!human||!(nonhuman||parts.some(p=>p.type==='exclude'&&evidence(p.text,people)));
  const dancing=visible&&action(text,dance);
  const talking=visible&&action(text,conversation)&&(!!human||!/^talking about\b/.test(text));
  const subject=dancing&&talking?null:dancing?'peopleDance':talking?'peopleDialogue':'people';
  const outdoor=parts.some(p=>p.type==='weather'||p.type==='time');
  const setting=evidence(text,place)||(outdoor&&/(?:^|\s)플랫폼(?![가-힣])|\b(?:station|platform)\b(?! wagon)/.test(text));
  // The editor can ask while the user pauses mid-sentence, before the
  // subject has been typed. Do not commit a location as a default yet.
  if(setting&&/(?:에서|[가-힣][는던])$/.test(text))return null;
  const personFocus=human==='focus',viewFocus=view==='focus'||setting==='focus';
  if((human||dancing||talking)&&(view||setting)&&/(?:전환|교차 편집|번갈아)|\b(?:cut to|transitions? to|alternating)\b/.test(text))return null;
  if(personFocus||viewFocus)return personFocus===viewFocus?null:personFocus?subject:'scenery';
  if(human||dancing||talking)return view?null:subject;
  if(view)return 'scenery';
  if(!setting)return 'general';
  // A location used as context for another subject does not turn a
  // product close-up or animal shot into a landscape.
  if(otherSubject(parts)||/클로즈업|접사|제품|강아지|고양이|\b(?:close[- ]?up|macro|product|dogs?|cats?)\b/.test(text))return 'general';
  return 'scenery';
}
