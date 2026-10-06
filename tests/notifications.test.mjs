import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createNotifications } from '../src/notifications.js';
import { getLocale, setLocale } from '../src/i18n.js';

const settleDom = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

function mockModalSelectors({ doc, dom }) {
  const queryAll = doc.querySelectorAll.bind(doc), closest = dom.window.Element.prototype.closest;
  doc.querySelectorAll = selector => queryAll(selector === 'dialog:modal' ? 'dialog[open][data-test-modal]' : selector);
  dom.window.Element.prototype.closest = function (selector) { return closest.call(this, selector === 'dialog:modal' ? 'dialog[open][data-test-modal]' : selector); };
}

function fakeClock() {
  let time = 0, id = 0;
  const pending = new Map();
  return {
    now: () => time,
    setTimer(callback, delay) { const key = ++id; pending.set(key, { callback, at: time + delay }); return key; },
    clearTimer(key) { pending.delete(key); },
    get count() { return pending.size; },
    advance(duration) {
      const until = time + duration;
      for (let count = 0; count < 1000; count++) {
        const next = [...pending.entries()].filter(([, value]) => value.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) { time = until; return; }
        const [key, value] = next; time = value.at; pending.delete(key); value.callback();
      }
      assert.fail('Notification timer did not settle.');
    },
  };
}

function fixture(t, { motion = 'reduced', locale = 'en', getBottomOffset } = {}) {
  const previousLocale = getLocale(); setLocale(locale);
  const dom = new JSDOM('<!doctype html><input id="author"><button id="other">Other</button><div id="feedback" aria-live="polite"></div>');
  const doc = dom.window.document, host = doc.querySelector('#feedback'), origin = doc.querySelector('#author');
  doc.documentElement.dataset.motion = motion;
  const clock = fakeClock(), notices = createNotifications({ host, getBottomOffset, setTimer: clock.setTimer, clearTimer: clock.clearTimer, now: clock.now });
  t.after(() => { notices.dispose(); dom.window.close(); setLocale(previousLocale); });
  return {
    dom, doc, host, origin, clock, notices,
    items: () => [...host.querySelectorAll('.toast-notification')],
    messages: () => [...host.querySelectorAll('.toast-message')].map(node => node.textContent),
    event(node, type, options = {}) { node.dispatchEvent(new dom.window.Event(type, options)); },
  };
}

test('notifications announce the action result once and render untrusted text safely', t => {
  const f = fixture(t);
  f.origin.focus();
  f.notices.show(''); f.notices.show('   '); f.notices.show(null);
  assert.equal(f.items().length, 0); assert.equal(f.clock.count, 0);
  const message = '<img src=x onerror="alert(1)"> & saved';
  f.notices.show(message, { kind: 'success' });
  assert.equal(f.doc.activeElement, f.origin, 'showing feedback does not interrupt typing');
  assert.deepEqual(f.messages(), [message]);
  assert.equal(f.host.querySelector('img'), null);
  assert.equal(f.host.getAttribute('aria-live'), null, 'each result owns its announcement rather than a second live container');
  assert.equal(f.host.getAttribute('role'), 'region');
  assert.equal(f.host.querySelector('.toast-message').getAttribute('role'), 'status');
  f.notices.show('Disk unavailable', { kind: 'error' });
  assert.equal(f.host.querySelector('[data-kind="error"] .toast-message').getAttribute('role'), 'alert');
  f.notices.show('Other feedback', { kind: '<invalid>' });
  assert.equal(f.items().at(-1).dataset.kind, 'info');
});

test('success feedback expires but errors remain until deliberately dismissed', t => {
  const f = fixture(t);
  f.notices.show('Copied', { kind: 'success' }); f.notices.show('Save failed', { kind: 'error' });
  f.clock.advance(2399); assert.equal(f.items().length, 2);
  f.clock.advance(1); assert.deepEqual(f.messages(), ['Save failed']);
  f.clock.advance(60000); assert.deepEqual(f.messages(), ['Save failed']);
  f.host.querySelector('.toast-dismiss').click(); assert.equal(f.items().length, 0);
  assert.equal(f.clock.count, 0);
});

