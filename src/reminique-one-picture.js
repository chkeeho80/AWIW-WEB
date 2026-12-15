// A permission exists only between an explicit modal confirmation and admission
// of that exact draft. The key cannot survive JSON, history or a page reload.
const permissions=new WeakMap();
const identical=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const alive=(grant)=>Date.now()<grant.until;
const verified=result=>result?.status==='ready' && result.environment?.environmentId &&
  result.settings?.modelName && result.settings.loras?.length && result.settings.recipeId &&
  Number.isInteger(result.settings.width) && Number.isInteger(result.settings.height);

function confirmPicture({doc,prompt,item,settings,signal,L,esc}) {
  if (signal.aborted || doc.hidden) return Promise.resolve(false);
  const dialog=doc.createElement('dialog');
  dialog.className='rm-one-picture';
  dialog.setAttribute('aria-labelledby','rm-one-title');
  const clues=[...item.terms.slice(0,3)];
  if (item.count) clues.push(L(`함께 사용 ${item.count}회`,`Used together ${item.count} times`));
  dialog.innerHTML=`<div class="rm-one-body">
    <div class="rm-one-brand"><i aria-hidden="true">✦</i> REMINIQUE</div>
    <h2 id="rm-one-title">${L('이 조합으로 한 장 만들까요?','Make one image with this pairing?')}</h2>
    <p class="rm-one-reason">${esc(clues.join(' · '))}</p>
    <div class="rm-one-description" tabindex="0">${esc(prompt)}</div>
    <dl><dt>${L('기본 모델','Base model')}</dt><dd>${esc(settings.modelName)}</dd>
      ${settings.loras.map(row=>`<dt>LoRA</dt><dd>${esc(row.name)}
        <span>${L('모델','Model')} ${esc(row.strengthModel)} · CLIP ${esc(row.strengthClip)}</span></dd>`).join('')}
      <dt>${L('출력','Output')}</dt><dd>${settings.width} × ${settings.height} · PNG · ${esc(settings.recipeId)}</dd>
    </dl>
    <p class="rm-one-explain">${L('이미지 만들기의 새 작업에서 한 장을 생성하고 저장해요. 이번 허용은 다음 작업에 적용되지 않아요.','Creates and saves one image in a new Image Composer work. Permission ends with this request.')}</p>
    <footer><button type="button" data-rm-cancel autofocus>${L('취소','Cancel')}</button>
    <button type="button" data-rm-permit>${L('이번 한 장만 허용','Allow one image')}</button></footer>
  </div>`;
  doc.body.append(dialog);
  return new Promise(resolve=>{
    let done=false;
    const finish=accepted=>{
      if (done) return;
      done=true;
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
      if (event.isTrusted && dialog.open && !doc.hidden && !signal.aborted) finish(true);
    });
    try {dialog.showModal();} catch {cancel();}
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
    const consent=await confirmPicture({doc,prompt,item,settings,signal,L,esc});
    if (!consent || signal.aborted || !valid()) return canceled;
    const approval={};
    permissions.set(approval,structuredClone({settings,environment,text,prompt,manual,token:item.token,until:Date.now()+45000}));
    return {status:'ready',settings:{...settings,prompt},environment,approval,
      title:L('레미니크 · ','Reminique · ')+item.file.replace(/\.[^.]+$/,'').slice(0,120)};
  }
  return {status:'unavailable'};
}

export function takeOnePicture({approval,settings,environment}) {
  const grant=permissions.get(approval);
  permissions.delete(approval);
  if (!grant || !alive(grant) || !identical(environment,grant.environment) ||
      !identical(settings,{...grant.settings,prompt:grant.prompt})) return null;
  let checked=false;
  return {
    current:()=>alive(grant),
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
        body:JSON.stringify({text:grant.text,token:grant.token})});
      if (!response.ok) return false;
      const result=await response.json();
      return !signal.aborted && alive(grant) && allowed() && verified(result) &&
        identical(grant.settings,result.settings) && identical(grant.environment,result.environment);
    },
  };
}
