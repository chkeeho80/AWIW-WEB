const subjects=[
  ['caption',/자막|글씨|글자|테두리|외곽선/],['light',/조명|역광/],
  ['speech',/음성|발음|호흡|내레이션/],['face',/표정|구도|미소/],
  ['music',/음악|반주|브금|배경음|BGM/i],['effect',/효과음|발소리/],
];
const border=/테두리|외곽선/;
const attributes=[
  border,/그림자/,/반투명/,/밝기/,/각도/,/속도/,/호흡/,/표정/,/구도/,
  /음량|볼륨/,/타이밍/,/길이/,
];
const shades=[/검[은정]|까만|검게/,/노란|노랑|노랗/,/흰|하얀|하얗/,/굵은|두꺼운/,/얇은|가는 ?(?:테두리|외곽선)/];
export const differentSubject=(topic,text)=>subjects.some(([other,pattern])=>topic!==other&&pattern.test(text));
export function refersTo({topic,label},text){
  if(differentSubject(topic,text))return false;
  for(const group of topic==='caption'?[attributes,shades]:[attributes]){
    if(group.some(re=>re.test(text)&&!re.test(label)))return false;
  }
  if(/낮추기|줄이기/.test(label)&&/높이|높였|올리|올렸|늘리|늘렸/.test(text))return false;
  if(/높이기/.test(label)&&/낮추|낮췄|줄이|줄였/.test(text))return false;
  const attribute=attributes.find(re=>re.test(label));
  const shade=shades.find(re=>re.test(label));
  return (!attribute||attribute.test(text))&&(!shade||shade.test(text));
}

// Compare the part being changed, its modifier and the direction separately.
// A volume lock still permits a timing change. A black outline is narrower
// than all outlines. Never keep the source sentence in a delivery receipt.
const colour=/색상|색깔|글[자씨] ?색|자막 ?색/;
const otherColour=/[가-힣]+색(?:으로|[ 을은만]|$)|빨간|파란|푸른|붉은/;
const down=/낮추|낮춰|줄이|줄여|늦추|늦춰|느리|내리|내려|최저|최소/;
const up=/높이|높여|올리|올려|늘리|늘려|빠르|최고|최대/;
function parts(text){
  const targets=attributes.filter(re=>re.test(text));
  const modifier=shades.find(re=>re.test(text))??(otherColour.test(text)?otherColour:undefined);
  if(colour.test(text)||(!border.test(text)&&modifier))targets.push(colour);
  // A modifier on a list cannot safely be attributed to every item.
  const shade=targets.length===1?modifier:undefined;
  const direction=targets.length>1?0:down.test(text)?-1:up.test(text)?1:0;
  return {targets,shade,direction};
}

const unavailable=/(?:면|건|것은|기는) ?안 ?(?:돼|되|됨|됩)|(?:수(?:가|는)?|순) ?없|(?<!읽|듣)기 ?어(?:려|렵)|불가|원치 ?않/;
const limit=/지 ?(?:마|말|않)|못 ?(?:써|쓰|해|하|바|건드|넣|낮|높|줄|늘)|안 ?(?:쓸|할|써|쓰|하|바|건드|넣)|금물|금지|싫|피하|피해|빼|제외|그대로|유지|고정|없이|말고|대신|최저|최고치|한계|잠겨/;
const restricted=text=>unavailable.test(text)||limit.test(text);
const specify=/바꿔|변경|조절|조정|넣어|추가|적용|낮춰|높여|올려|줄여|늘려|늦춰|해 ?줘|원해|원하|써 ?(?:줘|주)|키워|고쳐/;
const clauses=/[.,!。]+|(?<=는데|지만|니까|말고|대신|없이|빼고|제외하고|두고|유지하고) +/;

// A statement that respects a limit is not a delivered recommendation.
export function suggestsMethod(words){
  return !restricted(words)&&!/않|생략|실패|안 ?맞|어땠|했었|적용했|했나요|있나요/.test(words)&&
    (specify.test(words)||/넣|바꾸|해 ?보|해 ?볼|시도|추천|어때|볼까|낮추기|줄이기|높이기/.test(words));
}

export function conflictsWithRequest(line,accepts){
  return accepts&&line.split(clauses).some(part=>suggestsMethod(part)&&parts(part).targets.length&&!accepts(part));
}

export function methodRequest(problem){
  const constraints=[],symptoms=[];
  for(const part of problem.split(clauses)){
    const forbid=restricted(part);
    const {targets,shade,direction}=parts(part);
    const exclusive=/만(?:으로|을|이)?(?: |$)/.test(part);
    const specified=exclusive
      ? targets.length||specify.test(part)||/줘|주세요|가능|만$/.test(part)
      : specify.test(part)&&(targets.length||/대비|위치|크기|폰트|글꼴/.test(part));
    if(!forbid&&!specified){symptoms.push(part);continue;}
    // An unknown restriction must not turn into unrestricted recall.
    if(!targets.length)return;
    constraints.push({targets,shade,direction,forbid});
  }
  if(!constraints.length)return {problem};
  return {problem:symptoms.join(' '),accepts(label){
    const method=parts(label);
    return constraints.every(({targets,shade,direction,forbid})=>{
      const same=targets.some(re=>method.targets.includes(re));
      if(!same)return forbid;
      if(direction&&method.direction&&direction!==method.direction)return forbid;
      if(shade&&method.shade!==shade)return forbid&&!!method.shade;
      return !forbid;
    });
  }};
}
