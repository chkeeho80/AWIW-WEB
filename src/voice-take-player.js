import { createMusicWaveformView } from './music-waveform-view.js';
import { renderIcon } from './icons.js';

// Playback stays with the original audio element. Peaks come from that run's
// guarded file, including takes that have not been added to the asset library.
export function createVoiceTakePlayers({ getRoot, request, labels = {} } = {}) {
  const views = new Map();
  const text = (key, fallback) => labels[key]?.() || fallback;
  function dispose() { for (const view of views.values()) view.dispose(); views.clear(); }
  function sync() {
    const root = getRoot?.();
    if (!root) { dispose(); return; }
    for (const [node, view] of views) if (!root.contains(node)) { view.dispose({ pause: !root.contains(view.audio) }); views.delete(node); }
    const scroll = root.querySelector('.cvoice-center'), bounds = scroll?.getBoundingClientRect();
    for (const node of root.querySelectorAll('[data-voice-take-player]')) {
      const audio = node.querySelector('audio'), id = node.dataset.voiceTakePlayer;
      if (!audio || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) continue;
      const rect = node.getBoundingClientRect();
      if (!views.has(node) && bounds && (rect.bottom < bounds.top || rect.top > bounds.bottom)) continue;
      let entry = views.get(node);
      if (!entry) {
        const events = new node.ownerDocument.defaultView.AbortController();
        const play = node.querySelector('[data-voice-play]'), mute = node.querySelector('[data-voice-mute]');
        const error = node.querySelector('[data-voice-playback-error]');
        const paint = () => {
          play.innerHTML = renderIcon(audio.paused ? 'play' : 'pause', { size: 16 });
          play.setAttribute('aria-label', text(audio.paused ? 'play' : 'pause', audio.paused ? 'Play take' : 'Pause take'));
          play.setAttribute('aria-pressed', String(!audio.paused));
          mute.innerHTML = renderIcon(audio.muted ? 'volume-x' : 'volume-2', { size: 16 });
          mute.setAttribute('aria-label', text(audio.muted ? 'unmute' : 'mute', audio.muted ? 'Unmute' : 'Mute'));
          node.dataset.playing = String(!audio.paused);
          entry?.waveform.update({ assetId: id, revision: audio.getAttribute('src'), sourceDuration: Number(node.dataset.duration) || undefined, audio });
        };
        play.addEventListener('click', async () => {
          error.textContent = '';
          if (!audio.paused) audio.pause();
          else { try { await audio.play(); } catch { error.textContent = text('playbackError', 'Could not play this audio. Try again.'); } }
          paint();
        }, { signal: events.signal });
        mute.addEventListener('click', () => { audio.muted = !audio.muted; paint(); }, { signal: events.signal });
        for (const name of ['play', 'pause', 'ended', 'volumechange']) audio.addEventListener(name, paint, { signal: events.signal });
        audio.addEventListener('error', () => { error.textContent = text('playbackError', 'Could not play this audio. Try again.'); }, { signal: events.signal });
        const waveform = createMusicWaveformView({ getRoot: () => node.querySelector('[data-voice-waveform]'), request,
          waveformPath: runId => '/api/voice/runs/' + encodeURIComponent(runId) + '/waveform?bins=192', labels });
        entry = { audio, waveform, dispose({ pause = true } = {}) { events.abort(); waveform.dispose(); if(pause)audio.pause(); } };
        views.set(node, entry); node.dataset.customPlayer = 'true'; paint();
      }
      entry.waveform.update({ assetId: id, revision: audio.getAttribute('src'), sourceDuration: Number(node.dataset.duration) || undefined, audio });
    }
  }
  return { sync, dispose };
}
