// Compare the role of a cue in this request, not the identity of the
// remembered work. Never persist the fragments or promote a runner-up.
const explanation=/강의|강좌|수업|교육|튜토리얼|설명|분석|제작법|하는\s*법|방법|과정|회의|기록|다큐|시청|관람|\b(?:tutorial|lesson|analysis|watching|making of)\b/i;
const framing=/배경으로|배경에만|소재로|주제로|예시로|참고로|관한|대한|관해|대해/;
const deliverable=/(?:에\s*(?:쓰는|쓸|넣을|사용할)|을\s*위한|를\s*위한|용으로|용의)\s+/g;

function speechFits(key,text){
  if(key!=='apology'&&key!=='celebrate')return true;
  // Scope a denial or quotation to its clause. A reason before the
  // actual apology ("늦었지만 미안해") does not negate the apology.
  const clause=text.split(/[,，.!。]\s*|지만\s+|는데\s+/).filter(Boolean).at(-1)||text;
  if(/(?:다는|라는|단)\s*(?:말|대사|문장|표현)|(?:다고|라고)\s*(?:말|하|쓰|외우)|할\s*(?:때|일|필요|이유).{0,10}(?:아니|없|뭐)|(?:그만|하지\s*마)\s*(?:해|해줘)?[요.! ]*$/.test(clause))return false;
  if(key==='celebrate')return !/지\s*않|아무도|슬프|비극|실패|패배/.test(clause);
  return !/(?:네가?|너(?:의|가)|니가?|당신[의이]|그(?:녀)?[의가])\s*(?:탓|잘못|실수)|(?:왜|어째서).{0,18}(?:사과|미안)|(?:사과|미안).{0,10}(?:해야|하라|하세요|하라고)|\b(?:your fault|why should i|apologize to me)\b/i.test(clause);
}

export function fitsCreationRole(kind,key,text,anchor){
  if(kind==='voice')return speechFits(key,text);
  const target=text.trim().split(deliverable).at(-1);
  if(/(?:두|여러|\d+)\s*(?:컷|장|개).{0,8}(?:나눠|나누|따로)|각각\s*(?:한|따로)|하나씩\s*$/.test(target))return false;
  // For explicit categories, inspect what follows this mention. An intro
  // for a lecture and a lecture about an intro have opposite roles.
  const hit=anchor?.exec(target);
  const tail=hit?target.slice(hit.index+hit[0].length):target;
  if(kind==='video'&&['opening','ending','trailer'].includes(key)){
    if(hit)return !explanation.test(tail)&&!framing.test(tail)&&!/^\s*[을를]?\s*(?:보는|보고|본 |감상|편집하)/.test(tail);
    return !(anchor||explanation.test(target)&&!/(?:도입|시작|마무리|맛보기|홍보|마지막)/.test(target));
  }
  if(kind==='music'){
    if(/(?:재즈|클래식|록|락|팝|힙합)(?:와|과)\s*(?:재즈|클래식|록|락|팝|힙합)|메들리|번갈아/.test(target))return false;
    return !(anchor&&!hit||hit&&framing.test(tail)||/공연장.{0,12}(?:소리|소음)|샘플로\s*(?:쓴|쓰는|사용)/.test(tail)||
      key==='classical'&&/클래식\s*기타|\bclassical guitar\b/i.test(target));
  }
  if(kind==='image'){
    if(key==='peopleDance'&&/(?:빈|텅 빈)\s*(?:무대|객석|공연장)|(?:무대|공연장)의?\s*(?:커튼|객석|조명)만?$/.test(target))return false;
    if(key==='people'||key==='scenery'||key==='peopleDance'){
      const pictured=/(?:인물|얼굴|초상화|사진|풍경|풍경화|산|무용수)(?:이|가|을|를|의)?\s*(?:그려진|걸린|새겨진|인쇄된|담긴|붙은|속|복원하는|파는|꺼내는|옷만)\s*(.+)/.exec(target);
      if(pictured&&!/(?:초상화|인물\s*사진|풍경\s*사진|춤추는|얼굴)/.test(pictured[1]))return false;
    }
  }
  if(kind==='sfx'&&key==='click'){
    if(/마우스|컴퓨터|트랙패드|메뉴|아이콘|화면|터치패드|\b(?:mouse|screen|trackpad|menu|icon)\b/i.test(target))return true;
    // Onomatopoeia alone does not establish a computer input event.
    return /클릭|\bclick(?:s|ing)?\b/i.test(target);
  }
  return true;
}
