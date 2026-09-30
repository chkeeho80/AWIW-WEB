export function createComponentSettings({preferences, tr, escapeHtml:esc, navigate}) {
  let host = null, unsubscribe = null;
  function render() {
    if (!preferences) return '';
    const s = preferences.get();
    return `<section class="panel settings-panel"><h2>${tr('Asset navigation', '자산관리 메뉴')}</h2>
      <label class="settings-row" for="component-visibility"><span>${tr('Supporting models', '보조 모델 표시')}</span>
      <select id="component-visibility" ${!s.loaded || s.busy ? 'disabled' : ''}>
        ${[['auto',tr('Show after Comfy registration','Comfy 등록 후 자동 표시')],['show',tr('Always show','항상 표시')],['hide',tr('Hide','숨기기')]].map(([value,label])=>`<option value="${value}" ${s.visibility===value?'selected':''}>${label}</option>`).join('')}
      </select></label>
      <p class="small muted">${tr('Manage VAEs, encoders and other supporting files in Assets → Components. Once enabled automatically, it stays available after removing a Comfy connection. You can also enable it for other generation tools.','Assets → 보조 모델에서 VAE·인코더 등을 관리합니다. 자동으로 표시된 메뉴는 Comfy 연결을 해제해도 유지됩니다. 다른 생성 도구를 사용할 때도 직접 켤 수 있습니다.')}</p>
      <p class="small muted">${tr('Showing this category does not start a scan. Choose folders in Components when you are ready.','메뉴를 표시하는 것만으로 스캔이 시작되지는 않습니다. 보조 모델 화면에서 폴더를 선택해 시작하세요.')}</p>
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
