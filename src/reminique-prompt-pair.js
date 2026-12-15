const preference='awiw.composer.image.reminique.pairs';
const star='awiw.reminique.star';
const field='textarea[data-ci-field="prompt"]';
const basename=name=>name.split(/[\\/]/).pop().toLowerCase();

export function mountPromptPair({host,signal,fetcher,storage,read,open,L,esc,toast}) {
  const doc=host.ownerDocument,win=doc.defaultView,dock=host.querySelector('.ci-v2-dock');
  if (!dock) return;
  function enabled() {
    try {return storage?.getItem(preference)!=='off';} catch {return true;}
  }
  function available() {
    if (signal.aborted || doc.hidden || !toggle.checked) return false;
    try {return !JSON.parse(storage?.getItem(star)||'{}')?.hidden;} catch {return false;}
  }
  const label=doc.createElement('label');
  label.className='ci-rm-option';
  label.innerHTML=`<input type="checkbox" data-rm-suggest>${L('레미니크 조합 자동 제안','Suggest pairs with Reminique')}`;
  function attachOption() {
    host.querySelector('.ci-model .ci-section-heading')?.append(label);
  }
  attachOption();
  const toggle=label.querySelector('input');
  toggle.checked=enabled();

  const panel=doc.createElement('aside');
  panel.hidden=true;
  panel.className='ci-rm-pair';
  panel.innerHTML=`<div class="ci-rm-head">
    <button type="button" data-rm-show aria-expanded="false" aria-controls="ci-rm-options">
      <i aria-hidden="true"></i>${L('레미니크','Reminique')}<span aria-live="polite"></span><b aria-hidden="true">⌃</b>
    </button>
    <button type="button" data-rm-dismiss aria-label="${L('이번 작업에서 제안 숨기기','Hide suggestions for this work')}">×</button>
  </div>
  <div id="ci-rm-options" hidden>
    <div class="ci-rm-list"></div>
    <div class="ci-rm-note"><span role="status"></span>
      <button type="button" data-rm-off>${L('자동 제안 끄기','Turn off suggestions')}</button>
    </div>
  </div>`;
  dock.prepend(panel);
  const show=panel.querySelector('[data-rm-show]'),details=panel.querySelector('#ci-rm-options');
  const list=panel.querySelector('.ci-rm-list'),note=panel.querySelector('[role=status]');
  const message=L('입력한 문장과 조합만 새 작업에 담아요.','Only your prompt and this pair go into the new draft.');
  let timer,current,dismissed,composing=false,nextAt=0;
  function expand(value) {
    details.hidden=!value;
    show.setAttribute('aria-expanded',String(value));
    panel.classList.toggle('is-open',value);
  }
  function clear() {
    win.clearTimeout(timer);
    current?.controller.abort();
    current=null;
    panel.hidden=true;
    expand(false);
    list.replaceChildren();
    show.querySelector('span').textContent='';
    note.textContent='';
  }
  const sameWork=(a,b)=>a && b && a.id===b.id && a.revision===b.revision;
  function valid(job) {
    if (current!==job || !available()) return false;
    const live=read();
    return sameWork(live,job.work) && live.prompt===job.work.prompt &&
      live.modelName===job.work.modelName && JSON.stringify(live.loras)===JSON.stringify(job.work.loras);
  }
  function sync() {
    if (current && !valid(current)) clear();
  }
  function configure(value) {
    toggle.checked=value;
    clear();
    dismissed=null;
    try {storage?.setItem(preference,value?'on':'off');}
    catch {toast(L('이 화면에서만 설정을 바꿨어요.','This setting changed for this view only.'));}
  }
  async function request(job,body) {
    const response=await fetcher('/api/reminique/prompt-pairs',{method:'POST',cache:'no-store',signal:job.controller.signal,
      headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)});
    if (!response.ok) throw new Error('Unavailable');
    return response.json();
  }
  async function use(job,item) {
    if (!valid(job) || job.checking) return;
    job.checking=true;
    for (const el of list.querySelectorAll('button')) el.disabled=true;
    note.textContent=L('실행 환경과 파일을 확인하고 있어요…','Checking environment and files…');
    const changed=L('조합을 다시 확인할 수 없어요. 기존 작업은 그대로예요.','Could not verify this pair. Your draft is unchanged.');
    try {
      const result=await request(job,{text:job.text,token:item.token});
      if (!valid(job)) return;
      if (result.status==='paused') {clear();return;}
      if (result.status!=='ready') {note.textContent=changed;return;}
      const title=L('레미니크 · ','Reminique · ')+item.file.replace(/\.[^.]+$/,'').slice(0,120);
      const prompt=job.work.prompt;
      if (open({settings:{...result.settings,prompt},environment:result.environment,title,changedMessage:changed,promptAtClick:prompt})) clear();
      else note.textContent=L('작업이 끝나면 다시 눌러 주세요.','Try again when the current task finishes.');
    } catch {
      if (valid(job)) note.textContent=changed;
    } finally {
      job.checking=false;
      if (current===job) for (const el of list.querySelectorAll('button')) el.disabled=false;
    }
  }
  async function suggest(job) {
    if (!valid(job)) return;
    try {
      // Check the local permission first without sending any prompt text.
      const permission=await request(job,{});
      if (!valid(job) || permission.status!=='allowed') return;
      nextAt=Date.now()+(permission.pace==='active'?3500:8000);
      const result=await request(job,{text:job.text});
      if (!valid(job) || result.status!=='ready') return;
      const items=result.items.filter(row=>basename(job.work.modelName||'')!==basename(row.base) ||
        !job.work.loras.some(name=>basename(name)===basename(row.file)));
      if (!items.length) return;
      const n=items.length;
      show.querySelector('span').textContent=L(`어울리는 조합 ${n}개`,`${n} suggested pair${n===1?'':'s'}`);
      note.textContent=message;
      for (const item of items) {
        const row=doc.createElement('div');
        const history=item.count?L(`함께 사용 ${item.count}회`,`Used together ${item.count}×`):L('함께 쓴 기록 없음','No shared history');
        row.innerHTML=`<small>${esc([item.family,...item.terms.slice(0,3),history].filter(Boolean).join(' · '))}</small>
          <div><span>${L('모델','Model')}</span>${esc(item.base)}</div><div><span>LoRA</span>${esc(item.file)}</div>
          <button type="button" data-rm-open>${L('새 작업으로 열기','New draft')} ↗</button>`;
        row.querySelector('button').addEventListener('click',()=>use(job,item));
        list.append(row);
      }
      panel.hidden=false;
    } catch { /* An optional suggestion must never interrupt typing. */ }
    finally {if (current===job && panel.hidden) clear();}
  }
  function schedule(event) {
    if (!event.target.matches?.(field)) return;
    clear();
    if (composing || event.isComposing || !available()) return;
    const origin=read();
    if (!origin || sameWork(origin,dismissed)) return;
    const prompt=event.target.value;
    const text=prompt.trim().replace(/\s+/g,' ');
    if (text.length<2 || text.length>2000 || !/[\p{L}\p{N}]/u.test(text) || /<[|_]|<embedding>|[\p{Cc}\p{Cf}]/u.test(text)) return;
    // Let the composer's delegated input handler finish saving the new value.
    timer=win.setTimeout(()=>{
      const work=read();
      if (!available() || !work || work.revision!==origin.revision || work.prompt!==prompt || doc.querySelector('dialog[open]')) return;
      current={work,text,controller:new win.AbortController()};
      void suggest(current);
    },Math.max(1800,nextAt-Date.now()));
  }
  function dismiss() {
    dismissed=current?.work;
    clear();
    host.querySelector(field)?.focus({preventScroll:true});
  }
  show.addEventListener('click',()=>expand(details.hidden));
  panel.querySelector('[data-rm-dismiss]').addEventListener('click',dismiss);
  panel.querySelector('[data-rm-off]').addEventListener('click',()=>{
    configure(false);
    toast(L('자동 제안을 껐어요. 모든 설정의 이미지 모델에서 다시 켤 수 있어요.','Suggestions off. Turn them back on under All settings → Image model.'));
    host.querySelector(field)?.focus({preventScroll:true});
  });
  toggle.addEventListener('change',()=>configure(toggle.checked));
  host.addEventListener('keydown',event=>{
    if (panel.hidden || event.key!=='Escape' || event.isComposing || composing ||
        !(panel.contains(event.target)||event.target.matches?.(field))) return;
    event.preventDefault();
    if (details.hidden) dismiss();
    else {expand(false);show.focus({preventScroll:true});}
  },{signal});
  host.addEventListener('compositionstart',event=>{
    if (event.target.matches?.(field)) {composing=true;clear();}
  },{signal});
  host.addEventListener('compositionend',event=>{
    if (event.target.matches?.(field)) {composing=false;schedule(event);}
  },{signal});
  host.addEventListener('input',schedule,{signal});
  doc.addEventListener('visibilitychange',()=>{if (doc.hidden) clear();},{signal});
  win.addEventListener('storage',event=>{
    if (event.key===preference || event.key===null) toggle.checked=enabled();
    sync();
  },{signal});
  signal.addEventListener('abort',clear,{once:true});
  return {sync,attachOption};
}
