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
  let root=null,category='',leaf='',stopScaleUpdates=()=>{},settingsController=null,stopGeneralPreview=()=>{};
  const isActivity=()=>category==='tasks'||category==='activity';
  function scaleControls(){
    const selected=window.awiwUiScale?.get()||'auto';
    return `<section class="settings-card settings-ui-scale" aria-labelledby="settings-ui-scale-title"><h3 id="settings-ui-scale-title">${tr('UI size','화면 크기')}<small>${tr('Text and controls on high-resolution displays','고해상도 모니터에서 글자와 버튼 크기')}</small></h3><div class="settings-ui-scale-options" role="group" aria-label="${tr('UI size','화면 크기')}">${['auto','100','125','150'].map(value=>`<button type="button" data-u-action="ui-scale" data-u-scale="${value}" aria-pressed="${value===selected}"><strong>${value==='auto'?tr('Auto','자동'):value+'%'}</strong><small ${value==='auto'?'data-u-scale-status':''}>${value==='auto'?'':({'100':tr('1920 baseline','1920 기준'),'125':tr('2560 displays','2560급 화면'),'150':tr('4K displays','4K 화면')})[value]}</small></button>`).join('')}</div><p class="settings-field-note muted">${tr('Auto follows the available screen width. A manual choice is remembered.','자동은 화면 폭으로 정해요. 직접 고르면 그 값을 기억합니다.')}</p></section>`;
  }
  function paintScale(snapshot){
    if(!root)return;
    snapshot ||= window.awiwUiScale?.snapshot();
    if(!snapshot)return;
    root.querySelectorAll('[data-u-scale]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.uScale===snapshot.preference)));
    const status=root.querySelector('[data-u-scale-status]');
    if(status)status.textContent=tr('Currently ','지금 ')+Math.round((snapshot.preference==='auto'?snapshot.scale:window.innerWidth>=3200?1.5:window.innerWidth>=2400?1.25:1)*100)+'% · '+window.innerWidth+' × '+window.innerHeight;
    if(!snapshot.persisted)toast(tr('This browser could not save the UI size.','이 브라우저에 화면 크기를 저장하지 못했습니다.'),{kind:'error'});
    paintGeneralPreview();
  }
  function rememberSidebar(){try{return localStorage.getItem('awiw.sidebar-remember')!=='false';}catch{return true;}}
  function paintGeneralPreview(){
    if(!root||leaf!=='general')return;
    const theme=document.documentElement.dataset.theme||'light',scale=window.awiwUiScale?.snapshot()?.scale||1;
    const label=root.querySelector('[data-general-preview-title]');if(label)label.textContent=tr('Preview','미리보기')+' · '+(theme==='dark'?tr('Dark','다크'):tr('Light','라이트'))+' · '+Math.round(scale*100)+'%';
    const image=root.querySelector('[data-general-preview-image]');if(image)image.src='/public/settings/theme-'+theme+'.png';
    root.querySelectorAll('[data-general-language]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.generalLanguage===getLocale())));
    root.querySelectorAll('[data-general-motion]').forEach(button=>button.setAttribute('aria-pressed',String((button.dataset.generalMotion==='true')===document.body.classList.contains('reduce-motion'))));
  }
  function general(){return `<section class="settings-workspace settings-general-workspace settings-v3"><div class="settings-regions settings-general-regions">
    <div class="settings-general-main" data-settings-scroll>
      <section class="settings-card settings-appearance-region" aria-label="${tr('Appearance','화면 모드')}">${renderThemeSettings(tr)}</section>
      ${scaleControls()}
      <section class="settings-card settings-browser-options">
        <div class="settings-preference-row"><span><strong>${tr('Display language','화면 언어')}</strong><small>${tr('Menus and guidance; your works and prompts stay unchanged.','메뉴와 안내 문구 · 작품과 프롬프트 내용은 바뀌지 않아요.')}</small></span><div class="settings-segment" role="group" aria-label="${tr('Display language','화면 언어')}"><button type="button" data-general-language="ko" aria-pressed="${getLocale()==='ko'}">한국어</button><button type="button" data-general-language="en" aria-pressed="${getLocale()==='en'}">English</button></div><select id="language-select" hidden aria-hidden="true" tabindex="-1"><option value="en" ${getLocale()==='en'?'selected':''}>English</option><option value="ko" ${getLocale()==='ko'?'selected':''}>한국어</option></select></div>
        <label class="settings-preference-row"><span><strong>${tr('Remember sidebar state','사이드바 접힘 기억')}</strong><small>${tr('Restore the menu as you left it.','접은 상태를 다음에도 유지')}</small></span><input class="settings-switch" id="remember-sidebar" type="checkbox" ${rememberSidebar()?'checked':''}></label>
        <div class="settings-preference-row settings-panel-sizes"><span><strong>${tr('Panel sizes','패널 크기')}</strong><small>${tr('Restore workspace panels to their default widths.','작업 화면에서 조절한 패널 너비를 기본값으로 되돌려요.')}</small><small data-u-panel-sizes-status role="status"></small></span><button type="button" class="button" data-u-action="reset-panel-sizes">${tr('Reset to defaults','기본 크기로 되돌리기')}</button></div>
        <div class="settings-preference-row"><span><strong>${tr('Reduce motion','움직임 줄이기')}</strong><small>${tr('Reduce transitions and progress animations.','화면 전환과 진행 표시 애니메이션을 줄여요.')}</small></span><div class="settings-segment" role="group" aria-label="${tr('Reduce motion','움직임 줄이기')}"><button type="button" data-general-motion="false" aria-pressed="${!document.body.classList.contains('reduce-motion')}">${tr('Standard','기본')}</button><button type="button" data-general-motion="true" aria-pressed="${document.body.classList.contains('reduce-motion')}">${tr('Reduced','항상 줄이기')}</button></div><input id="reduce-motion" type="checkbox" hidden aria-hidden="true" tabindex="-1" ${document.body.classList.contains('reduce-motion')?'checked':''}></div>
      </section>
      ${componentPreferences?`<section class="settings-card" data-u-component-settings>${componentSettings.render()}</section>`:''}
      <div class="settings-card settings-server-card" data-u-server-controls>${serverControls.render()}</div>
    </div>
    <aside class="settings-general-inspector settings-inspector"><section class="settings-preview"><h2 data-general-preview-title>${tr('Preview','미리보기')}</h2><div class="settings-preview-card"><img data-general-preview-image src="/public/settings/theme-${document.documentElement.dataset.theme==='dark'?'dark':'light'}.png" alt="${tr('Selected appearance preview','선택한 화면 모드 미리보기')}"><h3>${tr('General','일반')}</h3><p>${tr('Your workspace, in your chosen appearance.','선택한 화면 모드가 앱 전체에 적용돼요.')}</p><button type="button" class="button primary" disabled>${tr('Button','버튼')}</button></div><p class="settings-field-note">${tr('Changes apply immediately and are remembered in this browser.','바꾸는 즉시 앱 전체에 적용돼요. 이 브라우저에 저장됩니다.')}</p></section><section class="settings-card settings-about"><h2>${tr('This AWIW','이 AWIW')}</h2><dl class="settings-facts"><div><dt>${tr('Version','버전')}</dt><dd data-general-version>${esc(appUpdates?.snapshot?.current?.version||tr('Reading…','확인 중…'))}</dd></div><div><dt>${tr('Data folder','데이터 폴더')}</dt><dd data-general-data-directory>${tr('Reading…','확인 중…')}</dd></div><div><dt>${tr('Server','서버 주소')}</dt><dd>${esc(location.host)}</dd></div></dl></section></aside>
    </div></section>`;}
  function settings(params){if(leaf==='general')return general();
    if(leaf==='updates')return appUpdates?.render()||'';
    if(leaf==='downloads')return downloads.render();
    if(leaf==='ai-connections')return aiConnections.render();
    return connections.render(params || new URLSearchParams());
  }
  function render(c=category,l=leaf,params) {
    category=c;leaf=l;
    if(isActivity())return activity.render(c==='activity'?'history':'tasks',params);
    return `<div class="live-utilities settings-v2 settings-v3-shell"><div class="settings-v2-panel"><div data-settings-panel>${settings(params)}</div></div></div>`;
  }
  function mount(element,c,l,params) {
    unmount();root=element;category=c;leaf=l;
    if(isActivity()){activity.mount(element,c==='activity'?'history':'tasks',params);return;}
    if(!root.querySelector('[data-settings-panel]'))root.innerHTML=render(c,l,params);
    const panel=root.querySelector('[data-settings-panel]');
    settingsController=new root.ownerDocument.defaultView.AbortController();
    root.addEventListener('click',event=>{const button=event.target.closest('[data-u-action="ui-scale"]');if(button)window.awiwUiScale?.set(button.dataset.uScale);},{signal:settingsController.signal});
    stopScaleUpdates=window.awiwUiScale?.subscribe(paintScale)||(()=>{});
    if(l==='updates'){appUpdates?.mount(panel);return;}
    if(l==='downloads'){downloads.mount(panel);return;}
    if(l==='ai-connections'){aiConnections.mount(panel);return;}
    if(l!=='general')connections.mount(panel,params);else{
      root.onclick=event=>{
        const language=event.target.closest('[data-general-language]');if(language){const select=root.querySelector('#language-select');select.value=language.dataset.generalLanguage;select.dispatchEvent(new Event('change',{bubbles:true}));return;}
        const motion=event.target.closest('[data-general-motion]');if(motion){const input=root.querySelector('#reduce-motion');input.checked=motion.dataset.generalMotion==='true';input.dispatchEvent(new Event('change',{bubbles:true}));paintGeneralPreview();return;}
        if(!event.target.closest('[data-u-action="reset-panel-sizes"]'))return;
        const {persisted}=resetPanelSizes();
        const status=root.querySelector('[data-u-panel-sizes-status]');
        if(status)status.textContent=persisted
          ?tr('Panel sizes reset to their defaults.','패널 너비를 기본값으로 되돌렸습니다.')
          :tr('Panel sizes reset for this session. This browser could not save the reset.','이번 실행의 패널 너비를 기본값으로 되돌렸습니다. 브라우저에 초기화 상태를 저장하지 못했습니다.');
      };
      root.onchange=event=>{if(event.target.id==='remember-sidebar'){try{localStorage.setItem('awiw.sidebar-remember',String(event.target.checked));window.dispatchEvent(new CustomEvent('awiw:sidebarrememberchange',{detail:{remember:event.target.checked}}));}catch{event.target.checked=!event.target.checked;toast(tr('This browser could not save the sidebar preference.','사이드바 설정을 저장하지 못했습니다.'),{kind:'error'});}}};
      const paint=()=>paintGeneralPreview();window.addEventListener('awiw:themechange',paint);stopGeneralPreview=()=>window.removeEventListener('awiw:themechange',paint);paint();
      const target=root,signal=settingsController.signal;
      for(const [url,selector,read]of[
        ['/api/settings/downloads','[data-general-data-directory]',data=>typeof data?.downloadFallbackPath==='string'&&/[\\/]downloads[\\/]?$/.test(data.downloadFallbackPath)?data.downloadFallbackPath.replace(/[\\/]downloads[\\/]?$/,''):null],
        ['/api/app/updates','[data-general-version]',data=>data?.current?.version],
      ])void fetch(url,{signal}).then(response=>response.ok?response.json():null).then(data=>{if(root!==target||signal.aborted)return;const field=root.querySelector(selector);if(field)field.textContent=read(data)||tr('Unavailable','확인 불가');}).catch(()=>{if(root!==target||signal.aborted)return;const field=root.querySelector(selector);if(field)field.textContent=tr('Unavailable','확인 불가');});
      componentSettings.mount(root.querySelector('[data-u-component-settings]'));serverControls.mount(root.querySelector('[data-u-server-controls]'));
    }
  }
  function unmount() {settingsController?.abort();settingsController=null;stopGeneralPreview();stopGeneralPreview=()=>{};stopScaleUpdates();stopScaleUpdates=()=>{};downloads.unmount();connections.unmount();aiConnections.unmount();activity.unmount();componentSettings.unmount();serverControls.unmount();appUpdates?.unmount();if(root){root.onclick=null;root.onchange=null;}root=null;}
  return {render,mount,unmount};
}
