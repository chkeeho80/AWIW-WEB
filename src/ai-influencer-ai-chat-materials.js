import {productionPreviewMediaUrl} from './production-media-preview.js';

const targetValid=node=>typeof node?.id==='string'&&node.chatTarget?.nodeId===node.id&&/^[a-f0-9]{64}$/i.test(node.chatTarget.bindingDigest);
const activeStatuses=new Set(['accepted','pending','queued','preparing','prepared','submitting','running','generating','stopping']);
const defaults={chatLiveMaterials:'Current production materials',chatCandidates:'Character candidates',chatChooseCandidate:'Use this character',chatSelectedCandidate:'Selected',chatProduction:'Production requests',chatRecovery:'Some saved requests need recovery. Check the original request before trying again.',chatStopProduction:'Stop this generation',chatQuickPrompts:'Quick requests',quickCandidates:'More candidates',quickDialogue:'Refine dialogue',quickReferences:'Prepare references',chatPromptCandidates:'Show me more character candidates.',chatPromptDialogue:'Refine the dialogue for this scene.',chatPromptReferences:'Prepare the reference views for the selected character.'};
Object.assign(defaults,{quickNextCut:'Add next cut',chatPromptNextCut:'Plan the next cut for this short using the same character and continuing the story.',quickJoin:'Join this short',chatPromptJoin:'Check the adopted takes for every cut, then join them in the current cut order and save this short.'});

/** Live saved materials, never attributed to a particular historical message.
 * The existing chat and production owners retain every mutation boundary. */
