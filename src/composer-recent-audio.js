import { composerRecentItems } from './composer-recent.js';

const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
const aborted = signal => { if (signal.aborted) throw new DOMException('Recent work preview changed.', 'AbortError'); };

function jobChoices(snapshot, kind) {
  const ids = [...new Set((Array.isArray(snapshot?.jobIds) ? snapshot.jobIds : []).filter(identifier))].slice(-100);
  const selected = identifier(snapshot?.selectedJobId) && ids.includes(snapshot.selectedJobId) ? snapshot.selectedJobId : '';
  // Prefer the saved selection, then at most three retained predecessors. The
  // ten-card landing must not scan a whole work's generation history.
  return [...(selected ? [selected] : []), ...ids.toReversed().filter(id => id !== selected)].slice(0, 4).map(id => {
    const environmentId = kind === 'voice' ? '' : own(snapshot?.jobEnvironments, id) ? snapshot.jobEnvironments[id] : snapshot?.environmentId;
    return { id, environmentId, url: kind === 'voice' ? `/api/voice/runs/${id}` : identifier(environmentId) ? `/api/comfy/environments/${environmentId}/${kind}/jobs/${id}?view=recent` : '' };
  }).filter(job => job.url);
}

function outputUrl(value, job, index) {
  if (typeof value !== 'string' || value.length > 1024 || /[\\\u0000-\u0020]/.test(value)) return '';
  const expected = `/api/comfy/environments/${job.environmentId}/output`;
  try {
    const parsed = new URL(value, 'http://awiw.local');
    return parsed.origin === 'http://awiw.local' && parsed.pathname === expected && !parsed.hash
      && parsed.searchParams.size === 2 && parsed.searchParams.get('promptId') === job.id
      && parsed.searchParams.get('index') === String(index) ? value : '';
  } catch { return ''; }
}

// Loading a landing page reads saved receipts only. It must not refresh Comfy
// history, register an asset, stage an input source, or start generation.
export function createComposerRecentAudio({ kind, fetcher = (...args) => fetch(...args), onPreview = () => {}, now = Date.now } = {}) {
  if (!['music', 'radio', 'voice'].includes(kind)) throw new TypeError('Choose an audio composer kind.');
  const cache = new Map(), previews = new Map();
  let controller, signature = '', generation = 0, loading = Promise.resolve();
  const key = item => JSON.stringify([item.snapshot?.selectedJobId, item.snapshot?.jobIds, item.snapshot?.jobEnvironments, item.snapshot?.environmentId, kind === 'voice' ? [item.snapshot?.transcripts, item.snapshot?.transcript] : null]);
  const currentPreview = item => { const value = previews.get(item.id); return value?.key === key(item) ? value : null; };
  function project(items) { return composerRecentItems(items).map(item => { const value = currentPreview(item); return { ...item, ...(value ? { preview: value.preview, previewStatus: value.status } : {}) }; }); }
  function cancel() { if (!controller) return; controller.abort(); controller = null; signature = ''; generation++; }
  async function read(url, signal) {
    aborted(signal);
    const entry = cache.get(url);
    if (entry && entry.until > now()) return entry.value;
    if (entry?.promise && entry.signal === signal) return entry.promise;
    const promise = (async () => {
      const response = await fetcher(url, { method: 'GET', signal });
      aborted(signal);
      if (!response.ok) { if ([404, 410].includes(response.status)) return null; throw new Error('Recent work media is unavailable.'); }
      const value = await response.json(); aborted(signal); return value;
    })();
    if (cache.size >= 256) for (const [key, value] of cache) { if (!value.promise) { cache.delete(key); break; } }
    cache.set(url, { promise, signal });
    try { const value = await promise; aborted(signal); const result = value?.job || value?.run || value; cache.set(url, { value, until: now() + (result?.status === 'complete' || result?.availability === 'available' ? 60000 : 5000) }); return value; }
    catch (error) { if (cache.get(url)?.promise === promise) cache.delete(url); throw error; }
  }
  async function assetPreview(assetId, signal) {
    if (!identifier(assetId)) return null;
    const data = await read(`/api/gallery/images/${assetId}`, signal), asset = data?.image || data;
    if (asset?.id !== assetId || asset.mediaType !== 'audio' || asset.availability !== 'available') return null;
    return { type: 'audio', src: `/api/gallery/images/${assetId}/file`, assetId };
  }
  async function resolve(item, signal) {
    const choices = jobChoices(item.snapshot, kind); let status = choices.length ? 'unavailable' : 'no-result';
    for (const choice of choices) {
      aborted(signal);
      let data; try { data = await read(choice.url, signal); } catch (error) { if (error.name === 'AbortError') throw error; continue; }
      const job = data?.job || data?.run || data;
      if (['queued', 'running', 'submitting', 'saving'].includes(job?.status) || job?.status === 'complete' && job.outputsFinalized === false) status = 'pending';
      if (!job || job.status !== 'complete' || job.outputsFinalized === false || job.availability && job.availability !== 'available') continue;
      if (kind === 'voice') {
        if (job.id !== choice.id) continue;
        if (job.kind === 'stt') {
          const transcript = item.snapshot?.transcripts?.[job.id]?.text ?? job.result?.text;
          if (typeof transcript === 'string' && transcript.trim()) return { preview: { type: 'text', text: transcript.slice(0, 64000) }, status: 'ready' };
        }
        if (job.kind !== 'tts' || !job.result) continue;
        let registered; try { registered = await assetPreview(job.saved?.assetId, signal); } catch (error) { if (error.name === 'AbortError') throw error; }
        if (registered) return { preview: registered, status: 'ready' };
        const src = `/api/voice/runs/${choice.id}/file`;
        if (!job.result.url || job.result.url === src) return { preview: { type: 'audio', src }, status: 'ready' };
        continue;
      }
      if (job.promptId !== choice.id || job.environmentId !== choice.environmentId || job.origin && job.origin !== `composer-${kind}`) continue;
      for (const [index, file] of (Array.isArray(job.files) ? job.files : []).entries()) {
        if (!file || file.type && file.type !== 'output' || !(file.mimeType?.startsWith('audio/') || /\.(flac|wav|mp3|ogg|m4a|opus)$/i.test(file.filename || ''))) continue;
        const receipt = job.assetRegistrations?.[index];
        if (receipt?.status === 'complete') {
          let registered; try { registered = await assetPreview(receipt.assetId, signal); } catch (error) { if (error.name === 'AbortError') throw error; }
          if (registered) return { preview: registered, status: 'ready' };
        }
        const src = outputUrl(file.url, choice, index);
        if (src) return { preview: { type: 'audio', src }, status: 'ready' };
      }
    }
    return { preview: null, status };
  }
  function load(items) {
    const rows = composerRecentItems(items), next = JSON.stringify(rows.map(item => [item.id, key(item)]));
    if (controller && signature === next) return loading;
    cancel(); controller = new AbortController(); signature = next;
    for (const id of previews.keys()) if (!rows.some(item => item.id === id)) previews.delete(id);
    const signal = controller.signal, ownGeneration = generation;
    let cursor = 0;
    const worker = async () => {
      while (!signal.aborted && cursor < rows.length) {
        const item = rows[cursor++];
        try {
          const { preview, status } = await resolve(item, signal); aborted(signal);
          if (ownGeneration !== generation) return;
          previews.set(item.id, { key: key(item), preview, status }); onPreview(item.id, preview, { status });
        } catch (error) { if (error.name === 'AbortError') return; }
      }
    };
    loading = Promise.all([worker(), worker()]).then(() => undefined);
    return loading;
  }
  return { project, load, cancel };
}
