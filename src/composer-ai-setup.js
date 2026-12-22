import { createPromptAi } from './prompt-ai.js';
import { appRequest } from '../shared/app-request.js';
import { loadWorkspaceStyles } from './lazy-workspace.js';

const activeSetups = new WeakMap();
let titleSequence=0;

// Share the existing Prompt AI settings UI without mounting its authoring,
// candidates or drafts. The window brings its own look (src/prompt-ai.css), whichever screen opens it. Opening this surface only observes status; installation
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
      return appRequest('/api/prompts/ai/'+route,{body,signal:controller.signal,fetcher});
    }});
    const styled=loadWorkspaceStyles(document,['/src/prompt-ai.css']).catch(()=>{});
    host.innerHTML=ai.renderSettings();document.body.append(host);
    const dialog=host.querySelector('[data-p-ai-dialog="settings"]');
    const title=dialog.querySelector('h2');title.id='composer-ai-settings-title-'+(++titleSequence);dialog.setAttribute('aria-labelledby',title.id);
    view={host,dialog,ai,controller,focus,document};activeSetups.set(document,api);
    dialog.addEventListener('close',()=>{if(view?.dialog===dialog)close();});
    ai.mount(host);void styled.then(()=>{if(view?.dialog===dialog)void ai.openSettings();});return dialog;
  }
  const api={open,close,isOpen:()=>Boolean(view?.dialog.open)};
  return api;
}
