// The journal, the star and the linked chat use the same closed vocabulary.
// Neither field values nor the names of works and assets belong here.
export const roleTerms={
  earlier:['이전 버전','Earlier take'], job:['생성 작업의 출력 위치','Job output location'], original:['원본','Original'], end:['마지막 프레임','Last frame'], input:['입력','Input'], reference:['참조','Reference'], result:['저장한 결과','Saved output'],
  canonical:['대표 이미지','Main picture'], portrait:['얼굴','Portrait'], front:['정면','Front'], back:['뒷모습','Back'],
  fullbody:['전신','Full length'], fullbodyBack:['전신 뒷모습','Full length back'], bodyFront:['몸 정면','Body front'],
  bodyBack:['몸 뒷면','Body back'], candidate:['후보','Candidate'], cover:['표지','Cover'], outfit:['의상','Outfit'],
  clip:['클립','Clip'], sound:['오디오','Audio'], take:['촬영본','Take'], preview:['미리보기','Preview'], final:['최종본','Final'],
  timeline:['타임라인','Timeline'], draft:['다른 초안의 입력','Input in another draft'], saved:['작업에 저장한 결과','Output in this work'],
};

export const cardKinds={
  text:['글','Text'], image:['이미지','Image'], video:['영상','Video'], audio:['오디오','Audio'], character:['캐릭터','Character'],
};
const cardFields={
  wires:['입력 연결','Input connections'], title:['제목','Title'], layout:['배치','Layout'], group:['그룹','Group'], text:['본문','Text'],
  prompt:['프롬프트','Prompt'], intent:['연출 의도','Intent'], model:['모델','Model'], lora:['LoRA','LoRA'],
  ratio:['화면 비율','Aspect ratio'], size:['해상도','Resolution'], cast:['캐스팅','Casting'], wear:['의상','Outfit'],
  source:['참조 자료','Source'], view:['인물 구도','Character framing'], retouch:['보정','Retouching'],
  mode:['제작 방식','Mode'], duration:['길이','Duration'], timing:['구간','Timing'], camera:['카메라','Camera'],
  caption:['자막','Captions'], sound:['소리','Sound'], voice:['목소리','Voice'], lyrics:['가사','Lyrics'],
};
const resultStates={
  made:['생성 완료','Generated'],keep:['자산에 보관','Kept in library'],unkeep:['보관 해제','Removed from library'],
  approve:['그룹 승인','Group approved'],endApproval:['그룹 승인 효력 종료','Group approval ended'],
};
const framing={landscape:['가로','Landscape'],portrait:['세로','Portrait'],square:['정사각형','Square']};
function cardParts(now){
  const [prefix,kind,fields,more]=now.split(':');
  if(prefix!=='card'||!Object.hasOwn(cardKinds,kind)||!fields||more!==undefined)return;
  if(fields.includes('~')){
    const [state,take,seconds,shape,...extra]=fields.split('~');
    if(!extra.length&&Object.hasOwn(resultStates,state)&&/^[1-9][0-9]{0,8}$/.test(take)&&
      /^(0|[5-9]|1[0-5])$/.test(seconds)&&(shape==='none'||Object.hasOwn(framing,shape)))
      return {kind,state,take,seconds,shape};
    return;
  }
  if(fields==='add'||fields==='remove'||fields.split(',').every(key=>Object.hasOwn(cardFields,key)))return {kind,fields};
}
export function cardEdit(now,number){
  if(cardParts(now)&&Number.isSafeInteger(number)&&number>0)return {action:'edited',now,card:number};
}
function cardLabel({now,card},L){
  const parts=cardParts(now);
  if(!parts||!Number.isSafeInteger(card)||card<1)return;
  const name=L(...cardKinds[parts.kind])+L(' 카드 ',' card ')+card;
  if(parts.state){
    const detail=[name,L('결과 ','Take ')+parts.take];
    if(parts.seconds!=='0')detail.push(parts.seconds+L('초','s'));
    if(parts.shape!=='none')detail.push(L(...framing[parts.shape]));
    return [...detail,L(...resultStates[parts.state])].join(' · ');
  }
  if(parts.fields==='add')return name+L(' 추가',' added');
  if(parts.fields==='remove')return name+L(' 제거',' removed');
  return name+' · '+parts.fields.split(',').map(key=>L(...cardFields[key])).join(' · ')+L(' 수정',' edited');
}

