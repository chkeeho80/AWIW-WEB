// Local evidence only. Both sides of a reason come from this vocabulary,
// not a stored passage, an AI completion or an inferred property of a work.
// A condition alone is not a failed result.
const lostSound=['소리가 사라짐',/^(?:소리|반주|음악|효과음)?(?:가|이|도)?(?:거의|다)?사라(?:져|졌어)$/];
const inaudible=['소리가 안 들림',/^(?:소리|반주|음악|효과음)?(?:가|이|도)?(?:거의|잘)?안들(?:려|렸어)$/];
const distant=['변화가 안 보임',/^(?:(?:차이|변화)(?:가|를|도)?(?:안보여|모르겠어)|티(?:가|도)?안나)$/];
const space=['넓은 공간',/^(?:공간|방|장소)(?:이|가)?(?:너무)?넓어서/,[
  lostSound,inaudible,['울림이 부족함',/^울림이?부족해$/],
]];
const evidence={
  caption:[
    ['어두운 배경',/^(?:배경|바탕|화면)[이도]?(?:너무)?어두워서/,[
      ['테두리가 묻힘',/^(?:검은|까만|검정)?(?:선|테두리|외곽선)(?:이|가|도)?(?:같이|함께|잘|더|같이잘)?(?:묻혀|묻혔어|안보여|안보였어|구분이안돼)$/],
      ['글자가 묻힘',/^(?:글자|글씨|자막)(?:이|가|도)?(?:같이|잘|더)?(?:묻혀|안보여|안읽혀)$/],
    ]],
    ['작은 글자',/^(?:글자|글씨|자막|폰트)(?:크기)?[이가]?(?:너무)?작아서/,[
      ['글자가 복잡해 보임',/^(?:더|너무)?(?:복잡해|지저분해|답답해)(?:보여|졌어)?$/],
      ['읽기 어려움',/^(?:글자|글씨|자막)?[이가]?(?:더|잘)?(?:안읽혀|읽기어려워|읽기힘들어|뭉개져)$/],
    ]],
  ],
  light:[
    ['피부 번들거림',/^(?:피부|얼굴|이마)[이가]?(?:너무)?번들거려서/,[
      ['빛이 튐',/^빛이?튀어$/],['밝은 부분이 날아감',/^(?:이마|얼굴|피부)?(?:가|이|만)?(?:하얗게|허옇게)?날아(?:가|갔어)$/],
    ]],
    ['안경 착용',/^안경을?(?:써서|쓰고있어서)/,[['빛 반사',/^(?:빛|조명)[이가]?반사(?:돼|됐어)$/]]],
  ],
  music:[
    ['잔잔한 반주',/^(?:반주|음악|배경음)[가이]?(?:너무)?잔잔해서/,[
      ['힘이 빠짐',/^힘이?(?:다|너무)?빠(?:져|졌어)$/],lostSound,inaudible,
    ]],space,
  ],
  speech:[
    ['느린 말',/^(?:말|말투|말속도|말하는속도|음성)[이가]?(?:너무)?느려서/,[
      ['말이 늘어짐',/^(?:말이?|음성이?)?(?:너무|더)?늘어(?:져|졌어|지기만하)$/],
    ]],
    ['긴 문장',/^문장이?(?:너무)?길어서/,[['시간 부족',/^시간이?부족(?:해|했어)$/]]],
  ],
  effect:[
    ['약한 소리',/^(?:소리|효과음)[가이]?(?:너무)?(?:약해서|작아서)/,[
      ['박력이 사라짐',/^박력이?(?:다)?사라(?:져|졌어)$/],
      ['존재감이 사라짐',/^존재감이?(?:다)?사라(?:져|졌어)$/],lostSound,inaudible,
    ]],space,
  ],
  face:[
    ['먼 인물',/^(?:인물|사람|주인공|캐릭터)[이가]?(?:너무)?(?:멀어서|멀리있어서)/,[distant]],
    ['얼굴 가림',/^얼굴[을이가]?(?:가려서|가려져서)/,[distant]],
  ],
};

function reason(topic,line){
  const text=line.replaceAll(' ','').replace(/(?:버리네|버렸어|네|더라)?(?:요)?$/,'');
  for(const [condition,prefix,effects] of evidence[topic]??[]){
    const match=prefix.exec(text);
    if(!match)continue;
    const effect=effects.find(([,pattern])=>pattern.test(text.slice(match[0].length)));
    if(effect)return {condition,outcome:effect[0]};
  }
}

// Require a single, completed adjustment of the named object. A previous
// clause mentioning a method must not qualify a different action.
const objects={
  caption: /^(?:자막에?)?(?:(?:검은색?|검정색?|까만|흰색?|하얀|얇은|굵은)?(?:테두리|외곽선)|그림자|반투명배경|(?:색상|글씨|글자)(?:를|을)?(?:노란색|검은색|흰색)으로)$/,
  light: /^(?:조명)?(?:밝기|각도)$/,
  music: /^(?:(?:음악|반주|배경음|브금|BGM)(?:볼륨|음량|길이|타이밍)?|볼륨|음량|길이|타이밍)$/i,
  effect: /^(?:효과음(?:볼륨|음량|길이|타이밍)?|볼륨|음량|길이|타이밍)$/,
  face: /^(?:인물|장면|캐릭터|주인공)?(?:표정|구도)$/,
  speech: /^(?:음성|내레이션|나레이션|녹음)?(?:속도|호흡)$/,
};
const reduce='낮췄|낮춰|낮추|줄였|줄여|줄이';
const verbs={추가:'넣었|넣어|넣으|추가했|추가해|추가하',높이기:'높였|높여|높이|올렸|올려|올리',
  낮추기:reduce,줄이기:reduce,변경:'바꿨|바꿔|바꾸|변경했|변경해|변경하',조정:'조정했|조정해|조정하|바꿨|바꿔|바꾸'};
const actions=Object.entries(verbs).map(([suffix,verb])=>[
  suffix,new RegExp('^(.{1,36}?)(?:'+verb+')(?: ?(?:봤|보))?(?:더니|는데|니까|니|어[.。])요?[ ,]+(.+)$'),
]);
const evaluation=/^(?:(?:이번엔|이번에(?:는)?|이 작품에서(?:는)?|여기서는) )?(?:안 맞아|효과가 없어|(?:다시 )?(?:권|추천|제안)하지 마)$/;

export function reportedFailure({topic,label},text){
  const match=actions.find(([suffix])=>label.endsWith(suffix))?.[1].exec(text);
  if(!match)return;
  const object=match[1].replaceAll(' ','').replace(/^(?:이번엔|이번에|방금|지금|말한대로|추천대로|이작품에서)/,'')
    .replace(/(?:을|를)?(?:조금|좀)?$/,'');
  if(!objects[topic]?.test(object))return;
  const failure=reportedReasons(topic,match[2]);
  if(failure)return {object,failure};
}

export function reportedReasons(topic,result){
  const reasons=[];
  for(const line of result.split(/[.!。]+ */)){
    if(evaluation.test(line))continue;
    const pair=reason(topic,line.replace(/^(?:게다가|그리고|또) */,''));
    if(!pair||reasons.some(r=>r.condition===pair.condition))return;
    reasons.push(pair);
  }
  if(reasons.length)return {source:'user',reasons};
}
