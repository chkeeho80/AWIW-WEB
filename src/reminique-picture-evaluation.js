// A review key cannot create another image. Keep only recent output
// references here, never the description, answer, image or creation grant.
const storageKey='awiw.reminique.pictureReviews';
const pending=new Map();
const key=(env,id)=>JSON.stringify([env,id]);
export function pictureTopics(keys,L){
  const names={time:L('시간대','time of day'),weather:L('날씨','weather'),place:L('장소','setting'),
    style:L('화풍','style'),object:L('사물','object'),subject:L('대상','subject'),setting:L('장소','setting')};
  return keys.map(k=>names[k]).filter(Boolean).join(' · ');
}

function explanation({reason,missing},L){
  if(reason==='ambiguous')return L('영어 문장이 요청과 같은 뜻인지 확실하지 않아 조합에 대한 판단은 보류했어요.',
    'The translation is ambiguous, so I skipped judging this pairing.');
  if(reason==='untranslated')return L('생성 문장에 번역되지 않은 한글이 남아 있어요. 이 결과로 모델이나 LoRA 순서를 바꾸지 않아요.',
    'Some Korean text remained untranslated. This result won’t affect model or LoRA ranking.');
  if(reason==='translation'){
    const names=pictureTopics(missing,L);
    return L(`영어 문장에서 ${names} 표현을 찾지 못했어요. 같은 요청을 번역할 때 다시 확인할게요.`,
      `Possibly missing from the English prompt — ${names}. I’ll check the next translation of this request.`);
  }
  if(reason==='scene')return L('그림 속 대상이나 장소가 요청과 달라 보여요. 한 장만으로는 모델과 LoRA 중 무엇이 영향을 줬는지 알 수 없어요.',
    'The subject or setting looks different. One picture cannot tell us whether the model or LoRA contributed.');
  if(reason==='size')return L('저장된 크기가 요청과 달라서 이 결과는 다음 추천에 쓰지 않아요.','The saved dimensions differ. This result won’t affect recommendations.');
  if(reason==='weather')return L('그림 속 날씨가 달라 보여요. 이 차이만으로 조합 순서를 바꾸지 않아요.','The weather looks different. This alone won’t change the pairing order.');
  if(reason==='color')return L('측정한 색감이 요청과 달라요. 이 차이만으로 조합 순서를 바꾸지 않아요.','The measured colors differ. This alone won’t change the pairing order.');
  if(reason==='incomplete')return L('장면을 확인하지 못해 조합에 대한 판단은 보류했어요.','The scene check was incomplete, so I skipped judging this pairing.');
}
function recent(storage){
  try {
    const rows=JSON.parse(storage?.getItem(storageKey)||'[]');
    return Array.isArray(rows)?rows.filter(r=>r?.until>Date.now()&&typeof r.ticket==='string').slice(-64):[];
  } catch {return [];}
}

export function rememberPictureReview(storage,environmentId,promptId,ticket){
  if(!ticket||!environmentId||!promptId)return;
  const run=key(environmentId,promptId);
  const rows=recent(storage).filter(r=>r.run!==run);
  rows.push({run,ticket,until:Date.now()+90*86400000});
  try {storage?.setItem(storageKey,JSON.stringify(rows.slice(-64)));} catch { /* Saving the image takes priority. */ }
}

