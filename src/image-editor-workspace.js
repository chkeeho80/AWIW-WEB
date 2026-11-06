import { createImageEditor } from './image-editor.js';
import { createImagePostprocessing } from './image-postprocessing.js';
import { getLocale } from './i18n.js';

const copy=value=>JSON.parse(JSON.stringify(value));
const label=(en,ko)=>getLocale()==='ko'?ko:en;
const dataUrl=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('The image could not be read.'));reader.readAsDataURL(blob);});

// Keep the established AI editor intact. Basic editing owns local pixels and
// never needs a running Comfy installation; crossing modes imports a new source.
export function createImageEditorWorkspace(options={}) {
  const fetcher=options.fetcher||((...args)=>fetch(...args));
  let host,controller,modeControls,mode='basic',environment={},revision=0,switching=false,error='',aiBasicKey='',basicAiSource='';
  const changed=()=>{paint();options.onStateChange?.();};
  const basic=createImagePostprocessing({...options,getExecutionEnvironment:()=>environment,onStateChange:changed});
  const ai=createImageEditor({...options,onStateChange:changed});
  const selected=()=>mode==='ai'?ai:basic;
  function paint(){
    if(!host)return;
    const modes=modeControls;if(modes)modes.dataset.activeMode=mode;
    for(const button of host.querySelectorAll('[data-image-edit-kind]')){button.setAttribute('aria-selected',String(button.dataset.imageEditKind===mode));button.disabled=switching||!selected().getSessionState().canChangeSource;}
    host.querySelector('[data-image-basic]').hidden=mode!=='basic';host.querySelector('[data-image-ai]').hidden=mode!=='ai';
    const issue=host.querySelector('[data-image-edit-kind-error]');issue.hidden=!error;issue.textContent=error;
  }
  async function switchMode(next){
    if(next===mode||switching||!getSessionState().canChangeSource)return;
    basic.closeOutputSettings?.();
    const previousMode=mode;switching=true;error='';paint();const own=revision;
    try{
      if(next==='ai'){
        if(!environment.environmentId)throw Error(label('Choose a Comfy execution environment for AI editing.','AI 편집에 사용할 Comfy 실행 환경을 선택해 주세요.'));
        const key=JSON.stringify(basic.exportState());
        if(basic.getSessionState().hasSource&&key!==aiBasicKey){
          const rendered=await basic.exportImage();if(own!==revision)return;
          const ok=await ai.open({...environment,request:{imageDataUrl:rendered.dataUrl,name:rendered.name}});
          if(own!==revision||!ok)return;aiBasicKey=key;basicAiSource=ai.exportState()?.source?.id||'';
        }else if(ai.getSessionState().hasSource){
          const ok=await ai.setExecutionEnvironment(environment);if(own!==revision||!ok)return;
        }
      }else{
        const source=ai.exportState()?.source;
        if(source&&source.id!==basicAiSource){
          if(options.getCharacterContext?.()&&source.characterOutputAvailable===true){
            // The native owner retains the admitted output and its Character
            // folder, including after a later lifecycle change in another tab.
            mode='basic';paint();
            const ok=await basic.open({request:{characterSource:{environmentId:source.environmentId||environment.environmentId,sourceId:source.id}}});
            if(own!==revision)return;if(!ok){mode=previousMode;return;}basicAiSource=source.id;aiBasicKey=JSON.stringify(basic.exportState());
          }else{
          const response=await fetcher(source.url);if(!response.ok)throw Error(label('The edited image could not be opened.','편집한 이미지를 열 수 없습니다.'));
          const imageDataUrl=await dataUrl(await response.blob());if(own!==revision)return;
          mode='basic';paint();
          const ok=await basic.open({request:{dataUrl:imageDataUrl,name:source.name}});if(own!==revision)return;if(!ok){mode=previousMode;return;}basicAiSource=source.id;aiBasicKey=JSON.stringify(basic.exportState());
          }
        }
      }
      if(own===revision)mode=next;
    }catch(issue){if(own===revision){mode=previousMode;error=issue.message;}}
    finally{if(own===revision){switching=false;paint();changed();}}
  }
  function mount(element){
    unmount();host=element;controller=new AbortController();
    host.innerHTML=`<div class="image-editor-workspace" data-edit-layout="v2"><nav class="image-editor-kinds" role="tablist" aria-label="${label('Image editing tools','이미지 편집 도구')}"><button type="button" class="button" role="tab" data-image-edit-kind="basic">${label('Basic','기본')}</button>${[['transform','Crop · size','자르기·크기'],['color','Color','색 보정'],['filters','Filters','필터'],['lut','LUT','LUT'],['hdr','HDR output','HDR 출력']].map(([key,en,ko])=>`<button type="button" class="button" data-image-edit-tool="${key}" data-image-edit-mode="basic">${label(en,ko)}</button>`).join('')}<button type="button" class="button" role="tab" data-image-edit-kind="ai">${label('AI','AI')}</button>${[['masked','Region edit','영역 편집'],['reference-edit','Instruction','지시문 편집'],['guided','Structure guide','구조 가이드'],['moss-reference-edit','Redraw','전체 다시 그리기']].map(([key,en,ko])=>`<button type="button" class="button" data-image-edit-tool="${key}" data-image-edit-mode="ai">${label(en,ko)}</button>`).join('')}</nav><p data-image-edit-kind-error role="alert" hidden></p><div data-image-basic></div><div data-image-ai></div></div>`;
    modeControls=host.querySelector('.image-editor-kinds');basic.mount(host.querySelector('[data-image-basic]'));ai.mount(host.querySelector('[data-image-ai]'));
      host.addEventListener('click',event=>{const tool=event.target.closest('[data-image-edit-tool]');if(tool){if(!getSessionState().canChangeSource)return;void(async()=>{
      await switchMode(tool.dataset.imageEditMode);if(!host||mode!==tool.dataset.imageEditMode||switching)return;
      const key=tool.dataset.imageEditTool;
      if(mode==='basic'){
        if(key==='hdr'){const menu=host.querySelector('.ipp-output-menu');if(menu)menu.open=true;const output=host.querySelector('[data-ipp-output]');if(output){output.value='hdr-avif';output.dispatchEvent(new host.ownerDocument.defaultView.Event('change',{bubbles:true}));}}
        else{const target=host.querySelector('[data-ipp-tool="'+key+'"]');if(!target||target.disabled)return;target.click();}
      }else{const selector=key==='masked'||key==='guided'?'[data-ie-action="generation-mode"][data-value="'+key+'"]':'[data-ie-action="engine"][data-value="'+key+'"]';let target=host.querySelector(selector);if(!target&&(key==='masked'||key==='guided')){const fallback=host.querySelector('[data-ie-action="engine"][data-value="native-inpaint"]:not(:disabled),[data-ie-action="engine"][data-value="reference-edit"]:not(:disabled)');fallback?.click();target=host.querySelector(selector);}if(!target||target.disabled)return;target.click();}
      for(const item of modeControls.querySelectorAll('[data-image-edit-tool]'))item.setAttribute('aria-pressed',String(item===tool));
    })();return;}const button=event.target.closest('[data-image-edit-kind]');if(button)void switchMode(button.dataset.imageEditKind);},{signal:controller.signal});paint();
  }
  function unmount(){revision++;switching=false;controller?.abort();basic.unmount();ai.unmount();host=null;modeControls=null;}
  function getSessionState(){const state=selected().getSessionState(),other=mode==='ai'?basic:ai;return {...state,canChangeSource:!switching&&state.canChangeSource&&other.getSessionState().canChangeSource,dirty:state.dirty||other.getSessionState().dirty};}
  async function open(value={}){
    if(value.editPrompt!==undefined&&(typeof value.editPrompt!=='string'||value.editPrompt.length>4000||value.editPrompt.includes('\0')))return false;
    const own=++revision;switching=false;environment={environmentId:value.environmentId,executionBinding:value.executionBinding};basic.setExecutionEnvironment?.(environment);error='';aiBasicKey='';basicAiSource='';
    const request=value.request||{};
    if(value.editPrompt?.trim()){mode='ai';paint();await basic.restoreState(null);if(own!==revision)return false;const result=await ai.open(value);if(own!==revision)return false;paint();changed();return result;}
    if(request.assetId||request.dataUrl||request.imageDataUrl){
      // Cancel an old hidden Basic canvas before revealing it. Otherwise its
      // deferred initialization can race this explicit source admission as busy.
      await basic.restoreState(null);if(own!==revision)return false;
      mode='basic';paint();await ai.restoreState(null);if(own!==revision)return false;const result=await basic.open({request});if(own!==revision)return false;paint();changed();return result;
    }
    mode='ai';const result=await ai.open(value);if(own!==revision)return false;paint();changed();return result;
  }
  function exportState(){return {workspaceVersion:1,mode,basic:basic.exportState(),ai:ai.exportState(),environment,aiBasicKey,basicAiSource};}
  async function restoreState(value){
    const own=++revision;switching=false;error='';
    if(value?.workspaceVersion===1){mode=value.mode==='ai'?'ai':'basic';paint();environment=value.environment||{};aiBasicKey=typeof value.aiBasicKey==='string'?value.aiBasicKey:'';basicAiSource=typeof value.basicAiSource==='string'?value.basicAiSource:'';await basic.restoreState(value.basic);await ai.restoreState(value.ai);}
    else{mode=value?.source?'ai':'basic';environment={environmentId:value?.environmentId||'',executionBinding:value?.executionBinding};aiBasicKey='';basicAiSource='';await basic.restoreState(null);await ai.restoreState(value);}
    if(own!==revision)return false;basic.setExecutionEnvironment?.(environment);paint();return true;
  }
  return {mount,unmount,open,exportState,restoreState,getSessionState,
    async saveEditedAsset(){
      if(!getSessionState().canChangeSource||!getSessionState().hasSource)return false;
      const own=revision;
      if(mode==='ai'){
        if(ai.exportState().candidate&&!await ai.acceptCandidate())return false;
        if(own!==revision)return false;await switchMode('basic');
      }
      if(own!==revision||mode!=='basic'||!basic.getSessionState().hasSource)return false;
      return basic.save();
    },
    requiresExecutionEnvironment:request=>request?!(request.assetId||request.dataUrl||request.imageDataUrl):mode==='ai',
    async setExecutionEnvironment(value){environment=copy(value||{});basic.setExecutionEnvironment?.(value);return mode==='ai'?ai.setExecutionEnvironment(value):true;},
    setExecutionBinding(value){environment.executionBinding=value;ai.setExecutionBinding(value);}};
}
