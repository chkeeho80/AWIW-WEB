import { getLocale } from '../shared/i18n.js';
import { waveformPaths } from './gallery-audio-waveforms.js';

const l = (ko,en) => getLocale()==='en' ? en : ko;
const labels = {
  imageShape:['화면 방향','Orientation'], photoTemperature:['색감','Color'], photoContrast:['명암 대비','Contrast'], photoSaturation:['채도','Saturation'],
  portrait:['세로','Portrait'], landscape:['가로','Landscape'], square:['정사각','Square'],
  warmer:['따뜻하게','Warm'], cooler:['차갑게','Cool'], strongerContrast:['강하게','Strong'], softerContrast:['부드럽게','Soft'],
  mutedColor:['낮게','Low'], richerColor:['높게','High'], subject:['피사체','Subject'], setting:['장소','Setting'], weather:['날씨','Weather'],
  match:['일치','Matches'], different:['차이 있음','Differs'], uncertain:['판단 보류','Unclear'],
};
const label = key => labels[key] ? l(...labels[key]) : '';
export function pictureWriter(offer){
  const video=offer.medium==='video';
  const remote=offer.options.some(item=>item.kind==='paid');
  const notice=offer.reason==='unavailable'?
    l('쓸 수 있는 초안 AI가 없어요. 입력한 문장을 그대로 쓸까요?', 'No draft writer is ready. Use your exact text?'):
    offer.reason==='alternative'?l('이번 조건을 더 꾸준히 맞춘 구독 AI가 있어요.', 'Another subscription matched these targets more consistently.'):
    offer.reason==='local-proven'?l('이 기기에서 이번 조건을 꾸준히 맞췄어요.', 'Local drafts consistently met these targets.'):
    l('이번 초안을 누구에게 맡길까요?', 'Who should write this draft?');
  const text=notice+(remote?l(' 구독 AI를 고르면 요청과 허용한 참고 내용이 해당 서비스로 한 번 전송돼요.',
    ' Choosing a subscription sends your request and allowed references to that service once.'):'');
  const options=offer.options.map(({id,kind,name})=>{
    const title=kind==='original'?(offer.medium==='voice'?l('원문으로 낭독하기','Read original text'):
      offer.medium==='sfx'?l('원문으로 효과음 만들기','Make a sound effect from original text'):
      offer.medium==='music'?l('원문으로 음악 만들기','Make music from original text'):
      video?l('원문으로 영상 만들기','Make video from original text'):l('원문으로 그림 만들기','Draw from original text')):
      kind==='local'?l('로컬 AI','Local AI')+' · '+name:name;
    const best=offer.recommended===id;
    return {id,title:best?title+l(' · 추천',' · Suggested'):title,best};
  });
  return {text,options};
}

export function writerLabel(brain){
  if(brain?.writerReason==='original')return l('원문 사용','Original text');
  if(brain?.writerReason==='local-proven')return l('레미니크가 기록을 보고 로컬 AI에 맡겼어요','Local AI chosen from previous checks');
  if(brain?.kind==='local')return l('로컬 AI 초안','Local draft');
  return brain?.kind==='paid' && brain.name?brain.name+l(' 초안',' draft'):'';
}
const difference = {
  portrait:['결과물은 세로예요.','The image is vertical.'],landscape:['결과물은 가로예요.','The image is horizontal.'],square:['결과물은 정사각형이에요.','The image is square.'],
  warmer:['요청보다 따뜻한 색이 많아요.','Colors lean warmer than requested.'],cooler:['요청보다 차가운 색이 많아요.','Colors lean cooler than requested.'],
  strongerContrast:['요청보다 명암 대비가 강해요.','Contrast is stronger than requested.'],softerContrast:['요청보다 명암 대비가 약해요.','Contrast is softer than requested.'],
  mutedColor:['요청보다 채도가 낮아요.','Colors are more muted than requested.'],richerColor:['요청보다 채도가 높아요.','Colors are more saturated than requested.'],
};
export function reviewLabel(review) {
  if(review?.kind==='sfx')return l('레미니크 · 효과음 확인','Reminique · Check sound effect');
  if(review?.kind==='voice')return l('레미니크 · 음성 확인','Reminique · Check voice');
  if(review?.kind==='music')return l('레미니크 · 음악 확인','Reminique · Check music');
  if(review?.kind==='video')return l('레미니크 · 영상 확인','Reminique · Check video');
  return review?.canCorrect ? l('레미니크 · 보정 제안','Reminique · Adjustment') : l('레미니크 · 결과 확인','Reminique · Check image');
}

