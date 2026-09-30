import { getLocale } from './i18n.js';
import { createDownloadSettings } from './download-settings.js';
import { renderThemeSettings } from './theme-settings.js';
import { createActivity } from './activity.js';
import { createComponentSettings } from './component-settings.js';

export function createUtilities({escapeHtml,toast=()=>{},navigate=()=>{},openModel=()=>{},openMedia,componentPreferences}={}) {
  const esc=escapeHtml, tr=(en,ko)=>getLocale()==='ko'?ko:en;
  const downloads=createDownloadSettings({escapeHtml,toast});
  const activity=createActivity({escapeHtml,toast,navigate,openModel,openMedia});
  const componentSettings=createComponentSettings({preferences:componentPreferences,tr,escapeHtml:esc,navigate});
  let root=null,category='',leaf='',epoch=0;
  const state={settings:null,error:''};
  const isActivity=()=>category==='tasks'||category==='activity';
  const api=async(url,body)=>{
    const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)}:{});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error?.message||'Request failed');
    return data;
  };
  const button=(label,action)=>`<button class="button" data-u-action="${action}">${label}</button>`;
  function settings(){const s=state.settings||{};if(leaf==='general')return `<section class="panel settings-panel"><h2>${tr('Appearance','화면 설정')}</h2>${renderThemeSettings(tr)}<label class="settings-row"><span>${tr('Language','언어')}</span><select id="language-select"><option value="en" ${getLocale()==='en'?'selected':''}>English</option><option value="ko" ${getLocale()==='ko'?'selected':''}>한국어</option></select></label><label class="settings-row"><span>${tr('Reduce motion','움직임 줄이기')}</span><input id="reduce-motion" type="checkbox" ${document.body.classList.contains('reduce-motion')?'checked':''}></label><p class="muted">${tr('Your libraries, drafts and connections are stored on this PC.','라이브러리·초안·연결 정보는 이 PC에 저장됩니다.')}</p></section>`;
    if(leaf==='downloads')return downloads.render();
    return `<section class="panel settings-panel"><h2>Civitai</h2><p>${tr('Public catalog browsing can work without a key. Your personal key is used by the local backend for protected resources and explicit draft submissions.','공개 카탈로그는 키 없이도 조회할 수 있습니다. 개인 키는 로컬 백엔드가 권한이 필요한 리소스와 명시적인 초안 전송에 사용합니다.')}</p><div class="toolbar"><span class="status-pill">${s.configured?tr('API key saved','API 키 저장됨'):tr('No API key','API 키 없음')}</span><span>${esc(s.source||'')}</span></div><label class="field">${tr('Personal API key','개인 API 키')}<input id="u-api-key" type="password" autocomplete="new-password" placeholder="${s.configured?tr('Enter a replacement key','교체할 키 입력'):tr('Enter API key','API 키 입력')}"></label><div class="toolbar">${button(tr('Save key','키 저장'),'save-key')}${s.configured?button(tr('Remove saved key','저장된 키 제거'),'remove-key'):''}${button(tr('Check connection','연결 확인'),'check')}</div><label class="settings-row"><span>${tr('Load Civitai previews','Civitai 미리보기 불러오기')}</span><input id="u-media" type="checkbox" ${s.mediaEnabled!==false?'checked':''}></label>${s.lastCheck?`<p class="notice">${esc(s.lastCheck.status)} · ${esc(s.lastCheck.at)}<br>${esc(s.lastCheck.error||s.lastCheck.note||'')}</p>`:''}<p class="small muted">${tr('Saving a key is separate from verifying access. Keys are never returned to the browser after saving.','키 저장과 접근 권한 확인은 별개입니다. 저장한 키는 브라우저에 다시 반환하지 않습니다.')}</p></section>`;
  }
  function render(c=category,l=leaf,params) {
    category=c;leaf=l;
    if(isActivity())return activity.render(c==='activity'?'history':'tasks',params);
    return `<div class="live-utilities">${state.error?`<p class="notice warning" role="alert">${esc(state.error)}</p>`:''}${settings()}${leaf==='general'&&componentPreferences?`<div data-u-component-settings>${componentSettings.render()}</div>`:''}</div>`;
  }
  function refresh() {
    if(!root?.isConnected||isActivity()||leaf==='downloads')return;
    root.innerHTML=render();bind();
  }
  async function load() {
    const currentEpoch=epoch,currentRoot=root;
    try {
      const settings=await api('/api/civitai/settings');
      if(epoch!==currentEpoch||root!==currentRoot)return;
      state.settings=settings;state.error='';
    } catch(error) { if(epoch!==currentEpoch||root!==currentRoot)return;state.error=error.message; }
    refresh();
  }
  function bind() {
    root.onclick=async event=>{
      const control=event.target.closest('[data-u-action]');if(!control)return;
      const action=control.dataset.uAction,currentEpoch=epoch,currentRoot=root;
      control.disabled=true;
      try {
        if(action==='save-key'){
          const key=root.querySelector('#u-api-key').value;
          if(!key.trim())throw new Error(tr('Enter a key first.','키를 먼저 입력하세요.'));
          await api('/api/civitai/settings',{apiKey:key});
        }
        if(action==='remove-key')await api('/api/civitai/settings',{apiKey:''});
        if(action==='check')await api('/api/civitai/check',{});
        if(epoch===currentEpoch&&root===currentRoot)await load();
      } catch(error) { if(epoch===currentEpoch&&root===currentRoot){state.error=error.message;refresh();} }
      finally {control.disabled=false;}
    };
    root.onchange=async event=>{
      if(event.target.id!=='u-media')return;
      const currentEpoch=epoch,currentRoot=root;
      try {const settings=await api('/api/civitai/settings',{mediaEnabled:event.target.checked});if(epoch===currentEpoch&&root===currentRoot)state.settings=settings;}
      catch(error){if(epoch===currentEpoch&&root===currentRoot){state.error=error.message;refresh();}}
    };
  }
  function mount(element,c,l,params) {
    unmount();root=element;category=c;leaf=l;
    if(isActivity()){activity.mount(element,c==='activity'?'history':'tasks',params);return;}
    if(l==='downloads'){downloads.mount(element);return;}
    bind();if(l!=='general')load();else componentSettings.mount(root.querySelector('[data-u-component-settings]'));
  }
  function unmount() {downloads.unmount();activity.unmount();componentSettings.unmount();epoch++;if(root){root.onclick=null;root.onchange=null;}root=null;}
  return {render,mount,unmount};
}
