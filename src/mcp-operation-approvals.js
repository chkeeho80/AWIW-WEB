import { getLocale } from './i18n.js';

const text = (en, ko) => getLocale() === 'ko' ? ko : en;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

// The owner surface is intentionally outside the MCP catalog. Reviewing does
// not imply approving; only the explicit button sends the displayed digest.
export function mountMcpOperationApprovals({ doc = document, fetchImpl = fetch, intervalMs = 4000 } = {}) {
  const button = doc.createElement('button');
  button.className = 'asset-activity'; button.hidden = true; button.type = 'button'; button.id = 'mcp-operation-requests';
  doc.querySelector('.header-trailing')?.append(button);
  const dialog = doc.createElement('dialog'); dialog.className = 'mcp-operation-dialog'; doc.body.append(dialog);
  dialog.setAttribute('aria-labelledby', 'mcp-operation-approval-title');
  let items = [], storage = null, busy = false, stopped = false, timer;
  const request = async (path, body) => {
    const response = await fetchImpl(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) } : undefined);
    const result = await response.json(); if (!response.ok) throw new Error(result.error?.message || text('Could not read operation state.', '요청 상태를 확인하지 못했어요.')); return result;
  };
  function render() {
    const focusId = doc.activeElement?.closest('[data-operation-id]')?.dataset.operationId;
    const recoveryRequired = storage?.mutationsAllowed === false;
    button.hidden = items.length === 0 && !recoveryRequired;
    button.textContent = recoveryRequired
      ? text('AI execution needs attention', 'AI 실행 기록 점검 필요')
      : text(`AI requests · ${items.length}`, `AI 실행 승인 · ${items.length}`);
    dialog.innerHTML = `<header><h2>${text('Confirm AI application requests', 'AI의 앱 작업 실행 승인')}</h2><button type="button" data-close>${text('Close', '닫기')}</button></header><p>${text('Check the exact target and arguments. Approving can delete files, install software, execute commands or transfer data externally. Closing this window does not approve anything.', '대상과 요청 내용을 확인하세요. 승인한 작업은 파일 삭제·설치·명령 실행·외부 전송을 할 수 있어요. 창을 닫아도 승인되지 않아요.')}</p><div data-approval-error role="status"></div>${items.map(item => `<article data-operation-id="${escape(item.id)}"><strong>${escape(item.title)}</strong><p>${escape(item.connectionLabel)} · ${escape(item.toolName)}</p><pre>${escape(JSON.stringify(item.arguments, null, 2))}</pre><p class="muted">${text('Expires', '만료')} ${escape(item.expiresAt)}</p><div class="toolbar"><button type="button" data-decide="deny">${text('Deny', '거절')}</button><button type="button" class="primary" data-decide="approve">${text('Approve this exact request', '이 내용으로 실행 승인')}</button></div></article>`).join('') || `<p>${text('No pending requests.', '승인을 기다리는 요청이 없어요.')}</p>`}`;
    dialog.querySelector('h2').id = 'mcp-operation-approval-title';
    if (recoveryRequired) {
      dialog.querySelector('h2').textContent = text('AI execution records need recovery', 'AI 실행 기록 복구 필요');
      dialog.querySelector('header + p').hidden = true;
      const warning = doc.createElement('p');
      warning.dataset.storageWarning = '';
      warning.setAttribute('role', 'alert');
      warning.textContent = text(
        'AWIW cannot safely read or save AI execution records. MCP operations that require execution confirmation are paused to prevent repeating an earlier operation. Existing records are preserved. Recover the execution record store before trying again; reconnecting the AI service does not repair it.',
        'AI 실행 기록을 안전하게 읽거나 저장하지 못해 실행 확인이 필요한 MCP 작업을 보류했어요. 이전 작업이 중복 실행되지 않도록 기존 기록은 보존했어요. 실행 기록을 복구한 뒤 다시 시도하세요. AI 서비스를 다시 연결하는 것으로 해결되지는 않아요.',
      );
      dialog.querySelector('[data-approval-error]').before(warning);
      for (const control of dialog.querySelectorAll('[data-decide]')) control.disabled = true;
    }
    for (const article of dialog.querySelectorAll('[data-operation-id]')) {
      const item = items.find(value => value.id === article.dataset.operationId);
      if (item?.review) {
        const title = doc.createElement('h3'), details = doc.createElement('pre');
        title.textContent = text('Verified target from AWIW', 'AWIW에서 확인한 실제 실행 대상');
        details.textContent = JSON.stringify(item.review, null, 2);
        article.insertBefore(title, article.querySelector('pre')); article.insertBefore(details, title.nextSibling);
      }
    }
    if (focusId) [...dialog.querySelectorAll('[data-operation-id]')].find(element => element.dataset.operationId === focusId)?.querySelector('button')?.focus();
  }
  async function refresh() {
    if (stopped || busy || doc.hidden) return;
    busy = true;
    try {
      const data = await request('/api/mcp/operations?status=pending');
      const next = data.items || [];
      const nextStorage = data.storage || null;
      if (JSON.stringify(items) !== JSON.stringify(next) || JSON.stringify(storage) !== JSON.stringify(nextStorage)) {
        items = next; storage = nextStorage; render();
      }
    } catch { /* A restart must not clear the owner's last displayed request. */ }
    finally { busy = false; if (!stopped) timer = setTimeout(refresh, intervalMs); }
  }
  button.addEventListener('click', () => { render(); dialog.showModal(); });
  dialog.addEventListener('click', async event => {
    if (event.target.closest('[data-close]')) { dialog.close(); return; }
    const decision = event.target.closest('[data-decide]'); if (!decision || storage?.mutationsAllowed === false) return;
    const item = items.find(value => value.id === decision.closest('[data-operation-id]')?.dataset.operationId); if (!item) return;
    for (const control of dialog.querySelectorAll('button')) control.disabled = true;
    try { await request(`/api/mcp/operations/${encodeURIComponent(item.id)}/${decision.dataset.decide}`, { digest: item.digest });
      items = items.filter(value => value.id !== item.id); render(); }
    catch (error) { dialog.querySelector('[data-approval-error]').textContent = error.message;
      for (const control of dialog.querySelectorAll('button')) control.disabled = false; }
  });
  const onFocus = () => { clearTimeout(timer); void refresh(); };
  doc.defaultView.addEventListener('focus', onFocus); void refresh();
  return { dispose() { stopped = true; clearTimeout(timer); doc.defaultView.removeEventListener('focus', onFocus); button.remove(); dialog.remove(); } };
}
