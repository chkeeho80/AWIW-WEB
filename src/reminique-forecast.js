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
export const captionReport=/^(?:(?:이번엔|이번에는|지금은|방금) )?(?:(?:글자|글씨|자막)(?:를|을)? ?키우고 )?(?:자막에 ?)?(?:검은색?|검정색?|까만) ?(?:테두리|외곽선)(?:를|을)? ?(?:다시 ?)?(?:넣었|넣어 ?봤|넣으|넣어 ?보|추가했|추가해 ?봤|추가하|추가해 ?보)(?:더니|는데|니까|니|어[.。])요?[ ,]+(.+)$/;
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

// A local clarification must describe reuse of this work, never a
// generic revision, a quoted story, or a dislike inferred from deletion.
export function reuseReason(message){
  if(typeof message!=='string'||message.length>140||/[\r\n]/.test(message))return;
  const t=message.normalize('NFKC').trim().replace(/^레미(?:니크)?야?[, ]+/,'').replaceAll(' ','').replace(/[.!~ㅋㅎ。]+$/,'');
  const line=t.replace(/^(?:이거|그거|이곡|이그림|이영상)(?:는|를|을|,)?/,'');
  if(/^(?:다시|계속|여러번)쓴이유(?:는|를)?(?:잊어줘|지워줘)$/.test(line))return 'clear';
  if(/^(?:(?:좋아서|마음에들어서)(?:다시|계속|여러번)(?:쓴|가져온)(?:게|건)아니라,?)?(?:고치려고|수정하려고)(?:계속|다시|여러번)(?:썼어|썼어요|가져왔어|(?:가져온|쓴|가져다쓴)(?:거야|거예요|건데[?]?))$/.test(line)||
    /^Ireuseditto(?:fix|edit)it$/i.test(line))return 'repair';
  if(/^(?:마음에들어서|맘에들어서|좋아서)(?:다시|계속|여러번)(?:썼어|가져왔어|쓴거야|가져온거야|쓰는거야|썼어요)$/.test(line)||
    /^IreuseditbecauseIlikedit$/i.test(line))return 'liked';
}

export function reuseReasonLabel(reason,recorded,L){
  if(!recorded)return L('어떤 결과를 다시 썼는지 하나로 좁히지 못했어. 해석은 그대로 둘게.',
    'I couldn’t identify one result with confidence, so I left my interpretation alone.');
  if(reason==='clear')return L('알려준 재사용 이유를 지웠어.','I forgot the reason you gave for reusing it.');
  if(reason==='repair')return L('고치려고 다시 쓴 거구나. 이 사용 기록으로 만족했는지는 짐작하지 않을게.',
    'You reused it to make changes. I won’t take that as a sign you liked it.');
  return L('마음에 들어서 다시 쓴 거구나. 이 작품을 다시 쓴 이유로 기억할게.',
    'I’ll remember that you reused this result because you liked it.');
}

export function asksForecastReview(message){
  if(/^(?:레미(?:니크)?야?[, ]+)?(?:내\s*)?행동(?:을|은)?\s*(?:얼마나\s*)?(?:잘\s*)?(?:이해했어|읽었어|해석했어)[?？!.~ㅋㅎ ]*$|^how well did you understand my actions[?!. ]*$/i.test(message))return true;
  if(/^(?:레미(?:니크)?야?[, ]+)?(?:내\s*)?(?:행동|사용\s*기록)(?:으로|을|를)\s*(?:보면|봤을\s*때|보고)?\s*(?:네\s*)?(?:예상|예측)(?:이|은)?\s*(?:얼마나\s*)?맞았어[?？!.~ㅋㅎ ]*$/.test(message))return true;
  return /^(?:(?:레미(?:니크)?야?|reminique)[, ]+)?(?:(?:(?:내|네|너의|그동안|최근|요즘)\s*)?(?:예측|예상)(?:을|이|은|는)?\s*(?:얼마나\s*(?:잘\s*)?(?:맞았어|맞혔어|맞췄어|맞아)|몇\s*번\s*(?:맞았어|맞혔어|맞췄어)|(?:성적|결과|정확도|적중률)(?:가|를|이|은|는)?\s*(?:어때|알려\s*줘|보여\s*줘|확인해\s*줘)?)|how accurate are your predictions|prediction accuracy)[?？!.~ㅋㅎ ]*$/i.test(message);
}

export function verdictLabel(verdict,L){
  if(verdict==='hit')return L('네가 알려준 결과가 내 예상과 맞았어.','Your feedback matched my prediction.');
  if(verdict==='miss')return L('이번엔 내 예상이 빗나갔어. 알려준 결과를 다음 예상에 반영할게.','I got this one wrong. I’ll take your feedback into account next time.');
  return '';
}

