// Compare the role of a cue in this request, not the identity of the
// remembered work. Never persist the fragments or promote a runner-up.
const explanation=/강의|강좌|수업|교육|튜토리얼|설명|분석|제작법|하는\s*법|방법|과정|회의|기록|다큐|시청|관람|\b(?:tutorial|lesson|analysis|watching|making of)\b/i;
const framing=/배경으로|배경에만|소재로|주제로|예시로|참고로|관한|대한|관해|대해/;
const deliverable=/(?:에\s*(?:쓰는|쓸|넣을|사용할)|을\s*위한|를\s*위한|용으로|용의)\s+/g;

// The source of an analogy, arrangement or depiction is not necessarily
// the requested output. Require evidence in the destination when a request
// changes roles. A lexical anchor comes from the same catalog as the match.
const reference=/(?:처럼|같이)\s*(?:들리[는던]|보이는|울리는)|(?:와|과|을|를)\s*(?:닮은|닮아|비슷한|연상시키는|추억하는|소재로\s*한|흉내\s*(?:내는|낸)|모방한|참고(?:해서|한|하여)|배경으로)|배경에만|(?:[이가을를의]\s*|\s+)(?:그려진|걸린|새겨진|인쇄된|담긴|붙은|비치는)|\b(?:as (?:a |the )?(?:backdrop|reference) for|printed on|depicted on)\b/i;
// When the cue has already ended, inspect the following event.
const transition=/(?:그친|멎은|끝난|멈춘|지나간|떨어진|마친)\s*(?:직후|뒤|다음)|(?:그치|멎|멈추|끝나)자|끝나고|공연\s*(?:전|후)(?:의|에)?\s+|\bafter (?:the )?.{1,32}?(?:stops?|ends?)\b/i;
export const subjects={
  rain:/빗\s*소리|빗방울|비(?:가)?\s*(?:내리|오는)|장대비|소나기|폭우|이슬비|\b(?:rain(?:fall|ing|drops?)?|drizzle|downpour)\b/i,
  click:/클릭|\bclick(?:s|ing)?\b/i,
  footsteps:/발(?:걸음|소리|자국\s*소리)|\b(?:footsteps?|footfalls?)\b/i,
  jazz:/재즈|재즈풍|재즈곡|\bjazz\b/i,
  classical:/클래식|\bclassical\b/i,
  rock:/록\s*(?:음악|밴드|스타일|곡)|락\s*(?:음악|밴드|스타일|곡)|\brock\b/i,
  peopleDance:/발레리나|무용수|댄서|춤추|안무|\bdancers?\b/i,
  people:/인물|얼굴|초상|사람|무용수|댄서|발레리나|\b(?:person|portrait)\b/i,
  scenery:/풍경|경치|전경|설경|(?<![가-힣])산(?=[이가을의\s]|$)|\blandscape\b/i,
  trailer:/티저|예고편|트레일러|\b(?:teaser|trailer)\b/i,
  opening:/오프닝|인트로|도입부|\bintro\b/i,
  ending:/엔딩|아웃트로|마무리|\boutro\b/i
};
function subjectText(kind,key,text,anchor){
  // In a remix, only the requested arrangement can supply a genre.
  const change=kind==='music'&&/(?:을|를)\s*(?=.{1,36}(?:으?로\s*(?:편곡|재해석|리메이크|바꿔)))/.exec(text);
  const timing=(kind==='sfx'||kind==='music')&&transition.exec(text);
  const split=change||timing||reference.exec(text);
  if(!split)return text;
  const result=text.slice(split.index+split[0].length).trim();
  if(!result)return;
  const cue=subjects[key]||anchor;
  if(cue?.test(result))return result;
  if(kind==='music'||kind==='sfx'||cue?.test(text.slice(0,split.index)))return;
  return result;
}

function speechFits(key,text){
  // Scope a denial or quotation to its clause. A reason before the
  // actual apology ("늦었지만 미안해") does not negate the apology.
  const clause=text.split(/[,，.!。]\s*|지만\s+|는데\s+/).filter(Boolean).at(-1)||text;
  if(/(?:이라는|라는|이란|란)\s*(?:제목|단어|표현|문구|책|대사|문장)/.test(clause))return false;
  if(/(?:다는|라는|단)\s*(?:말|약속|발언)[을를]?\s*(?:취소|철회|번복)|(?:라고|다고)\s*(?:적힌|쓰인|새겨진)|(?:다고|라고)\s*(?:누가|그가|그녀가)\s*(?:말|그랬)/.test(clause))return false;
  if(key!=='apology'&&key!=='celebrate')return true;
  if(/(?:다는|라는|단)\s*(?:말|대사|문장|표현)|(?:다고|라고)\s*(?:말|하|쓰|외우)|할\s*(?:때|일|필요|이유).{0,10}(?:아니|없|뭐)|(?:그만|하지\s*마)\s*(?:해|해줘)?[요.! ]*$/.test(clause))return false;
  if(key==='celebrate')return !/지\s*않|아무도|슬프|비극|실패|패배/.test(clause);
  return !/(?:네가?|너(?:의|가)|니가?|당신[의이]|그(?:녀)?[의가])\s*(?:탓|잘못|실수)|(?:왜|어째서).{0,18}(?:사과|미안)|(?:사과|미안).{0,10}(?:해야|하라|하세요|하라고)|\b(?:your fault|why should i|apologize to me)\b/i.test(clause);
}

