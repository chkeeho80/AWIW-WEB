import { imageEditNeedsPreparation } from './image-edit-assistance.js';
import { pictureTopics } from './reminique-picture-evaluation.js';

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
function prepareEnglish(dialog,{prompt,environment,L,signal,valid,text,manual,lesson,intentTopics=[]}) {
  const field=dialog.querySelector('[data-rm-english]');
  const retry=dialog.querySelector('[data-rm-retry]');
  const permit=dialog.querySelector('[data-rm-permit]');
  const note=dialog.querySelector('[data-rm-language]');
  const undo=dialog.querySelector('[data-rm-original]');
  const usable=value=>/[a-z]/i.test(value) && !imageEditNeedsPreparation({replacementPrompt:value});
  let translated='',original='',feedback='';
  const read=()=>!field.readOnly && usable(field.value) ? field.value.trim() : '';
  function sync() {
    permit.disabled=!read();
    retry.hidden=field.readOnly || !!field.value.trim();
    undo.hidden=field.readOnly||!original||read()!==translated;
    note.textContent=field.readOnly ? L('로컬 AI가 영어 문장을 준비하고 있어요…','Preparing the English prompt locally…') :
      permit.disabled ? L('장면을 영어로 설명해 주세요. 그림에 넣을 한글은 따옴표로 감싸 주세요.','Describe the scene in English. Put Korean lettering in quotes.') :
      feedback&&read()===translated ? feedback :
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
      if (signal.aborted || !valid()) return;
      original=feedback='';
      translated=field.value=english.trim();
      if ((!lesson?.topics?.length&&!intentTopics.length) || translated.length>4000) return;
      const check=await fetch('/api/reminique/'+(manual?'intent-pairs':'prompt-pairs'),{
        method:'POST',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(4000)]),
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
        body:JSON.stringify({text,translated})});
      if(!check.ok)return;
      const fix=await check.json();
      if(signal.aborted||!valid())return;
      const warning=pictureTopics(fix.review||[],L);
      if(warning)feedback=L(`번역에서 ${warning} 표현이 모호해요. 원하신 뜻인지 확인해 주세요.`,
        `Please check the translation of the ${warning}. It may have changed.`);
      if(fix.status!=='ready'||typeof fix.prompt!=='string'||!usable(fix.prompt)||fix.prompt.length>field.maxLength)return;
      const changes=fix.corrections||[];
      if(!changes.every(c=>intentTopics.includes(c.topic)&&translated.includes(c.from))||!fix.restored?.length)return;
      const added=fix.restored.filter(k=>!changes.some(c=>c.topic===k));
      if(!added.every(k=>lesson?.topics?.includes(k)))return;
      const updates=[];
      if(changes.length){
        const topics=pictureTopics(changes.map(c=>c.topic),L);
        const diff=changes.map(c=>c.from+' → '+c.to).join(' · ');
        updates.push(L(`요청에 맞게 ${topics} 표현을 고쳤어요. ${diff}`,`Adjusted the ${topics} to match your request. ${diff}`));
      }
      if(added.length){
        const names=pictureTopics(added,L);
        updates.push(L(`지난 번역에서 놓친 조건을 이번 요청에 맞게 보완했어요. (${names})`,`Restored details from this request after an earlier omission — ${names}.`));
      }
      feedback=[...updates,feedback].filter(Boolean).join(' ');
      original=translated;
      translated=field.value=fix.prompt;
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
  undo.addEventListener('click',event=>{
    if(!event.isTrusted||undo.hidden||!original||signal.aborted||!valid())return;
    field.value=original;
    sync();
  });
  retry.addEventListener('click',event=>{if (event.isTrusted) void prepare();});
  void prepare();
  return ()=>({value:read(),edited:read()!==translated,original:read()===translated?original:''});
}

export function pictureChoiceNote(item,L) {
  if(item.priorChoice==='repeat')return L('같은 요청에서 만든 그림을 두 장 이상 다시 고르거나 쓴 조합이에요','You picked or reused at least two results for the same request');
  if(item.priorChoice==='good')return L('같은 요청에서 도움됐다고 한 조합이에요','You found this pairing helpful on the same request');
  if(item.priorChoice==='used')return L('같은 요청에서 결과를 다시 고르거나 쓴 조합이에요','You picked or reused a result from this pairing for the same request');
  return item.byPictureChoice?L('전에 고른 그림의 색감·밝기·비율을 참고했어요','Based on color, light and proportions in your past picks'):'';
}

