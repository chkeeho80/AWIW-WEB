import { getLocale } from './i18n.js';
import { createDownloadSettings } from './download-settings.js';
import { renderThemeSettings } from './theme-settings.js';
import { createActivity } from './activity.js';
import { createComponentSettings } from './component-settings.js';
import { createConnectionSettings } from './connection-settings.js';
import { createServerControls } from './server-controls.js';

export function createUtilities({escapeHtml,toast=()=>{},navigate=()=>{},openModel=()=>{},openMedia,componentPreferences}={}) {
  const esc=escapeHtml, tr=(en,ko)=>getLocale()==='ko'?ko:en;
  const downloads=createDownloadSettings({escapeHtml,toast});
  const connections=createConnectionSettings({escapeHtml,toast});
  const serverControls=createServerControls({escapeHtml});
  const activity=createActivity({escapeHtml,toast,navigate,openModel,openMedia});
  const componentSettings=createComponentSettings({preferences:componentPreferences,tr,escapeHtml:esc,navigate});
  let root=null,category='',leaf='';
  const isActivity=()=>category==='tasks'||category==='activity';
  function settings(){if(leaf==='general')return `<section class="settings-workspace settings-general-workspace">
      <div class="settings-general-regions">
        <section class="settings-region settings-appearance-region" aria-labelledby="settings-appearance-title">
          <header class="settings-region-header"><h2 id="settings-appearance-title">${tr('Appearance','화면 설정')}</h2></header>
          <div class="settings-region-body">
            <div class="settings-section">${renderThemeSettings(tr)}</div>
            <div class="settings-section">
              <label class="settings-row"><span>${tr('Language','언어')}</span><select id="language-select"><option value="en" ${getLocale()==='en'?'selected':''}>English</option><option value="ko" ${getLocale()==='ko'?'selected':''}>한국어</option></select></label>
              <label class="settings-row"><span>${tr('Reduce motion','움직임 줄이기')}<small>${tr('Use simpler transitions and animations.','화면 전환과 애니메이션을 간소화합니다.')}</small></span><input id="reduce-motion" type="checkbox" ${document.body.classList.contains('reduce-motion')?'checked':''}></label>
            </div>
            ${componentPreferences?`<div data-u-component-settings>${componentSettings.render()}</div>`:''}
          </div>
          <footer class="settings-form-actions settings-browser-note"><span>${tr('Appearance changes apply immediately in this browser.','화면 설정은 이 브라우저에 바로 적용됩니다.')}</span></footer>
        </section>
        <div data-u-server-controls>${serverControls.render()}</div>
      </div>
    </section>`;
    if(leaf==='downloads')return downloads.render();
    return connections.render();
  }
  function render(c=category,l=leaf,params) {
    category=c;leaf=l;
    if(isActivity())return activity.render(c==='activity'?'history':'tasks',params);
    return `<div class="live-utilities">${settings()}</div>`;
  }
  function mount(element,c,l,params) {
    unmount();root=element;category=c;leaf=l;
    if(isActivity()){activity.mount(element,c==='activity'?'history':'tasks',params);return;}
    if(l==='downloads'){downloads.mount(element);return;}
    if(l!=='general')connections.mount(element);else{componentSettings.mount(root.querySelector('[data-u-component-settings]'));serverControls.mount(root.querySelector('[data-u-server-controls]'));}
  }
  function unmount() {downloads.unmount();connections.unmount();activity.unmount();componentSettings.unmount();serverControls.unmount();if(root){root.onclick=null;root.onchange=null;}root=null;}
  return {render,mount,unmount};
}