export function fitsCreationRole(kind,key,text,anchor){
  if(kind==='voice')return speechFits(key,text);
  const target=subjectText(kind,key,text.trim().split(deliverable).at(-1),anchor);
  if(target===undefined)return false;
  if(/(?:두|여러|\d+)\s*(?:컷|장|개).{0,8}(?:나눠|나누|따로)|각각\s*(?:한|따로)|하나씩\s*$/.test(target))return false;
  // For explicit categories, inspect what follows this mention. An intro
  // for a lecture and a lecture about an intro have opposite roles.
  const hit=(anchor||subjects[key])?.exec(target);
  const tail=hit?target.slice(hit.index+hit[0].length):target;
  if(kind==='video'&&['opening','ending','trailer'].includes(key)){
    if(hit&&/^\s*(?:에|의|아래|밑).{0,14}(?:댓글|관람평|후기|반응)/.test(tail))return false;
    if(hit)return !explanation.test(tail)&&!framing.test(tail)&&!/^\s*[을를]?\s*(?:보는|보고|본\s|감상|편집하)/.test(tail);
    return !(anchor||explanation.test(target)&&!/(?:도입|시작|마무리|맛보기|홍보|마지막)/.test(target));
  }
  if(kind==='music'){
    if(/(?:재즈|클래식|록|락|팝|힙합)(?:와|과)\s*(?:재즈|클래식|록|락|팝|힙합)|메들리|번갈아/.test(target))return false;
    return !(anchor&&!hit||hit&&framing.test(tail)||/공연장.{0,12}(?:소리|소음)|샘플로\s*(?:쓴|쓰는|사용)/.test(tail)||
      key==='classical'&&/클래식\s*기타|\bclassical guitar\b/i.test(target));
  }
  if(kind==='image'){
    if(hit&&/(?:옆|뒤|앞)(?:에 있는|의)\s*.{1,18}만(?:\s|$)|(?:을|를|에)\s*(?:지켜보는|감탄하는|바라보는)\s*.{1,16}의\s*(?:표정|눈|얼굴)/.test(tail))return false;
    if(hit&&/(?:공연한|마친|끝난|떠난|지나간).{0,22}(?:남은|남겨진|두고 간)|(?:을|를)\s*담은\s*(?:우표|상품|굿즈|기념품|제품)|(?:을|를)\s*(?:보는|지켜보는|바라보는)\s*(?:관객|사람)/.test(tail))return false;
    if(key==='peopleDance'&&/(?:빈|텅 빈)\s*(?:무대|객석|공연장)|(?:무대|공연장)의?\s*(?:커튼|객석|조명)만?$/.test(target))return false;
    if(key==='people'||key==='scenery'||key==='peopleDance'){
      const pictured=/(?:인물|얼굴|초상화|사진|풍경|풍경화|산|무용수)(?:이|가|을|를|의)?\s*(?:속|복원하는|파는|꺼내는|옷만)\s*(.+)/.exec(target);
      if(pictured&&!/(?:초상화|인물\s*사진|풍경\s*사진|춤추는|얼굴)/.test(pictured[1]))return false;
    }
  }
  if(kind==='sfx'&&/(?:는\s*가운데|배경으로).{1,24}만(?:\s|$)|(?:녹음|음원|소리).{0,10}(?:재생|녹음)하는.{0,18}(?:단추|버튼|스위치|기기|장치)/.test(tail))return false;
  if(kind==='sfx'&&key==='click'){
    if(/마우스|컴퓨터|트랙패드|메뉴|아이콘|화면|터치패드|\b(?:mouse|screen|trackpad|menu|icon)\b/i.test(target))return true;
    // Onomatopoeia alone does not establish a computer input event.
    return /클릭|\bclick(?:s|ing)?\b/i.test(target);
  }
  return true;
}