test('hover pauses expiry and resumes only the remaining reading time', t => {
  const f = fixture(t); f.notices.show('Saved', { kind: 'success', duration: 1000 });
  const node = f.items()[0];
  f.clock.advance(300); f.event(node, 'mouseenter'); assert.equal(f.clock.count, 0);
  f.clock.advance(5000); assert.deepEqual(f.messages(), ['Saved']);
  f.event(node, 'mouseleave'); f.clock.advance(699); assert.equal(f.items().length, 1);
  f.clock.advance(1); assert.equal(f.items().length, 0);
});

test('keyboard focus continues holding feedback after the pointer leaves', t => {
  const f = fixture(t); f.origin.focus(); f.notices.show('Keep this readable', { duration: 1000 });
  const node = f.items()[0];
  f.clock.advance(100); f.event(node, 'mouseenter'); node.querySelector('.toast-dismiss').focus();
  f.clock.advance(5000); f.event(node, 'mouseleave');
  assert.equal(f.clock.count, 0, 'leaving with the pointer does not start expiry while keyboard focus is inside');
  f.origin.focus(); f.clock.advance(899); assert.equal(f.items().length, 1);
  f.clock.advance(1); assert.equal(f.items().length, 0);
  assert.equal(f.doc.activeElement, f.origin);
});

test('opening long details preserves the full plain text and holds expiry until closed', t => {
  const f = fixture(t), message = 'Could not complete the action\n' + 'Reason <script>unsafe()</script> '.repeat(15);
  f.notices.show(message, { duration: 1000 });
  const details = f.host.querySelector('details');
  assert.equal(f.messages()[0], 'Could not complete the action');
  assert.equal(details.querySelector('p').textContent, message.trim());
  assert.equal(details.querySelector('script'), null);
  f.clock.advance(250); details.open = true; f.event(details, 'toggle');
  f.clock.advance(30000); assert.equal(f.items().length, 1); assert.equal(f.clock.count, 0);
  details.open = false; f.event(details, 'toggle');
  f.clock.advance(749); assert.equal(f.items().length, 1);
  f.clock.advance(1); assert.equal(f.items().length, 0);
});

test('repeated result refreshes one notification while different kinds remain distinct', t => {
  const f = fixture(t); f.notices.show('Saved', { kind: 'success', duration: 1000 });
  const original = f.items()[0]; f.clock.advance(800);
  f.notices.show(' Saved ', { kind: 'success', duration: 500 });
  assert.equal(f.items().length, 1); assert.equal(f.items()[0], original); assert.equal(f.clock.count, 1);
  f.clock.advance(499); assert.equal(f.items().length, 1);
  f.notices.show('Saved', { kind: 'error' });
  assert.equal(f.items().length, 2, 'a failure is not deduplicated against an earlier success with the same text');
  f.clock.advance(1); assert.deepEqual(f.messages(), ['Saved']);
  assert.equal(f.items()[0].dataset.kind, 'error');
});

test('the stack stays bounded and evicts non-errors before unresolved errors', t => {
  const f = fixture(t);
  f.notices.show('Error one', { kind: 'error' }); f.notices.show('Copied', { kind: 'success' }); f.notices.show('Error two', { kind: 'error' });
  f.notices.show('New information', { kind: 'info' });
  assert.deepEqual(f.messages(), ['Error one', 'Error two', 'New information']);
  f.notices.show('Error three', { kind: 'error' });
  assert.deepEqual(f.messages(), ['Error one', 'Error two', 'Error three']);
  f.notices.show('New user action', { kind: 'success' });
  assert.deepEqual(f.messages(), ['Error two', 'Error three', 'New user action'], 'new action results still appear when every previous item was an error');
  assert.equal(f.clock.count, 1, 'evicted success/info timers are cancelled');
});

test('dismissal preserves a useful focus target and Escape stays inside the notification', t => {
  const f = fixture(t); f.origin.focus();
  f.notices.show('First error', { kind: 'error' }); f.notices.show('Second error', { kind: 'error' });
  let escapedPage = 0; f.doc.addEventListener('keydown', () => escapedPage++);
  const dismissals = [...f.host.querySelectorAll('.toast-dismiss')]; dismissals[0].focus();
  const key = new f.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  assert.equal(dismissals[0].dispatchEvent(key), false);
  assert.equal(escapedPage, 0, 'dismissing feedback does not also close an underlying editor');
  assert.equal(f.doc.activeElement, dismissals[1]);
  dismissals[1].click();
  assert.equal(f.doc.activeElement, f.origin, 'the final dismissal restores the original authoring control');
  assert.equal(f.items().length, 0);
});

