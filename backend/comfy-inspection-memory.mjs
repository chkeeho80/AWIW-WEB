import { captureComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = message => appFail(409, message, 'director_inspection_memory_unavailable');
const check = signal => { if (signal?.aborted) throw Object.assign(new Error('Visual inspection preparation canceled.'), { name: 'AbortError' }); };

// Internal handoff from a finalized candidate to the managed image analyst.
// Never interrupt queued work or free another installation's loaded models.
export function createComfyInspectionMemory({ getEnvironment, request, validateExecutionBinding, isBusy, isTakeInspectionOwner, free }) {
  return async function prepare(environmentId, input = {}) {
    const { signal } = input;
    const guard = async () => {
      check(signal);
      if (input.videoProjectId && !isTakeInspectionOwner(input)) throw fail('The Director take inspector no longer owns this completed candidate.');
      if (await isBusy(environmentId, input)) throw fail('Wait for other native work before loading the required image analyst.');
    };
    await guard();
    const binding = await captureComfyExecutionBinding(validateExecutionBinding, environmentId, input.executionBinding), environment = getEnvironment(environmentId);
    await guard();
    const queue = await request(environment, 'queue');
    if (!Array.isArray(queue?.queue_running) || !Array.isArray(queue?.queue_pending)) throw fail('ComfyUI did not confirm an idle queue for visual inspection.');
    if (queue.queue_running.length || queue.queue_pending.length) throw fail('Queued or running native work prevents loading the required image analyst.');
    await captureComfyExecutionBinding(validateExecutionBinding, environmentId, binding); await guard();
    // Freed through the app's one memory owner, which refuses while another feature is working.
    const freed = await free(environmentId);
    if (!freed?.requested) throw fail('Other work is using ComfyUI; the image analyst waits until it finishes.');
    await captureComfyExecutionBinding(validateExecutionBinding, environmentId, binding); await guard();
    return { requested: true, reason: 'visual-inspection', environmentId, ...(binding ? { executionBinding: structuredClone(binding) } : {}), requestedAt: new Date().toISOString() };
  };
}
