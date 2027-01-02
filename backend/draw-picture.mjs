import { jobOver, waitForJob } from './job-wait.mjs';
import { fail } from './app-error.mjs';

const over = job => jobOver(job) || job.status === 'unknown';
const pause = ms => new Promise(done => setTimeout(done, ms));
const placeOf = environmentId => `/api/comfy/environments/${encodeURIComponent(environmentId)}`;
/** The image service: its fuller door (`full`) also takes LoRAs. */
const serviceOf = (environmentId, full) => `${placeOf(environmentId)}/mcp-image${full ? '-advanced' : ''}`;

// One picture from words: asks the image service of an environment and waits for it. The same requestId gives back the
// picture already made or being made. Stopped (signal), the picture's own ComfyUI prompt is cancelled too.
export async function drawPicture({ comfyRequest, environmentId, full, requestId, settings, name, signal, stopped, onProgress = () => {}, sleep = pause }) {
  const base = serviceOf(environmentId, full);
  let result = await comfyRequest('POST', `${base}/generate`, { requestId, settings, name });
  if (!over(result)) {
    const told = job => { if (job.progress) onProgress({ ...job.progress, stage: job.stage?.id || null }); };
    told(result);
    result = await waitForJob({ signal, intervalMs: 1200, sleepFirst: true, sleep: ms => sleep(ms), done: over, stopped,
      cancel: () => result.promptId && comfyRequest('POST', `${placeOf(environmentId)}/cancel`, { promptId: result.promptId }),
      read: async () => { const job = await comfyRequest('GET', `${base}/jobs/${requestId}`); if (job.promptId) result = job; told(job); return job; } });
  }
  if (result.status !== 'complete' || !result.outputs?.length) throw fail(502, 'The image model did not finish the picture.', 'generate-failed');
  return { url: result.outputs[0].url, index: result.outputs[0].index };
}

// A picture that has just been drawn is still being put away for a moment: until then ComfyUI's answer is "wait" (409).
async function whenPutAway(ask, sleep, signal, stopped) {
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw stopped();
    try { return await ask(); } catch (error) { if (error.statusCode !== 409 || attempt > 20) throw error; await sleep(800); }
  }
}

/** A small copy of a drawn picture, to be looked at. */
export async function viewPicture({ comfyRequest, environmentId, full, requestId, index, sleep = pause }) {
  const { preview } = await whenPutAway(() => comfyRequest('GET', `${serviceOf(environmentId, full)}/jobs/${requestId}/outputs/${index}/preview`), sleep);
  return Buffer.from(preview.data, 'base64');
}

/** Keeps a drawn picture as an asset. */
export async function savePicture({ comfyRequest, environmentId, full, requestId, index, signal, stopped, sleep = pause }) {
  const { asset } = await whenPutAway(() => comfyRequest('POST', `${serviceOf(environmentId, full)}/save`, { requestId, fileIndex: index }), sleep, signal, stopped);
  return { assetId: asset?.assetId || null, assetUrl: asset?.url || null };
}
