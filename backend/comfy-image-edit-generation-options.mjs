import { nativeEditOutputSizeSchema, nativeImageLorasSchema } from './native-composer-contracts.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = (code, message) => appFail(400, message, code);

// Explicit new-canvas edits retain the original as identity conditioning. They
// never silently change ordinary region editing or its original-size output.
export function imageEditGenerationOptions(value = {}) {
  const enabled = value.outputSize !== undefined || value.loras !== undefined;
  if (!enabled) return null;
  if (!(value.engine === 'flux3-reference-edit' || value.engine === 'ideogram-reference-edit' && !value.loras?.length) || value.operation !== 'modify'
    || value.generationMode && value.generationMode !== 'masked' || (value.referenceSourceId || value.referenceFile) && value.loras?.length || value.structureGuide)
    throw fail('image_edit_generation_scope', 'Output size and user LoRAs require full-frame FLUX.3 Modify (a size also Ideogram 4.6) without a guide, and LoRAs without another reference.');
  const size = value.outputSize === undefined ? undefined : nativeEditOutputSizeSchema.safeParse(value.outputSize);
  const stack = nativeImageLorasSchema.safeParse(value.loras === undefined ? [] : value.loras);
  if (size && !size.success) throw fail('image_edit_output_size', 'Choose output dimensions from 512 to 2048 in multiples of 64.');
  if (!stack.success) throw fail('image_edit_loras', 'Choose up to 64 installed LoRA filenames with model and text strengths from -20 to 20.');
  return { ...(size ? { outputSize: size.data } : {}), loras: stack.data.map(row => ({ name: row.name, strengthModel: row.strengthModel ?? 1, strengthClip: row.strengthClip ?? 1 })) };
}
