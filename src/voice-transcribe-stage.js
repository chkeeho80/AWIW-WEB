import { renderIcon } from './icons.js';

// Transcribe's stage. Before there is a sound, the room asks what to take down and offers the three
// ways in (record, a file, an asset); while recording, the line of light follows the microphone; with
// a sound chosen, its waveform stands on the stage to play and check; once taken down, the sound sits
// in a slim row above the words. Every button here reuses the page's own data-voice-action, so the
// stage adds no second way of doing anything.

const LISTEN_COLOR = '#5fd18a';
const peaks = new Map();
const MIC_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';

export const transcribeColor = () => LISTEN_COLOR;

export function clock(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');
}

// Peaks for a sound, worked out once per address in the browser (the sound is the user's own upload).
async function loadPeaks(url, Window, bins = 120) {
  if (peaks.has(url)) return peaks.get(url);
  const job = (async () => {
    const Context = Window.AudioContext || Window.webkitAudioContext;
    if (!Context) return null;
    const response = await Window.fetch(url, { credentials: 'same-origin' });
    if (!response.ok) return null;
    const context = new Context();
    try {
      const audio = await context.decodeAudioData(await response.arrayBuffer());
      const data = audio.getChannelData(0), size = Math.max(1, Math.floor(data.length / bins)), out = [];
      for (let bin = 0; bin < bins; bin++) {
        let top = 0;
        for (let index = bin * size, end = Math.min(data.length, index + size); index < end; index += 16) top = Math.max(top, Math.abs(data[index]));
        out.push(top);
      }
      const max = Math.max(...out, 0.0001);
      return { values: out.map(value => Math.max(0.06, value / max)), duration: audio.duration };
    } finally { void Promise.resolve(context.close?.()).catch(() => {}); }
  })().catch(() => null);
  peaks.set(url, job);
  return job;
}

