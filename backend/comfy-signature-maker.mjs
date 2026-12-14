import { setTimeout as delay } from 'node:timers/promises';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// What the AI is asked to draw. Every look ends in the same rule — white strokes on flat black — so the picture
// can be turned into a signature by brightness alone (white = signature, black = transparent).
export const SIGNATURE_LOOKS = Object.freeze({
  // tested 2026-12-14: "signature logo of a designer" gave designed, unique letterforms; "no underline" must be said outright
  pen: 'A unique signature logotype of "{text}", hand-lettered with a fine pen by a lettering artist: a designed autograph with its own character, an elegant oversized first letter, custom letterforms joined by a few graceful loops, steady rhythm, balanced and clearly legible, like the signature logo of a luxury fashion designer, never scribbled. No underline and no stroke beneath the name, white ink.',
  penBold: 'A unique signature logotype of "{text}", hand-lettered with a bold felt-tip pen by a lettering artist: a designed autograph with its own character, an elegant oversized first letter, custom letterforms joined by a few graceful loops, a confident medium-heavy stroke that stays clear when small, steady rhythm, balanced and clearly legible, like the signature logo of a luxury fashion designer, never scribbled. No underline and no stroke beneath the name, white ink.',
  script: 'Classic copperplate calligraphy of "{text}" written with a pointed nib: hairline upstrokes, swelling shaded downstrokes, elegant loops, a few restrained flourishes, perfectly balanced, white ink.',
  callig: 'Modern calligraphy of "{text}" written with a fine soft brush: airy, rhythmic and artistic, delicate thin-to-thick strokes with natural ink endings, letters slightly playful in size, elegant and readable, white ink.',
  brush: 'A signature written with an ink brush: the words "{text}" in bold expressive East Asian brush calligraphy, white ink.',
  logo: 'A minimal logo: a small geometric circle mark to the left of the wordmark "{text}" in clean modern sans-serif capitals, white, flat vector.',
});
const RULE = ' Only white strokes on a flat pure black background. No texture, no frame, no other objects, no extra words. Centered, high contrast, crisp edges.';
// FLUX.3 klein has the more hand-made line; Qwen-Image 2.1 keeps letters exact (tested 2026-12-14, test-findings.md).
export const SIGNATURE_MODELS = Object.freeze(['flux3-image-klein', 'qwen-image-2.1']);

export function signaturePrompt(text, look) {
  if (typeof text !== 'string' || !text.trim() || text.length > 40 || /["\u0000-\u001f]/.test(text)) throw fail(400, 'Write the signature words: up to 40 characters, without quotation marks.');
  if (!Object.hasOwn(SIGNATURE_LOOKS, look)) throw fail(400, 'Choose a signature look: pen, penBold, script, callig, brush or logo.');
  return SIGNATURE_LOOKS[look].replace('{text}', text.trim()) + RULE;
}

// Draws signature candidates with the image models of a registered ComfyUI. The app's recipe compiles the
// workflow; its archive node is taken out so nothing reaches the output folder or the library, and its preview
// node is swapped for ComfyUI's PreviewImage so the picture comes back from the temp folder.
export function createComfySignatureMaker({ getEnvironment, request, submit, refreshHistory, prepare, wait = delay, timeoutMs = 240000 } = {}) {
  let line = Promise.resolve();
  async function drawOne(environmentId, { prompt, recipeId, seed, signal }) {
    const prepared = await prepare(environmentId, { settings: { recipeId, prompt, width: 1024, height: 512, generation: { seed } } });
    const graph = structuredClone(prepared.prompt);
    let previews = 0;
    for (const [id, node] of Object.entries(graph)) {
      if (node.class_type === 'Anythingwhatiwant_GenerationArchive') delete graph[id];
      else if (node.class_type === 'Anythingwhatiwant_ImagePreview') { graph[id] = { class_type: 'PreviewImage', inputs: { images: node.inputs.images } }; previews++; }
    }
    if (previews !== 1 || Object.values(graph).some(node => /Archive|SaveImage/i.test(node.class_type))) throw fail(409, 'This image recipe cannot draw a signature without saving it.');
    const item = getEnvironment(environmentId);
    let promptId;
    try {
      const submitted = await submit(item, { name: 'Signature draft', workflow: graph }); promptId = submitted.prompt_id || submitted.promptId;
      if (typeof promptId !== 'string' || !promptId) throw fail(502, 'ComfyUI did not confirm the signature drawing. Check its queue before trying again.');
      const started = Date.now(); let record;
      while (Date.now() - started < timeoutMs) {
        signal?.throwIfAborted(); record = (await request(item, 'history/' + encodeURIComponent(promptId), { signal }))?.[promptId];
        if (record?.status?.status_str === 'error') throw fail(422, 'ComfyUI could not draw the signature. ' + String(record.status.messages?.find(row => row[0] === 'execution_error')?.[1]?.exception_message || 'Check the ComfyUI output log.').slice(0, 500));
        if (record?.status?.completed) break;
        await wait(700, undefined, { signal });
      }
      if (!record?.status?.completed) throw fail(504, 'The signature drawing is still in the ComfyUI queue.');
      const file = Object.values(record.outputs || {}).flatMap(output => output.images || [])[0];
      if (!file || typeof file.filename !== 'string' || /[\\/\x00-\x1f]/.test(file.filename) || file.type !== 'temp' || String(file.subfolder || '').split(/[\\/]/).some(part => part === '..')) throw fail(502, 'ComfyUI did not return the signature drawing.');
      const output = await request(item, 'view?' + new URLSearchParams({ filename: file.filename, subfolder: file.subfolder || '', type: 'temp' }), { binary: true, maxBytes: 32 * 1024 * 1024, signal });
      return { buffer: output.buffer, recipeId, seed, promptId };
    } finally { if (promptId) await refreshHistory?.(item, promptId).catch(() => {}); }
  }
  // models: which recipes to use; count: pictures per recipe. One drawing at a time, in order.
  function draw(environmentId, { text, look, models = SIGNATURE_MODELS, count = 2, signal } = {}) {
    const prompt = signaturePrompt(text, look);
    if (!Array.isArray(models) || !models.length || models.some(id => !SIGNATURE_MODELS.includes(id)) || new Set(models).size !== models.length) throw fail(400, 'Choose FLUX.3 klein, Qwen-Image 2.1 or both.');
    if (!Number.isInteger(count) || count < 1 || count > 4) throw fail(400, 'Draw from 1 to 4 pictures per model.');
    if (!environmentId) throw fail(503, 'Choose a ComfyUI execution environment to draw a signature.');
    const job = line.then(async () => {
      const results = [];
      for (const recipeId of models) for (let index = 0; index < count; index++) {
        const seed = Math.floor(Math.random() * 2 ** 31);
        results.push(await drawOne(environmentId, { prompt, recipeId, seed, signal }));
      }
      return { prompt, results };
    });
    line = job.catch(() => {});
    return job;
  }
  return { draw, looks: Object.keys(SIGNATURE_LOOKS), models: SIGNATURE_MODELS };
}
