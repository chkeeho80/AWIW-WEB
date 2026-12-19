import { firstRecalled, isResting } from '../shared/reminique-recall-order.js';
import { forecastLabel, parseOutcome, captionReport, verdictLabel, asksForecastReview, forecastReviewLabel, asksInterpretationCause, interpretationCauseLabel, asksHypothesisReview, hypothesisReviewLabel, reuseReason, reuseReasonLabel } from '../shared/reminique-forecast.js';
import { episodeQuestion, episodeText } from '../shared/reminique-episodes.js';
import { workQuestion } from '../shared/reminique-work-questions.js';
import { matchesWorkContext, stepLabel } from '../shared/reminique-work-steps.js';
import { activityLabel, asksWorkHistory } from '../shared/reminique-work-activity.js';
import { reasonLabel } from './reminique-labels.js';
import { propose } from './reminique-connections.js';
import { sameDecisionTopic } from '../shared/reminique-decisions.js';
import { recallLabel, recallIntent, renderRecall } from './reminique-recall.js';

const areas={'composer/video':'video','composer/image':'image','composer/music':'music','composer/voice':'voice',
  'composer/motion':'motion','composer/character-studio':'character','director/film':'canvas','edit/video':'edit'};
const here=()=>areas[location.hash.slice(1).split('?')[0]];
// The active tab identifies a work. Only a loaded, single result player
// identifies an output. The server checks ownership and source revision.
export function displayedEditResult(work){
  if(work?.kind!=='edit'||document.hidden)return;
  const videos=document.querySelectorAll('[data-ev-stage] video[data-ev-result]');
  const video=videos[0];
  if(videos.length!==1||video.dataset.evWork!==work.id||video.error||video.readyState<2||
      video.closest('[hidden]')||!video.getClientRects().length)return;
  const id=video.dataset.evResult;
  if(id&&video.currentSrc===location.origin+'/api/edit-video/jobs/'+id+'/file')return id;
}

// Render only local, allowlisted differences. The comparison is never
// appended to the message text, history or the user's draft.
export function comparisonLabel(c,L){
  const target=c.basis==='displayed'?L('표시된 결과','Displayed result'):L('현재 저장값','Current saved settings');
  const reason={
    source:L('원본이 달라 직접 비교하기 어려워.','The source changed, so the two are not directly comparable.'),
    older:L('이전 버전이 표시돼 있어 최신 상태 판단을 보류했어.','An older version is displayed. Check the latest result.'),
    basis:L('저장 설정과 출력 결과는 다를 수 있어.','Saved settings and displayed results can differ.'),
    range:L('출력 범위가 달라 판단을 보류했어.','These outputs cover different ranges.'),
  }[c.reason];
  const names={
    width:L('너비','Width'),height:L('높이','Height'),fontSize:L('자막 크기','Caption size'),outline:L('테두리','Outline'),
    brightness:L('밝기','Brightness'),bars:L('상하 여백','Letterbox'),subtitles:L('자막','Captions'),
    muted:L('음소거','Mute'),gainDb:L('전체 음량','Master gain'),model:L('모델','Model'),adapters:'LoRA',
    loras:L('LoRA 수','LoRA count'),steps:L('단계','Steps'),cfg:'CFG',engine:L('엔진','Engine'),
    seconds:L('길이','Length'),bpm:'BPM',reference:L('참조 음성','Voice reference'),voiceRef:L('참조 음성','Voice reference'),
    clips:L('클립','Clips'),timeline:L('타임라인 항목','Timeline items'),scenes:L('장면','Scenes'),
    cards:L('카드','Cards'),references:L('참조 자료','References'),caption:L('자막 내용 또는 서식','Text or caption style'),
    frame:L('화면 구성','Composition'),
  };
  const changes=c.changes.map(({field,from,to})=>{
    const name=names[field];
    if(from===undefined)return name+L(' 변경',' changed');
    const unit={fontSize:'px',outline:'px',width:'px',height:'px',seconds:L('초','s'),gainDb:'dB'}[field]||'';
    const value=x=>typeof x==='boolean'?(x?L('켬','on'):L('끔','off')):field==='bars'?Math.round(x*100)+'%':x+unit;
    return name+' '+value(from)+' → '+value(to);
  });
  const decision=reason||({
    worked:L('이 조건에서는 잘 보였다고 알려줬어.','You reported that it worked under these conditions.'),
    failed:L('이 조건에서도 불편이 있었다고 알려줬어.','You reported a problem under these conditions.'),
    review:L('글자가 커졌어. 지금은 더 읽기 편한지 확인할 만해.','The captions are larger. Check whether they are easier to read now.'),
    keep:L('이전 방법은 계속 제외할게.','The previous method stays excluded.'),
    hold:L('이전 문제가 나아졌는지는 아직 몰라.','It is unclear whether this addressed the issue.'),
    same:L('비교할 수 있는 항목은 그대로야.','The comparable settings match.'),
  })[c.state];
  return [target,...changes,c.forecast&&c.forecast.reason!=='sparse'?forecastLabel(c.forecast,L):decision].filter(Boolean).join(' · ');
}

export function situationLabel(s,L){
  const names={edit:L('영상 편집','Video edit'),image:L('이미지','Image'),motion:L('모션','Motion'),
    music:L('음악','Music'),voice:L('음성','Voice'),video:L('영상','Video'),
    canvas:L('캔버스','Canvas'),character:L('캐릭터','Character')};
  const parts=[names[s.kind],s.basis!=='displayed'?L('당시 저장값','Saved at the time'):
    s.mode==='preview'?L('표시된 미리보기','Displayed preview'):L('표시된 출력','Displayed export')];
  if(s.revision)parts.push(L('버전 ','Version ')+s.revision);
  if(s.savedRevision&&s.savedRevision!==s.revision)parts.push(L('당시 저장본은 버전 ','Saved version ')+s.savedRevision);
  if(s.width&&s.height)parts.push(s.width+' × '+s.height);
  if(s.fontSize)parts.push(L('자막 ','Captions ')+s.fontSize+'px');
  if(s.outline!=null)parts.push(L('테두리 ','Outline ')+s.outline+'px');
  if(s.subtitles===false)parts.push(L('자막 꺼짐','Captions off'));
  if(s.brightness)parts.push(L('밝기 ','Brightness ')+s.brightness);
  if(s.bars)parts.push(L('상하 여백 ','Letterbox ')+Math.round(s.bars*100)+'%');
  if(s.muted)parts.push(L('음소거','Muted'));
  else if(s.gainDb)parts.push(s.gainDb+' dB');
  if(s.modelRecorded)parts.push(L('같은 모델인지 비교 가능','Model available for comparison'));
  if(s.loras!=null)parts.push(L('LoRA '+s.loras+'개',s.loras+' LoRAs'));
  if(s.steps)parts.push(L(s.steps+'단계',s.steps+' steps'));
  if(s.cfg!=null)parts.push('CFG '+s.cfg);
  if(s.bpm)parts.push(s.bpm+' BPM');
  if(s.letters)parts.push(L('대본 '+s.letters+'자',s.letters+' characters'));
  if(s.seconds)parts.push(s.seconds+L('초','s'));
  if(s.reference)parts.push(L('참조 음성','Voice reference'));
  if(s.clips!=null)parts.push(L('클립 '+s.clips+'개',s.clips+' clips'));
  if(s.references!=null)parts.push(L('참조 '+s.references+'개',s.references+' references'));
  if(s.cards!=null)parts.push(L('카드 '+s.cards+'개',s.cards+' cards'));
  return parts.join(' · ');
}