function details(button,report,L,feedback,respond){
  const doc=button.ownerDocument,dialog=doc.createElement('dialog');
  dialog.className='rm-one-picture rm-picture-report';
  dialog.setAttribute('aria-labelledby','rm-report-title');
  const add=(parent,tag,text,cls)=>{
    const el=doc.createElement(tag);
    if(cls)el.className=cls;
    if(text)el.textContent=text;
    parent.append(el);
    return el;
  };
  const box=add(dialog,'div','','rm-one-body');
  add(box,'div','✦  REMINIQUE','rm-one-brand');
  add(box,'h2',L('요청과 그림 비교','Picture review')).id='rm-report-title';
  add(box,'p',report.edited?L('직접 수정한 영어 문장을 기준으로 봤어요.','Compared with your edited English prompt.'):
    L('처음 부탁한 내용을 기준으로 봤어요.','Compared with your original request.'),'rm-one-reason');
  const rows=add(box,'dl');
  function row(label,value,state){
    add(rows,'dt',label);
    add(rows,'dd',value).dataset.state=state||'';
  }
  const verdict=state=>state==='match'?L('일치','Match'):state==='different'?L('다름','Different'):L('판단 보류','Uncertain');
  const requested=report.size==='different'?report.requestedWidth+' × '+report.requestedHeight+' → ':'';
  row(L('해상도','Resolution'),requested+report.width+' × '+report.height+' · '+verdict(report.size),report.size);
  const topics={imageShape:L('화면 방향','Orientation'),subject:L('대상','Subject'),setting:L('장소','Setting'),
    weather:L('날씨','Weather'),photoTemperature:L('색온도','Temperature'),photoContrast:L('대비','Contrast'),photoSaturation:L('채도','Saturation')};
  for(const {topic,state} of report.checks)if(topics[topic])row(topics[topic],verdict(state),state);
  if(report.scene!=='ready')row(L('장면','Scene'),report.scene==='truncated'?L('답변이 잘려 판단 보류','Incomplete response'):
    report.scene==='busy'?L('로컬 AI 사용 중','Local AI busy'):L('확인하지 못했어요','Unavailable'));
  if(Number.isFinite(report.similarity))row(L('문장과 그림의 유사도','Text–image similarity'),report.similarity.toFixed(3)+' · WeMM');
  const why=report.diagnosis&&explanation(report.diagnosis,L);
  if(why)add(box,'p',why,'rm-one-lesson');
  add(box,'p',(Number.isFinite(report.similarity)?L('유사도는 같은 요청의 그림끼리 비교할 때 참고해 주세요. ','Compare similarity only across pictures for the same request. '):'')+
    L('AI의 장면 판단은 틀릴 수 있어요. 이 비교로 취향을 정하지 않아요.','AI scene checks can be wrong. This review does not decide your preferences.'),'rm-one-explain');
  if(feedback){
    const title=add(box,'p',L('이 조합 추천이 도움됐나요?','Was this pairing helpful?'),'rm-one-reason');
    title.id='rm-pair-question';
    const group=add(box,'div','','rm-pair-feedback');
    group.setAttribute('role','group');
    group.setAttribute('aria-labelledby',title.id);
    const hint=add(box,'p','','rm-one-explain');
    hint.setAttribute('role','status');
    const render=()=>{
      for(const b of group.children)b.setAttribute('aria-pressed',String(b.dataset.vote===feedback.vote));
      hint.textContent=feedback.vote==='poor'?
        L('같은 요청에서는 이 조합을 취향으로 우선하지 않아요. 다시 누르면 취소해요.',
          'No preference boost for this pairing on the same request. Press again to undo.'):
        feedback.vote==='good'?L('같은 요청에 참고할게요. 다시 누르면 취소해요.',
          'Saved for the same request. Press again to undo.'):
        L('선택 사항이에요. 이 요청과 같은 모델·LoRA에만 참고해요.',
          'Optional. Applies only to this request and these model and LoRA versions.');
    };
    for(const [value,label] of [['good',L('도움됐어요','Helpful')],['poor',L('아쉬웠어요','Not helpful')]]){
      const b=add(group,'button',label);
      b.type='button';
      b.dataset.vote=value;
      b.onclick=async()=>{
        for(const btn of group.children)btn.disabled=true;
        try{
          const response=await respond({vote:feedback.vote===value?'':value,version:feedback.version});
          if(!response?.feedback)throw Error();
          Object.assign(feedback,response.feedback);
          render();
          for(const btn of group.children)btn.disabled=false;
        }catch{
          hint.textContent=L('의견을 확인할 수 없어요. 결과를 다시 열어 주세요.',
            'Could not verify feedback. Reopen the result to check.');
        }
      };
    }
    render();
  }
  const close=add(add(box,'footer'),'button',L('닫기','Close'));
  close.type='button';
  close.onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  doc.body.append(dialog);
  dialog.showModal();
}

export function showPictureReview({slot,job,environmentId,file,storage,fetcher,ko,signal}){
  const header=slot.querySelector('.ci-result-header');
  if(!header)return;
  const old=header.querySelector('[data-rm-report]');
  const promptId=job?.promptId,index=file&&job.files.indexOf(file);
  const run=key(environmentId,promptId);
  const receipt=job?.status==='complete'&&file&&index>=0&&recent(storage).find(r=>r.run===run);
  if(!receipt){old?.remove();return;}
  const id=key(receipt.ticket,index);
  if(old?.dataset.rmReport===id)return;
  old?.remove();
  const L=(a,b)=>ko?a:b;
  const button=header.ownerDocument.createElement('button');
  button.type='button';
  button.className='rm-picture-summary';
  button.dataset.rmReport=id;
  button.setAttribute('aria-live','polite');
  header.append(button);
  const current=()=>button.isConnected&&!signal.aborted&&button.dataset.rmReport===id;
  async function read(reaction){
    // A background refresh can replace the launcher while the same review
    // stays open. The ticket and file, not that DOM node, identify the vote.
    if(reaction&&signal.aborted)return;
    const response=await fetcher('/api/reminique/picture-evaluation',{method:'POST',cache:'no-store',
      headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
      body:JSON.stringify({ticket:receipt.ticket,environmentId,promptId,index,reaction})});
    if(!response.ok)throw Error();
    return response.json();
  }
  async function refresh(attempt=0){
    if(!current())return;
    button.disabled=true;
    button.textContent='✦ '+L('레미가 그림을 살펴보고 있어요','Reviewing picture…');
    let result;
    try {
      if(!pending.has(id))pending.set(id,read().finally(()=>pending.delete(id)));
      result=await pending.get(id);
    } catch {result={status:'busy'};}
    if(!current())return;
    if(result.status==='busy'){
      if(attempt<5){
        button.textContent='✦ '+L('레미 · 확인 대기 중','Reminique · Waiting');
        setTimeout(()=>refresh(attempt+1),Math.min(15000,2000*2**attempt));
        return;
      }
      button.disabled=false;
      button.textContent='✦ '+L('그림 다시 확인','Retry review');
      button.onclick=()=>refresh();
      return;
    }
    if(result.status!=='ready'){button.remove();return;}
    const report=result.report;
    const differs=['translation','untranslated'].includes(report.diagnosis?.reason)||report.size==='different'||report.checks.some(c=>c.state==='different');
    button.disabled=false;
    button.textContent='✦ '+L('레미 · ','Reminique · ')+(differs?L('요청과 다른 부분 보기','See differences'):
      report.scene==='ready'?L('그림 비교 보기','View review'):L('측정 결과 보기','View measurements'));
    button.setAttribute('aria-haspopup','dialog');
    button.onclick=async()=>{
      if(!result.feedback)return details(button,report,L);
      button.disabled=true;
      let latest;
      try {latest=await read();} catch { /* Retry below. */ }
      if(!current())return;
      button.disabled=false;
      if(latest?.status==='ready')details(button,latest.report,L,latest.feedback,read);
      else void refresh();
    };
  }
  void refresh();
}
