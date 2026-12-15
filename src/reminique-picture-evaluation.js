// A review key cannot create another image. Keep only recent output
// references here, never the description, answer, image or creation grant.
const storageKey='awiw.reminique.pictureReviews';
const pending=new Map();
const key=(env,id)=>JSON.stringify([env,id]);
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

function details(button,report,L){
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
  add(box,'p',(Number.isFinite(report.similarity)?L('유사도는 같은 요청의 그림끼리 비교할 때 참고해 주세요. ','Compare similarity only across pictures for the same request. '):'')+
    L('AI의 장면 판단은 틀릴 수 있어요. 이 비교로 취향을 정하지 않아요.','AI scene checks can be wrong. This review does not decide your preferences.'),'rm-one-explain');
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
  async function read(){
    const response=await fetcher('/api/reminique/picture-evaluation',{method:'POST',cache:'no-store',
      headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
      body:JSON.stringify({ticket:receipt.ticket,environmentId,promptId,index})});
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
    const differs=report.size==='different'||report.checks.some(c=>c.state==='different');
    button.disabled=false;
    button.textContent='✦ '+L('레미 · ','Reminique · ')+(differs?L('요청과 다른 부분 보기','See differences'):
      report.scene==='ready'?L('그림 비교 보기','View review'):L('측정 결과 보기','View measurements'));
    button.setAttribute('aria-haspopup','dialog');
    button.onclick=()=>details(button,report,L);
  }
  void refresh();
}
