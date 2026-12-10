// The result video's own transport: one quiet line under the picture instead of the browser's bar.
// The picture is the play button; the line is the length of the take and is dragged to look through it.
// mountStageTransport is safe to call after every repaint: a video that already has its line is left alone.
const clock = seconds => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
};
const ICONS = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1"/><rect x="13.5" y="5" width="4" height="14" rx="1"/></svg>',
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path class="svt-wave" d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11" fill="none"/></svg>',
  muted: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path class="svt-wave" d="M16 9.5l5 5M21 9.5l-5 5" fill="none"/></svg>',
  loop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3.5l3 3-3 3M20 6.5H8a4 4 0 0 0-4 4v1M7 20.5l-3-3 3-3M4 17.5h12a4 4 0 0 0 4-4v-1" fill="none"/></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none"/></svg>'
};

export function mountStageTransport(stage, labels = {}) {
  const video = stage?.querySelector(':scope > video');
  if (!video || video.dataset.svt === '1') return;
  video.dataset.svt = '1';
  video.controls = false;
  video.removeAttribute('controls');
  stage.querySelector(':scope > .svt')?.remove();
  stage.classList.add('has-svt');
  const text = key => labels[key] || key;
  const bar = stage.ownerDocument.createElement('div');
  bar.className = 'svt';
  bar.innerHTML = `<button type="button" class="svt-button" data-svt="play"></button><span class="svt-time" data-svt-time></span><div class="svt-line" data-svt-line role="slider" tabindex="0" aria-label="${text('seek')}" aria-valuemin="0"><i></i><b></b></div><button type="button" class="svt-button" data-svt="mute"></button><button type="button" class="svt-button" data-svt="loop" aria-pressed="false" aria-label="${text('loop')}" title="${text('loop')}">${ICONS.loop}</button><button type="button" class="svt-button" data-svt="full" aria-label="${text('full')}" title="${text('full')}">${ICONS.full}</button>`;
  stage.append(bar);
  const play = bar.querySelector('[data-svt=play]'), mute = bar.querySelector('[data-svt=mute]'), loop = bar.querySelector('[data-svt=loop]');
  const line = bar.querySelector('[data-svt-line]'), time = bar.querySelector('[data-svt-time]');
  const length = () => Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  function paint() {
    const playing = !video.paused && !video.ended, total = length(), at = Math.min(total || Infinity, video.currentTime || 0);
    play.innerHTML = playing ? ICONS.pause : ICONS.play;
    play.setAttribute('aria-label', text(playing ? 'pause' : 'play')); play.title = text(playing ? 'pause' : 'play');
    mute.innerHTML = video.muted ? ICONS.muted : ICONS.sound;
    mute.setAttribute('aria-label', text(video.muted ? 'unmute' : 'mute')); mute.title = text(video.muted ? 'unmute' : 'mute');
    loop.setAttribute('aria-pressed', String(video.loop));
    time.textContent = clock(at) + ' / ' + clock(total);
    line.style.setProperty('--svt-at', total ? (at / total).toFixed(4) : '0');
    line.setAttribute('aria-valuemax', total.toFixed(2)); line.setAttribute('aria-valuenow', at.toFixed(2));
    stage.dataset.svtPlaying = String(playing);
  }
  const toggle = () => { if (video.paused || video.ended) video.play().catch(() => {}); else video.pause(); };
  const seekTo = clientX => { const box = line.getBoundingClientRect(), total = length(); if (total && box.width) video.currentTime = Math.max(0, Math.min(1, (clientX - box.left) / box.width)) * total; paint(); };
  video.addEventListener('click', toggle);
  for (const name of ['play', 'pause', 'ended', 'timeupdate', 'loadedmetadata', 'durationchange', 'volumechange', 'seeked']) video.addEventListener(name, paint);
  play.addEventListener('click', toggle);
  mute.addEventListener('click', () => { video.muted = !video.muted; paint(); });
  loop.addEventListener('click', () => { video.loop = !video.loop; paint(); });
  bar.querySelector('[data-svt=full]').addEventListener('click', () => { if (stage.ownerDocument.fullscreenElement) stage.ownerDocument.exitFullscreen?.(); else video.requestFullscreen?.().catch(() => {}); });
  line.addEventListener('pointerdown', event => {
    line.setPointerCapture?.(event.pointerId); seekTo(event.clientX);
    const move = next => seekTo(next.clientX), up = () => { line.removeEventListener('pointermove', move); line.removeEventListener('pointerup', up); line.removeEventListener('pointercancel', up); };
    line.addEventListener('pointermove', move); line.addEventListener('pointerup', up); line.addEventListener('pointercancel', up);
  });
  line.addEventListener('keydown', event => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault(); video.currentTime = Math.max(0, Math.min(length(), (video.currentTime || 0) + step * (event.shiftKey ? 1 : 1 / 12))); paint();
  });
  paint();
}