const fields={
  draft:['초안','Draft'],editor:['이미지 편집 설정','Image edit settings'],materials:['재료','Materials'],branch:['변주','Variations'],
  engineDrafts:['모델별 초안','Model drafts'],sound:['소리 설정','Sound settings'],
  base:['기본 소스','Base source'],ref:['참조 소스','Reference source'],look:['외형 설정','Appearance settings'],
  refLook:['참조 외형','Reference appearance'],textSource:['대본 입력','Script input'],referenceChoice:['참조 선택','Reference selection'],
  transcript:['전사문','Transcript'],transcripts:['전사 목록','Transcripts'],
  timeline:['타임라인','Timeline'],clips:['클립','Clips'],audioTrack:['오디오 트랙','Audio track'],
  wires:['카드 연결','Card connections'],settings:['편집 설정','Edit settings'],
};
export function editLabel(now,L,card){
  if(card)return cardLabel({now,card},L)||L('작업 수정','Work edited');
  const parts=(now||'').split(',').filter(key=>Object.hasOwn(fields,key));
  return parts.length?parts.map(key=>L(...fields[key])).join(' · ')+L(' 수정',' edited'):L('작업 수정','Work edited');
}

export function activityLabel({action,now,was,card},L){
  const roles=value=>value.split(',').map(role=>L(...roleTerms[role])).join(' · ');
  switch(action){
    case 'edited':return editLabel(now,L,card);
    case 'hair':return L('머리색 변경','Hair color changed');
    case 'appearance':return L('외형 변경','Appearance changed');
    case 'renamed':return L('작품 이름 변경','Work renamed');
    case 'added':return roles(now)+L(' 자료 연결',' linked');
    case 'removed':return roles(was)+L(' 자료 연결 해제',' unlinked');
    case 'role':return L('자료 역할 변경 · ','Asset role changed · ')+roles(was)+' → '+roles(now);
  }
}

// Parse the same edit question after removing either a calendar date or
// a current-work introduction. A request to resume is a separate intent.
export function asksWorkEdits(line){
  const query=line.replace(/^(?:(?:우리|내가|나|직접) ){0,3}/,'');
  return /^(?:마지막으로\s*)?(?:(?:뭐|뭘|무엇을)\s*(?:수정했|변경했|바꿨|편집했|고쳤)|어떤\s*자산으로\s*교체했)(?:지|더라|어|었지|었더라|나요|어요|냐)$/.test(query)||
    /^(?:(?:최근|마지막으로|마지막)\s*)?(?:(?:수정|편집|변경)한\s*(?:내용|거)|(?:작업|수정|편집|변경)\s*(?:내역|기록|사항))(?:을|를)?\s*(?:보여|알려)\s*줘$/.test(query);
}

// Only a question about saved progress can be answered entirely on device.
// A request to actually continue working stays with the selected AI.
export function asksWorkHistory(line){
  if(line.length>160)return false;
  const query=line.replace(/^(?:레미(?:니크)?(?:야)?|reminique)[, ]+/i,'').replace(/[?？!~.ㅋㅎ ]+$/,'').replace(/^(?:(?:우리|내가|나|이\s*(?:작품|작업|영화)(?:에서)?|어제|아까|방금|지난번에?|저번에?|하던\s*작업|직접)\s*){0,5}/,'');
  return asksWorkEdits(query)||/^(?:뭐\s*(?:하|만들)다(?:가)?\s*(?:말았|멈췄|했)|어디까지\s*(?:했|만들었|진행했))(?:지|더라|어|었지|었더라|나요|어요|냐)$/.test(query)||
    /^(?:where (?:did (?:we|I) leave off|were we)|what did (?:I|we) (?:change|edit)(?: last)?|show (?:my |our )?recent (?:changes|edits))$/i.test(query);
}
