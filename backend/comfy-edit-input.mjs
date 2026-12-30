import { createHash } from 'node:crypto';
import { fail } from './app-error.mjs';

/** Gives ComfyUI a picture to work on. Named by its bytes: ComfyUI keeps one file when the same picture is sent again, and
 * the storage clean-up knows the folder. Returns what LoadImage reads. */
export async function uploadEditInput(request, environment, buffer, signal) {
  const name = `awiw-edit-${createHash('sha256').update(buffer).digest('hex')}.png`, subfolder = 'awiw_edits';
  const formData = new FormData();
  formData.set('image', new Blob([buffer], { type: 'image/png' }), name);
  formData.set('type', 'input'); formData.set('subfolder', subfolder); formData.set('overwrite', 'false');
  const result = await request(environment, 'upload/image', { method: 'POST', formData, ...(signal ? { signal } : {}) });
  // A proxy or extension must not turn a safe opaque upload into an arbitrary
  // LoadImage path; the acknowledged input must be exactly the uploaded file.
  if (result?.name !== name || result?.subfolder !== subfolder || result?.type !== 'input') throw fail(502, 'ComfyUI did not confirm the uploaded editing image.');
  return `${subfolder}/${name}`;
}
