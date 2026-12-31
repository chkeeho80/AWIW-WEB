import { spawn } from 'node:child_process';
import { fail } from './app-error.mjs';

const cancelled = () => Object.assign(new Error('Voice request cancelled.'), { name: 'AbortError' });

// Loading a voice model takes longer than saying or hearing a line, so one loaded model serves the requests that come one
// after another. It goes as soon as no other follows: pictures and videos need the graphics memory it sits in.
export function createVoiceSpeaker({ worker, env = {}, restMs = 8000, timeoutMs = 30 * 60 * 1000, start = spawn } = {}) {
  let open = null, line = Promise.resolve(), rest = null;
  const keyOf = model => JSON.stringify([model.python, model.modelPath, model.loraPath, model.device, model.env]);
  function release() { clearTimeout(rest); const gone = open; open = null; gone?.child.kill(); return gone?.closed; }
  function begin(model) {
    const child = start(model.python, ['-u', worker], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env, ...model.env, ...(model.device === 'cpu' ? { CUDA_VISIBLE_DEVICES: '-1' } : {}) } });
    const me = { child, key: keyOf(model), stderr: '', event: null, ended: null };
    let buffer = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      buffer += chunk;
      for (let end; (end = buffer.indexOf('\n')) >= 0;) {
        const text = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        if (!text.trim()) continue;
        let event; try { event = JSON.parse(text); } catch { event = { phase: 'failed', error: 'Voice worker returned invalid progress.' }; }
        me.event?.(event);
      }
    });
    child.stderr.on('data', chunk => { me.stderr = (me.stderr + chunk).slice(-12000); });
    child.stdin.on('error', () => { /* The close below says why it ended. */ });
    me.closed = new Promise(resolve => {
      const end = why => { if (me.over) return; me.over = true; if (open === me) open = null; me.ended?.(why); resolve(); };
      child.on('error', error => end(error.message));
      child.on('close', code => end(me.stderr.trim().slice(-4000) || `exit ${code}`));
    });
    return me;
  }
  async function one(model, request, { signal, onProgress, limitMs = timeoutMs } = {}) {
    clearTimeout(rest);
    if (signal?.aborted) throw cancelled();
    if (open && open.key !== keyOf(model)) await release();
    const me = open ||= begin(model);
    let abort, timer;
    try {
      return await new Promise((resolve, reject) => {
        const stop = error => { reject(error); if (open === me) release(); };
        abort = () => stop(cancelled()); signal?.addEventListener('abort', abort, { once: true });
        timer = setTimeout(() => stop(fail(408, 'Voice processing timed out. Try shorter text or audio.')), limitMs);
        me.ended = why => reject(fail(502, `Voice worker failed: ${why}`));
        me.event = event => {
          if (event.phase === 'complete') resolve(event.result);
          else if (event.phase === 'failed') reject(fail(502, `Voice worker failed: ${event.error}`));
          else onProgress?.(event);
        };
        me.child.stdin.write(JSON.stringify({ ...request, model_path: model.modelPath, lora_path: model.loraPath, device: model.device }) + '\n');
      });
    } finally {
      clearTimeout(timer); signal?.removeEventListener('abort', abort); me.event = me.ended = null;
      if (open === me) { rest = setTimeout(release, restMs); rest.unref?.(); }
    }
  }
  return {
    speak(model, request, options) { const mine = line.then(() => one(model, request, options)); line = mine.catch(() => {}); return mine; },
    close: () => Promise.resolve(release()),
  };
}