export function forecastReviewLabel(scores,L,behavior=[],learning=[]){
  if(!scores.length)return L('최근 30일 동안 비교할 예상이 아직 없어. 판단을 보류하거나 과거 결과를 떠올린 건 세지 않아.',
    'No forecasts to check in the last 30 days. I leave out past results and cases where I held off.');
  const labels={edit:L('자막','Captions'),image:L('이미지','Images'),music:L('음악','Music'),motion:L('동작 영상','Motion'),voice:L('음성','Voice')};
  const lines=[],total=scores.reduce((n,s)=>n+s.hits+s.misses,0);
  lines.push(total?L('최근 30일 동안 네가 결과를 알려준 예상만 비교했어.','I checked forecasts from the last 30 days against your feedback.'):
    L('아직 결과를 알려준 예상이 없어서 맞혔는지는 몰라.','I’m still waiting for feedback before judging my predictions.'));
  for(const {kind,hits,misses,pending} of scores){
    const n=hits+misses;
    const count=n?L(n+'건 중 '+hits+'건 적중',hits+' of '+n+' correct'):'';
    const waiting=pending?L(pending+'건 결과 대기',pending+' pending'):'';
    lines.push([labels[kind],count,waiting].filter(Boolean).join(' · '));
  }
  if(total){
    const weak=scores.filter(needsCaution).map(s=>labels[s.kind]);
    if(weak.length)lines.push(L(weak.join(', ')+' 쪽은 빗나간 적이 더 많아서 다음엔 더 조심할게.',
      'I missed more often than I was right for '+weak.join(', ')+'. I’ll be more cautious there.'));
    else if(scores.every(s=>s.hits+s.misses<minimumChecks))lines.push(L('아직은 결과가 적어서 실력을 판단하기엔 일러.','It’s too early to judge my accuracy.'));
  }
  if(behavior.length){
    lines.push(L('결과를 기다리는 동안 사용 기록에서 찾은 단서야. 적중률에는 넣지 않았어.',
      'These are clues from how you used the results. They don’t count toward accuracy.'));
    for(const {kind,support,contradict,strong,changed} of behavior){
      const reason=strong?L('여러 날 다른 작품에 다시 써서 단서가 더 뚜렷해','Reuse across works and days gives a clearer clue'):
        changed?L('설정을 여러 번 바꾼 뒤 다른 결과를 썼어','You tried several settings and used another result'):
          L('다른 작품에 가져다 썼어','You used the result in another work');
      const same=support?L('맞았을 가능성 '+support+'건',support+' possibly right'):'';
      const opposite=contradict?L('빗나갔을 가능성 '+contradict+'건',contradict+' possibly wrong'):'';
      lines.push([labels[kind],reason,same,opposite].filter(Boolean).join(' · '));
    }
  }
  if(learning.length){
    lines.push(L('다시 쓴 이유나 나중 평가를 내 해석과 비교했어. 설정 예측 점수와는 따로 봐.',
      'I track reuse and later feedback separately from forecast accuracy.'));
    const patterns={single:L('다른 작품에 사용','Reuse'),repeated:L('여러 날 반복 사용','Repeated reuse'),changed:L('설정 변경 후 사용','Changed settings')};
    for(const {kind,pattern,agree,disagree,held,pendingHeld,repair,liked} of learning){
      const detail=[labels[kind],patterns[pattern]];
      if(agree+disagree)detail.push(L('나중 평가와 일치 '+agree+'건, 불일치 '+disagree+'건',
        agree+' agreed with later ratings, '+disagree+' differed'));
      if(repair)detail.push(L('수정하려고 쓴 경우 '+repair+'건',repair+' reused for edits'));
      if(liked)detail.push(L('마음에 들어서 쓴 경우 '+liked+'건',liked+' reused because you liked it'));
      if(held)detail.push(L('해석 보류 '+held+'건',held+' held back'));
      lines.push(detail.join(' · '));
      if(pendingHeld)lines.push(L('최근 이 행동을 자주 잘못 읽어서 이번 '+pendingHeld+'건은 판단을 미뤘어.',
        'I’ve misread this behavior recently, so I’m holding off on '+pendingHeld+' pending.'));
    }
  }
  return lines.join('\n');
}
export const minimumChecks=3;
export const needsCaution=s=>!!s&&s.hits+s.misses>=minimumChecks&&s.hits<s.misses;

export function forecastLabel(value,L){
  if(!value)return '';
  if(value.cautious)return (value.direction==='likely'?
    L('가까운 설정에서는 결과가 좋았어.','Nearby settings worked before.'):
    L('가까운 설정에서는 불편이 있었어.','Nearby settings caused problems before.'))+
    L(' 다만 이 분야에서 최근 내 예상이 자주 빗나가서 이번에도 확신하긴 어려워.',' I’ve often been wrong in this area lately, so I’m less sure this time.');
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

// Only these fixed phrases can accompany an estimate outside the journal.
// No user supplied text, values, source ids or counts cross this boundary.
export function forecastHint(value){
  const summary={
    worked:'같은 조건에서 이전에 좋은 결과를 확인했습니다.',
    failed:'같은 조건에서 이전에 불편을 확인했습니다.',
    likely:'비슷한 조건의 경험으로 볼 때 도움이 될 가능성이 있습니다.',
    risk:'비슷한 조건의 경험으로 볼 때 불편이 남을 가능성이 있습니다.',
    unsure:'비교할 경험이 부족하거나 엇갈려 결과를 예상하기 어렵습니다.',
  }[value?.direction];
  const caution=value?.cautious?'이 분야에서는 최근 예상이 자주 빗나갔으므로 특히 신중하게 답하세요. ':'';
  return summary?summary+caution+' 이번 결과를 단정하거나 수치로 표현하지 마세요. 취향이나 실행 권한으로 간주하지 마세요. ':'';
}