test('clear and dispose cancel pending expiry and removal callbacks', t => {
  const f = fixture(t, { motion: 'full' });
  f.notices.show('Finishing', { kind: 'success', duration: 100 });
  f.clock.advance(100); assert.equal(f.items()[0].dataset.state, 'leaving'); assert.equal(f.clock.count, 1);
  f.notices.show('Still visible', { duration: 1000 });
  f.notices.clear(); assert.equal(f.items().length, 0); assert.equal(f.clock.count, 0);
  f.clock.advance(5000); assert.equal(f.items().length, 0);
  f.notices.show('Reusable after clear', { duration: 1000 }); assert.equal(f.items().length, 1);
  f.notices.dispose(); assert.equal(f.clock.count, 0); assert.equal(f.items().length, 0);
  f.notices.show('Ignored after disposal'); f.clock.advance(5000);
  assert.equal(f.items().length, 0); assert.equal(f.clock.count, 0);
});

test('reduced motion removes expired feedback immediately without a leaving animation timer', t => {
  const f = fixture(t, { motion: 'full' }); f.notices.show('Full motion', { duration: 100 });
  f.clock.advance(100); assert.equal(f.items().length, 1); assert.equal(f.items()[0].dataset.state, 'leaving');
  f.clock.advance(200); assert.equal(f.items().length, 0);
  f.doc.documentElement.dataset.motion = 'reduced'; f.notices.show('Reduced motion', { duration: 100 });
  f.clock.advance(100); assert.equal(f.items().length, 0); assert.equal(f.clock.count, 0);
});

test('notification controls use the current app locale', t => {
  const f = fixture(t, { locale: 'ko' });
  f.notices.show('저장하지 못했습니다\n원인을 확인하세요.', { kind: 'error' });
  assert.equal(f.host.getAttribute('aria-label'), '알림');
  assert.equal(f.host.querySelector('.toast-dismiss').getAttribute('aria-label'), '알림 닫기');
  assert.equal(f.host.querySelector('summary').textContent, '자세히');
  setLocale('en'); f.notices.show('New action\nRead its details');
  assert.equal(f.host.getAttribute('aria-label'), 'Notifications');
  assert.equal(f.items().at(-1).querySelector('.toast-dismiss').getAttribute('aria-label'), 'Dismiss notification');
  assert.equal(f.items().at(-1).querySelector('summary').textContent, 'Details');
});

test('manual popover feedback opens above editors without taking focus and closes when cleared', t => {
  const previousLocale = getLocale(); setLocale('en');
  const dom = new JSDOM('<input id="author"><div id="feedback"></div>'), doc = dom.window.document;
  const host = doc.querySelector('#feedback'), origin = doc.querySelector('#author'), clock = fakeClock();
  let open = false, shown = 0, hidden = 0;
  const matches = host.matches.bind(host);
  host.matches = selector => selector === ':popover-open' ? open : matches(selector);
  host.showPopover = () => { open = true; shown++; }; host.hidePopover = () => { open = false; hidden++; };
  const notices = createNotifications({ host, setTimer: clock.setTimer, clearTimer: clock.clearTimer, now: clock.now });
  t.after(() => { notices.dispose(); dom.window.close(); setLocale(previousLocale); });
  origin.focus(); notices.show('Above a modal', { kind: 'error' }); notices.show('Another result', { kind: 'success' });
  assert.equal(host.getAttribute('popover'), 'manual'); assert.equal(shown, 1); assert.equal(hidden, 0);
  assert.equal(doc.activeElement, origin);
  notices.clear(); assert.equal(open, false); assert.equal(hidden, 1); assert.equal(clock.count, 0);
});

