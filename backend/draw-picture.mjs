import { waitForJob } from './job-wait.mjs';
import { fail } from './app-error.mjs';

const over = job => ['complete', 'failed', 'canceled', 'error', 'unknown'].includes(job.status);
const pause = ms => new Promise(done => setTimeout(done, ms));
const placeOf = environmentId => `/api/comfy/environments/${encodeURIComponent(environmentId)}`;

// One picture from words: asks the image service of an environment and waits for it. The same requestId gives back the
// picture already made or being made. Stopped (signal), the picture's own ComfyUI prompt is cancelled too.
export async function drawPicture({ comfyRequest, environmentId, requestId, settings, name, signal, stopped, onProgress = () => {}, sleep = pause }) {
  const base = `${placeOf(environmentId)}/mcp-image`;
  let result = await comfyRequest('POST', `${base}/generate`, { requestId, settings, name });
  if (!over(result)) {
    if (result.progress) onProgress(result.progress);
    result = await waitForJob({ signal, intervalMs: 1200, sleepFirst: true, sleep: ms => sleep(ms), done: over, stopped,
      cancel: () => result.promptId && comfyRequest('POST', `${placeOf(environmentId)}/cancel`, { promptId: result.promptId }),
      read: async () => { const job = await comfyRequest('GET', `${base}/jobs/${requestId}`); if (job.promptId) result = job; if (job.progress) onProgress(job.progress); return job; } });
  }
  if (result.status !== 'complete' || !result.outputs?.length) throw fail(502, 'The image model did not finish the picture.', 'generate-failed');
  return { url: result.outputs[0].url, index: result.outputs[0].index };
}

/** Keeps a drawn picture as an asset. */
export async function savePicture({ comfyRequest, environmentId, requestId, index, sleep = pause }) {
  for (let attempt = 0; ; attempt++) {
    try {
      const saved = await comfyRequest('POST', `${placeOf(environmentId)}/mcp-image/save`, { requestId, fileIndex: index });
      return { assetId: saved.asset?.assetId || null, assetUrl: saved.asset?.url || null };
    } catch (error) { if (error.statusCode !== 409 || attempt > 20) throw error; await sleep(800); }
  }
}
