// Keep the phrases inside a short-lived, user-opened dialog. The action
// posts a ticket and an option ID, never text copied out of the DOM.
export function createRequestReview({button,request,tr,finished}){
  const doc=button.ownerDocument;
  let state,dialog,controller;
  function close(){
    controller?.abort();
    controller=null;
    if(dialog?.open)dialog.close();
    dialog?.remove();
    dialog=null;
  }
  function update(input){
    if(input&&state?.id===input.id)return;
    close();
    state=input;
    button.hidden=!input;
    button.textContent=tr('Compare wording','두 요청 비교');
    button.disabled=false;
  }
  function current(view){
    return view===state&&dialog?.open&&!doc.hidden;
  }
  async function inspect(event){
    if(!event.isTrusted||!state||dialog||doc.hidden||button.disabled)return;
    const view=state;
    controller=new AbortController();
    const {signal}=controller;
    const path='/rooms/'+view.room+'/messages/'+view.message+'/request-review';
    const post=body=>request(path,{method:'POST',body:{shown:view.shown,...body},signal});
    const box=doc.createElement('dialog');
    dialog=box;
    box.className='syt-review';
    box.setAttribute('aria-labelledby','syt-review-title');
    box.setAttribute('aria-describedby','syt-review-note');
    const add=(host,tag,label)=>{
      const node=doc.createElement(tag);
      node.textContent=label;
      host.append(node);
      return node;
    };
    const title=add(box,'h3',tr('Compare these requests?','두 요청을 비교할까요?'));
    title.id='syt-review-title';
    const pair=add(box,'dl','');
    const note=add(box,'p',tr('Checking available AI…','연결된 AI를 확인하고 있어요.'));
    note.id='syt-review-note';
    note.setAttribute('role','status');
    const choices=add(box,'div','');
    const cancel=add(box,'button',tr('Close','닫기'));
    cancel.type='button';
    cancel.autofocus=true;
    cancel.onclick=close;
    box.oncancel=e=>{e.preventDefault();close();};
    box.addEventListener('keydown',e=>e.stopPropagation());
    (button.getRootNode?.().host ? button.getRootNode() : doc.body).append(box);
    box.showModal();
    const unavailable=()=>{note.textContent=tr('Review unavailable. You can still choose as usual.','검토할 수 없어요. 그대로 후보를 고를 수 있어요.');};
    try{
      // Start before the round trip. Sleep can pause the monotonic clock,
      // while a wall clock adjustment must never extend permission.
      const start=Date.now(),tick=performance.now();
      const data=await post({action:'inspect'});
      if(!current(view)||signal.aborted)return;
      if(!data?.ticket||!data.options?.length||!Number.isFinite(data.validForMs)){unavailable();return;}
      const remaining=()=>data.validForMs-Math.max(Date.now()-start,performance.now()-tick);
      let timer;
      function stop(){
        clearTimeout(timer);
        doc.removeEventListener('visibilitychange',checkExpiry);
      }
      function checkExpiry(){
        clearTimeout(timer);
        const left=remaining();
        if(left>0){
          timer=setTimeout(checkExpiry,Math.ceil(left));
          return true;
        }
        stop();
        pair.replaceChildren();
        choices.replaceChildren();
        note.textContent=tr('This preview expired. Close it and reopen to compare.','확인 시간이 지났어요. 창을 닫고 다시 열어 비교해 주세요.');
        cancel.focus();
        return false;
      }
      if(!checkExpiry())return;
      signal.addEventListener('abort',stop,{once:true});
      doc.addEventListener('visibilitychange',checkExpiry);
      for(const [label,text] of [[tr('Earlier','그때'),data.prior],[tr('Now','이번'),data.current]]){
        add(pair,'dt',label);add(pair,'dd',text);
      }
      note.textContent=tr('Compare these phrases once. Local AI stays on this PC. Choosing a subscription sends both phrases to that service. Remi checks the advice against your later picks.',
        '로컬은 이 PC에서 비교해요. 구독 AI를 고르면 위 두 표현을 해당 서비스에 한 번 보내요. 레미는 검토 의견과 나중에 직접 고른 결과를 대조해요.');
      for(const opt of data.options){
        const device=opt.kind==='device';
        const label=device?tr('Local AI','로컬 AI'):(opt.id==='claude'?'Claude':'Codex');
        const action=add(choices,'button',label);
        add(action,'small',device?opt.id:tr('Send once','한 번 보내기'));
        action.type='button';
        action.onclick=async click=>{
          if(!click.isTrusted||!current(view)||signal.aborted||action.disabled)return;
          if(!choices.contains(action)||!checkExpiry())return;
          stop();
          for(const b of choices.children)b.disabled=true;
          note.textContent=tr('Comparing…','두 요청을 비교하고 있어요.');
          button.disabled=true;
          let done=false;
          try{done=!!(await post({action:'ask',ticket:data.ticket,reviewer:opt.id}))?.done;}catch{ /* Picking remains available. */ }
          if(state!==view)return;
          button.textContent=done?tr('Reviewed','검토 완료'):tr('Review ended','검토 종료');
          if(current(view)&&!signal.aborted){
            choices.replaceChildren();
            pair.replaceChildren();
            if(done)note.textContent=tr('Review complete. Choose the one you prefer.','검토를 마쳤어요. 마음에 드는 후보를 골라 주세요.');
            else unavailable();
            cancel.focus();
          }
          finished(view);
        };
      }
    }catch{if(current(view)&&!signal.aborted)unavailable();}
  }
  button.addEventListener('click',inspect);
  return {update,dispose(){update(null);button.removeEventListener('click',inspect);}};
}
