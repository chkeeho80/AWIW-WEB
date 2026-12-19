import { exampleNote } from './reminique-examples.js';
import { openRecommendedPair } from './reminique-pair-draft.js';
import { wantsImagePair } from '../shared/reminique-pair-intent.js';
import { chooseOnePicture, pictureChoiceNote } from './reminique-one-picture.js';

const preference='awiw.composer.image.reminique.pairs';
const star='awiw.reminique.star';
const basename=name=>name.split(/[\\/]/).pop().toLowerCase();

export function mountAssistantPairs({host,field,dock,context,fetcher=(...args)=>fetch(...args),L,esc,toast}) {
  const win=host.ownerDocument.defaultView,controller=new win.AbortController();
  let storage;
  try {storage=win.localStorage;} catch { /* Session only. */ }
  const read=()=>{
    const state=context(),prompt=host.querySelector(field)?.value;
    if (!state || !wantsImagePair(state.surface,prompt)) return null;
    return {...state,prompt,loras:[]};
  };
  const pairs=mountPromptPair({host,field,dock,signal:controller.signal,fetcher,storage,read,
    open:openRecommendedPair,L,esc,toast,assistant:true});
  return {...pairs,dispose:()=>controller.abort()};
}

export function mountPromptPair({host,signal,fetcher,storage,read,open,L,esc,toast,
    field='textarea[data-ci-field="prompt"]',dock=host.querySelector('.ci-v2-dock'),assistant=false}) {
  const doc=host.ownerDocument,win=doc.defaultView;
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
  label.title=L('이미지 만들기, 홈, 시나비크의 이미지 요청에 적용해요.','For image requests in Image Composer, Home and Synavique.');
  function attachOption() {
    host.querySelector('.ci-model .ci-section-heading')?.append(label);
  }
  if (!assistant) attachOption();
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
    <button type="button" class="rm-one-choose" data-rm-choose>✦ ${L('레미니크에 한 장 맡기기','Let Reminique pick for one image')} <span>›</span></button>
    <div class="ci-rm-list"></div>
    <div class="ci-rm-note"><span role="status"></span>
      <button type="button" data-rm-off>${L('모든 화면에서 끄기','Turn off everywhere')}</button>
    </div>
  </div>`;
  dock.prepend(panel);
  const show=panel.querySelector('[data-rm-show]'),details=panel.querySelector('#ci-rm-options');
  const list=panel.querySelector('.ci-rm-list'),note=panel.querySelector('[role=status]');
  const message=L('한 장 맡기기는 조합 확인 후 생성해요.','Review the pairing before allowing generation.');
  let timer,current,dismissed,composing=false,nextAt=0,notice;
  function notify(text) {
    if (toast) return toast(text);
    notice?.remove();
    const el=notice=doc.createElement('span');
    el.className='ci-rm-notice';
    el.setAttribute('role','status');
    el.textContent=text;
    dock.append(el);
    win.setTimeout(()=>el.remove(),4500);
  }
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
    catch {notify(L('이 화면에서만 설정을 바꿨어요.','This setting changed for this view only.'));}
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
    for (const el of details.querySelectorAll('[data-rm-open],[data-rm-choose]')) el.disabled=true;
    note.textContent=L('실행 환경과 파일을 확인하고 있어요…','Checking environment and files…');
    const changed=L('조합을 다시 확인할 수 없어요. 기존 작업은 그대로예요.','Could not verify this pair. Your draft is unchanged.');
    try {
      const prompt=job.work.prompt;
      const result=item ? await request(job,{text:job.text,token:item.token}) :
        await chooseOnePicture({doc,items:job.items,text:job.text,prompt,signal:job.controller.signal,L,esc,
          valid:()=>valid(job),request:(text,token)=>request(job,{text,token})});
      if (!valid(job)) return;
      if (result.status==='paused') {clear();return;}
      if (result.status==='canceled') {note.textContent=message;return;}
      if (result.status==='unavailable') {note.textContent=L('지금 실행할 수 있는 조합이 없어요.','No compatible pairing is available right now.');return;}
      if (result.status!=='ready') {note.textContent=changed;return;}
      const title=result.title||L('레미니크 · ','Reminique · ')+item.file.replace(/\.[^.]+$/,'').slice(0,120);
      const opened=await open({settings:item?{...result.settings,prompt}:result.settings,environment:result.environment,title,
        changedMessage:changed,promptAtClick:prompt,signal:job.controller.signal,approval:result.approval});
      if (current!==job) return;
      if (opened) clear();
      else note.textContent=L('작업이 끝나면 다시 눌러 주세요.','Try again when the current task finishes.');
    } catch {
      if (valid(job)) note.textContent=changed;
    } finally {
      job.checking=false;
      if (current===job) for (const el of details.querySelectorAll('[data-rm-open],[data-rm-choose]')) el.disabled=false;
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
      job.items=items;
      details.querySelector('[data-rm-choose]').disabled=false;
      const n=items.length;
      show.querySelector('span').textContent=L(`어울리는 조합 ${n}개`,`${n} suggested pair${n===1?'':'s'}`);
      note.textContent=message;
      for (const item of items) {
        const row=doc.createElement('div');
        const history=item.count?L(`함께 사용 ${item.count}회`,`Used together ${item.count}×`):L('함께 쓴 기록 없음','No shared history');
        row.innerHTML=`<small>${esc([item.family,...item.terms.slice(0,3),history,pictureChoiceNote(item,L)].filter(Boolean).join(' · '))}</small>
          <div><span>${L('모델','Model')}</span>${esc(item.base)}</div><div><span>LoRA</span>${esc(item.file)}</div>
          ${item.external?`<small>${esc(exampleNote(item.external,L))}</small>`:''}
          <button type="button" data-rm-open>${L('새 작업으로 열기','New draft')} ↗</button>`;
        row.querySelector('button').addEventListener('click',()=>use(job,item));
        list.append(row);
      }
      const reminder=dock.querySelector('.syt-reminder:not([hidden])');
      panel.style.setProperty('--ci-rm-offset',(reminder?.offsetHeight||0)+'px');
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
      if (!available() || !work || work.revision!==origin.revision || (assistant && work.id!==origin.id) ||
          work.prompt!==prompt || doc.querySelector('dialog[open]')) return;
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
  details.querySelector('[data-rm-choose]').addEventListener('click',()=>{if (current?.items) void use(current);});
  panel.querySelector('[data-rm-dismiss]').addEventListener('click',dismiss);
  panel.querySelector('[data-rm-off]').addEventListener('click',()=>{
    configure(false);
    notify(L('이미지 조합 제안을 껐어요. 이미지 만들기 → 모든 설정에서 다시 켤 수 있어요.','Pair suggestions off. Turn them back on in Image Composer → All settings.'));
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
  signal.addEventListener('abort',()=>{clear();notice?.remove();panel.remove();},{once:true});
  return {sync,attachOption,clear,canAdvise(){
    const work=read();
    return !!work && !sameWork(work,dismissed) && !composing && available();
  }};
}