export function pictureChoice(plan,items) {
  const option=plan.pictureAlternative;
  if(!option || option.model===plan.model)return;
  const original=items?.find(item=>item.id===plan.model && item.owned===true);
  const alternative=items?.find(item=>item.id===option.model && item.owned===true);
  const topics=option.topics.map(label).filter(Boolean).join(' · ');
  if(!original || !alternative || !topics)return;
  const reason=l(`최근 작업에서 ${topics} 조건에 꾸준히 맞았던 ${alternative.name}도 있어요.`,
    `${alternative.name} also matched these targets consistently in recent pictures (${topics}).`);
  return {reason,model:alternative.id,tag:l('레미니크 제안','Reminique suggests'),keep:l(original.name+' 유지','Keep '+original.name),
    use:l(alternative.name+' 사용','Use '+alternative.name)};
}

// Keep the writer's comparison with this one job. Once the user edits the
// text, only the original phrases are still applicable.
export function reviewCues(plan,edited=false){
  if(edited||!plan.intentReview?.length)return plan.intent;
  return plan.intent?.map((cue,i)=>({...cue,comparison:plan.intentReview[i]}));
}

const comparisonNames={
  match:['초안에 있음','In draft'],restored:['자동 보완','Restored'],uncertain:['판단 보류','Unsure'],
};

const intentNames={
  time:['시간','Time'],weather:['날씨','Weather'],place:['장소','Setting'],object:['사물·재질','Object'],
  subject:['주체·행동','Subject'],style:['표현 방식','Style'],sound:['소리·음악','Sound'],
  setting:['제작 조건','Format'],delivery:['낭독 방식','Delivery'],quote:['인용문','Quoted text'],
  exclude:['제외 요청','Exclude'],detail:['세부 내용','Detail'],
};