export function createInfluencerChatMaterials({translate,onSelect=()=>{},onChooseCandidate=()=>{},onStop=()=>{},onPrompt=()=>{},readOnly=false}={}){
  let host,log,section,candidates,candidateList,productionSection,productionLabel,progress,stop,recovery,errorNode,quick,events,state={},workId=null;
  const cards=new Map();
  const tr=(key,values)=>{const value=translate?.(key,values);if(value&&value!==key&&!value.endsWith?.('.'+key))return value;if(key==='chatCandidate')return 'Candidate '+values.number;if(key==='chatActiveRequests')return values.count+' active';return defaults[key]||key;};
  const make=(tag,className,text)=>{const item=host.ownerDocument.createElement(tag);if(className)item.className=className;if(text!==undefined)item.textContent=text;return item;};
  function icon(name){const item=make('img','icon');item.src='/public/icons/'+name+'.svg';item.alt='';return item;}
  function button(label,action){const item=make('button','',label);item.type='button';item.dataset.aiicAction=action;return item;}
  function productionOwner(){
    const projection=state.projection,value=state.production;
    if(!projection?.workId||value?.workId!==projection.workId)return null;
    const requestId=value.production?.requestId||value.requestId;
    if(typeof requestId!=='string')return null;
    const request=(projection.activeRequests||[]).find(row=>row.ownerKind==='influencer-production'&&row.requestId===requestId&&activeStatuses.has(row.status));
    if(!request)return null;
    const source=value.run?.progress??value.progress;
    const percent=typeof source==='number'?source:source?.percent??source?.value;
    return {requestId,status:request.status,percent:Number.isFinite(percent)&&percent>=0&&percent<=100?percent:null};
  }
  function currentCandidate(id){return(state.projection?.graph?.nodes||[]).find(row=>row.kind==='candidate'&&row.id===id&&targetValid(row));}
  function createCard(item){
    const card=make('article','aiic-chat-candidate'),preview=button('','inspect'),image=make('img'),name=make('span','aiic-chat-candidate-name'),selected=make('span','aiic-chat-candidate-selected'),choose=button(tr('chatChooseCandidate'),'choose');
    preview.dataset.aiicNode=item.id;preview.className='aiic-chat-candidate-preview';image.alt='';image.loading='lazy';preview.append(image,name,selected);
    choose.dataset.aiicNode=item.id;choose.className='aiic-chat-candidate-choose';choose.prepend(icon('check'));card.append(preview,choose);
    return {card,preview,image,name,selected,choose};
  }
  function paint(){
    if(!host||!section)return;
    const top=log.scrollTop,projection=state.projection,currentWork=projection?.workId||null;
    if(workId!==currentWork){cards.clear();candidateList.replaceChildren();workId=currentWork;}
    const rows=(projection?.graph?.nodes||[]).filter(row=>row.kind==='candidate'&&targetValid(row)&&(productionPreviewMediaUrl(row.thumbnailUrl)||productionPreviewMediaUrl(row.mediaUrl))),ids=new Set(rows.map(row=>row.id));
    candidateList.style.setProperty('--aiic-candidate-count',String(Math.min(rows.length,4)));
    for(const[id,record]of cards)if(!ids.has(id)){record.card.remove();cards.delete(id);}
    const selectedId=state.selection?.target?.nodeId||state.selection?.nodeId;
    rows.forEach((item,index)=>{
      let record=cards.get(item.id);if(!record){record=createCard(item);cards.set(item.id,record);}
      if(candidateList.children[index]!==record.card)candidateList.insertBefore(record.card,candidateList.children[index]||null);
      const url=productionPreviewMediaUrl(item.thumbnailUrl)||productionPreviewMediaUrl(item.mediaUrl),name=tr('chatCandidate',{number:index+1});
      if(record.image.getAttribute('src')!==url)record.image.src=url;
      record.name.textContent=name;record.preview.title=item.title||name;record.preview.setAttribute('aria-label',item.title||name);record.preview.setAttribute('aria-pressed',String(selectedId===item.id));
      record.card.classList.toggle('is-selected',selectedId===item.id);record.card.classList.toggle('is-canonical',item.status==='selected');record.selected.textContent=tr('chatSelectedCandidate');record.selected.hidden=item.status!=='selected';
      record.choose.hidden=item.actions?.select!==true||item.status==='selected';record.choose.disabled=readOnly||Boolean(state.busy);record.choose.title=tr('chatChooseCandidate');
    });
    candidates.hidden=!rows.length;
    const active=(projection?.activeRequests||[]).filter(row=>activeStatuses.has(row.status)),owner=productionOwner();
    productionSection.hidden=!active.length;productionLabel.textContent=tr('chatActiveRequests',{count:active.length});
    progress.hidden=!owner||owner.percent===null;if(owner?.percent!==null&&owner?.percent!==undefined)progress.value=owner.percent;else progress.removeAttribute('value');
    stop.hidden=!owner;stop.disabled=readOnly||Boolean(state.busy)||owner?.status==='stopping';
    recovery.hidden=!projection?.recoveryRequired?.length;
    errorNode.textContent=typeof state.error==='string'?state.error:'';errorNode.hidden=!errorNode.textContent;
    section.hidden=candidates.hidden&&productionSection.hidden&&recovery.hidden&&errorNode.hidden;
    for(const control of quick.querySelectorAll('button'))control.disabled=readOnly;
    log.scrollTop=top;
  }
  function mount(chatHost){
    unmount();host=chatHost;log=host?.querySelector('.fc-log');const editor=host?.querySelector('.fc-editor');
    if(!host||!log||!editor){host=null;log=null;return;}
    const Controller=host.ownerDocument.defaultView.AbortController;events=new Controller();
    section=make('section','aiic-chat-materials');section.setAttribute('aria-label',tr('chatLiveMaterials'));
    candidates=make('section','aiic-chat-candidates');candidates.append(make('h3','',tr('chatCandidates')));candidateList=make('div','aiic-chat-candidate-list');candidates.append(candidateList);
    productionSection=make('div','aiic-chat-production');productionSection.setAttribute('role','status');productionLabel=make('span');progress=make('progress');progress.max=100;progress.setAttribute('aria-label',tr('chatProduction'));stop=button(tr('chatStopProduction'),'stop');stop.prepend(icon('square'));productionSection.append(productionLabel,progress,stop);
    recovery=make('p','aiic-chat-recovery',tr('chatRecovery'));recovery.setAttribute('role','status');errorNode=make('p','aiic-chat-error');errorNode.setAttribute('role','status');section.append(candidates,productionSection,recovery,errorNode);log.append(section);
    quick=make('nav','aiic-quick-prompts');quick.setAttribute('aria-label',tr('chatQuickPrompts'));
    for(const[key,label]of [['chatPromptNextCut','quickNextCut'],['chatPromptDialogue','quickDialogue'],['chatPromptJoin','quickJoin']]){const chip=button(tr(label),'prompt');chip.dataset.aiicPrompt=key;quick.append(chip);}editor.before(quick);
    section.addEventListener('click',event=>{
      const control=event.target.closest('[data-aiic-action]');if(!control||!section.contains(control)||control.disabled)return;
      if(control.dataset.aiicAction==='stop'){const owner=productionOwner();if(owner&&!readOnly&&!state.busy&&owner.status!=='stopping')onStop(owner.requestId);return;}
      const item=currentCandidate(control.dataset.aiicNode);if(!item)return;
      if(control.dataset.aiicAction==='inspect')onSelect(structuredClone(item));
      else if(control.dataset.aiicAction==='choose'&&!readOnly&&!state.busy&&item.actions?.select===true)onChooseCandidate(structuredClone(item));
    },{signal:events.signal});
    quick.addEventListener('click',event=>{const control=event.target.closest('[data-aiic-prompt]');if(!control||!quick.contains(control)||control.disabled||readOnly)return;onPrompt(tr(control.dataset.aiicPrompt));},{signal:events.signal});
    paint();
  }
  function update(value={}){state=value;paint();}
  function unmount(){events?.abort();section?.remove();quick?.remove();cards.clear();host=null;log=null;section=null;quick=null;workId=null;state={};}
  return {mount,update,unmount};
}
