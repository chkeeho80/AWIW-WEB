import { imageEditNeedsPreparation } from './image-edit-assistance.js';

// A permission exists only between an explicit modal confirmation and admission
// of that exact draft. The key cannot survive JSON, history or a page reload.
const permissions=new WeakMap();
const identical=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const alive=(grant)=>Date.now()<grant.until;
const verified=result=>result?.status==='ready' && result.environment?.environmentId &&
  result.settings?.modelName && result.settings.loras?.length && result.settings.recipeId &&
  Number.isInteger(result.settings.width) && Number.isInteger(result.settings.height);

// The same local CPU assistant used for whole-image descriptions. No image,
// asset metadata, chat context or model names are sent for translation.
function prepareEnglish(dialog,{prompt,environment,L,signal,valid}) {
  const field=dialog.querySelector('[data-rm-english]');
  const retry=dialog.querySelector('[data-rm-retry]');
  const permit=dialog.querySelector('[data-rm-permit]');
  const note=dialog.querySelector('[data-rm-language]');
  const usable=value=>/[a-z]/i.test(value) && !imageEditNeedsPreparation({replacementPrompt:value});
  let translated='';
  const read=()=>!field.readOnly && usable(field.value) ? field.value.trim() : '';
  function sync() {
    permit.disabled=!read();
    retry.hidden=field.readOnly || !!field.value.trim();
    note.textContent=field.readOnly ? L('로컬 AI가 영어 문장을 준비하고 있어요…','Preparing the English prompt locally…') :
      permit.disabled ? L('장면을 영어로 설명해 주세요. 그림에 넣을 한글은 따옴표로 감싸 주세요.','Describe the scene in English. Put Korean lettering in quotes.') :
        L('이 문장으로 생성해요. 원하는 대로 수정할 수 있어요.','This prompt will be used for generation. You can edit it here.');
  }
  async function prepare() {
    if (field.readOnly || field.value.trim() || signal.aborted || !valid()) return;
    field.readOnly=true;
    sync();
    try {
      const url='/api/comfy/environments/'+encodeURIComponent(environment.environmentId)+'/image/edit/prompt-assist/prepare';
      const response=await fetch(url,{method:'POST',signal,cache:'no-store',
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
        body:JSON.stringify({mode:'auto',engine:'native-inpaint',generationMode:'guided',
          operation:'modify',replacementPrompt:prompt,scenePrompt:''})});
      if (!response.ok) throw new Error();
      const result=await response.json();
      const english=result.prepared?.replacementPrompt;
      if (result.method!=='local-ai' || result.original?.replacementPrompt!==prompt ||
          typeof english!=='string' || !usable(english) || english.length>field.maxLength) throw new Error();
      if (!signal.aborted && valid()) translated=field.value=english.trim();
    } catch { /* Keep the original and offer manual input. */ }
    finally {
      if (!signal.aborted) {
        field.readOnly=false;
        sync();
        if (!field.value) note.textContent=L('영어 문장을 준비하지 못했어요. 다시 시도하거나 직접 입력해 주세요.','Could not prepare the English prompt. Retry or enter it here.');
      }
    }
  }
  field.addEventListener('input',sync);
  retry.addEventListener('click',event=>{if (event.isTrusted) void prepare();});
  void prepare();
  return ()=>({value:read(),edited:read()!==translated});
}

