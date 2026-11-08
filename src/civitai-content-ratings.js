import { getLocale } from './i18n.js';

const tr=(en,ko)=>getLocale()==='ko'?ko:en;
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const CONTENT_RATING_OPTIONS=[
  {id:'PG',label:'PG',description:['General audience','전체 이용가']},
  {id:'PG13',label:'PG-13',description:['Mildly suggestive content','약한 수위의 표현']},
  {id:'R',label:'R',description:['Mature content','성인 대상 표현']},
  {id:'X',label:'X',description:['Explicit content','노골적인 성인 표현']},
  {id:'XXX',label:'XXX',description:['Highly explicit content','높은 수위의 성인 표현']},
];
export function contentRatingSummary(prefs){
  return prefs?.configured?CONTENT_RATING_OPTIONS.filter(option=>prefs.levels.includes(option.id)).map(option=>option.label).join(' · '):tr('Choose ratings','등급 선택');
}

// The server is the source of truth. Editing the dialog never changes browsing
// until Save succeeds; an unavailable preference service has no default mask.
export function createContentRatingControl({onChange=()=>{},fetchImpl=(...args)=>fetch(...args),documentRef=globalThis.document}={}){
  let prefs=null,nav=null,dialog=null,trigger=null,loading=false,saving=false,error='',draft=[],dirty=false,request=null,active=false,prompted=false,sequence=0,visible=false;
  function renderButton(){
    if(!nav?.isConnected)return;
    if(!visible){nav.querySelector('[data-civitai-ratings]')?.remove();return;}
    let button=nav.querySelector('[data-civitai-ratings]');
    if(!button){button=documentRef.createElement('button');button.type='button';button.className='civitai-ratings-button';button.dataset.civitaiRatings='';button.addEventListener('click',()=>open(button));nav.append(button);}
    button.setAttribute('aria-haspopup','dialog');
    button.innerHTML=`<span>${escape(tr('Content ratings','콘텐츠 등급'))}</span><strong>${escape(loading&&!prefs?tr('Loading…','불러오는 중…'):contentRatingSummary(prefs))}</strong>`;
    button.classList.toggle('needs-choice',!prefs?.configured);
  }
  function renderDialog(){
    if(!dialog)return;
    dialog.innerHTML=`<form class="civitai-ratings-form"><header><div><span class="eyebrow">CIVITAI</span><h2 id="civitai-ratings-title">${escape(tr('Choose what you see','표시할 콘텐츠 등급 선택'))}</h2></div><button type="button" class="icon-button" data-ratings-close aria-label="${escape(tr('Close','닫기'))}" ${saving?'disabled':''}>×</button></header><p>${escape(tr('One preference for Civitai Search, Curate, collections and remote previews. Your local Assets and Studio drafts are unchanged.','검색, 큐레이트, 컬렉션과 Civitai 미리보기에 함께 적용됩니다. 로컬 자산과 스튜디오 초안에는 적용되지 않습니다.'))}</p><fieldset ${saving||loading?'disabled':''}><legend>${escape(tr('Show these ratings','표시할 등급'))}</legend><div class="civitai-rating-options">${CONTENT_RATING_OPTIONS.map(option=>`<label class="civitai-rating-option"><input type="checkbox" name="rating" value="${option.id}" ${draft.includes(option.id)?'checked':''}><strong>${option.label}</strong><span>${escape(option.description[getLocale()==='ko'?1:0])}</span></label>`).join('')}</div><div class="civitai-rating-presets"><button type="button" class="button" data-ratings-preset="general">PG + PG-13</button><button type="button" class="button" data-ratings-preset="all">${escape(tr('All ratings','모든 등급'))}</button></div></fieldset><p class="civitai-ratings-note">${escape(tr('Ratings come from Civitai. Previews without a clear rating appear only when all ratings are selected. Civitai account or regional restrictions may still apply.','Civitai에서 제공한 등급을 사용합니다. 등급이 불명확한 미리보기는 모든 등급을 선택했을 때만 표시됩니다. Civitai 계정이나 지역 제한은 별도로 적용될 수 있습니다.'))}</p><p class="civitai-ratings-error" role="alert" ${error?'':'hidden'}>${escape(error)}</p>${error&&!prefs?`<button class="button" type="button" data-ratings-retry>${escape(tr('Retry','다시 시도'))}</button>`:''}<footer><span role="status">${escape(saving?tr('Saving…','저장 중…'):loading?tr('Loading your preference…','설정을 불러오는 중…'):draft.length?tr('Saved on this PC','이 PC에 저장됩니다'):tr('Select at least one rating','등급을 하나 이상 선택하세요'))}</span><button class="button" type="button" data-ratings-close ${saving?'disabled':''}>${escape(prefs?.configured?tr('Cancel','취소'):tr('Later','나중에'))}</button><button class="button primary" type="submit" ${saving||loading||!prefs||!draft.length?'disabled':''}>${escape(tr('Save preference','설정 저장'))}</button></footer></form>`;
  }
  function ensureDialog(){
    if(dialog)return;
    dialog=documentRef.createElement('dialog');dialog.className='civitai-ratings-dialog';dialog.setAttribute('aria-labelledby','civitai-ratings-title');documentRef.body.append(dialog);
    dialog.addEventListener('click',event=>{
      if(event.target===dialog||event.target.closest('[data-ratings-close]')){if(!saving)dialog.close();return;}
      const preset=event.target.closest('[data-ratings-preset]');if(preset&&!saving&&!loading){dirty=true;draft=preset.dataset.ratingsPreset==='all'?CONTENT_RATING_OPTIONS.map(option=>option.id):['PG','PG13'];renderDialog();dialog.querySelector(`[data-ratings-preset="${preset.dataset.ratingsPreset}"]`)?.focus();}
      if(event.target.closest('[data-ratings-retry]'))load();
    });
    dialog.addEventListener('change',event=>{if(event.target.name!=='rating'||saving)return;dirty=true;draft=CONTENT_RATING_OPTIONS.filter(option=>option.id===event.target.value?event.target.checked:draft.includes(option.id)).map(option=>option.id);const value=event.target.value;renderDialog();dialog.querySelector(`input[value="${value}"]`)?.focus();});
    dialog.addEventListener('submit',event=>{event.preventDefault();save();});
    dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
    dialog.addEventListener('close',()=>{if(trigger?.isConnected)trigger.focus({preventScroll:true});});
  }
  async function api(body){
    const response=await fetchImpl('/api/civitai/content-ratings',body?{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)}:{});
    const data=await response.json();if(!response.ok)throw new Error(data.error?.message||data.message||tr('Could not load content ratings.','콘텐츠 등급을 불러오지 못했습니다.'));
    return data;
  }
  function publish(next){const changed=JSON.stringify(prefs)!==JSON.stringify(next);prefs=next;renderButton();if(changed)onChange(prefs);}
  async function load(){
    if(request)return request;if(saving)return prefs;const current=++sequence;loading=true;error='';renderButton();if(dialog?.open)renderDialog();
    request=(async()=>{try{const next=await api();if(current!==sequence)return prefs;publish(next);if(dialog?.open&&!dirty)draft=[...next.levels];return prefs;}catch(err){if(current===sequence)error=err.message;return null;}finally{if(current===sequence){loading=false;request=null;renderButton();if(dialog?.open)renderDialog();if(active&&!prompted&&!prefs?.configured){prompted=true;open();}}}})();return request;
  }
  function open(button){
    ensureDialog();trigger=button||nav?.querySelector('[data-civitai-ratings]')||documentRef.activeElement;dirty=false;draft=[...(prefs?.levels||[])];prompted=true;renderDialog();if(!dialog.open)dialog.showModal();if(!prefs&&!loading&&!error)load();
  }
  async function save(){
    if(saving||loading||!prefs||!draft.length)return;saving=true;error='';renderDialog();
    try{const next=await api({levels:[...draft]});publish(next);dialog.close();}catch(err){error=err.message;}finally{saving=false;renderDialog();}
  }
  function attach(element,{enabled=true,prompt=true,visible:showButton=true}={}){
    nav=element;active=enabled&&prompt;visible=enabled&&showButton;if(!enabled){renderButton();if(dialog?.open&&!saving)dialog.close();return;}
    renderButton();load();
  }
  return {attach,open,load,getPreference:()=>prefs};
}