test('feedback belongs to the active modal so its controls stay inside the interactive subtree', async t => {
  const f = fixture(t); mockModalSelectors(f);
  const dialog = f.doc.createElement('dialog'); dialog.setAttribute('data-test-modal', ''); dialog.open = true;
  dialog.innerHTML = '<button>Save in dialog</button>'; f.doc.body.append(dialog);
  const origin = dialog.querySelector('button'); origin.focus();
  f.notices.show('Dialog save failed', { kind: 'error' });
  assert.equal(f.host.parentNode, dialog); assert.equal(f.doc.activeElement, origin);
  const notice = f.items()[0];
  f.host.querySelector('.toast-dismiss').focus();
  dialog.open = false; await settleDom();
  assert.equal(f.host.parentNode, f.doc.body, 'closing the modal restores the same live notification host');
  assert.equal(f.items()[0], notice); assert.equal(f.host.querySelector('.toast-dismiss'), f.doc.activeElement);
  f.host.querySelector('.toast-dismiss').click();
  assert.equal(f.items().length, 0); assert.equal(f.doc.activeElement, f.origin, 'closed-dialog origins yield to a visible workspace control');
});

test('removing a modal during a rerender retains notification controls and falls back from a detached origin', async t => {
  const f = fixture(t); mockModalSelectors(f);
  const dialog = f.doc.createElement('dialog'); dialog.setAttribute('data-test-modal', ''); dialog.open = true;
  dialog.innerHTML = '<input value="Editor draft">'; f.doc.body.append(dialog); dialog.querySelector('input').focus();
  f.notices.show('Could not save the editor', { kind: 'error' });
  const notice = f.items()[0]; dialog.remove(); await settleDom();
  assert.equal(f.host.isConnected, true); assert.equal(f.host.parentNode, f.doc.body); assert.equal(f.items()[0], notice);
  f.host.querySelector('.toast-dismiss').focus(); f.host.querySelector('.toast-dismiss').click();
  assert.equal(f.doc.activeElement, f.origin); assert.equal(f.items().length, 0);
});

test('body origins and origins hidden by ancestor CSS restore meaningful visible controls', t => {
  const f = fixture(t);
  assert.equal(f.doc.activeElement, f.doc.body);
  f.notices.show('Source button was replaced', { kind: 'error' });
  f.host.querySelector('.toast-dismiss').focus(); f.host.querySelector('.toast-dismiss').click();
  assert.equal(f.doc.activeElement, f.origin, 'body.focus cannot stand in for an authoring control');

  const wrapper = f.doc.createElement('div'); f.origin.before(wrapper); wrapper.append(f.origin);
  for (const hiddenStyle of ['display:none', 'visibility:hidden']) {
    wrapper.removeAttribute('style'); f.origin.focus(); f.notices.show('Origin became hidden: ' + hiddenStyle, { kind: 'error' });
    wrapper.setAttribute('style', hiddenStyle);
    f.host.querySelector('.toast-dismiss').focus(); f.host.querySelector('.toast-dismiss').click();
    assert.equal(f.doc.activeElement, f.doc.querySelector('#other'), hiddenStyle + ' on a parent makes the old origin unsuitable');
  }
});

test('notification footer offset follows resize and DOM changes only while feedback is present', async t => {
  let offset = 114, calls = 0;
  const f = fixture(t, { getBottomOffset: () => { calls++; return offset; } });
  f.notices.show('Avoid the footer', { kind: 'error' }); await settleDom();
  assert.equal(f.host.style.getPropertyValue('--toast-bottom'), '114px');
  offset = 152; f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  assert.equal(f.host.style.getPropertyValue('--toast-bottom'), '152px');
  offset = 101; f.doc.body.append(f.doc.createElement('footer')); await settleDom();
  assert.equal(f.host.style.getPropertyValue('--toast-bottom'), '101px');
  offset = 0; f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  assert.equal(f.host.style.getPropertyValue('--toast-bottom'), '12px', 'feedback retains a minimum screen edge gap');
  f.notices.clear(); await settleDom(); const afterClear = calls;
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize')); f.doc.body.append(f.doc.createElement('section')); await settleDom();
  assert.equal(calls, afterClear, 'clear removes both positioning subscriptions'); assert.equal(f.clock.count, 0);
  offset = 78; f.notices.show('Positioning resumes', { duration: 1000 }); await settleDom();
  assert.equal(f.host.style.getPropertyValue('--toast-bottom'), '78px');
  f.notices.dispose(); await settleDom(); const afterDispose = calls;
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize')); f.doc.body.append(f.doc.createElement('section')); await settleDom();
  assert.equal(calls, afterDispose); assert.equal(f.clock.count, 0);
});