export function createTranscribeStage({ text, esc, button }) {
  let meter = null, live = null;

  function waysMarkup(disabled, micDisabled) {
    const way = (action, id) => `<button type="button" class="cvoice-way cvoice-source-way" data-voice-action="${action}" style="--cvoice-way:${LISTEN_COLOR}"${(id === 'mic' ? micDisabled : disabled) ? ' disabled' : ''}><span class="cvoice-source-icon" aria-hidden="true">${id === 'mic' ? MIC_ICON : renderIcon(id === 'file' ? 'upload' : 'library-big', { size: 20 })}</span><b>${esc(text('listenWay_' + id))}</b><span>${esc(text('listenWay_' + id + '_help'))}</span></button>`;
    return `<div class="cvoice-ways cvoice-sources">${way('microphone-record', 'mic')}<span class="cvoice-ways-rule" aria-hidden="true"></span>${way('upload', 'file')}<span class="cvoice-ways-rule" aria-hidden="true"></span>${way('pick', 'asset')}</div>`;
  }

  // The empty room, also while the microphone opens, records or hands its sound over.
  function hello({ mic, uploading, disabled, micDisabled, micNote }) {
    const capturing = ['requesting', 'recording', 'processing'].includes(mic);
    if (capturing || uploading) {
      const recording = mic === 'recording';
      const title = recording ? text('listenRecording') : uploading ? text('listenUploading') : text(mic === 'requesting' ? 'listenOpening' : 'listenPreparing');
      const actions = recording ? `${button('microphone-stop', text('listenStop'), { primary: true, className: 'cvoice-listen-stop' })}${button('microphone-cancel', text('listenCancel'))}` : mic === 'requesting' ? button('microphone-cancel', text('listenCancel')) : '';
      return `<div class="cvoice-hello cvoice-listen is-capturing" data-voice-line-area data-voice-drop><canvas class="cvoice-line" data-voice-line aria-hidden="true"></canvas><header><span class="cvoice-hello-kicker">${esc(text('listenKicker'))}</span><h2>${esc(title)}</h2><p class="cvoice-listen-time" data-listen-time>${recording ? '0:00 / 2:00' : ''}</p></header><div class="cvoice-listen-actions">${actions}</div></div>`;
    }
    return `<div class="cvoice-hello cvoice-listen" data-voice-line-area data-voice-drop><canvas class="cvoice-line" data-voice-line aria-hidden="true"></canvas><header><span class="cvoice-hello-kicker">${esc(text('listenKicker'))}</span><h2>${esc(text('listenTitle'))}</h2><p>${esc(text('listenHelp'))}</p></header>${waysMarkup(disabled, micDisabled)}${micNote ? `<p class="cvoice-muted cvoice-listen-note" role="status">${esc(micNote)}</p>` : ''}<div class="cvoice-drop-veil" aria-hidden="true"><span>${esc(text('listenDrop'))}</span></div></div>`;
  }

  function wave(url, { compact = false } = {}) {
    return `<div class="cvoice-listen-wave${compact ? ' is-compact' : ''}" data-listen-wave="${esc(url)}"><button type="button" class="cvoice-listen-play" data-listen-play aria-label="${esc(text('listenPlay'))}">${renderIcon('play', { size: compact ? 14 : 18 })}</button><div class="cvoice-listen-bars" data-listen-bars role="slider" tabindex="0" aria-label="${esc(text('listenSeek'))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><canvas></canvas></div><span class="cvoice-listen-clock" data-listen-clock>0:00</span><audio preload="metadata" src="${esc(url)}" hidden></audio></div>`;
  }

  // A sound is on the stage, waiting to be taken down (or being taken down, or failed).
  function source({ source, url, running, phase, error, disabled }) {
    const state = running ? 'running' : error ? 'failed' : 'ready';
    const hint = running ? phase : error || text('listenReadyHint');
    return `<div class="cvoice-listen-source" data-state="${state}" data-voice-drop><header><span class="cvoice-hello-kicker">${esc(text('listenKicker'))}</span><h2 title="${esc(source.name)}">${esc(source.name)}</h2><div class="cvoice-listen-tools">${button('upload', text('listenChange'), { icon: 'upload', disabled })}${button('pick', text('listenFromAsset'), { icon: 'library-big', disabled })}${button('remove-source', text('listenRemove'), { icon: 'x', disabled })}</div></header>${url ? wave(url) : `<p class="cvoice-muted">${esc(text('listenMissing'))}</p>`}<p class="cvoice-listen-hint${error ? ' is-error' : ''}" role="status">${esc(hint)}</p><div class="cvoice-drop-veil" aria-hidden="true"><span>${esc(text('listenDrop'))}</span></div></div>`;
  }

  // Taken down: the sound in a slim row, the page's own actions beside it; the words sit below.
  function done({ name, url, actions }) {
    return `<div class="cvoice-listen-done"><div class="cvoice-listen-row">${url ? wave(url, { compact: true }) : ''}<b class="cvoice-listen-name" title="${esc(name)}">${esc(name)}</b><div class="cvoice-listen-tools">${actions}</div></div></div>`;
  }

  function stopPlayers(root) { for (const audio of root?.querySelectorAll?.('[data-listen-wave] audio') || []) audio.pause(); }

  // Draws each waveform on the stage and gives it play and seek. Safe to call after every paint.
  function hydrate(root, Window) {
    for (const node of root?.querySelectorAll?.('[data-listen-wave]') || []) {
      if (node.dataset.ready) continue;
      node.dataset.ready = 'true';
      const audio = node.querySelector('audio'), canvas = node.querySelector('canvas'), bars = node.querySelector('[data-listen-bars]');
      const play = node.querySelector('[data-listen-play]'), clockNode = node.querySelector('[data-listen-clock]');
      let shape = null, frame = 0;
      const draw = () => {
        const rect = canvas.getBoundingClientRect(), ratio = Window.devicePixelRatio || 1;
        if (!rect.width) return;
        canvas.width = Math.round(rect.width * ratio); canvas.height = Math.round(rect.height * ratio);
        const context = canvas.getContext('2d'); if (!context) return;
        context.scale(ratio, ratio);
        const values = shape?.values || Array.from({ length: 120 }, (_, index) => .12 + .06 * Math.sin(index / 3));
        const gap = 2, width = Math.max(1.5, (rect.width - gap * (values.length - 1)) / values.length), mid = rect.height / 2;
        const at = audio.duration > 0 ? audio.currentTime / audio.duration : 0, ink = Window.getComputedStyle(node).color;
        values.forEach((value, index) => {
          const x = index * (width + gap), height = Math.max(2, value * rect.height * .92);
          context.fillStyle = index / values.length < at ? LISTEN_COLOR : ink;
          context.globalAlpha = index / values.length < at ? 1 : .34;
          context.beginPath(); context.roundRect?.(x, mid - height / 2, width, height, width / 2) ?? context.rect(x, mid - height / 2, width, height); context.fill();
        });
        bars.setAttribute('aria-valuenow', String(Math.round(at * 100)));
        clockNode.textContent = audio.duration > 0 ? clock(audio.currentTime) + ' / ' + clock(audio.duration) : shape?.duration ? clock(shape.duration) : '0:00';
      };
      const tick = () => { draw(); if (!audio.paused) frame = Window.requestAnimationFrame(tick); };
      const paintPlay = () => { play.innerHTML = renderIcon(audio.paused ? 'play' : 'pause', { size: node.classList.contains('is-compact') ? 14 : 18 }); play.setAttribute('aria-label', text(audio.paused ? 'listenPlay' : 'listenPause')); node.dataset.playing = String(!audio.paused); };
      play.addEventListener('click', () => { if (audio.paused) { stopPlayers(root); void audio.play().catch(() => {}); } else audio.pause(); });
      for (const name of ['play', 'pause', 'ended']) audio.addEventListener(name, () => { paintPlay(); Window.cancelAnimationFrame(frame); tick(); });
      audio.addEventListener('loadedmetadata', draw);
      const seek = event => { const rect = bars.getBoundingClientRect(); if (!(audio.duration > 0) || !rect.width) return; audio.currentTime = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * audio.duration; draw(); };
      bars.addEventListener('pointerdown', seek);
      bars.addEventListener('keydown', event => { if (!(audio.duration > 0)) return; const step = event.key === 'ArrowRight' ? 5 : event.key === 'ArrowLeft' ? -5 : 0; if (!step) return; event.preventDefault(); audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + step)); draw(); });
      if (Window.ResizeObserver) new Window.ResizeObserver(draw).observe(canvas);
      void loadPeaks(node.dataset.listenWave, Window).then(value => { shape = value; node.dataset.shaped = String(!!value); draw(); });
      paintPlay();
    }
  }

  // The line of light follows the microphone while it records.
  function follow(stream, Window, onLevel) {
    if (live === stream) return;
    quiet();
    const Context = Window?.AudioContext || Window?.webkitAudioContext;
    if (!stream || !Context) return;
    live = stream;
    try {
      const context = new Context(), analyser = context.createAnalyser(), data = new Uint8Array(512);
      analyser.fftSize = 1024; context.createMediaStreamSource(stream).connect(analyser);
      let frame = 0;
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0; for (const value of data) { const centred = (value - 128) / 128; sum += centred * centred; }
        onLevel(Math.min(1, Math.sqrt(sum / data.length) * 5));
        frame = Window.requestAnimationFrame(tick);
      };
      tick();
      meter = { stop() { Window.cancelAnimationFrame(frame); void Promise.resolve(context.close?.()).catch(() => {}); } };
    } catch { live = null; meter = null; }
  }
  function quiet() { meter?.stop(); meter = null; live = null; }

  return { hello, source, done, hydrate, follow, quiet, stopPlayers };
}
