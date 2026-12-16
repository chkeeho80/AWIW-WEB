// The availability response contains no pick. Even after opening the hint,
// the user moves and confirms a card with the ordinary carousel controls.
export function createImageSuggestion({box,frame,request,tr,onReview}) {
  let state,pending;
  // A tab can outlive the server's pending forecast. Keep only a flag for
  // this message, never the suggested asset or a reason, across reloads.
  const marker=message=>'awiw.synavique.suggestion.'+message;
  function wasShown(message) {
    try{return sessionStorage.getItem(marker(message))==='1';}catch{return false;}
  }
  function reset() {
    pending?.abort();
    pending=null;
    if(state)onReview?.(null);
    state=null;
    box.replaceChildren();
    frame.querySelector('[data-suggested]')?.removeAttribute('data-suggested');
  }
  function paint() {
    const {result,shown}=state;
    const index=result?.previewId?shown.indexOf(result.previewId):-1;
    for(const card of frame.querySelectorAll('[data-i]'))
      card.toggleAttribute('data-suggested',Number(card.dataset.i)===index);
    if(!result?.available)return;
    const reason={
      shared:tr('Based on consistent choices across conversations','여러 대화방에서 꾸준히 고른 방향을 참고했어요'),
      agree:tr('Past picks and learned preferences agree','배운 취향과 예전 선택이 일치해요'),
      similar:tr('Based on similar picks','전에 고른 그림과 가까워요'),
      preference:tr('Based on how you chose between similar pictures','비슷한 그림을 비교할 때 고른 쪽을 참고했어요'),
      learned:tr('Based on your choices','그동안의 선택을 참고했어요'),
    };
    const button=box.ownerDocument.createElement('button');
    button.type='button';
    if(index<0){
      button.dataset.act='remi-suggest';
      button.textContent=tr('Show Remi’s pick','레미 추천 보기');
    }else{
      const onStage=frame.querySelector('[data-suggested]')?.dataset.pos==='centre';
      button.dataset.act='turn';
      button.dataset.i=String(index);
      button.disabled=onStage;
      button.textContent=onStage?tr('Remi’s pick','레미 추천'):
        tr(`View Remi’s pick · #${index+1}`,`레미 추천 · ${index+1}번째 보기`);
    }
    const label=index<0?'':reason[result.method];
    if(label)button.title=label;
    const key=button.textContent+label;
    if(box.firstChild&&box.dataset.label===key)return;
    box.dataset.label=key;
    box.replaceChildren(button);
    if(label){
      const detail=box.ownerDocument.createElement('span');
      detail.textContent=label;
      box.append(detail);
    }
  }
  async function load(current,reveal) {
    // Availability can be refreshed after a review without changing cards.
    // A superseded request must never revive a hint, even in the same room.
    pending?.abort();
    const controller=new AbortController();
    pending=controller;
    const live=()=>current===state&&pending===controller;
    const clear=()=>{
      current.result=null;
      box.replaceChildren();
    };
    try{
      const result=await request(current.path,{method:'POST',body:{shown:current.shown,reveal},signal:controller.signal});
      if(!live())return;
      if(!result?.available||(reveal?!current.shown.includes(result.previewId):result.previewId!=null)){
        clear();
        return;
      }
      if(reveal){
        try{sessionStorage.setItem(marker(current.message),'1');}catch{ /* The live forecast also records exposure. */ }
      }
      if(!reveal&&result.review)onReview?.({...current});
      state.result=result;
      paint();
    }catch{if(live())clear();}
    finally{if(pending===controller)pending=null;}
  }
  function update(input){
    if(!input){if(state)reset();return;}
    const {room,message,shown,revision}=input;
    const id=JSON.stringify([room,message,shown,revision]);
    if(state?.id===id){paint();return;}
    reset();
    state={id,room,message,shown,path:`/rooms/${room}/messages/${message}/image-suggestion`};
    void load(state,false);
  }
  function reveal(){
    if(!state?.result?.available||state.opening)return;
    state.opening=true;
    state.result=null;
    onReview?.(null);
    box.querySelector('button').disabled=true;
    void load(state,true);
  }
  function refresh(id){
    if(state?.id===id&&!state.opening){
      state.result=null;
      box.replaceChildren();
      void load(state,false);
    }
  }
  return {update,reveal,refresh,reset,wasShown};
}
