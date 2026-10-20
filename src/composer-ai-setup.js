import { createPromptAi } from './prompt-ai.js';

const activeSetups = new WeakMap();
let titleSequence=0;

// Share the existing Prompt AI settings UI without mounting its authoring,
// candidates or drafts. Opening this surface only observes status; installation
// and model selection still use that UI's explicit buttons and existing owner.
export function createComposerAiSetup({ fetcher=(...args)=>fetch(...args), toast=()=>{}, onClose=()=>{}, getDocument=()=>globalThis.document, pollMs=1800 }={}) {
  let view=null;
  function close({notify=true,restoreFocus=true}={}) {
    const own=view;if(!own)return;
    view=null;
    if(activeSetups.get(own.document)===api)activeSetups.delete(own.document);
    own.ai.unmount();own.controller.abort();own.host.remove();
    if(restoreFocus&&own.focus?.isConnected)own.focus.focus?.({preventScroll:true});
    // Unmounting the view does not send runtime/cancel. An accepted download or
    // settings write remains owned by the backend after the dialog is closed.
    if(notify)try{Promise.resolve(onClose()).catch(()=>{});}catch{}
  }
  function open() {
    if(view?.host.isConnected){view.dialog.focus?.();return view.dialog;}
    const document=getDocument();if(!document?.body)return null;
    activeSetups.get(document)?.close({restoreFocus:false});
    const host=document.createElement('div');host.dataset.composerAiSetup='';
    const controller=new AbortController(),focus=document.activeElement;
    const ai=createPromptAi({toast,pollMs,api:async(route,body)=>{
      const response=await fetcher('/api/prompts/ai/'+route,{signal:controller.signal,method:body===undefined?'GET':'POST',...(body===undefined?{}:{headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error?.message||result.message||response.statusText);
      return result;
    }});
    host.innerHTML=ai.renderSettings();document.body.append(host);
    const dialog=host.querySelector('[data-p-ai-dialog="settings"]');
    const title=dialog.querySelector('h2');title.id='composer-ai-settings-title-'+(++titleSequence);dialog.setAttribute('aria-labelledby',title.id);
    view={host,dialog,ai,controller,focus,document};activeSetups.set(document,api);
    dialog.addEventListener('close',()=>{if(view?.dialog===dialog)close();});
    ai.mount(host);void ai.openSettings();return dialog;
  }
  const api={open,close,isOpen:()=>Boolean(view?.dialog.open)};
  return api;
}
