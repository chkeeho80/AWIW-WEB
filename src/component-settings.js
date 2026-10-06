export function createComponentSettings({preferences, tr, escapeHtml:esc, navigate}) {
  let host = null, unsubscribe = null;
  function render() {
    if (!preferences) return '';
    const s = preferences.get();
    return `<section class="settings-section settings-components-section"><h3>${tr('Asset navigation', '자산관리 메뉴')}</h3>
      <label class="settings-row" for="component-visibility"><span>${tr('Supporting models', '보조 모델 표시')}</span>
      <select id="component-visibility" ${!s.loaded || s.busy ? 'disabled' : ''}>
        ${[['auto',tr('Show after Comfy registration','Comfy 등록 후 자동 표시')],['show',tr('Always show','항상 표시')],['hide',tr('Hide','숨기기')]].map(([value,label])=>`<option value="${value}" ${s.visibility===value?'selected':''}>${label}</option>`).join('')}
      </select></label>
      <p class="settings-field-note muted">${tr('Manage VAEs, encoders and supporting files in Assets → Components. Automatic visibility stays on after a Comfy connection is removed.','Assets → 보조 모델에서 VAE·인코더 등을 관리합니다. 자동으로 표시된 메뉴는 Comfy 연결을 해제해도 유지됩니다.')}</p>
      <p class="settings-field-note muted">${tr('You can show this category for other tools. Scanning starts only after choosing folders in Components.','다른 도구를 사용할 때도 메뉴를 켤 수 있습니다. 스캔은 보조 모델에서 폴더를 선택한 후 시작됩니다.')}</p>
      ${s.error?`<p class="notice warning" role="alert">${esc(s.error)}</p><button type="button" class="button" data-component-setting-retry>${tr('Retry','다시 시도')}</button>`:!s.loaded?`<p class="small muted" role="status">${tr('Loading library preferences…','메뉴 설정을 불러오는 중…')}</p>`:''}
      ${s.visible?`<button type="button" class="button" data-component-setting-open>${tr('Open Components','보조 모델 열기')}</button>`:''}</section>`;
  }
  function paint() {
    if(!host?.isConnected)return;
    const focused=host.ownerDocument.activeElement?.id==='component-visibility';
    host.innerHTML=render();
    if(focused)host.querySelector('#component-visibility')?.focus();
  }
  function mount(element) {
    unmount();host=element;if(!host||!preferences)return;
    host.onchange=event=>{if(event.target.id==='component-visibility')void preferences.setVisibility(event.target.value);};
    host.onclick=event=>{
      if(event.target.closest('[data-component-setting-retry]'))void preferences.refresh();
      if(event.target.closest('[data-component-setting-open]'))navigate('assets/components');
    };
    unsubscribe=preferences.subscribe(paint);paint();void preferences.refresh();
  }
  function unmount(){unsubscribe?.();unsubscribe=null;if(host){host.onchange=null;host.onclick=null;}host=null;}
  return {render,mount,unmount};
}
