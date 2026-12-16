import { t } from './i18n.js';
import './locales/composer-video-model-notice.js';
import { escapeHtml as defaultEscapeHtml } from './html-escape.js';

const tr=key=>t('videoModelNotice.'+key);
const path='/api/comfy/model-notices/minimax-h3';
const link=value=>{try{const url=new URL(value);return url.protocol==='https:'?url.href:'';}catch{return '';}};
const valid=value=>value?.id==='minimax-h3'&&typeof value.version==='string'&&value.version.length>0&&value.version.length<120&&typeof value.acknowledged==='boolean'&&link(value.licenseUrl)&&link(value.requestUrl);

// Only a receipt from the installation service grants access. No browser storage is read.
export function createVideoModelNotice({fetcher=(...args)=>fetch(...args),escapeHtml,onChange=()=>{}}={}){
  const esc = escapeHtml || defaultEscapeHtml;
  let host,dialog,controller,key='',status='idle',receipt=null,error='',pending,requestController,returnFocus,serial=0;
  const approved=target=>status==='approved'&&key===target&&receipt?.acknowledged===true;
  // A just-checked installation receipt also covers the work it is about to create.
  function retargetApproved(from,to){if(pending||!approved(from))return false;key=to;return true;}
  const current=token=>pending?.token===token&&pending.isCurrent();
  function close(){if(dialog?.open){if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');}if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});}
  function settle(accepted,next,notify=true){const previous=pending;pending=undefined;requestController?.abort();requestController=undefined;status=next;close();previous?.resolve(accepted);if(notify)onChange();}
  async function requestReceipt(body,signal){
    const response=await fetcher(path,{signal,method:body?'POST':'GET',headers:{'X-AWIW-Request':'1',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const value=await response.json();if(!response.ok||!valid(value))throw new Error(tr('connection'));return value;
  }
  function show(){
    if(!host||!pending)return;
    if(!dialog){dialog=host.ownerDocument.createElement('dialog');dialog.className='cv-model-notice';dialog.setAttribute('aria-labelledby','cv-model-notice-title');dialog.setAttribute('aria-describedby','cv-model-notice-copy');host.append(dialog);
      dialog.innerHTML=`<h2 id="cv-model-notice-title">${esc(tr('title'))}</h2><div id="cv-model-notice-copy" class="cv-model-notice-copy"><p>${esc(tr('tool'))}</p><p>${esc(tr('responsibility'))}</p><p>${esc(tr('regions'))}</p><p class="cv-muted cv-small">${esc(tr('receipt'))}</p></div><div class="cv-model-notice-links"><a data-cvmn-license target="_blank" rel="noopener noreferrer">${esc(tr('license'))}</a><a data-cvmn-request target="_blank" rel="noopener noreferrer">${esc(tr('application'))}</a></div><p class="cv-error" data-cvmn-error role="alert" hidden></p><p data-cvmn-loading role="status" hidden></p><div class="cv-model-notice-actions"><button type="button" class="button" data-cvmn-cancel>${esc(tr('cancel'))}</button><button type="button" class="button" data-cvmn-retry hidden>${esc(tr('retry'))}</button><button type="button" class="button primary" data-cvmn-confirm>${esc(tr('confirm'))}</button></div>`;
      dialog.addEventListener('cancel',event=>{event.preventDefault();settle(false,'canceled');},{signal:controller.signal});
      dialog.addEventListener('click',event=>{if(event.target.closest('[data-cvmn-cancel]'))settle(false,'canceled');else if(event.target.closest('[data-cvmn-confirm]'))void confirm();else if(event.target.closest('[data-cvmn-retry]'))void load(pending?.token);},{signal:controller.signal});
      dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();settle(false,'canceled');return;}if(event.key!=='Tab')return;const fields=[...dialog.querySelectorAll('a[href],button:not(:disabled):not([hidden])')],first=fields[0],last=fields.at(-1);if(event.shiftKey&&host.ownerDocument.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&host.ownerDocument.activeElement===last){event.preventDefault();first?.focus();}},{signal:controller.signal});
    }
    dialog.querySelector('[data-cvmn-license]').href=link(receipt?.licenseUrl)||'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE';
    dialog.querySelector('[data-cvmn-request]').href=link(receipt?.requestUrl)||'https://platform.minimax.io/h3-license';
    const failure=dialog.querySelector('[data-cvmn-error]');failure.hidden=!error;failure.textContent=error;
    const loading=dialog.querySelector('[data-cvmn-loading]');loading.hidden=!['checking','saving'].includes(status);loading.textContent=tr(status==='saving'?'saving':'checking');
    dialog.querySelector('[data-cvmn-confirm]').disabled=!receipt||status!=='review';dialog.querySelector('[data-cvmn-retry]').hidden=!error;
    if(!dialog.open){returnFocus=host.ownerDocument.activeElement;try{if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');}catch{dialog.setAttribute('open','');}dialog.querySelector('[data-cvmn-cancel]').focus();}
  }
  async function load(token){
    if(!current(token))return;status='checking';error='';receipt=null;requestController?.abort();requestController=new AbortController();onChange();if(dialog?.open)show();
    try{const value=await requestReceipt(undefined,requestController.signal);if(!current(token)){if(pending?.token===token)settle(false,'canceled');return;}receipt=value;if(value.acknowledged){settle(true,'approved');return;}status='review';show();onChange();}
    catch(caught){if(!current(token)){if(pending?.token===token)settle(false,'canceled');return;}if(caught.name==='AbortError')return;status='review';error=tr('connection');show();onChange();}
  }
  async function confirm(){
    const token=pending?.token,version=receipt?.version;if(!current(token)||status!=='review'||!version)return;
    status='saving';error='';requestController=new AbortController();show();onChange();
    try{const value=await requestReceipt({version,acknowledged:true},requestController.signal);if(!current(token)){if(pending?.token===token)settle(false,'canceled');return;}if(value.version!==version||!value.acknowledged)throw new Error(tr('connection'));receipt=value;settle(true,'approved');}
    catch(caught){if(!current(token)){if(pending?.token===token)settle(false,'canceled');return;}if(caught.name==='AbortError')return;status='review';error=tr('connection');show();onChange();}
  }
  function request({key:target,isCurrent=()=>true}={}){
    if(pending?.key===target)return pending.promise;
    if(pending)settle(false,'canceled',false);
    key=target;status='checking';receipt=null;error='';const token=++serial;
    const promise=new Promise(resolve=>{pending={key:target,token,isCurrent,resolve};});pending.promise=promise;void load(token);return promise;
  }
  function mount(element){unmount();host=element;controller=new AbortController();}
  function unmount(){serial++;if(pending)settle(false,'canceled',false);controller?.abort();dialog?.remove();dialog=undefined;host=undefined;controller=undefined;key='';status='idle';receipt=null;}
  return{mount,unmount,request,approved,retargetApproved,key:()=>key,status:()=>status,cancel:()=>pending&&settle(false,'canceled')};
}
