// What opens beside the globe for the settings AWIW keeps itself: plain words, the chosen one lit.
// Each choice is saved the way it was saved before; only how it is shown is new.
import { getLocale } from './i18n.js';
import { createServerControls } from './server-controls.js';
import { createComponentSettings } from './component-settings.js';
import { resetPanelSizes } from './panel-size-preferences.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createGlobePanels({ toast = () => {}, navigate = () => {}, componentPreferences, appUpdates } = {}) {
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  const words = (name, current, choices) => `<div class="sgp-words" role="group">${choices.map(([value, label]) => `<button type="button" data-sgp="${name}" data-value="${esc(value)}" aria-pressed="${String(value) === String(current)}">${esc(label)}</button>`).join('')}</div>`;
  const row = (label, body, note = '') => `<div class="sgp-row"><span class="sgp-k">${esc(label)}</span><div class="sgp-v">${body}${note ? `<small ${note.attr || ''}>${esc(note.text || '')}</small>` : ''}</div></div>`;
  const head = (group, title) => `<p class="sgp-group">${esc(group)}</p><h2 class="sgp-title" data-sg-anchor>${esc(title)}</h2>`;

  function home(host) {
    const win = host.ownerDocument.defaultView, stop = new win.AbortController(), server = createServerControls({ escapeHtml: esc });
    const components = componentPreferences ? createComponentSettings({ preferences: componentPreferences, tr, escapeHtml: esc, navigate }) : null;
    let localAi = null;
    host.innerHTML = `<div class="sgp">${head(tr('AWIW itself', 'AWIW 자체'), tr('This AWIW', '이 AWIW'))}
      <p class="sgp-say">${tr('AWIW <b data-sgp-version>…</b> is running on this PC at <b>' + esc(win.location.host) + '</b>.', 'AWIW <b data-sgp-version>…</b> 이 이 PC의 <b>' + esc(win.location.host) + '</b> 에서 켜져 있습니다.')}<br>${tr('What you make and your settings are kept in <b data-sgp-folder>…</b>', '만든 것과 설정은 <b data-sgp-folder>…</b> 에 모입니다.')}</p>
      <div class="sgp-server" data-sgp-server>${server.render()}</div>
      ${row(tr('AI on this PC', '이 PC의 AI'), `<button type="button" class="sgp-act" data-sgp="local-ai">${esc(tr('Choose and prepare', '고르고 준비하기'))}</button>`, { text: tr('The models that read pictures for a remix and write for video and music.', '리믹스에서 그림을 읽고 영상·음악 글을 쓰는 모델') })}
      ${components ? `<div class="sgp-components" data-sgp-components>${components.render()}</div>` : ''}</div>`;
    const put = (selector, value) => { const field = host.querySelector(selector); if (field) field.textContent = value || tr('unknown', '확인 불가'); };
    put('[data-sgp-version]', appUpdates?.snapshot?.current?.version);
    void fetch('/api/settings/downloads', { signal: stop.signal }).then(response => response.ok ? response.json() : null).then(data => put('[data-sgp-folder]', data?.dataDirectory)).catch(() => {});
    if (!appUpdates?.snapshot?.current?.version) void fetch('/api/app/updates', { signal: stop.signal }).then(response => response.ok ? response.json() : null).then(data => put('[data-sgp-version]', data?.current?.version)).catch(() => {});
    host.addEventListener('click', event => { if (!event.target.closest('[data-sgp="local-ai"]')) return;
      void import('./composer-ai-setup.js').then(module => { if (stop.signal.aborted) return; localAi?.close({ notify: false, restoreFocus: false }); localAi = module.createComposerAiSetup({ toast }); localAi.open(); }).catch(error => toast(error.message, { kind: 'error' })); }, { signal: stop.signal });
    server.mount(host.querySelector('[data-sgp-server]')); components?.mount(host.querySelector('[data-sgp-components]'));
    return () => { stop.abort(); localAi?.close({ notify: false, restoreFocus: false }); server.unmount(); components?.unmount(); };
  }

  function screen(host) {
    const doc = host.ownerDocument, win = doc.defaultView, stop = new win.AbortController(), scale = win.awiwUiScale;
    const remember = () => { try { return win.localStorage.getItem('awiw.sidebar-remember') !== 'false'; } catch { return true; } };
    const calm = () => doc.body.classList.contains('reduce-motion');
    host.innerHTML = `<div class="sgp">${head(tr('AWIW itself', 'AWIW 자체'), tr('Screen', '화면'))}
      <p class="sgp-say">${esc(tr('A choice applies at once and is remembered in this browser.', '고르는 즉시 앱 전체에 적용되고, 이 브라우저에 기억됩니다.'))}</p>
      ${row(tr('Size of text and buttons', '글자와 버튼 크기'), words('scale', scale?.get() || 'auto', [['auto', tr('Auto', '자동')], ['100', '100%'], ['125', '125%'], ['150', '150%']]), { attr: 'data-sgp-scale' })}
      ${row(tr('Language', '언어'), words('language', getLocale(), [['ko', '한국어'], ['en', 'English']]) + `<select id="language-select" hidden aria-hidden="true" tabindex="-1"><option value="en"${getLocale() === 'en' ? ' selected' : ''}>English</option><option value="ko"${getLocale() === 'ko' ? ' selected' : ''}>한국어</option></select>`, { text: tr('Menus and guidance; your works stay as they are.', '메뉴와 안내 문구만 바뀌고 작품은 그대로입니다.') })}
      ${row(tr('Motion', '움직임'), words('motion', calm(), [[false, tr('As designed', '그대로')], [true, tr('Less', '줄이기')]]) + `<input id="reduce-motion" type="checkbox" hidden aria-hidden="true" tabindex="-1"${calm() ? ' checked' : ''}>`)}
      ${row(tr('Side menu', '옆 메뉴'), words('sidebar', remember(), [[true, tr('Opens as I left it', '접은 대로 기억')], [false, tr('Always opens wide', '늘 펼쳐서 시작')]]))}
      ${row(tr('Panel widths', '패널 너비'), `<button type="button" class="sgp-act" data-sgp="panels">${esc(tr('Back to the first widths', '처음 너비로 되돌리기'))}</button>`, { attr: 'data-sgp-panels role="status"' })}</div>`;
    const press = (name, value) => host.querySelectorAll(`[data-sgp="${name}"]`).forEach(button => button.setAttribute('aria-pressed', String(button.dataset.value === String(value))));
    const paintScale = snapshot => { snapshot ||= scale?.snapshot(); if (!snapshot) return; press('scale', snapshot.preference); const note = host.querySelector('[data-sgp-scale]');
      if (note) note.textContent = tr('Now ', '지금 ') + Math.round(snapshot.scale * 100) + '% · ' + win.innerWidth + ' × ' + win.innerHeight; if (snapshot.persisted === false) toast(tr('This browser could not save the size.', '이 브라우저에 크기를 저장하지 못했습니다.'), { kind: 'error' }); };
    const stopScale = scale?.subscribe(paintScale) || (() => {}); paintScale();
    host.addEventListener('click', event => { const button = event.target.closest('[data-sgp]'); if (!button) return; const name = button.dataset.sgp, value = button.dataset.value;
      if (name === 'scale') scale?.set(value);
      else if (name === 'language') { const select = host.querySelector('#language-select'); if (select.value !== value) { select.value = value; select.dispatchEvent(new win.Event('change', { bubbles: true })); } }
      else if (name === 'motion') { const input = host.querySelector('#reduce-motion'); input.checked = value === 'true'; input.dispatchEvent(new win.Event('change', { bubbles: true })); press('motion', value); }
      else if (name === 'sidebar') { try { win.localStorage.setItem('awiw.sidebar-remember', value); win.dispatchEvent(new win.CustomEvent('awiw:sidebarrememberchange', { detail: { remember: value === 'true' } })); press('sidebar', value); } catch { toast(tr('This browser could not save the side menu choice.', '옆 메뉴 설정을 저장하지 못했습니다.'), { kind: 'error' }); } }
      else if (name === 'panels') { const { persisted } = resetPanelSizes(), note = host.querySelector('[data-sgp-panels]'); if (note) note.textContent = persisted ? tr('Back to the first widths.', '처음 너비로 되돌렸습니다.') : tr('Reset for now; this browser could not save it.', '지금만 되돌렸습니다. 브라우저에 저장하지 못했습니다.'); }
    }, { signal: stop.signal });
    return () => { stop.abort(); stopScale(); };
  }
  return { has: id => id === 'home' || id === 'screen', open: (id, host) => (id === 'screen' ? screen : home)(host) };
}
