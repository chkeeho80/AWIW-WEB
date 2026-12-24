import { markControl, controlHeaders } from './reminique-control-delivery.js';
import { createComposerRecall } from './reminique-composer-recall.js';

// Selection evidence lives only in this editor instance. Never put it in
// a project, recovery cache, undo snapshot or an AI request.
export function createWorkControls(surface){
  const pending=new Map(),duringSave=new Set();
  const recall=createComposerRecall(surface,(owner,item)=>{
    if(!item.receipt)return;
    const key=JSON.stringify([owner.work,owner.scene,item.field,'proposal']);
    pending.set(key,{work:owner.work,token:item.receipt});
  });
  let select;
  function mount(root,signal,current,inspect,editor){
    pending.clear();
    duringSave.clear();
    if(!['image','video','edit','music','voice'].includes(surface))return;
    if(editor)recall.mount(root,signal,current,inspect,editor);
    // Only the screen can commit a gesture. Loading a work or applying a
    // suggestion never generates a user vote.
    select=(event,field,value)=>{
      if(signal.aborted)return;
      const direct=event instanceof root.ownerDocument.defaultView.Event&&event.isTrusted&&
        event.currentTarget?.getRootNode()===root&&(['input','change','click'].includes(event.type)||surface==='voice'&&field==='voice'&&['wheel','keydown','pointermove'].includes(event.type));
      recall.touch(field,direct?value:undefined);
      if(!direct)return;
      const owner=current();
      if(!owner?.work)return;
      const saving=surface==='video'&&owner.work==='new'&&inspect?.()?.initialSave;
      if(saving){
        const ready=saving.then(()=>{
          const saved=current();
          if(!signal.aborted&&saved?.scene===owner.scene&&saved.work!=='new')return record(saved,field,value);
        }).catch(()=>{});
        duringSave.add(ready);
        void ready.finally(()=>duringSave.delete(ready));
        return;
      }
      record(owner,field,value);
    };
    signal.addEventListener('abort',()=>{select=undefined;pending.clear();},{once:true});
    function record(owner,field,value){
      const key=JSON.stringify([owner.work,owner.scene,field]);
      if(value==null||typeof value==='number'&&!Number.isFinite(value)||
          field==='shape'&&!['portrait','landscape','square'].includes(value)){
        pending.delete(key);return;
      }
      const prior=pending.get(key);
      if(prior?.value===value&&Date.now()-prior.at<120000)return;
      const entry={value,work:owner.work,at:Date.now()};
      pending.set(key,entry);
      markControl(entry,{surface,...owner,field,value},{signal});
    }
  }
  function take(work){
    const tokens=[];
    for(const [key,entry] of pending){
      if(work!==undefined&&entry.work!==work)continue;
      pending.delete(key);
      if(entry.token)tokens.push(entry.token);
    }
    return controlHeaders(tokens);
  }
  // Only resolve the permanent video id. A control reply never delays a save.
  async function settleInitial(){
    if(!duringSave.size)return;
    await Promise.race([Promise.all(duringSave),new Promise(resolve=>setTimeout(resolve,100))]);
  }
  return {mount,take,fresh:recall.fresh,ready:recall.ready,settleInitial,select:(event,field,value)=>select?.(event,field,value),invalidate:recall.invalidate};
}