export function currentWork() {
  const kind=here();
  if(!kind)return {};
  const target=kind==='edit'?'edit-video':kind;
  const id=kind==='canvas'?document.querySelector('[data-reminique-board]')?.dataset.reminiqueBoard:
    document.querySelector('[data-composer-workbar="'+target+'"] .composer-work-tab.is-active[data-work-tab]')?.dataset.workTab;
  return id && /^[a-zA-Z0-9][\w-]{0,199}$/.test(id)?{work:{kind,id}}:{};
}
const api=async(body,signal)=>{
  const response=await fetch('/api/reminique/continuity',{method:'POST',signal,cache:'no-store',
    headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)});
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
};
export function localIntent(text,offline=false) {
  const message=text.trim();
  if(asksHypothesisReview(message))return {action:'forecastReview',verify:true};
  if(asksInterpretationCause(message))return {action:'forecastReview',why:true};
  if(asksForecastReview(message))return {action:'forecastReview'};
  if(reuseReason(message))return {action:'reuseReason',message};
  const request=parseOutcome(message.normalize('NFKC').replace(/[ \t]+/g,' '));
  if(request&&!request.outcome)return {action:'forecast',message};
  if(offline&&(request?.outcome||captionReport.test(message)))return {action:'forecastResult',message};
  if(/^(?:(?:레미니크야|레미니크|reminique)[, ]+)?(?:작품\s*감상(?:\s*보여\s*줘)?|(?:이\s*)?작품\s*같이\s*보자|show impressions)[!?.~ㅋㅎ ]*$/i.test(text.trim()))return {action:'observe'};
  const line=text.trim().replace(/^(?:레미니크(?:야)?|reminique)[, ]+/i,'').replace(/[.!~ㅋㅎ ]+$/,'');
  if(/^(?:(?:요즘\s*)?(?:넌|너는|너|네|너의|니)?\s*(?:요즘\s*)?(?:어떤\s*성격(?:이야|이니)|성격(?:과\s*빛|이\s*어때|은\s*어때|을?\s*보여\s*줘|이\s*뭐야|이\s*어떻게\s*바뀌었어))|(?:요즘\s*)?넌\s*(?:요즘\s*)?어때|(?:show (?:me )?your personality|what are you like))[?？ㅋㅎ! ]*$/i.test(line))
    return {action:'personality'};
  if(/^(?:(?:(?:지금|요즘)\s*)?(?:너는|넌|너)?\s*(?:(?:지금|요즘)\s*)?(?:뭐가?\s*궁금(?:해|하니|하냐)|(?:뭐\s*)?궁금한\s*(?:게|거)\s*(?:있어|있니|뭐야))|(?:네\s*|너의\s*)?호기심(?:\s*보여\s*줘)?|what are you curious about|show (?:me )?your curiosity)[?？ㅋㅎ! ]*$/i.test(line))
    return {action:'wonder'};
  if(/^(?:(?:요즘\s*)?(?:너는|넌|너|너도)\s*(?:요즘\s*)?(?:뭐|어떤\s*(?:거|작품|표현|스타일))(?:가|를|을)?\s*(?:좋아(?:해|하니|하냐)?|마음에\s*들어)|(?:네|너의|니|레미니크의?)\s*취향(?:이|은|을)?\s*(?:뭐야|어때|알려\s*줘|보여\s*줘)?|show (?:me )?your taste|what do you like)[?？ㅋㅎ! ]*$/i.test(line))
    return {action:'taste'};
  if (/^(?:(?:어제|오늘|간밤에|어젯밤에?)?\s*(?:무슨|어떤)\s*꿈(?:을)?\s*(?:꿨어|꿨니|꿨냐|꿨어요|꿨었어)|꿈\s*(?:일지|기록)(?:\s*보여\s*줘)?|what did you dream(?: about)?(?: last night)?|show (?:me )?your dreams)[?？ㅋㅎ! ]*$/i.test(line))
    return {action:'dream',day:/어제|어젯밤|간밤|last night/i.test(line)?'yesterday':line.startsWith('오늘')?'today':''};
  if(episodeQuestion(line))return {action:'read',episode:line};
  const question=workQuestion(line);
  if(question?.action==='read')return question;
  if (asksWorkHistory(line))
    return {action:'read'};
  if (/^(?:오늘(?:은|만)?\s*(?:묻지\s*마|질문(?:은)?\s*쉬자|(?:먼저\s*)?말\s*걸지\s*마|조용히\s*있어\s*줘)|no questions today|don't ask me today)$/i.test(line))
    return {action:'pause',quietToday:true};
  if (/^(?:(?:이제\s*)?다시\s*(?:물어봐도|질문해도)\s*돼|you can ask me again)$/i.test(line))
    return {action:'pause',quietToday:false};
  if (/^(?:내\s*기억\s*보기|(?:뭘|뭐|어떤 걸)\s*기억(?:하고 있어|해|나)|(?:지난번에?|저번에?|우리|다음에)\s*(?:우리\s*)?뭐\s*하기로\s*했(?:더라|지|어)|what do you remember|show my memories|what did we decide)[?？]*$/i.test(line))
    return {action:'read'};
  if(/^(?:기억\s*사이(?:\s*보여\s*줘)?|(?:내\s*)?작품들?(?:의|에|끼리)?\s*공통점(?:이|은|을)?\s*(?:있어|뭐야|알려\s*줘|보여\s*줘|찾아\s*줘)?|어떤\s*작품들?이\s*(?:서로\s*)?닮았어|what do my works have in common|show (?:me )?connections)[?？ㅋㅎ! ]*$/i.test(line))
    return {action:'connections'};
  if(/^(?:이\s*작품(?:과|이랑|하고)\s*(?:닮은|비슷한)\s*작품(?:이|을)?\s*(?:있어|있니|찾아\s*줘|보여\s*줘)?|(?:show )?works like this(?: one)?)[?？ㅋㅎ! ]*$/i.test(line))
    return {action:'connections',scoped:true};
  if(/^(?:(?:말이\s*달라도\s*)?(?:뜻|의미)(?:가|는)?\s*(?:통하는|닮은|비슷한)\s*(?:작품|기억)(?:들)?[을를]?\s*(?:찾아\s*줘|찾아\s*봐|보여\s*줘)|(?:말이\s*달라도\s*닮은\s*작품\s*찾아\s*줘)|의미로\s*(?:찾기|찾아\s*줘)|find (?:works|memories) (?:by|with similar) meaning)[?？ㅋㅎ! ]*$/i.test(line))
    return {action:'connections',search:true};
  if(/^(?:(?:지금\s*)?(?:(?:이\s*작품|이거|이걸)(?:을)?\s*(?:보니|보니까|보면|보고)\s*)?(?:뭐가?|어떤\s*기억이?)\s*(?:떠올라|떠오르니|떠올랐어)|what comes to mind(?: (?:right now|when you see this))?)[?？ㅋㅎ! ]*$/i.test(line))
    return {action:'association'};
  if(/^(?:(?:지금\s*)?(?:이\s*작품(?:에|으로|에서|을\s*위한)?\s*)?(?:창작\s*)?(?:아이디어|제안)(?:를|을)?\s*(?:하나\s*)?(?:내\s*줘|줘|해\s*줘|있어|들려\s*줘)|(?:suggest|give me) (?:a creative |an |one )?idea for this(?: work)?)[?？ㅋㅎ! ]*$/i.test(line))
    return {action:'propose'};
  const recall=recallIntent(line)||question;
  if(recall)return recall;
  const note=/^(?:기억해\s*줘|기억해\s*주세요|remember(?: this)?)[\s:：,]+(.+)$/i.exec(line) ||
    /^(.+?)\s+기억해\s*(?:줘|주세요)$/.exec(line);
  if (note) return {action:'keep',text:note[1].trim()};
  if (/^(?:기억해\s*(?:줘|주세요)|remember this)$/i.test(line)) return {action:'help'};
}

function element(parent,tag,text='',cls='') {
  const node=document.createElement(tag);
  node.textContent=text;
  if(cls)node.className=cls;
  parent.append(node);return node;
}
function button(parent,text,click,cls) {
  const node=element(parent,'button',text,cls);
  node.type='button';node.onclick=click;return node;
}
function describe(row) {
  if (row.kind!=='reason') return row.text;
  const {what,why}=reasonLabel(row);
  return what+' · '+why;
}

function groups(rows) {
  const out=new Map();
  for(const row of rows){
    const key=row.subject?JSON.stringify([row.workKey,row.subject]):row.retryOf??row.id;
    if(!out.has(key))out.set(key,{current:null,past:[]});
    const group=out.get(key);
    if(row.past||group.current&&(row.kind==='remedy'||row.retryOf))group.past.push(row);
    else group.current=row;
  }
  return [...out.values()];
}

export function mountContinuity({shell,L,getLocale,available,accept,back,insert,dreams,hear,impressions,connections,wonder,association,showProposal}) {
  const panel=shell.querySelector('.rmc-memories'),whisper=shell.querySelector('.rmc-whisper');
  const paceTitle=()=>L('말 걸기 조절','Check-in settings');
  function paceChoices(parent,info,choose) {
    const group=element(parent,'div','','rmc-pace');
    group.setAttribute('role','group');
    group.setAttribute('aria-label',paceTitle());
    const options=[
      ['active',L('활발하게','More often'),L('최소 12시간 간격','At least 12 hours apart')],
      ['occasional',L('가끔씩','Occasionally'),L('최소 24시간 간격','At least 24 hours apart')],
      ['today',info.quietUntil?L('오늘 쉬기 해제','Resume today'):L('오늘은 조용히','Quiet today'),
        info.quietUntil?L('오늘의 일시 정지만 해제','Lift today’s pause only'):L('자정까지 시나비크도 함께 쉬기','Pause with Synavique until midnight')],
      ['manual',L('내가 부를 때만','Only when asked'),L('별이 먼저 말 걸지 않기','No unsolicited check-ins from the star')],
    ];
    for(const [mode,label,hint] of options) {
      const control=button(group,label,()=>choose(mode==='today'&&info.quietUntil?
        {action:'pause',revision:info.relationshipRevision,quietToday:false}:
        {action:'pace',mode,revision:info.paceRevision,relationshipRevision:info.relationshipRevision},label));
      control.dataset.switch=mode;
      control.title=hint;
      control.setAttribute('aria-pressed',String(mode==='today'?!!info.quietUntil:mode===info.pace));
    }
    return group;
  }
  const stamp=row=>new Date(row.at).toLocaleString(getLocale(),{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const reactionType=row=>row.outcome?L('다시 시도한 결과','Retry result'):L('방법에 대한 반응','Method feedback');
  const status=row=>row.kind==='remedy'||row.retryOf?reactionType(row):stepLabel(row.phase,L)??(row.kind==='pending'?L('보류','Open'):L('결정','Decision'));
  function trail(parent,rows,open,forget){
    if(!rows.length)return;
    const toggle=button(parent,'',()=>{expand(body.hidden);if(!body.hidden)body.scrollIntoView({block:'nearest'});},'rmc-previous');
    const body=element(parent,'span','','rmc-decision-trail');
    function expand(on){
      toggle.setAttribute('aria-expanded',String(on));
      toggle.textContent=on?L('지난 기록 접기','Hide history'):L('어떻게 달라졌을까?','How did this change?')+' · '+rows.length;
      body.hidden=!on;
    }
    for(const row of rows){
      const step=element(body,'span','','rmc-decision-step');
      element(step,'small',stamp(row)+' · '+status(row)+(row.paused?L(' · 참고 중지',' · Paused'):''));
      element(step,'span',row.text);
      if(row.situation)element(step,'small',situationLabel(row.situation,L),'rmc-situation');
      if((row.kind==='remedy'||row.retryOf)&&comparisonWork&&row.comparison)element(step,'small',comparisonLabel(row.comparison,L),'rmc-comparison');
      if(forget)forget(step,row);
    }
    expand(open);
  }
  function decisions(info,intent,scope){
    if(!scope.work||!info.work)return L('저장한 작품을 열고 물어봐 줘. 작품마다 정한 내용이 달라.','Open a saved work so I can check its own decisions.');
    const rows=info.memories.filter(m=>!m.paused&&['pending','plan'].includes(m.kind)&&(!intent.subject||sameDecisionTopic(m.subject,intent.subject)));
    const list=groups(rows).filter(g=>g.current||intent.subject||intent.expanded);
    if(!list.length)return L('이 작품에서 아직 확인할 수 있는 결정이 없어.','I can’t find a decision for that in this work yet.');
    return {render(parent){
      parent.classList.add('rmc-decisions');
      element(parent,'small',info.work.title||L('현재 작품','Current work'));
      for(const {current,past} of list){
        const item=element(parent,'span','','rmc-decision-now');
        const label=!current?L('지금 정해 둔 건 없어.','No current decision.'):
          stepLabel(current.phase,L)??(current.kind==='pending'?L('지금은 보류','On hold'):L('현재 결정','Current decision'));
        const heading=element(item,'strong',label);
        if(current)element(heading,'small','  '+stamp(current));
        if(current)element(item,'span',current.text);
        if(intent.why&&current&&!current.why)
          element(item,'small',L('이 결정의 이유는 따로 남아 있지 않아.','No reason was recorded for this decision.'));
        trail(item,past,intent.expanded||!current);
      }
    }};
  }
  let serial=0;
  const failure=code=>code==='409'?L('기억이나 설정이 바뀌었어. 다시 확인해 줘.','Memory changed or is paused. Check the settings.'):
    code==='unsaved'?L('작품을 먼저 저장한 다음 다시 말해 줘.','Save this work first, then ask me again.'):
    code==='400'?L('주소나 비밀번호 없이 한 줄로 짧게 적어 줘.','Use one short line without links or passwords.'):
    L('기억을 확인할 수 없어. 잠시 뒤 다시 시도해 줘.','Could not reach your memories. Try again shortly.');
  async function local(intent,area,signal) {
    if(intent.action==='clarify'){
      if(intent.topic==='sound')return L('음악, 목소리, 효과음 중 어떤 소리를 말하는 거야?','Do you mean music, voices or sound effects?');
      if(intent.topic==='music')return L('인트로 음악, 엔딩 음악, 배경음악, 주제곡 중 어느 걸 말하는 거야?','Do you mean the opening music, ending music, background score or theme song?');
      if(intent.topic==='voice')return L('주인공 목소리와 내레이션 중 어느 쪽이야?','Do you mean the lead voice or the narration?');
      if(intent.topic==='light')return L('첫 장면과 마지막 장면 중 어디 조명을 말하는 거야?','Do you mean the opening or closing lighting?');
      return L('어떤 장면의 어떤 결정을 찾을까? 한 가지씩 물어봐 줘.','Which scene and choice do you mean? Ask about one at a time.');
    }
    if (intent.action==='help') return L('기억해 줘 뒤에 남길 한 문장을 적어 줘.','Write one sentence after “Remember this”.');
    const scope=currentWork();
    if(intent.action==='forecastReview'){
      const {scores,behavior,learning,verification}=await api({action:'forecastReview'},signal);
      if(intent.verify)return hypothesisReviewLabel(verification,L);
      const summary=intent.why?interpretationCauseLabel(learning,L):forecastReviewLabel(scores,L,behavior,learning);
      return verification?.length?summary+'\n'+L('“그때 짐작한 이유가 맞았어?”라고 물으면 이후 평가와 비교해 줄게.',
        'Ask “Was your guess about my actions right?” to check later feedback.'):summary;
    }
    if(intent.action==='reuseReason'){
      if(!scope.work)return L('다시 쓴 작품을 열고 말해 줘.','Open the saved work you reused.');
      const answer=await api({...intent,...scope},signal);
      if(identity(scope.work)!==identity(currentWork().work))throw new Error('409');
      return reuseReasonLabel(reuseReason(intent.message),answer.recorded,L);
    }
    if(intent.action==='forecast'||intent.action==='forecastResult'){
      if(!scope.work)return L('저장한 작품을 열고 다시 물어봐 줘.','Open a saved work and ask again.');
      const displayed=displayedEditResult(scope.work);
      const answer=await api({...intent,...scope,...(displayed?{displayed}:{})},signal);
      const now=currentWork().work;
      if(identity(scope.work)!==identity(now)||displayedEditResult(now)!==displayed)throw new Error('409');
      if(answer.verdict)return verdictLabel(answer.verdict,L);
      if(intent.action==='forecastResult')return answer.recorded?
        L('결과를 기억했어. “예측 얼마나 맞았어?”라고 물어보면 비교해 볼 수 있어.','I saved that result. Ask “How accurate are your predictions?” to check.'):
        L('새로 기록할 결과를 확인하지 못했어. 같은 작품의 설정과 이미 알려준 결과를 확인해 줘.','I couldn’t confirm a new result. Check the saved settings and earlier feedback.');
      return forecastLabel(answer.forecast,L);
    }
    if((intent.focus||intent.episode)&&!scope.work)return L('저장한 작품을 열고 다시 물어봐 줘.','Open a saved work and ask again.');
    const info=await api({action:'read',...scope,...(intent.episode?{episode:intent.episode}:intent.action==='decisions'||intent.focus?{}:{quick:true})},signal);
    if(identity(scope.work)!==identity(currentWork().work))throw new Error('409');
    if (intent.action==='pause') {
      await api({...intent,revision:info.relationshipRevision},signal);
      return intent.quietToday?L('오늘은 먼저 말 걸지 않을게.','I’ll stay quiet today.'):L('오늘 쉬기는 풀었어. 원래 설정대로 할게.','Today’s pause is over. Your usual settings apply.');
    }
    if (!info.enabled || !info.automatic || !info.recording) throw new Error('409');
    if (intent.action==='keep') {
      if(scope.work && !info.work)throw new Error('unsaved');
      await api({...intent,revision:info.revision,area,...scope,quick:true},signal);
      return L('기억해 뒀어. 이 문장은 네가 골라 보낼 때만 AI에게 전해져.','Saved here. Only you can send this note to the AI.');
    }
    if(intent.episode)return episodeText(info.episode,episodeQuestion(intent.episode));
    if(intent.action==='decisions')return decisions(info,intent,scope);
    const visible=info.memories.filter(m=>!m.paused&&!m.past&&!isResting(m)).sort(firstRecalled);
    if(intent.focus){
      const rows=visible.filter(row=>matchesWorkContext(row,intent));
      if(!rows.length&&intent.focus==='order')return L('이 작품에서 확인되는 다음 작업이 없어.','No next step is recorded for this work.');
      if(!rows.length)return intent.focus==='purpose'?
        L('이 작품의 목표는 아직 기록에서 확인할 수 없어.','I can’t find a recorded goal for this work.'):
        L('지금 확인되는 중단 기록이 없어.','There is no current record of a pause.');
      return rows.map(row=>{
        const unknown=intent.reason&&!row.why?L(' (이유는 따로 남기지 않았어.)',' (No reason was recorded.)'):'';
        return status(row)+' · '+row.text+unknown;
      }).join('\n');
    }
    if(scope.work) {
      const w=info.work;
      if(!w)return L('이 작품의 저장 기록을 아직 확인할 수 없어.','I can’t find a saved record for this work yet.');
      const progress=[w.title||L('현재 작품','Current work')];
      if(w.cards!=null)progress.push(L('그림과 영상 카드 '+w.cards+'개 중 '+w.done+'개에 완료된 결과가 있어.','Completed results on '+w.done+' of '+w.cards+' image and video cards.'));
      if(w.timeline!=null)progress.push(L('클립 '+w.clips+'개, 타임라인 항목 '+w.timeline+'개가 있어.',w.clips+' clips and '+w.timeline+' timeline entries.'));
      if(w.references!=null)progress.push(L('참조 이미지 '+w.references+'장이 연결돼 있어.',w.references+' linked reference images.'));
      if(w.jobs!=null&&(w.jobs||!info.activity?.length))progress.push(L('이 작품에 연결된 생성 작업은 '+w.jobs+'건이야.',w.jobs+' generation jobs linked to this work.'));
      if(info.activity?.length)progress.push(L('최근 기록된 변경 · 오래된 순','Recent changes · oldest first'),
        ...info.activity.map(item=>'· '+activityLabel(item,L)));
      if(w.at)progress.push(L('최근 저장 ','Last saved ')+new Date(w.at).toLocaleString(getLocale()));
      for (const item of visible.slice(0,5)) progress.push((item.kind==='note'?L('메모','Note'):status(item))+' · '+describe(item));
      return progress.join('\n');
    }
    if(!visible.length&&info.resting)return L('쉬는 기억은 별에 남긴 기억에서 볼 수 있어.','Resting memories are still in the journal.');
    return visible.length?L('지금 떠오르는 건 이거야.','Here’s what comes to mind.')+'\n'+
      visible.slice(0,5).map(row=>'· '+describe(row)).join('\n'):L('아직 꺼내 볼 기억이 없어.','There’s nothing to recall yet.');
  }
  // Only reveal a note after a click. Recheck its visibility and identity,
  // including changes made in another tab since this greeting appeared.
  let peek=0;
  const resume=shell.querySelector('[data-resume]');
  async function greeting(area) {
    const id=++peek;
    resume.hidden=true;
    if(!area)return;
    try {
      const latest=await api({action:'recent',area,...currentWork()});
      if (id!==peek || !latest.id) return;
      resume.textContent=L('지난번에 남긴 이야기 보기','Revisit a saved thought');
      resume.hidden=false;
      resume.onclick=()=>void show({action:'read'},'',latest.id);
    } catch { /* The ordinary greeting works without a journal. */ }
  }
  function recall(intent,area){
    const scope=currentWork();
    void show({action:'read',...scope},'','',{scope,chat:true,area:scope.work?'':area,resting:intent.resting});
  }
  let comparisonWork='',comparisonResult;
  async function show(change={action:'read'},focusKey='',focusMemory='',view,browse={}) {
    panel.hidden=false;
    shell.querySelector('#rmc-window').classList.add('rmc-customizing');
    shell.querySelector('[data-options]').setAttribute('aria-expanded','true');
    const id=++serial;
    panel.setAttribute('aria-busy','true');
    const previous=change.action==='read'?0:panel.scrollTop;
    if(change.action==='read')panel.textContent=L('기억을 찾고 있어…','Looking back…');
    try {
      const query=browse.query||'';
      const journal={index:browse.index||0,query,focus:focusMemory};
      const work=!view&&change.action==='read'?currentWork().work:null;
      const displayed=displayedEditResult(work);
      const context=work?{compare:{work,...(displayed?{displayed}:{})}}:{};
      let info=await api(view?change:{...change,journal,...context});
      if (id!==serial || panel.hidden) return;
      if(view?.scope?.work&&change.action==='priority')info=await api({action:'read',...view.scope});
      if(id!==serial||panel.hidden)return;
      panel.replaceChildren();
      if(view){
        if(view.chat&&identity(currentWork().work)!==identity(view.scope.work))throw new Error('409');
        renderRecall({panel,info,view,L,getLocale,element,button,insert,
          close:view.chat?back:()=>void show({action:'read'},'',view.id),
          save:patch=>void show(patch,'','',{...view,changed:true,resting:false})});
        return;
      }
      comparisonResult=displayed;
      comparisonWork=work&&identity(work)===identity(currentWork().work)&&displayedEditResult(work)===displayed?identity(work):'';
      const {enabled,revision,automatic,recording,questions,quietUntil,nextAt,memories}=info;
      const {index,count,total}=info.journal;
      const refresh=(patch,key)=>void show(patch,key,'',null,{index,query});
      const browseTo=(index,query)=>void show({action:'read'},'journal','',null,{index,query});
      const line=(text)=>element(panel,'p',text);
      const head=element(panel,'div','','rmc-row');
      const close=button(head,L('‹ 대화로','‹ Chat'),back);
      element(head,'strong',L('별에 남긴 기억','Memories')+' · '+total);
      if(enabled&&automatic&&recording)button(panel,L('기억 사이','Connections'),connections,'rmc-connections-link');
      if(info.journal.recall){
        button(panel,L('떠오르는 기억 보기','What stands out'),()=>void show({action:'read'},'','',{}),'rmc-recall-open');
        if(info.journal.resting)button(panel,L('쉬는 기억','Resting'),()=>void show({action:'read'},'','',{resting:true}));
      }
      function option(label,key,on,patch) {
        const control=button(panel,'',()=>refresh(patch,key),'rmc-switch');
        control.setAttribute('role','switch');
        control.setAttribute('aria-checked',String(on));
        control.dataset.switch=key;
        element(control,'span',label);element(control,'i');
      }
      option(L('대화에서 기억하기','Remember from chat'),'memory',enabled,{action:'toggle',revision,enabled:!enabled});
      element(panel,'strong',paceTitle(),'rmc-pace-title');
      paceChoices(panel,info,patch=>refresh(patch,patch.mode||'today'));
      line(info.pace==='manual'?L('먼저 말을 걸지 않을게. 기억 기록과 시나비크 설정은 그대로야.',
        'I’ll wait for you to call me. Recording and Synavique settings stay the same.'):
        L('작업을 잠시 멈출 때 최소 '+(info.pace==='active'?12:24)+'시간 간격으로 말을 걸게. 시나비크와 쉬는 시간을 함께 써.',
          'I check in during a pause, at least '+(info.pace==='active'?12:24)+' hours apart. Quiet times are shared with Synavique.'));
      if(info.adaptive&&info.pace!=='manual'){
        if(info.pattern==='later')line(L('최근 여러 날 대화를 미뤄서 조금 더 기다릴게.','You’ve passed several times lately. I’ll give you more space.'));
        if(info.pattern==='started')line(L('최근엔 먼저 찾아와 줘서 네가 말을 걸 때까지 조금 더 기다릴게.','You often start our chats, so I’ll give you more time to reach out.'));
        if(info.pattern==='opened')line(L('자주 같이 봐 줘서 작업을 두 번 다듬은 뒤에도 물어볼게.','You often join me, so I may check in after two edits.'));
      }
      if(!recording || !automatic) line(L('기억 지도에서 기록과 앱 AI 자동 참고를 켜야 기억과 제안을 쓸 수 있어.','Resume recording and automatic references on the memory map to use memories and check-ins.'));
      else if(!enabled)line(L('대화에서 기억하기를 켜면 먼저 말을 걸 수 있어.','Turn on Remember from chat for check-ins.'));
      else if(!questions) line(L('창작 흐름에서 선택 이유 기억과 질문을 켜야 먼저 물어볼 수 있어.','Enable reasons and questions in Creative patterns for check-ins.'));
      else if(quietUntil || info.pace!=='manual') {
        const until=nextAt>Date.now()?new Date(nextAt).toLocaleString(getLocale(),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
        if(until)line(L(until+'까지는 먼저 묻지 않을게.','I’ll stay quiet until '+until+'.'));
      }
      line(L('직접 말한 일부 창작 취향과 이유는 30일간 기억해. AI가 바뀌어도 관련 취향만 참고해. 대화 속 짧은 결정과 “기억해 줘”로 남긴 메모는 직접 고를 때만 새 대화에 보내. 오래된 기록은 여기서 다시 찾을 수 있어.',
        'I keep some stated preferences and reasons for 30 days. Relevant preferences can follow you across AIs. You choose when to share saved decisions and “Remember this” notes in a new chat. You can find older entries here.'));
      if(memories.some(m=>m.subject&&!m.paused))line(L('작품을 열고 “결국 뭘로 정했지?”라고 물어봐. 지난 선택도 펼쳐 볼 수 있어.','In a saved work, ask “Show my decisions” to see how your choices changed.'));
      if (!total) line(L('“기억해 줘, 마지막 장면은 흑백으로”처럼 말해 봐.','Try “Remember this, the last scene is in black and white.”'));
      let target;
      if(total||query){
        const search=element(panel,'div','','rmc-journal-search');
        const input=element(search,'input');
        input.type='search';input.maxLength=180;input.autocomplete='off';
        input.value=query;
        input.placeholder=L('메모와 지난 결정 찾기','Search notes and decisions');
        input.setAttribute('aria-label',input.placeholder);
        const find=()=>browseTo(0,input.value.trim());
        input.onkeydown=e=>{
          if(e.key==='Enter'&&!e.isComposing){e.preventDefault();find();}
        };
        button(search,L('찾기','Find'),find);
        if(query)button(search,L('전체','All'),()=>browseTo(0,''));
        if(focusKey==='journal'){target=search;target.tabIndex=-1;}
        if(query&&!memories.length)line(L('이 문구가 담긴 메모나 결정이 없어.','No notes or decisions match these words.'));
      }
      function pages(){
        if(count<=1)return;
        const nav=element(panel,'div','','rmc-journal-pages');
        button(nav,L('‹ 최근','‹ Newer'),()=>browseTo(index-1,query)).disabled=!index;
        element(nav,'small',(index+1)+' / '+count);
        button(nav,L('이전 기록 ›','Older ›'),()=>browseTo(index+1,query)).disabled=index+1>=count;
      }
      pages();
      const forgetEntry=(block,row)=>{
        const forget=button(block,L('잊기','Forget'),()=>refresh({action:'forget',id:row.id,revision}),'rmc-forget');
        forget.setAttribute('aria-label',L('이 기억 잊기','Forget this memory')+' · '+stamp(row));
      };
      const controls=(block,row)=>{
        if(!row.paused && row.text) button(block,L('입력창에 넣기','Add to draft'),()=>insert(row.text,row.id));
        if(row.recall&&!row.paused){
          block.dataset.level=row.recall.level;
          button(block,recallLabel(row.recall.level,L),()=>void show({action:'read'},'','',{id:row.id}),'rmc-recall-link');
        }
        forgetEntry(block,row);
      };
      for(const {current:row,past} of groups(memories)) {
        const block=element(panel,'div','','rmc-memory');
        if(!row){
          element(block,'small',L('지난 기록만 남아 있어.','Only past choices remain.'));
          trail(block,past,true,forgetEntry);
          continue;
        }
        const focused=past.some(r=>r.id===focusMemory&&!r.paused);
        if (focused||row.id===focusMemory && !row.paused) {target=block;block.tabIndex=-1;}
        const date=new Date(row.at).toLocaleDateString(getLocale(),{year:'numeric',month:'short',day:'numeric'});
        const type=row.kind==='trial'?L('설정별 결과','Setting outcome'):row.kind==='remedy'||row.retryOf?reactionType(row):row.kind==='solution'?L('해결 방법','Solution'):['plan','pending'].includes(row.kind)?status(row):row.kind==='note'?L('직접 남김','Note'):L('직접 말한 이유와 취향','Reason or preference');
        element(block,'small',(past.length?stamp(row):date)+' · '+type+(row.paused?L(' · 참고 중지',' · Paused'):''));
        element(block,'div',describe(row));
        if(row.situation)element(block,'small',situationLabel(row.situation,L),'rmc-situation');
        if(comparisonWork&&row.comparison)element(block,'small',comparisonLabel(row.comparison,L),'rmc-comparison');
        controls(block,row);
        trail(block,past,!!query||focused,row.kind==='remedy'||row.retryOf?controls:forgetEntry);
      }
      pages();
      if(total&&!query) {
        const clear=button(panel,L('기억 모두 지우기','Clear all memories'),()=>{
          clear.textContent=L('대화에서 쌓인 성격 기록도 함께 지울까?','Clear these memories and personality history from chat?');
          clear.onclick=()=>void show({action:'clear',revision});
          button(panel,L('취소','Cancel'),()=>void show()).focus();
        },'rmc-forget');
      }
      (target||panel.querySelector('[data-switch="'+focusKey+'"]')||close).focus({preventScroll:true});
      panel.scrollTop=target?previous+target.getBoundingClientRect().top-panel.getBoundingClientRect().top:previous;
    } catch(error) {
      if(id!==serial || panel.hidden)return;
      panel.textContent=failure(error.message);
      button(panel,L('다시 시도','Retry'),()=>void show());
      button(panel,L('대화로','Back to chat'),back).focus();
    } finally {if(id===serial) panel.removeAttribute('aria-busy');}
  }
  function hide() {serial++;panel.hidden=true;panel.replaceChildren();}
  const names=()=>({video:L('영상','video'),image:L('그림','image'),motion:L('움직임','motion'),
    character:L('캐릭터','character'),music:L('음악','music'),voice:L('목소리','voice'),canvas:L('필름','film'),edit:L('편집','edit')});
  let timer,expiry,generation=0,last=0,offered,visit='',checked=false;
  let ideaTimer,writing;
  const identity=work=>work?work.kind+'/'+work.id:'';
  function dismiss() {
    generation++;clearTimeout(timer);clearTimeout(expiry);
    clearTimeout(ideaTimer);writing?.abort();writing=null;
    offered=null;whisper.hidden=true;whisper.replaceChildren();whisper.classList.remove('rmc-moonrise','rmc-spark','rmc-adjusting');
  }
  function reaction(saved,reaction) {
    if(saved?.checkIn)void api({action:'react',checkIn:saved.checkIn,reaction},AbortSignal.timeout(3000)).catch(()=>{});
  }
  function reveal(ms) {
    const saved=offered;
    button(whisper,L('지금은 괜찮아','Not now'),()=>{
      reaction(saved,'later');
      if(saved.id)dreams.later(saved);
      dismiss();
    },'rmc-later');
    const adjust=button(whisper,paceTitle(),edit,'rmc-adjust');
    whisper.hidden=false;
    function expire(){
      clearTimeout(expiry);
      expiry=setTimeout(()=>{
        if(!whisper.contains(document.activeElement)&&!whisper.matches(':hover'))dismiss();
        else expire();
      },ms);
    }
    expire();
    async function edit(){
      clearTimeout(expiry);
      const original=Array.from(whisper.childNodes);
      const menu=element(whisper,'div','','rmc-pace-menu');
      whisper.classList.add('rmc-adjusting');
      whisper.replaceChildren(menu);
      const current=()=>saved===offered&&menu.parentNode===whisper;
      function restore(){
        if(!current())return;
        whisper.replaceChildren(...original);
        whisper.classList.remove('rmc-adjusting');
        adjust.focus({preventScroll:true});expire();
      }
      const heading=element(menu,'div','','rmc-pace-heading');
      element(heading,'strong',paceTitle());
      const back=button(heading,L('‹ 돌아가기','‹ Back'),restore,'rmc-pace-back');
      back.focus({preventScroll:true});
      const note=element(menu,'div',L('설정을 확인하고 있어…','Checking settings…'),'rmc-pace-note');
      function failed(){
        if(!current())return;
        note.textContent=L('설정을 다시 확인해 줘.','Please check your settings again.');
        menu.querySelector('.rmc-pace')?.remove();
        button(menu,L('다시 시도','Retry'),()=>{restore();void edit();}).focus({preventScroll:true});
      }
      try{
        const info=await api({action:'pace'},AbortSignal.timeout(5000));
        if(!current())return;
        note.textContent=L('기억 기록은 그대로야. 오늘 쉬면 시나비크도 자정까지 쉬어.',
          'Recording stays the same. Quiet today also pauses Synavique until midnight.');
        const choices=paceChoices(menu,info,async (patch,label)=>{
          if(!current()||back.disabled)return;
          back.disabled=true;
          for(const choice of choices.children)choice.disabled=true;
          try{
            const result=await api(patch,AbortSignal.timeout(5000));
            if(!current())return;
            dismiss();
            element(whisper,'div',patch.action==='pause'?L('오늘 쉬기를 해제했어.','Today’s pause is off.'):
              patch.mode==='manual'?L('이제 네가 부를 때만 올게.','I’ll wait for you to call me.'):
              patch.mode==='today'?L('오늘은 조용히 있을게.','I’ll stay quiet today.'):
              L(patch.mode==='active'?'조금 더 자주 찾아올게.':'가끔씩 말을 걸게.','Check-ins set to '+label+'.')+(result.quietUntil?L(' 오늘은 계속 쉴게.',' Still quiet today.'):''),
              'rmc-confirm');
            whisper.hidden=false;
            expiry=setTimeout(dismiss,2800);
          }catch{back.disabled=false;failed();}
        });
        menu.append(note);
      }catch{failed();}
    }
  }
  function take() {
    const saved=offered;
    if(whisper.classList.contains('rmc-adjusting')){dismiss();return;}
    dismiss();
    if(saved?.proposal){
      if(saved.subject===association.subject()){reaction(saved,'opened');showProposal(saved.proposal);}
      return;
    }
    if(!saved || saved.kind!==here() || identity(saved.work)!==identity(currentWork().work))return;
    reaction(saved,'opened');
    if(saved.curiosity)wonder(saved.curiosity);
    else if(saved.id)hear(saved);
    else accept(saved.kind,names()[saved.kind]);
  }
  function ready() {
    return available() && document.hasFocus() && !document.hidden && !document.fullscreenElement &&
      !document.querySelector('dialog[open],:popover-open,[role="dialog"]:not([hidden]):not(#rmc-window),#global-task-status:not([hidden])') &&
      !document.activeElement?.matches('input,textarea,select,[contenteditable]:not([contenteditable=false])') &&
      !Array.from(document.querySelectorAll('video,audio')).some(media=>!media.paused && !media.muted);
  }
  function planIdea(){
    if(!association||!available()||document.hidden)return;
    const subject=association.subject(),id=generation;
    if(!subject)return;
    const valid=()=>id===generation&&!offered&&ready()&&subject===association.subject()&&association.canSuggest();
    ideaTimer=setTimeout(async function offerIdea(){
      if(!valid())return;
      const task=writing=new AbortController();
      try{
        const proposal=await propose(association.scope(),getLocale()==='ko'?'ko':'en',task.signal);
        if(task.signal.aborted||!valid()||proposal.result!=='ready')return;
        offered={subject,proposal,checkIn:proposal.checkIn};
        whisper.classList.add('rmc-spark');
        element(whisper,'span',(proposal.exercise?L('창작 연습 · ','Quick exercise · '):'')+proposal.idea);
        button(whisper,L('같이 보자','Explore it'),take);
        reveal(20000);
      }catch{/* A cancelled or unavailable writer stays quiet. */}
      finally{if(writing===task)writing=null;}
    },45000);
  }
  async function offer(kind,id,visitOnly=false) {
    if (id!==generation || offered || writing || !ready() || here()!==kind) return;
    try {
      const scope=currentWork();
      let data;
      if(scope.work && !checked) {
        data=await dreams.offer(scope.work);
        if(id!==generation || !ready() || identity(scope.work)!==identity(currentWork().work))return;
        checked=true;
      }
      if(!data?.invite){
        if(visitOnly)return;
        last=Date.now();
        data=await api({action:'invite',kind,...scope},AbortSignal.timeout(3000));
        if(!data.invite&&impressions&&id===generation&&ready()&&here()===kind&&kind!=='motion')
          data=await impressions.offer(kind);
      }
      if(identity(scope.work)!==identity(currentWork().work))return;
      if(!data.invite || offered || writing || id!==generation || !ready() || here()!==kind) return;
      offered={kind,work:scope.work,id:data.id,curiosity:data.curiosity,checkIn:data.checkIn};
      const name=names()[kind];
      if(data.curiosity){
        element(whisper,'span',L('있잖아, 내가 좋아하던 것과 정반대인데도 끌리는 작품이 있어.','Something quite unlike my usual choices caught my eye.'));
        button(whisper,L('뭐가 궁금해?','What made you curious?'),take);
      }else if(data.id){
        whisper.classList.add('rmc-moonrise');
        const line=data.finished?L('그때 꿈에서 꺼낸 카드, 연결한 장면에 결과가 나왔어.','There’s a result on a card linked to that dream.'):
          data.warm?L('지난번처럼 이번 꿈도 같이 펼쳐 볼까?','Want to explore another dream together?'):
            L('있잖아, 이 작품으로 꿈꾸다가 떠오른 게 있어.','I had an idea while dreaming about this work.');
        element(whisper,'span',line);
        button(whisper,data.finished?L('같이 보자','Let’s see'):L('들어볼래','Tell me'),take);
      }else{
        element(whisper,'span',data.hair?L('머리색을 몇 번 바꿨네. 다른 색도 같이 생각해 볼까?',
          'You’ve tried a few hair colors. Want to explore another together?'):L(name+' 작업, 몇 번 손봤네. '+(data.warm?'같이 한 번 더 볼까?':'같이 볼까?'),
          'A few changes to your '+name+'. Want to think it through together?'));
        button(whisper,L('같이 보자','Let’s talk'),take);
      }
      reveal(16000);
    } catch { /* Never interrupt work on a failed check. */ }
  }
  function activity(event) {
    if (shell.contains(event.target) || (event.type==='focusout' && shell.contains(event.relatedTarget))) return;
    dismiss();
    planIdea();
    const kind=here();
    if(typeof kind!=='string' || !available() || document.hidden)return;
    const id=generation;
    timer=setTimeout(()=>void offer(kind,id),Math.max(7500,30000-(Date.now()-last)));
  }
  // Work tabs can change without routing. Check the active ID only, without
  // reading drafts or attaching a mutation observer to a moving film canvas.
  function entered(){
    if(document.hidden)return;
    const work=currentWork().work,next=identity(work)||association?.subject()||'';
    if(comparisonWork&&(identity(work)!==comparisonWork||displayedEditResult(work)!==comparisonResult)){
      comparisonWork='';
      for(const node of panel.querySelectorAll('.rmc-comparison'))node.remove();
    }
    association?.sync(work);
    if((writing||offered?.proposal)&&(!ready()||!association.canSuggest()))dismiss();
    if(next===visit)return;
    dismiss();visit=next;checked=false;
    planIdea();
    if(work && available()){
      const id=generation;
      timer=setTimeout(()=>void offer(work.kind,id,true),12000);
    }
  }
  setInterval(entered,1600);
  window.addEventListener('focus',()=>{if(!checked){visit='';entered();}});
  for(const type of ['pointerdown','keyup','focusout','wheel','input'])document.addEventListener(type,activity,{capture:true,passive:true});
  document.addEventListener('visibilitychange',dismiss);
  for(const type of ['blur','hashchange','pagehide','awiw:languagechange'])window.addEventListener(type,dismiss);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&whisper.querySelector('.rmc-pace-back')){
      event.preventDefault();event.stopPropagation();whisper.querySelector('.rmc-pace-back').click();return;
    }
    if(writing||(!whisper.hidden&&event.key==='Escape'))dismiss();
  },true);
  return {show,hide,local,recall,failure,dismiss,take,greeting,hasOffer:()=>!!offered};
}