function confirmPicture({doc,prompt,item,settings,environment,signal,L,esc,valid}) {
  if (signal.aborted || doc.hidden) return Promise.resolve(false);
  const dialog=doc.createElement('dialog');
  dialog.className='rm-one-picture';
  dialog.setAttribute('aria-labelledby','rm-one-title');
  const clues=[...item.terms.slice(0,3)];
  const korean=imageEditNeedsPreparation({replacementPrompt:prompt}) || (/[가-힣]/u.test(prompt) && !/[a-z]/i.test(prompt));
  if (item.count) clues.push(L(`함께 사용 ${item.count}회`,`Used together ${item.count} times`));
  dialog.innerHTML=`<div class="rm-one-body">
    <div class="rm-one-brand"><i aria-hidden="true">✦</i> REMINIQUE</div>
    <h2 id="rm-one-title">${L('이 조합으로 한 장 만들까요?','Make one image with this pairing?')}</h2>
    <p class="rm-one-reason">${esc(clues.join(' · '))}</p>
    <div class="rm-one-description" tabindex="0">${esc(prompt)}</div>
    ${korean?`<div class="rm-one-language">
      <label for="rm-one-english">${L('생성용 영어 문장','English prompt')}</label>
      <button type="button" data-rm-retry hidden>${L('다시 시도','Retry')}</button>
      <textarea data-rm-english id="rm-one-english" rows="3" maxlength="8000" aria-describedby="rm-one-language-note"></textarea>
      <small data-rm-language id="rm-one-language-note" role="status"></small>
    </div>`:''}
    <dl><dt>${L('기본 모델','Base model')}</dt><dd>${esc(settings.modelName)}</dd>
      ${settings.loras.map(row=>`<dt>LoRA</dt><dd>${esc(row.name)}
        <span>${L('모델','Model')} ${esc(row.strengthModel)} · CLIP ${esc(row.strengthClip)}</span></dd>`).join('')}
      <dt>${L('출력','Output')}</dt><dd>${settings.width} × ${settings.height} · PNG · ${esc(settings.recipeId)}</dd>
    </dl>
    <p class="rm-one-explain">${L('이미지 만들기의 새 작업에서 한 장을 생성하고 저장해요. 이번 허용은 다음 작업에 적용되지 않아요.','Creates and saves one image in a new Image Composer work. Permission ends with this request.')}</p>
    <label class="rm-one-review"><input type="checkbox" data-rm-review checked>${L('저장 후 이 기기에서 요청과 그림 비교하기','Compare this picture to my request locally after saving')}</label>
    <footer><button type="button" data-rm-cancel autofocus>${L('취소','Cancel')}</button>
    <button type="button" data-rm-permit${korean?' disabled':''}>${L('이번 한 장만 허용','Allow one image')}</button></footer>
  </div>`;
  doc.body.append(dialog);
  const translation=new AbortController();
  let readPrompt=()=>({value:prompt,edited:false});
  return new Promise(resolve=>{
    let done=false;
    const finish=accepted=>{
      if (done) return;
      done=true;
      translation.abort();
      signal.removeEventListener('abort',cancel);
      doc.removeEventListener('visibilitychange',hide);
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(accepted);
    };
    const cancel=()=>finish(false);
    const hide=()=>{if (doc.hidden) cancel();};
    signal.addEventListener('abort',cancel,{once:true});
    doc.addEventListener('visibilitychange',hide);
    dialog.addEventListener('cancel',cancel);
    dialog.addEventListener('close',cancel);
    dialog.querySelector('[data-rm-cancel]').addEventListener('click',cancel);
    dialog.querySelector('[data-rm-permit]').addEventListener('click',event=>{
      if (event.isTrusted && !event.currentTarget?.disabled && dialog.open && !doc.hidden && !signal.aborted) {
        const {value,edited}=readPrompt();
        if (value) finish({value,edited,review:!!dialog.querySelector('[data-rm-review]')?.checked});
      }
    });
    try {
      dialog.showModal();
      if (korean) readPrompt=prepareEnglish(dialog,{prompt,environment,L,valid,signal:translation.signal});
    } catch {cancel();}
  });
}

export async function chooseOnePicture({doc,items,text,prompt,signal,L,esc,valid,request,manual=false}) {
  // Fallback is allowed while choosing. Never replace anything after review.
  const canceled={status:'canceled'};
  for (const item of items.slice(0,3)) {
    if (signal.aborted || !valid()) return canceled;
    const result=await request(text,item.token);
    if (signal.aborted || !valid()) return canceled;
    if (!verified(result)) {
      if (['base','lora','components','catalog'].includes(result?.status)) continue;
      return {status:result?.status==='paused'?'paused':'changed'};
    }
    const {settings,environment}=result;
    const decision=await confirmPicture({doc,prompt,item,settings,environment,signal,L,esc,valid});
    if (!decision || signal.aborted || !valid()) return canceled;
    const {value:approvedPrompt,edited,review}=decision;
    const approval={};
    permissions.set(approval,structuredClone({settings,environment,text,prompt:approvedPrompt,edited,review,manual,token:item.token,until:Date.now()+45000}));
    return {status:'ready',settings:{...settings,prompt:approvedPrompt},environment,approval,
      title:L('레미니크 · ','Reminique · ')+item.file.replace(/\.[^.]+$/,'').slice(0,120)};
  }
  return {status:'unavailable'};
}

export function takeOnePicture({approval,settings,environment}) {
  const grant=permissions.get(approval);
  permissions.delete(approval);
  if (!grant || !alive(grant) || !identical(environment,grant.environment) ||
      !identical(settings,{...grant.settings,prompt:grant.prompt})) return null;
  let checked=false,reviewTicket;
  return {
    current:()=>alive(grant),
    get reviewTicket(){return reviewTicket;},
    async recheck(fetcher,signal,storage) {
      if (checked || signal.aborted || !alive(grant)) return false;
      checked=true;
      const allowed=()=>{
        if (grant.manual) return true;
        try {
          return storage?.getItem('awiw.composer.image.reminique.pairs')!=='off' &&
            !JSON.parse(storage?.getItem('awiw.reminique.star')||'{}')?.hidden;
        } catch {return false;}
      };
      if (!allowed()) return false;
      const endpoint=grant.manual?'intent-pairs':'prompt-pairs';
      const response=await fetcher('/api/reminique/'+endpoint,{method:'POST',signal,cache:'no-store',
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
        body:JSON.stringify({text:grant.text,token:grant.token,
          ...(grant.review?{review:{prompt:grant.prompt,edited:grant.edited}}:{})})});
      if (!response.ok) return false;
      const result=await response.json();
      const valid=!signal.aborted && alive(grant) && allowed() && verified(result) &&
        identical(grant.settings,result.settings) && identical(grant.environment,result.environment);
      if(valid&&grant.review)reviewTicket=result.reviewTicket;
      return valid;
    },
  };
}
