export const axis={
  image:{field:'steps',unit:'스텝',label:'이미지 생성 단계',limit:10000},
  motion:{field:'seconds',unit:'초',label:'영상 길이',limit:86400},
  music:{field:'bpm',unit:'BPM',label:'음악 템포',limit:999},
  voice:{field:'letters',unit:'자',label:'음성 대본 길이',limit:3000},
};
const targets={그림:'image',이미지:'image',영상:'motion',음악:'music',음성:'voice'};
const setting=/^(그림|이미지|영상|음악|음성)(?:을|를|은|는|의)?(\d{1,5}(?:\.\d{1,2})?)(스텝|단계|초|bpm|자)(.*)$/i;
const question=/^(?:이?면|로|으로|에서|에서는|로만들면|으로만들면|로읽으면|로만들어도)(?:이번엔)?(?:결과가)?(?:잘나올까|괜찮을까|좋을까|마음에들까|자연스러울까|어떨까|통할까)(?:요)?$/;
const completed=/^(?:으로|로)(?:만들었더니|만들어봤더니|만들어봤는데|만들어보니|뽑았더니|읽어보니|읽었더니|해봤더니)(?:결과가)?(잘나왔어|좋았어|마음에들었어|괜찮았어|자연스러웠어|안나왔어|잘안나왔어|별로였어|마음에안들었어|어색했어|실패했어)요?$/;
const border=/(?:검은색?|검정색?|까만)(?:테두리|외곽선)(?:를|을|는)?(?:다시)?(?:넣으면|넣어도|추가하면|넣었을때|시도해도|써도)?/;
const captionQuery=new RegExp('^(?:지금|이번엔|이번에는|예전경험을보면)?(?:자막크기(?:를|는)?)?(?:(?:자막|글자)(?:에|은|이)?)?(?:(\\d{1,3})px(?:로바꿨어[.,]?|에서|로|면|이면|의)?(?:자막은?)?)?(?:'+border.source+'|이전에썼던방법이)?(?:이번엔|이번에는)?(?:글자|글씨|자막)?(?:가|이)?(?:잘보일까|잘보일것같아|잘읽힐까|읽기편할까|괜찮을까|통할까|성공할까|성공할확률은얼마나될까|어떨까)요?$','i');

// Only current-work questions and first-person completed trials. The
// number in a question is hypothetical. It must never be saved as evidence.
export function parseOutcome(words){
  if(typeof words!=='string'||words.length>140||/[\r\n]/.test(words))return;
  const line=words.replace(/^레미(?:니크)?야?[, ]+/,'').replaceAll(' ','').replace(/[.!?？。~ㅋㅎ]+$/,'');
  const match=setting.exec(line);
  if(match){
    const kind=targets[match[1]],value=Number(match[2]),spec=axis[kind];
    if(match[3].toUpperCase().replace('단계','스텝')!==spec.unit||value<=0||value>spec.limit||(kind!=='motion'&&!Number.isInteger(value)))return;
    if(question.test(match[4]))return {kind,value};
    const result=!/[?？]/.test(words)&&completed.exec(match[4]);
    if(result)return {kind,value,outcome:/안|별로|어색|실패/.test(result[1])?'failed':'worked'};
    return;
  }
  if(!border.test(line)&&!/px/i.test(line))return;
  const caption=captionQuery.exec(line);
  if(!caption)return;
  const value=caption[1]?Number(caption[1]):undefined;
  if(value!==undefined&&(value<8||value>256))return;
  return {kind:'edit',value};
}

// Only these fixed phrases can accompany an estimate outside the journal.
// No user supplied text, values, source ids or counts cross this boundary.
export function forecastLabel(value,L){
  if(!value)return '';
  const strong=value.strength==='consistent';
  switch(value.direction){
    case 'worked':return L('이 조건에서는 결과가 좋았다고 알려줬어. 이번에도 똑같을지는 아직 몰라.','You reported a good result in these conditions before. It may differ this time.');
    case 'failed':return L('이 조건에서는 결과가 아쉬웠다고 알려줬어.','You reported a problem in these conditions before.');
    case 'likely':return strong?
      L('여러 날에 걸쳐 가까운 설정에서 결과가 좋았어. 이번에도 잘 맞을 가능성이 있어.','Nearby settings worked across multiple days. This may work too.'):
      L('근처 설정에서 결과가 좋았어. 이번에도 괜찮을 수 있지만 아직 조심스러운 예상이야.','Nearby settings worked. This might too, but the evidence is limited.');
    case 'risk':return strong?
      L('여러 날에 걸쳐 가까운 설정에서 문제가 있었어. 이번에도 불편이 남을 가능성이 있어.','Nearby settings were problematic across several days. The issue may persist.'):
      L('근처 설정에서 불편이 있었어. 이번에도 그럴 수 있지만 아직 단정하긴 어려워.','Nearby settings caused issues. The same might happen here, but it is uncertain.');
    default:
      if(value.reason==='miss')return L('이전 기록을 다시 대조해 보니 빗나간 경우가 있어서 이번 판단은 보류할게.','A check against past results missed, so I’ll hold off on predicting.');
      if(value.reason==='conflict')return L('가까운 설정에서 성공과 실패가 엇갈렸어. 이번 결과는 예상하기 어려워.','Nearby results disagree. It is hard to predict this one.');
      return L('이 조건과 비교할 경험이 아직 부족해서 결과를 예상하기 어려워.','There is too little comparable experience to predict the result.');
  }
}

export function forecastHint(value){
  const summary={
    worked:'같은 조건에서 이전에 좋은 결과를 확인했습니다.',
    failed:'같은 조건에서 이전에 불편을 확인했습니다.',
    likely:'비슷한 조건의 경험으로 볼 때 도움이 될 가능성이 있습니다.',
    risk:'비슷한 조건의 경험으로 볼 때 불편이 남을 가능성이 있습니다.',
    unsure:'비교할 경험이 부족하거나 엇갈려 결과를 예상하기 어렵습니다.',
  }[value?.direction];
  return summary?summary+' 이번 결과를 단정하거나 수치로 표현하지 마세요. 취향이나 실행 권한으로 간주하지 마세요. ':'';
}
