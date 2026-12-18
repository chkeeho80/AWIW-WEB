import { isObject as plain } from './plain-values.mjs';
import { promises as fs, constants } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { TTS_DEFAULT, TTS_SMALL } from './voice-request.mjs';
import { VOICE_SPEAKER_METADATA } from './voice-runtime.mjs';
import { fail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const signature = info => [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
const hash = value => createHash('sha256').update(value).digest('hex');
const models = new Set([TTS_DEFAULT, TTS_SMALL]);
const speakers = new Map(VOICE_SPEAKER_METADATA.map(value => [value.id, value]));
const sampleTexts = Object.freeze({
  Korean: '안녕하세요. 오늘도 좋은 하루 보내세요.',
  English: 'Hello. I hope you have a wonderful day today.',
  Chinese: '你好，希望你今天过得愉快。',
  Japanese: 'こんにちは。今日も素敵な一日をお過ごしください。',
});
const active = entry => ['queued', 'running'].includes(entry.status);
const profileFor = (catalog, modelId) => catalog.ttsModels?.find(item => item.modelId === modelId || item.id === modelId)
  || (modelId === TTS_DEFAULT ? catalog.tts : catalog.tts06);

// A private, disposable cache of fixed Qwen speaker demonstrations. It never
// submits a Voice run, captures a prompt, saves a work, or registers an asset.
export async function createVoicePreviews({ directory, runtime, beforePreview = async () => {}, isVoiceBusy = () => false,
  clock = () => Date.now(), maxCache = 24, maxBytes = 96 * 1024 ** 2, maxPending = 4, timeoutMs = 120000 } = {}) {
  const entries = new Map(), queue = [];
  let running = null, closed = false;
  const stamp = () => new Date(clock()).toISOString();
  const stopped = () => fail(503, 'Voice previews are shutting down.');
  const check = () => { if (closed) throw stopped(); };
  function trimTerminalEntries() {
    const terminal = [...entries.values()].filter(entry => !active(entry) && entry.status !== 'complete');
    for (const entry of terminal.slice(0, Math.max(0, terminal.length - maxCache))) entries.delete(entry.id);
  }
  function publicEntry(entry, canGenerate = true) {
    return { id: entry.id, status: entry.status, modelId: entry.modelId, voice: entry.voice, language: entry.language, text: entry.text,
      canGenerate, ...(entry.status === 'complete' ? { url: `/api/voice/previews/${entry.id}/file`, duration: entry.duration } : {}),
      ...(entry.error ? { error: entry.error } : {}) };
  }
  async function validAudio(entry) {
    await directory.guard();
    try { const info = await fs.lstat(directory.owned(entry.id + '.wav')); return info.isFile() && !info.isSymbolicLink() && signature(info) === entry.signature; }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  }
  async function prune(extraBytes = 0, adding = false) {
    const complete = [...entries.values()].filter(entry => entry.status === 'complete').sort((a, b) => a.usedAt - b.usedAt);
    let bytes = complete.reduce((sum, entry) => sum + entry.size, 0), count = complete.length;
    for (const entry of complete) {
      if (count + Number(adding) <= maxCache && bytes + extraBytes <= maxBytes) break;
      await directory.guard();
      // Only this module's exact digest-named files are disposable cache.
      await fs.unlink(directory.owned(entry.id + '.wav')).catch(error => { if (error.code !== 'ENOENT') throw error; });
      await fs.unlink(directory.owned(entry.id + '.json')).catch(error => { if (error.code !== 'ENOENT') throw error; });
      entries.delete(entry.id); count--; bytes -= entry.size;
      console.log('AWIW removed the least recently played Voice preview to make room:', entry.voice, entry.modelId);
    }
    if (count + Number(adding) > maxCache || bytes + extraBytes > maxBytes) throw fail(503, 'The Voice preview cache is full. Try again after playback stops.');
    trimTerminalEntries();
  }
  await directory.guard();
  for (const name of await fs.readdir(directory.root)) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const file = directory.owned(name), info = await fs.lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 32768) continue;
    let handle;
    try {
      handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      if (signature(await handle.stat()) !== signature(info)) continue;
      const entry = JSON.parse(await handle.readFile('utf8'));
      if (signature(await handle.stat()) !== signature(info)) continue;
      if (!plain(entry)) continue;
      const speaker = speakers.get(entry.voice);
      if (entry.version !== 1 || entry.id + '.json' !== name || !models.has(entry.modelId)
        || !speaker || entry.language !== speaker.nativeLanguage || entry.text !== sampleTexts[entry.language]
        || entry.status !== 'complete' || typeof entry.signature !== 'string'
        || !Number.isSafeInteger(entry.size) || entry.size < 44 || entry.size > 8 * 1024 ** 2
        || !Number.isFinite(entry.duration) || entry.duration <= 0 || entry.duration > 20) continue;
      entry.usedAt = clock(); if (await validAudio(entry)) entries.set(entry.id, entry);
    } catch (error) { if (!['ENOENT'].includes(error.code) && !(error instanceof SyntaxError)) throw error; }
    finally { await handle?.close(); }
  }
  for (const name of await fs.readdir(directory.root)) {
    if (/^[a-f0-9]{64}\.pending-[a-f0-9-]{36}\.(?:wav|json)$/.test(name)
      || /^[a-f0-9]{64}\.(?:wav|json)$/.test(name) && !entries.has(name.slice(0, 64))) {
      await directory.guard(); await fs.unlink(directory.owned(name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  await prune();
  const fingerprints = new WeakMap();
  async function identity(profile, voice) {
    const speaker = speakers.get(voice);
    if (!fingerprints.has(profile)) fingerprints.set(profile, Promise.all((profile.modelFiles || []).map(async file => [file.path, signature(await fs.stat(file.path))])));
    const files = (await fingerprints.get(profile)).toSorted((a, b) => a[0].localeCompare(b[0]));
    const modelId = profile?.modelId || profile?.id;
    return { id: hash(JSON.stringify(['voice-speaker-preview-v1', modelId, voice, profile?.modelPath || '', profile?.pythonPath || '', files])),
      modelId, voice, language: speaker.nativeLanguage, text: sampleTexts[speaker.nativeLanguage] };
  }
  async function existing(profile, voice) {
    if (profile?.ready) {
      const key = await identity(profile, voice), current = entries.get(key.id);
      if (current && (current.status !== 'complete' || await validAudio(current))) return current;
      return null;
    }
    const modelId = profile?.modelId || profile?.id;
    for (const entry of [...entries.values()].toReversed()) if (entry.modelId === modelId && entry.voice === voice && entry.status === 'complete' && await validAudio(entry)) return entry;
    return null;
  }
  function pump() {
    if (running || closed || !queue.length) return;
    const entry = queue.shift();
    running = execute(entry).finally(() => { running = null; pump(); });
  }
  async function execute(entry) {
    const controller = entry.controller, outputPath = directory.owned(entry.id + '.pending-' + randomUUID() + '.wav');
    let lease, timer;
    entry.status = 'running';
    try {
      if (isVoiceBusy()) throw fail(409, 'Finish the active Voice task before preparing a speaker preview.');
      controller.signal.throwIfAborted();
      timer = setTimeout(() => controller.abort(fail(408, 'The Voice speaker preview exceeded its time limit.')), timeoutMs);
      lease = await beforePreview({ id: entry.id, kind: 'tts', signal: controller.signal });
      controller.signal.throwIfAborted();
      const profile = profileFor(await runtime.inspect(), entry.modelId);
      if (!profile?.ready || (await identity(profile, entry.voice)).id !== entry.id) throw fail(409, 'The selected Voice model changed or is not ready. Check its preparation before previewing.');
      await directory.guard();
      const generated = await runtime.synthesize({ modelId: entry.modelId, text: entry.text, voice: entry.voice, language: entry.language, instruction: '', seed: 0, format: 'wav', outputPath }, { signal: controller.signal });
      controller.signal.throwIfAborted(); await directory.guard();
      if (generated.modelId !== entry.modelId || generated.outputPath && generated.outputPath !== outputPath
        || !Number.isFinite(generated.duration) || generated.duration <= 0 || generated.duration > 20) throw fail(502, 'The Voice runtime returned an invalid speaker preview.');
      const info = await fs.lstat(outputPath);
      if (!info.isFile() || info.isSymbolicLink() || info.size < 44 || info.size > 8 * 1024 ** 2) throw fail(413, 'The generated Voice preview exceeded its file limit.');
      const handle = await fs.open(outputPath, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      try { const header = Buffer.alloc(12); await handle.read(header, 0, header.length, 0); if (signature(await handle.stat()) !== signature(info) || header.toString('ascii', 0, 4) !== 'RIFF' || header.toString('ascii', 8, 12) !== 'WAVE') throw fail(502, 'The Voice preview is not a valid WAV recording.'); }
      finally { await handle.close(); }
      await prune(info.size, true); controller.signal.throwIfAborted(); await directory.guard();
      await fs.rename(outputPath, directory.owned(entry.id + '.wav'));
      const final = await fs.lstat(directory.owned(entry.id + '.wav'));
      Object.assign(entry, { version: 1, status: 'complete', duration: generated.duration, signature: signature(final), size: final.size, usedAt: clock(), completedAt: stamp() });
      const { controller: _controller, ...saved } = entry; void _controller;
      const receipt = directory.owned(entry.id + '.pending-' + randomUUID() + '.json');
      try { await fs.writeFile(receipt, JSON.stringify(saved), { flag: 'wx', mode: 0o600 }); await directory.guard(); await replaceAtomicFile(receipt, directory.owned(entry.id + '.json')); }
      finally { await fs.unlink(receipt).catch(() => {}); }
    } catch (error) {
      entry.status = controller.signal.aborted && controller.signal.reason?.statusCode !== 408 ? 'cancelled' : 'failed';
      if (entry.status === 'failed') entry.error = String(controller.signal.reason?.statusCode === 408 ? controller.signal.reason.message : error.message || 'Voice preview failed.').slice(0, 1000);
    } finally {
      clearTimeout(timer); delete entry.controller; await fs.unlink(outputPath).catch(() => {});
      try { await lease?.release?.(); } catch { /* A release failure must not publish an unhandled worker rejection. */ }
      trimTerminalEntries();
    }
  }
  async function request(body) {
    check();
    if (!plain(body) || Object.keys(body).some(key => !['modelId', 'voice'].includes(key)) || !models.has(body.modelId) || !speakers.has(body.voice)) throw fail(400, 'Choose a supported Qwen model and preset speaker preview.');
    const profile = profileFor(await runtime.inspect(), body.modelId), current = await existing(profile, body.voice);
    check();
    if (current && active(current) || current?.status === 'complete') { current.usedAt = clock(); return publicEntry(current, !!profile?.ready); }
    if (!profile?.ready) throw fail(409, profile?.reason || 'Prepare the selected Voice model before creating its speaker preview.');
    if (isVoiceBusy()) throw fail(409, 'Finish the active Voice task before preparing a speaker preview.');
    if (queue.length + Number(Boolean(running)) >= maxPending) throw fail(429, 'Speaker preview preparation is busy. Try again shortly.');
    const key = await identity(profile, body.voice), raced = entries.get(key.id); check();
    if (raced && active(raced) || raced?.status === 'complete' && await validAudio(raced)) return publicEntry(raced, true);
    if (isVoiceBusy()) throw fail(409, 'Finish the active Voice task before preparing a speaker preview.');
    if (queue.length + Number(Boolean(running)) >= maxPending) throw fail(429, 'Speaker preview preparation is busy. Try again shortly.');
    const entry = { ...key, status: 'queued', createdAt: stamp(), usedAt: clock(), controller: new AbortController() };
    trimTerminalEntries(); entries.set(entry.id, entry); queue.push(entry); pump(); return publicEntry(entry);
  }
  function get(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id) || !entries.has(id)) throw fail(404, 'The Voice speaker preview was not found.');
    return publicEntry(entries.get(id));
  }
  function cancel(id) {
    get(id); const entry = entries.get(id);
    if (entry.status === 'queued') { queue.splice(queue.indexOf(entry), 1); entry.status = 'cancelled'; entry.controller.abort(); delete entry.controller; }
    else if (entry.status === 'running') entry.controller.abort();
    return publicEntry(entry);
  }
  async function open(id) {
    get(id); const entry = entries.get(id);
    if (entry.status !== 'complete' || !await validAudio(entry)) throw fail(409, 'The Voice speaker preview is not ready or has changed. Prepare it again.');
    const handle = await fs.open(directory.owned(entry.id + '.wav'), constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try { if (signature(await handle.stat()) !== entry.signature || !await validAudio(entry)) throw fail(409, 'The Voice speaker preview changed while opening.'); entry.usedAt = clock(); return { handle, mime: 'audio/wav', cacheKey: entry.id }; }
    catch (error) { await handle.close(); throw error; }
  }
  async function decorate(catalog) {
    const values = new Map();
    for (const modelId of models) {
      const profile = profileFor(catalog, modelId); if (!profile) continue;
      const voices = [];
      for (const speaker of profile.voices || []) {
        const voice = typeof speaker === 'string' ? { ...speakers.get(speaker) } : { ...speaker };
        if (!speakers.has(voice.id)) { voices.push(voice); continue; }
        const current = await existing(profile, voice.id);
        voices.push({ ...voice, preview: current ? publicEntry(current, !!profile.ready) : { status: 'missing', canGenerate: !!profile.ready } });
      }
      values.set(modelId, { ...profile, voices });
    }
    return { ...catalog, ...(values.has(TTS_DEFAULT) ? { tts: values.get(TTS_DEFAULT) } : {}), ...(values.has(TTS_SMALL) ? { tts06: values.get(TTS_SMALL) } : {}),
      ...(Array.isArray(catalog.ttsModels) ? { ttsModels: catalog.ttsModels.map(profile => values.get(profile.modelId || profile.id) || profile) } : {}) };
  }
  return { request, get, cancel, open, decorate, busy: () => Boolean(running) || queue.length > 0,
    active: () => [...entries.values()].filter(active).map(entry => ({ id: 'voice-preview-' + entry.id, action: 'voice-preview', status: entry.status, titleEn: 'Preparing speaker preview', titleKo: '음성 미리듣기 준비 중' })),
    async close() { closed = true; for (const entry of queue.splice(0)) { entry.status = 'cancelled'; entry.controller.abort(); delete entry.controller; } for (const entry of entries.values()) entry.controller?.abort(); await running; },
  };
}