function pairingNote(lesson,L){
  if(!lesson?.topic)return '';
  const topic=pictureTopics([lesson.topic],L);
  if(lesson.compare)return L(`같은 요청에서 ${topic} 표현이 두 번 이상 달랐어요. 기본 모델은 그대로 두고 다른 LoRA도 살펴볼 수 있어요.`,
    `The ${topic} differed at least twice. You can compare another LoRA on the same base model.`);
  if(!lesson.change)return L(`지난 그림에서 요청과 달랐던 부분이에요. 이번에도 확인해 주세요. (${topic})`,
    `Check this detail again. It differed in the last picture — ${topic}.`);
  const change=lesson.change==='lora'?'LoRA':lesson.change==='model'?L('기본 모델','base model'):L('모델과 LoRA','model and LoRA');
  return L(`같은 요청에서 ${topic} 표현이 두 번 이상 달라서, 이 조건이 맞았던 ${change} 조합을 먼저 골랐어요.`,
    `The ${topic} differed at least twice on this request. I prioritized a pairing that matched, changing the ${change}.`);
}

function confirmPicture({doc,prompt,item,settings,environment,signal,L,esc,valid,text,manual,lesson,intentTopics,alternative,request}) {
  if (signal.aborted || doc.hidden) return Promise.resolve(false);
  const dialog=doc.createElement('dialog');
  dialog.className='rm-one-picture';
  dialog.setAttribute('aria-labelledby','rm-one-title');
  const clues=choice=>[...choice.terms.slice(0,3),...(choice.count?[L(`함께 사용 ${choice.count}회`,`Used together ${choice.count} times`)]:[]),pictureChoiceNote(choice,L)].filter(Boolean).join(' · ');
  const note=pairingNote(lesson,L);
  const korean=imageEditNeedsPreparation({replacementPrompt:prompt}) || (/[가-힣]/u.test(prompt) && !/[a-z]/i.test(prompt));
  const canCompare=alternative&&settings.loras.length===1;
  dialog.innerHTML=`<div class="rm-one-body">
    <div class="rm-one-brand"><i aria-hidden="true">✦</i> REMINIQUE</div>
    <h2 id="rm-one-title">${L('이 조합으로 한 장 만들까요?','Make one image with this pairing?')}</h2>
    <p class="rm-one-reason">${esc(clues(item))}</p>
    ${note?`<p class="rm-one-lesson">${esc(note)}</p>`:''}
    <div class="rm-one-description" tabindex="0">${esc(prompt)}</div>
    ${korean?`<div class="rm-one-language">
      <label for="rm-one-english">${L('생성용 영어 문장','English prompt')}</label>
      <button type="button" data-rm-retry hidden>${L('다시 시도','Retry')}</button>
      <button type="button" data-rm-original hidden>${L('처음 번역으로','Undo correction')}</button>
      <textarea data-rm-english id="rm-one-english" rows="3" maxlength="8000" aria-describedby="rm-one-language-note"></textarea>
      <small data-rm-language id="rm-one-language-note" role="status"></small>
    </div>`:''}
    <dl><dt>${L('기본 모델','Base model')}</dt><dd>${esc(settings.modelName)}</dd>
      ${settings.loras.map(row=>`<dt>LoRA</dt><dd><b data-rm-lora>${esc(row.name)}</b>
        <span>${L('모델','Model')} ${esc(row.strengthModel)} · CLIP ${esc(row.strengthClip)}</span></dd>`).join('')}
      <dt>${L('출력','Output')}</dt><dd>${settings.width} × ${settings.height} · PNG · ${esc(settings.recipeId)}</dd>
    </dl>
    ${canCompare?`<button type="button" data-rm-compare>${L('다른 LoRA 보기','Preview another LoRA')}</button>`:''}
    <p class="rm-one-explain">${L('이미지 만들기의 새 작업에서 한 장을 생성하고 저장해요. 이번 허용은 다음 작업에 적용되지 않아요.','Creates and saves one image in a new Image Composer work. Permission ends with this request.')}</p>
    <label class="rm-one-review"><input type="checkbox" data-rm-review checked>${L('이 기기에서 그림을 비교하고 다음 제안에 활용하기','Review locally and use the result in future suggestions')}</label>
    <footer><button type="button" data-rm-cancel autofocus>${L('취소','Cancel')}</button>
    <button type="button" data-rm-permit${korean?' disabled':''}>${L('이번 한 장만 허용','Allow one image')}</button></footer>
  </div>`;
  doc.body.append(dialog);
  const translation=new AbortController();
  let readPrompt=()=>({value:prompt,edited:false});
  return new Promise(resolve=>{
    let done=false,loading=false,selection;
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
    if(canCompare){
      const button=dialog.querySelector('[data-rm-compare]');
      const permit=dialog.querySelector('[data-rm-permit]');
      const tip=dialog.querySelector('.rm-one-lesson');
      tip.setAttribute('role','status');
      let candidate;
      button.addEventListener('click',async event=>{
        if(!event.isTrusted||loading||done||!valid())return;
        loading=button.disabled=permit.inert=true;
        try {
          tip.textContent=L('다른 LoRA 파일을 확인하고 있어요…','Checking the other LoRA…');
          candidate??=await request(text,alternative.token);
          if(done||signal.aborted||!valid())return;
          const loras=candidate?.settings?.loras;
          if(!verified(candidate)||!identical(environment,candidate.environment)||loras.length!==1||
              !identical({...settings,loras},candidate.settings)||loras[0].name===settings.loras[0].name||
              !identical({...settings.loras[0],name:loras[0].name},loras[0]))throw new Error();
          selection=selection?undefined:{item:alternative,settings:candidate.settings};
          dialog.querySelector('[data-rm-lora]').textContent=(selection?.settings||settings).loras[0].name;
          dialog.querySelector('.rm-one-reason').textContent=clues(selection?.item||item);
          tip.textContent=selection?L('이 요청에서 아직 비교하지 않은 LoRA예요. 허용하면 이 조합으로 한 장만 만들어요.',
            'This LoRA is untested for this request. Approval creates just one image with it.'):note;
          button.textContent=selection?L('처음 LoRA로','Restore first LoRA'):L('다른 LoRA 보기','Preview another LoRA');
        } catch {
          tip.textContent=L('다른 LoRA를 확인하지 못해 처음 조합을 유지했어요.','Could not verify the alternative. Kept the first pairing.');
          button.hidden=true;
        } finally {loading=button.disabled=permit.inert=false;}
      });
    }
    dialog.querySelector('[data-rm-permit]').addEventListener('click',event=>{
      if (event.isTrusted && !loading && !event.currentTarget?.disabled && dialog.open && !doc.hidden && !signal.aborted) {
        const {value,edited}=readPrompt();
        if (value) finish({value,edited,selection,review:!!dialog.querySelector('[data-rm-review]')?.checked});
      }
    });
    try {
      dialog.showModal();
      if (korean) readPrompt=prepareEnglish(dialog,{prompt,environment,L,valid,text,manual,lesson,intentTopics,signal:translation.signal});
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
    const {environment,lesson,intentTopics}=result;
    const alternative=lesson?.compare&&items.find(other=>other.token===lesson.compare);
    const decision=await confirmPicture({doc,prompt,item,settings:result.settings,environment,signal,L,esc,valid,text,manual,lesson,intentTopics,alternative,request});
    if (!decision || signal.aborted || !valid()) return canceled;
    const {value:approvedPrompt,edited,review,original}=decision;
    const {settings,item:chosen}=decision.selection||{settings:result.settings,item};
    const approval={};
    permissions.set(approval,structuredClone({settings,environment,text,prompt:approvedPrompt,edited,review,original,manual,token:chosen.token,until:Date.now()+45000}));
    return {status:'ready',settings:{...settings,prompt:approvedPrompt},environment,approval,
      title:L('레미니크 · ','Reminique · ')+chosen.file.replace(/\.[^.]+$/,'').slice(0,120)};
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
          ...(grant.review?{review:{prompt:grant.prompt,edited:grant.edited,...(grant.original?{original:grant.original}:{})}}:{})})});
      if (!response.ok) return false;
      const result=await response.json();
      const valid=!signal.aborted && alive(grant) && allowed() && verified(result) &&
        identical(grant.settings,result.settings) && identical(grant.environment,result.environment);
      if(valid&&grant.review)reviewTicket=result.reviewTicket;
      return valid;
    },
  };
}
