import { createComposerRecall } from './reminique-composer-recall.js';
import { takeSettingGesture } from './settings-controls.js';

// Selection evidence lives only in this editor instance. Never put it in
// a project, recovery cache, undo snapshot or an AI request.
export function createWorkControls(surface){
  const pending=new Map(),duringSave=new Set();
  const recall=createComposerRecall(surface,(owner,item)=>{
    if(!item.receipt)return;
    const key=JSON.stringify([owner.work,owner.scene,item.field,'proposal']);
    pending.set(key,{work:owner.work,token:item.receipt});
  });
  function mount(root,signal,current,inspect){
    pending.clear();
    if(!['image','video','edit','music','voice'].includes(surface))return;
    if(inspect)recall.mount(root,signal,current,inspect);
    function capture(event){
      const target=event.target;
      const direct=event.isTrusted||takeSettingGesture(event);
      if(!target?.dataset||(!direct&&!inspect))return;
      if(target.disabled||target.readOnly)return;
      let field,value;
      if(event.type==='click'){
        const button=target.closest('button');
        if(!button||button.disabled||button.getAttribute('aria-pressed')==='true')return;
        const data=button.dataset;
        if(surface==='voice'&&data.vspSelect){field='voice';value=data.vspSelect;}
        if(surface==='image'&&data.ciAction==='size'||surface==='video'&&data.cvAction==='shape'){
          field='shape';value=data.value;
        }
        if(surface==='edit'&&data.evAction==='canvas-preset'){field='shape';value=data.evValue;}
      }else{
        const {ciField,cmField,cvField,voiceField}=target.dataset;
        if(surface==='music'&&['bpm','maxDuration'].includes(cmField)){
          field=cmField==='bpm'?'bpm':'seconds';value=target.valueAsNumber;
        }
        if(surface==='voice'&&voiceField==='speaker'){field='voice';value=target.value;}
        if(surface==='video'&&cvField==='generateAudio'){field='generateAudio';value=target.checked;}
        if(surface==='video'&&cvField==='duration'){field='seconds';value=target.valueAsNumber;}
        const attr=surface==='image'?'data-ci-field':surface==='video'?'data-cv-field':'';
        if(attr&&['width','height'].includes(surface==='image'?ciField:cvField)){
          const size=key=>root.querySelector('['+attr+'="'+key+'"]')?.valueAsNumber;
          const w=size('width'),h=size('height');
          field='shape';
          if(w>0&&h>0)value=w===h?'square':w>h?'landscape':'portrait';
        }
      }
      if(!field)return;
      // Preview writes also protect this field. Only a confirmed gesture
      // can start the existing per-work, save-verified recording path.
      recall.touch(field,direct&&target.validity?.valid!==false?value:undefined);
      if(!direct)return;
      const owner=current();
      if(!owner?.work)return;
      const saving=surface==='video'&&owner.work==='new'&&inspect?.()?.initialSave;
      if(saving){
        const ready=saving.then(()=>{
          const saved=current();
          if(!signal.aborted&&saved?.scene===owner.scene&&saved.work!=='new')return record(saved,field,value,target);
        }).catch(()=>{});
        duringSave.add(ready);
        void ready.finally(()=>duringSave.delete(ready));
        return;
      }
      record(owner,field,value,target);
    }
    function record(owner,field,value,target){
      const key=JSON.stringify([owner.work,owner.scene,field]);
      if(value==null||typeof value==='number'&&!Number.isFinite(value)||target.validity?.valid===false||
          field==='shape'&&!['portrait','landscape','square'].includes(value)){
        pending.delete(key);return;
      }
      const prior=pending.get(key);
      if(prior?.value===value&&Date.now()-prior.at<120000)return;
      const entry={value,work:owner.work,at:Date.now()};
      pending.set(key,entry);
      // Optional, local, and off the save path. A late or failed response
      // simply leaves this gesture out of the next successful save.
      return fetch('/api/reminique/model-experience',{method:'POST',signal,
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
        body:JSON.stringify({action:'control',surface,...owner,field,value})})
        .then(response=>response.ok?response.json():null)
        .then(result=>{if(result?.token)entry.token=result.token;})
        .catch(()=>{});
    }
    for(const name of ['input','change','click'])root.addEventListener(name,capture,{capture:true,signal});
  }
  function take(work){
    const tokens=[];
    for(const [key,entry] of pending){
      if(work!==undefined&&entry.work!==work)continue;
      pending.delete(key);
      if(entry.token)tokens.push(entry.token);
    }
    return tokens.length?{'X-AWIW-Work-Controls':tokens.slice(-12).join(',')}:{};
  }
  // Only the immediate follow-up save can outrun a gesture that had
  // to wait for the permanent video id. Never block on a slow service.
  async function settleInitial(){
    if(!duringSave.size)return;
    await Promise.race([Promise.all(duringSave),new Promise(resolve=>setTimeout(resolve,100))]);
  }
  return {mount,take,fresh:recall.fresh,settleInitial};
}
