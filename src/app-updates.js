import { getLocale } from '../shared/i18n.js';

// The side menu's settings link shows when a new AWIW version is waiting. The value comes from ui/data/app-updates.ts,
// which the shell and the settings page share (src/app.js subscribes and calls refresh).
// Only the gear rotates. The badge has its own fixed box, and playback-rate
// changes preserve the rotation phase instead of jumping to a new keyframe.
// This update-available signal intentionally remains animated independently of
// reduced-motion preferences. Other app animations keep their existing policy.
export function createAppUpdateIndicator({ doc = document, locale = getLocale } = {}) {
  const win = doc.defaultView;
  let element = null, animation = null, frame = null, disposed = false, hovered = false, snapshot = null;
  let lastFrame = 0, rate = 0, targetRate = 0, phaseTime = 0;
  const tr = (en, ko) => locale() === 'ko' ? ko : en;
  function ramp(time) {
    frame = null;
    if (disposed || !animation) return;
    const elapsed = lastFrame ? Math.min(80, time - lastFrame) : 16; lastFrame = time;
    rate += (targetRate - rate) * Math.min(1, elapsed / 110);
    if (Math.abs(targetRate - rate) < .01) rate = targetRate;
    animation.updatePlaybackRate?.(rate);
    if (!animation.updatePlaybackRate) animation.playbackRate = rate;
    if (rate !== targetRate) frame = win.requestAnimationFrame(ramp);
  }
  function motion() {
    if (!element) return;
    const gear = element.querySelector(':scope > .icon');
    if (!animation && snapshot?.available && typeof gear?.animate === 'function') {
      animation = gear.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 10000, iterations: Infinity });
      animation.currentTime = phaseTime;
      animation.playbackRate = 0; rate = 0;
    }
    targetRate = snapshot?.available && !doc.hidden ? hovered ? 1.8 : 1 : 0;
    if (!frame && animation) { lastFrame = 0; frame = win.requestAnimationFrame(ramp); }
  }
  const enter = () => { hovered = true; motion(); }, leave = () => { hovered = false; motion(); };
  function bind() {
    const next = doc.querySelector('#utility-navigation [data-category="settings"]');
    if (element === next) return;
    element?.removeEventListener('pointerenter', enter); element?.removeEventListener('pointerleave', leave);
    if (Number.isFinite(animation?.currentTime)) phaseTime = animation.currentTime;
    animation?.cancel(); animation = null; if (frame) win.cancelAnimationFrame(frame); frame = null;
    element = next; hovered = false;
    element?.addEventListener('pointerenter', enter); element?.addEventListener('pointerleave', leave);
  }
  function refresh(next = snapshot) {
    snapshot = next; bind(); if (!element || disposed) return;
    const available = snapshot?.available === true;
    element.classList.toggle('has-app-update', available);
    element.setAttribute('aria-label', tr('Settings', '설정') + (available ? tr(' · AWIW update available', ' · AWIW 새 버전이 있습니다') : ''));
    element.setAttribute('title', element.getAttribute('aria-label'));
    let badge = element.querySelector('.app-update-badge');
    if (available && !badge) { badge = doc.createElement('span'); badge.className = 'app-update-badge'; badge.setAttribute('aria-hidden', 'true'); element.append(badge); }
    if (badge) { badge.hidden = !available; badge.textContent = tr('New version', '새 버전'); }
    motion();
  }
  doc.addEventListener('visibilitychange', motion);
  return { refresh, dispose() { disposed = true; animation?.cancel(); if (frame) win.cancelAnimationFrame(frame); element?.removeEventListener('pointerenter', enter); element?.removeEventListener('pointerleave', leave); doc.removeEventListener('visibilitychange', motion); } };
}
