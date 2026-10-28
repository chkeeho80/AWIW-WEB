import { getLocale } from './i18n.js';
import { createDownloadSettings } from './download-settings.js';
import { renderThemeSettings } from './theme-settings.js';
import { createActivity } from './activity.js';
import { createComponentSettings } from './component-settings.js';
import { createConnectionSettings } from './connection-settings.js';
import { createAiConnectionSettings } from './ai-connection-settings.js';
import { createServerControls } from './server-controls.js';
import { resetPanelSizes } from './panel-size-preferences.js';

export function createUtilities({escapeHtml,toast=()=>{},navigate=()=>{},openModel=()=>{},openMedia,componentPreferences,appUpdates}={}) {
  const esc=escapeHtml, tr=(en,ko)=>getLocale()==='ko'?ko:en;
  const downloads=createDownloadSettings({escapeHtml,toast});
  const connections=createConnectionSettings({escapeHtml,toast});
  const aiConnections=createAiConnectionSettings({escapeHtml,toast});
  const serverControls=createServerControls({escapeHtml});
  const activity=createActivity({escapeHtml,toast,navigate,openModel,openMedia});
  const componentSettings=createComponentSettings({preferences:componentPreferences,tr,escapeHtml:esc,navigate});
  let root=null,category='',leaf='';
  const isActivity=()=>category==='tasks'||category==='activity';
  function settings(params){if(leaf==='general')return `<section class="settings-workspace settings-general-workspace">
      <header class="studio-heading settings-studio-heading"><div><span class="studio-kicker">${tr('Settings / General','설정 / 일반')}</span><h1>${tr('General settings','일반 설정')}</h1></div><p>${tr('Choose how AWIW looks and behaves on this PC.','이 PC에서 AWIW의 화면과 동작을 설정합니다.')}</p></header>
      <div class="settings-general-regions">
        <section class="settings-region settings-appearance-region" aria-labelledby="settings-appearance-title">
          <header class="settings-region-header"><div class="settings-region-heading"><h2 id="settings-appearance-title">${tr('Appearance','화면 설정')}</h2><p>${tr('Theme, language and workspace preferences','테마·언어·작업 공간 설정')}</p></div></header>
          <div class="settings-region-body">
            <div class="settings-section">${renderThemeSettings(tr)}</div>
            <div class="settings-section">
              <h3>${tr('Language & motion','언어 및 움직임')}</h3>
              <label class="settings-row"><span>${tr('Language','언어')}</span><select id="language-select"><option value="en" ${getLocale()==='en'?'selected':''}>English</option><option value="ko" ${getLocale()==='ko'?'selected':''}>한국어</option></select></label>
              <label class="settings-row"><span>${tr('Reduce motion','움직임 줄이기')}<small>${tr('Use simpler transitions and animations.','화면 전환과 애니메이션을 간소화합니다.')}</small></span><input id="reduce-motion" type="checkbox" ${document.body.classList.contains('reduce-motion')?'checked':''}></label>
            </div>
            <section class="settings-section settings-panel-sizes" aria-labelledby="settings-panel-sizes-title">
              <h3 id="settings-panel-sizes-title">${tr('Panel sizes','패널 너비')}</h3>
              <p class="settings-field-note muted">${tr('Restore the default panel widths for all workspaces in this browser.','이 브라우저의 모든 작업 공간에서 패널 너비를 기본값으로 되돌립니다.')}</p>
              <button type="button" class="button" data-u-action="reset-panel-sizes">${tr('Reset panel sizes','패널 너비 초기화')}</button>
              <p class="settings-field-note" data-u-panel-sizes-status role="status"></p>
            </section>
            ${componentPreferences?`<div data-u-component-settings>${componentSettings.render()}</div>`:''}
          </div>
          <footer class="settings-form-actions settings-browser-note"><span>${tr('Appearance changes apply immediately in this browser.','화면 설정은 이 브라우저에 바로 적용됩니다.')}</span></footer>
        </section>
        <div data-u-server-controls>${serverControls.render()}</div>
      </div>
    </section>`;
    if(leaf==='updates')return appUpdates?.render()||'';
    if(leaf==='downloads')return downloads.render();
    if(leaf==='ai-connections')return aiConnections.render();
    return connections.render(params || new URLSearchParams());
  }
  function render(c=category,l=leaf,params) {
    category=c;leaf=l;
    if(isActivity())return activity.render(c==='activity'?'history':'tasks',params);
    return `<div class="live-utilities">${settings(params)}</div>`;
  }
  function mount(element,c,l,params) {
    unmount();root=element;category=c;leaf=l;
    if(isActivity()){activity.mount(element,c==='activity'?'history':'tasks',params);return;}
    if(l==='updates'){appUpdates?.mount(element);return;}
    if(l==='downloads'){downloads.mount(element);return;}
    if(l==='ai-connections'){aiConnections.mount(element);return;}
    if(l!=='general')connections.mount(element,params);else{
      root.onclick=event=>{
        if(!event.target.closest('[data-u-action="reset-panel-sizes"]'))return;
        const {persisted}=resetPanelSizes();
        const status=root.querySelector('[data-u-panel-sizes-status]');
        if(status)status.textContent=persisted
          ?tr('Panel sizes reset to their defaults.','패널 너비를 기본값으로 되돌렸습니다.')
          :tr('Panel sizes reset for this session. This browser could not save the reset.','이번 실행의 패널 너비를 기본값으로 되돌렸습니다. 브라우저에 초기화 상태를 저장하지 못했습니다.');
      };
      componentSettings.mount(root.querySelector('[data-u-component-settings]'));serverControls.mount(root.querySelector('[data-u-server-controls]'));
    }
  }
  function unmount() {downloads.unmount();connections.unmount();aiConnections.unmount();activity.unmount();componentSettings.unmount();serverControls.unmount();appUpdates?.unmount();if(root){root.onclick=null;root.onchange=null;}root=null;}
  return {render,mount,unmount};
}