export function showPictureReview(host,job,fetcher,onClose) {
  const {review} = job, assetId = job.image?.assetId || job.result?.assetId;
  if (!review || !assetId || !host?.isConnected || host.querySelector('.rp-review')) return;
  const doc = host.ownerDocument;
  function add(parent,tag,cls,text) {
    const node=doc.createElement(tag);
    if(cls)node.className=cls;
    if(text)node.textContent=text;
    parent.append(node);
    return node;
  }
  function button(parent,cls,text,click) {
    const b=add(parent,'button',cls,text);b.type='button';b.onclick=click;return b;
  }
  const dialog=add(host,'dialog','rp-review');
  const controller=new AbortController();
  const file=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/file';
  const grid=add(dialog,'div','rp-content');
  const video=review.kind==='video',music=review.kind==='music',voice=review.kind==='voice';
  const sfx=review.kind==='sfx',audio=music||voice||sfx;
  const photo=add(grid,'div',audio?'rp-song':'rp-photo'), image=add(photo,audio?'audio':video?'video':'img');
  const panel=add(grid,'div','rp-panel');
  const head=add(panel,'div','rp-head');
  add(head,'span','rp-name',l('✧  레미니크','✧  Reminique'));
  const close=button(head,'rp-close','×',()=>dialog.close());
  close.setAttribute('aria-label',l('닫기','Close'));
  const title=add(panel,'h2','',sfx?l('저장한 효과음 확인','Check the saved sound effect'):
    voice?l('저장한 음성 확인','Check the saved voice'):music?l('저장한 음악 확인','Check the saved track'):
    video?l('저장한 영상 확인','Check the saved video'):l('그림이 어떻게 나왔을까?','How did it turn out?'));
  dialog.setAttribute('aria-label',title.textContent);
  const subtitle=add(panel,'p','rp-note',l('최종 생성 문장과 화면 설정을 그림 전체의 측정값과 비교했어요.','Checked the final prompt and framing against whole-image measurements.'));
  const rows=add(panel,'div','rp-rows');
  const note=add(panel,'p','rp-note');
  if(job.intent?.length){
    const cues=add(panel,'details','rp-intent');
    const summary=add(cues,'summary','',l('처음 요청에서 읽은 단서','Details from your request'));
    add(summary,'span','',String(job.intent.length));
    const list=add(cues,'dl');
    for(const {type,text,comparison} of job.intent){
      const pair=add(list,'div',type==='exclude'?'is-excluded':'');
      add(pair,'dt','',l(...(intentNames[type]||intentNames.detail)));
      add(pair,'dd','',text);
      if(comparisonNames[comparison])add(pair,'span','rp-cue-'+comparison,l(...comparisonNames[comparison]));
    }
    if(job.intent.some(c=>c.comparison)){
      add(cues,'small','',l('표시는 제작 전 초안에서 대조한 표현에만 붙어요. 판단이 어려운 표현은 그대로 뒀어요. 실제 결과는 직접 확인해 주세요.',
        'Labels refer to details checked in the draft. Uncertain details were left alone. Check the finished result separately.'));
    }else add(cues,'small','',l('처음 쓴 문장에서 짚어 본 표현이에요. 결과에 담겼는지는 직접 확인해 주세요.',
      'These phrases come from your original request. Check the result to see what came through.'));
  }
  dialog.onclose=()=>{controller.abort();if(video||audio)image.pause();dialog.remove();onClose?.();};
  dialog.onclick=event=>{if(event.target===dialog)dialog.close();};

  // Load only while inspecting the original result. A stale job or a
  // withdrawn permission can't leave an actionable rating on the screen.
  const feedback=review.resultTicket?add(panel,'details','rp-intent rp-pick'):null;
  if(feedback){
    feedback.hidden=true;
    feedback.dataset.original='true';
    const heading=add(feedback,'summary','',l('이 설정은 어땠나요?','How did these settings work?'));
    const list=add(feedback,'div','');
    add(feedback,'p','rp-note',l('비슷한 작업에 이 값을 다시 쓸지 알려 주세요. 선택을 다시 누르면 취소돼요.',
      'Choose how to use each value in similar work. Select again to undo.'));
    const status=add(feedback,'p','rp-note');
    status.setAttribute('role','status');
    const name=({field,value})=>{
      if(field==='shape')return label(value);
      if(field==='seconds')return l('길이 '+value+'초','Duration '+value+' s');
      if(field==='generateAudio')return value?l('소리 포함','Sound on'):l('무음','Silent');
      if(field==='bpm')return value+' BPM';
      return l('목소리 설정 ','Voice setting ')+String(value).replaceAll('_',' ');
    };
    let busy=false;
    async function submit(change,focus){
      if(busy)return;
      busy=true;
      const controls=()=>list.querySelectorAll('button');
      for(const b of controls())b.disabled=true;
      try{
        const response=await fetcher('/api/reminique/model-experience',{method:'POST',
          headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},signal:controller.signal,
          body:JSON.stringify({action:'result',ticket:review.resultTicket,asset:assetId,...change})});
        if(!response.ok)throw new Error();
        const {fields}=await response.json();
        if(!dialog.open||!fields?.length)return;
        feedback.dataset.ready='true';
        feedback.hidden=feedback.dataset.original!=='true';
        list.replaceChildren();
        for(const row of fields){
          const {field,version,choice}=row;
          const group=add(list,'div','rp-pick');
          add(group,'div','rp-pick-title',name(row));
          const options=add(group,'div','rp-pick-options');
          options.setAttribute('role','group');options.setAttribute('aria-label',name(row));
          for(const [key,text] of [['again',l('잘 맞았어요','Worked well')],['ask',l('다음엔 제안만','Suggest only')]]){
            const b=button(options,'rp-action',text,event=>{
              if(event.isTrusted)void submit({field,version,choice:choice===key?'':key},key);
            });
            b.dataset.setting=field;
            b.dataset.response=key;
            b.setAttribute('aria-pressed',String(choice===key));
          }
        }
        if(change){
          status.textContent=change.choice==='ask'?l('이 값은 자동으로 적용하지 않고 제안만 할게요.','I’ll only suggest this value.'):
            change.choice?l('다음에 이 설정을 참고할게요.','I’ll remember this setting worked well.'):l('이번 선택을 취소했어요.','Response removed.');
          const next=[...controls()].find(b=>b.dataset.setting===change.field&&b.dataset.response===focus);
          (next||heading).focus({preventScroll:true});
        }
      }catch{
        if(!dialog.open||!change)return;
        list.replaceChildren();
        status.textContent=l('저장 여부를 확인하지 못했어요. 결과를 다시 열어 주세요.','Could not verify the change. Reopen this result.');
      }finally{busy=false;}
    }
    void submit();
  }
  if(audio){
    image.controls=true;image.preload='metadata';image.src=file(assetId);
    image.setAttribute('aria-label',sfx?l('저장한 효과음','Saved sound effect'):voice?l('저장한 음성','Saved voice'):l('저장한 음악','Saved track'));
    if(sfx){
      photo.classList.add('rp-sfx');
      add(photo,'blockquote','rp-script',job.idea||job.prompt);
      subtitle.textContent='Stable Audio 3 · '+l('효과음','Sound effect');
      const seconds=value=>value==null?'—':Number(value.toFixed(3))+l('초','s');
      for(const {topic,target,actual,state} of review.checks){
        const row=add(rows,'div','rp-line'),length=topic==='sfxLength';
        add(row,'b','',length?l('길이','Length'):l('오디오','Audio'));
        add(row,'span','rp-target',length?seconds(target)+' → '+seconds(actual):actual==='present'?l('신호 있음','Signal present'):
          actual==='silent'?l('무음','Silent'):actual==='faint'?l('매우 작음','Very quiet'):'—');
        add(row,'span','rp-'+state,!length && state==='match'?l('확인','Detected'):label(state));
      }
      note.textContent=review.unavailable?l('저장된 파일을 확인할 수 없어요.','Could not inspect the saved file.'):
        l('요청한 길이와 저장된 길이를 비교해요. 0.1초 이내의 차이는 허용해요.','Requested and saved durations may differ by up to 0.1 s.');
      if(job.prompt && job.prompt!==job.idea){
        const details=add(panel,'details','rp-direction rp-note');
        add(details,'summary','',l('생성기에 보낸 설명','Description sent to the model'));
        add(details,'p','',job.prompt);
      }
      add(panel,'p','rp-note',l('원한 소리가 났는지, 거리감과 크기가 맞는지는 직접 들어 보세요.',
        'Listen to check the sound itself, its distance and loudness.'));
    }else if(voice){
      photo.classList.add('rp-voice');
      if(job.prompt)add(photo,'blockquote','rp-script',job.prompt);
      const names={sohee:'Sohee',ryan:'Ryan',aiden:'Aiden',vivian:'Vivian',serena:'Serena',eric:'Eric',dylan:'Dylan',uncle_fu:'Uncle Fu',ono_anna:'Ono Anna'};
      const languages={Korean:'한국어',English:'영어',Japanese:'일본어',Chinese:'중국어',French:'프랑스어',German:'독일어',
        Russian:'러시아어',Spanish:'스페인어',Italian:'이탈리아어',Portuguese:'포르투갈어',Auto:'자동'};
      subtitle.textContent=[names[job.voice]||job.voice,l(languages[job.language]||job.language,job.language)].filter(Boolean).join(' · ');
      const titles={voiceRequest:l('낭독 설정','Settings'),voiceLength:l('길이','Length'),voiceSignal:l('오디오','Audio')};
      const seconds=value=>value==null?'—':Number(value.toFixed(3))+l('초','s');
      for(const {topic,target,actual,state} of review.checks){
        const row=add(rows,'div','rp-line');
        add(row,'b','',titles[topic]);
        const value=topic==='voiceLength'?seconds(target)+' → '+seconds(actual):topic==='voiceRequest'?
          l('요청 → 낭독기','Request → TTS'):actual==='present'?l('신호 있음','Signal detected'):
          actual==='silent'?l('무음','Silent'):actual==='faint'?l('매우 작음','Very quiet'):'—';
        add(row,'span','rp-target',value);
        add(row,'span','rp-'+state,topic==='voiceSignal'&&state==='match'?l('확인','Detected'):label(state));
      }
      note.textContent=review.unavailable?l('저장된 WAV 파일을 확인할 수 없어요.','Could not inspect the saved WAV file.'):
        'WAV · '+review.sampleRate/1000+' kHz · '+(review.channels===1?l('모노','Mono'):l('스테레오','Stereo'));
      if(job.instruction)add(panel,'p','rp-note rp-direction',l('말투 지시 · ','Delivery · ')+job.instruction);
      if(job.workResult)add(panel,'p','rp-note',l('목소리 설정과 음성 신호를 확인했어요. 발음과 말투는 직접 들어 보세요.',
        'Checked the voice preset and audio signal. Listen to verify pronunciation and delivery.'));
      else add(panel,'p','rp-note',l('길이는 낭독기가 보고한 값과 파일을 비교해요. 대사와 발음, 말투는 직접 들어 보세요.',
        'Length compares the reported and saved durations. Listen to verify words, pronunciation and delivery.'));
    }else{
      const lyrics=job.result?.lyrics;
      const model=job.model==='yue2'?'YuE2':'ACE-Step 1.5';
      const bpm=review.checks.find(row=>row.topic==='tempo');
      const seconds=value=>Number(value.toFixed(2))+l('초','s');
      const format=(topic,value)=>value==null?'—':topic==='tempo'?value+' BPM':seconds(value);
      subtitle.textContent=review.unavailable?l('저장된 오디오를 확인할 수 없어요.','The saved audio could not be checked.'):
        l('생성 설정과 저장된 곡을 비교했어요.','Generation settings compared with the saved track.');
      for(const {topic,target,actual,state} of review.checks){
        const limit=topic==='musicLimit';
        const row=add(rows,'div','rp-line');
        add(row,'b','',topic==='tempo'?l('박동 추정','Pulse'):limit?l('길이 상한','Time limit'):l('곡 길이','Length'));
        add(row,'span','rp-target',format(topic,target)+' → '+format(topic,actual));
        add(row,'span','rp-'+state,limit && state==='match'?l('상한 이내','Within limit'):label(state));
      }
      note.textContent=job.workResult?model:model+' · '+(job.lyrics?.trim()?l('가사 전달','Lyrics sent'):l('가사 없이 요청','No lyrics sent'));
      if(lyrics?.unsung?.length)add(panel,'p','rp-different',l('끝부분 가사와 재생 시간을 모두 맞추지 못했어요.','Some closing lyrics could not be timed.'));
      add(panel,'p','rp-note',job.model==='yue2'?l('YuE2의 길이는 최대 시간이에요. 실제 곡은 더 짧을 수 있어요.','YuE2 uses a time limit. The song can end earlier.'):
        l('길이는 0.5초까지 차이를 허용해요.','Length allows half a second of variation.'));
      if(bpm)add(panel,'p','rp-note',l('여러 구간에서 규칙적인 박동을 찾아요. 박자가 모호하거나 두 배 또는 절반으로 들리면 판단을 보류해요.',
        'We look for regular pulses across the track. Ambiguous, double or half tempos are left unrated.'));
      add(panel,'p','rp-note',l('장르와 가창, 음질은 직접 들어 보세요.','Listen to judge the genre, singing and sound quality.'));
    }
    const wave=add(photo,'div','rp-song-wave');
    wave.setAttribute('aria-hidden','true');
    void fetcher('/api/gallery/images/'+encodeURIComponent(assetId)+'/waveform?bins=192',{signal:controller.signal})
      .then(r=>r.ok?r.json():null).then(data=>{
        if(!dialog.open || !Array.isArray(data?.peaks) || !data.peaks.length)return;
        const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');
        svg.setAttribute('viewBox','0 0 1000 260');
        for(const line of waveformPaths(data.peaks,1000,260,.85,18)){
          const path=doc.createElementNS(ns,'path');
          path.setAttribute('d',line.d);path.setAttribute('opacity',String(line.alpha));svg.append(path);
        }
        wave.append(svg);
        image.ontimeupdate=()=>wave.style.setProperty('--played',(100*image.currentTime/(image.duration||1))+'%');
      }).catch(()=>{});
    dialog.showModal();close.focus();return dialog;
  }
  if(video){
    image.controls=true;image.playsInline=true;image.preload='metadata';image.src=file(assetId);
    image.setAttribute('aria-label',l('저장한 영상','Saved video'));
    const names={direction:l('화면','Frame'),duration:l('길이','Duration'),sound:l('오디오','Audio')};
    const seconds=value=>Number(value.toFixed(2))+l('초','s');
    const format=(topic,value)=>value==null?'—':topic==='direction'?label(value):
      topic==='duration'?seconds(value):value?l('있음','Track'):l('없음','None');
    subtitle.textContent=review.unavailable?l('파일을 읽지 못해 확인을 보류했어요.','Could not inspect this file.'):
      l('생성 설정과 저장된 파일을 비교했어요.','Generation settings compared with the saved file.');
    for(const {topic,target,actual,state} of review.checks){
      const row=add(rows,'div','rp-line');
      add(row,'b','',names[topic]);
      add(row,'span','rp-target',format(topic,target)+' → '+format(topic,actual));
      add(row,'span','rp-'+state,label(state));
    }
    const size=review.width?l('저장본 ','Saved ')+review.width+' × '+review.height+' · ':'';
    if(job.workResult&&!review.frames)subtitle.textContent=l('제안한 화면 방향을 저장된 영상과 비교했어요.','Compared the suggested framing with the saved video.');
    else add(panel,'p','rp-note',l('길이는 한 프레임까지 차이를 허용해요. 오디오는 트랙 유무만 확인해요. 소리와 장면은 직접 재생해 보세요.',
      'Duration allows one frame of variation. Only audio track presence is checked. Play the clip to judge the sound and scene.'));
    note.textContent=job.workResult&&!review.frames?size.split(' · ')[0]:size+l('생성 설정 ','Sent ')+review.frames+l('프레임',' frames')+' · '+review.fps+' fps';
    const duration=review.checks.find(row=>row.topic==='duration');
    if(duration && Math.abs(duration.target-review.requested)>.001)
      subtitle.textContent+=' '+l('요청한 '+seconds(review.requested)+'를 모델에 맞춰 '+seconds(duration.target)+'로 보냈어요.',
        'Your '+seconds(review.requested)+' request was rounded to '+seconds(duration.target)+' for this model.');
    dialog.showModal();close.focus();return dialog;
  }
  image.alt=l('완성된 그림','Finished image');
  const actions=add(panel,'div','rp-actions');
  const pick=add(panel,'div','rp-pick');
  const scene=add(panel,'div','rp-scene');
  const message=add(panel,'div','rp-message');
  message.setAttribute('role','status');
  let draft=null, showing=false, working=false;
  const controls=[];
  function renderChecks(parent,checks) {
    parent.replaceChildren();
    for (const item of checks) {
      const row=add(parent,'div','rp-line');
      add(row,'span','',label(item.topic));
      const target=label(item.target);
      const value=Number.isFinite(item.value)?String(item.value)+(item.topic==='photoSaturation'?'%':''):'';
      add(row,'span','rp-target',target+(value?'  ·  '+value:''));
      add(row,'span','rp-'+item.state,label(item.state));
    }
  }
  async function request(action,done,extra) {
    if (working) return;
    working=true;
    for(const b of controls)b.disabled=true;
    message.textContent=action==='scene'?l('이 기기에서 장면을 살펴보고 있어요…','Checking the scene on this device…'):l('처리 중…','Working…');
    try {
      const response=await fetcher('/api/first-picture/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
        body:JSON.stringify({id:job.id,assetId,...extra}),signal:controller.signal});
      if(action==='correction-choice' && response.status===409){
        delete draft.comparison;
        paint();
        message.textContent=l('선택을 남기지 못했어요. 기록 설정을 확인하고 비교를 다시 열어 주세요.',
          'Choice not saved. Check your history settings and reopen the comparison.');
        return;
      }
      if (!response.ok) throw new Error();
      const data=await response.json();
      if (!dialog.open) return;
      message.textContent='';
      if(data.status==='busy')message.textContent=l('로컬 AI가 다른 작업 중이에요. 잠시 후 다시 시도해 주세요.','Local AI is busy. Try again shortly.');
      else if(data.status==='unavailable')message.textContent=l('이 기기에서 장면을 판단할 수 없어요. 설정에서 로컬 비전 모델을 확인해 주세요.','Could not check the scene. Check the local vision model in Settings.');
      else if(data.status==='unchanged')message.textContent=l('더 나은 보정 결과를 찾지 못해 원본을 유지했어요.','No clear improvement. The original is unchanged.');
      else done(data);
    }catch{
      if(dialog.open)message.textContent=l('처리하지 못했어요. 최신 그림과 보관함을 확인해 주세요.','Check the most recent picture and your Assets, then try again.');
    }finally{
      working=false;
      for(const b of controls)b.disabled=false;
    }
  }
  function renderPick() {
    pick.replaceChildren();
    const current=draft?.comparison;
    if(!current)return;
    const title=l('이번 그림에서 더 좋은 쪽 남기기  ·  선택 사항','Record a preference for this picture (optional)');
    add(pick,'div','rp-pick-title',title);
    const pair=add(pick,'div','rp-pick-options');
    pair.setAttribute('role','group');pair.setAttribute('aria-label',title);
    for(const [side,text] of [['original',l('원본이 좋아요','Prefer original')],['adjusted',l('보정본이 좋아요','Prefer adjusted')]]){
      const active=current.choice===side;
      const item=button(pair,'rp-action',text,()=>request('correction-choice',data=>{
        Object.assign(current,data);
        if(data.choice)showing=data.choice==='adjusted';
        paint();
        pick.querySelector('[data-side="'+side+'"]').focus();
      },{choice:active?'':side,revision:current.revision}));
      item.dataset.side=side;
      item.setAttribute('aria-pressed',String(active));
      controls.push(item);
    }
    add(pick,'p','rp-note', current.choice?
      l('AI별 기록에 남겼어요. 한 번 더 누르면 취소돼요.','In AI history. Tap the same version again to undo.') :
      l('AI별 기록에만 남고 파일은 바뀌지 않아요.','Only updates AI history. Your files stay as they are.'));
  }
  function paint() {
    const result=showing?draft.review:review;
    if(feedback){
      feedback.dataset.original=String(!showing);
      feedback.hidden=showing||!feedback.dataset.ready;
    }
    image.src=showing?draft.dataUrl:file(assetId);
    image.alt=showing?l('보정본','Adjustment'):l('원본','Original');
    title.textContent=showing?l('보정본','Adjusted image'):l('원본','Original');
    if(review.unavailable){subtitle.textContent=l('저장한 그림을 읽을 수 없어 확인을 건너뛰었어요.','The saved picture could not be measured.');return;}
    title.textContent+='  ·  '+result.width+' × '+result.height;
    const miss=result.checks.find(item=>item.state==='different');
    subtitle.textContent=miss?l(...difference[miss.actual]):l('최종 생성 문장과 화면 설정에 맞는지 확인했어요.','Checked against the final prompt and framing.');
    renderChecks(rows,result.checks);
    if(job.workResult){
      title.textContent=l('저장한 그림','Saved image')+'  ·  '+result.width+' × '+result.height;
      subtitle.textContent=l('제안한 화면 방향을 저장된 그림과 비교했어요.','Compared the suggested framing with the saved image.');
      return;
    }
    note.textContent=result.checks.length>1?l('그림 전체의 빨강과 파랑 차이, 밝기의 표준편차, 평균 채도 중 요청에 있는 항목만 비교해요.','We compare requested traits using whole-image red minus blue, brightness deviation and average saturation.'):l('방향 외에 측정할 수 있는 색 조건이 없어요.','No measurable color targets were specified.');
    actions.replaceChildren();controls.length=0;
    const hint=draft?.comparison?.choice?'':draft?.comparison?.hint;
    if(draft && result.checks.length>1)note.textContent=l('색감과 대비, 채도는 화면 전체를 기준으로 봐요.','Color, contrast and saturation reflect the whole picture.');
    if(review.canCorrect){
      const compare=button(actions,showing && hint==='original'?'rp-action is-main':'rp-action',showing?l('원본 보기','View original'):l('보정본 보기','Preview adjustment'),()=>{
        if(draft){showing=!showing;paint();}
        else void request('correction',data=>{draft=data;showing=true;paint();});
      });
      controls.push(compare);
      if(review.copyId){
        const link=add(actions,'a','rp-action',l('저장한 사본 열기','View saved copy'));link.href=file(review.copyId);link.target='_blank';link.rel='noopener';
      }else if(showing)controls.push(button(actions,hint==='original'?'rp-action':'rp-action is-main',l('사본으로 저장','Save a copy'),()=>request('save-correction',data=>{
        review.copyId=data.assetId;paint();message.textContent=l('원본을 그대로 두고 보관함에 저장했어요.','Saved to Assets. The original is unchanged.');
      })));
    }
    renderPick();
    scene.replaceChildren();
    if(showing){
      add(scene,'p','rp-note',hint==='original'?
        l('최근 비슷한 보정에서 사흘 모두 원본을 골라서, 원본 보기를 강조했어요.','You chose the original on the last three days with similar adjustments. View original is highlighted.') :
        hint==='adjusted'?l('최근 비슷한 보정에서 사흘 모두 보정본을 골랐어요. 이번 그림도 비교해 보세요.',
          'You chose the adjustment on the last three days with similar choices. Compare this picture too.') :
        l('원본의 색과 밝기만 조절했어요.','Only color and brightness were adjusted.'));
    }else if(review.scene){
      add(scene,'p','rp-note',l('로컬 AI의 장면 판단은 틀릴 수 있어요.','Scene estimates from local AI can be wrong.'));
      renderChecks(add(scene,'div',''),review.scene.checks);
    }else{
      controls.push(button(scene,'rp-action',l('로컬 AI로 장면 확인','Check scene with local AI'),()=>request('scene',data=>{review.scene=data;paint();})));
      add(scene,'p','rp-note',l('이 기기에서만 그림과 생성 문장을 비교해요.','Compares the image and prompt on this device only.'));
    }
  }
  paint();dialog.showModal();close.focus();
  return dialog;
}
