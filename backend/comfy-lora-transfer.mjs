import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const signature = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].map(String).join(':');
const inside = (root, file) => { const relative = path.relative(key(root), key(file)); return relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep); };
const validName = value => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\u0000-\u001f]/.test(value) && !path.win32.isAbsolute(value) && !value.replaceAll('\\', '/').split('/').some(part => !part || part === '.' || part === '..');

function trainedWords(values) {
  const result = [], seen = new Set(); let length = 0;
  for (const value of Array.isArray(values) ? values : []) {
    if (typeof value !== 'string') continue;
    const word = value.trim().slice(0, 160);
    if (!word || seen.has(word) || length + word.length > 4096) continue;
    result.push(word); seen.add(word); length += word.length;
    if (result.length >= 64) break;
  }
  return result;
}

/** Verify one indexed file against the running ComfyUI resolver without reading weights. */
export async function prepareComfyLoraTransfer({ environment, library, request, body = {} }) {
  if (!library?.getFileActionModel || !library?.listSources) throw fail(503, 'The model library is unavailable.');
  const hostname = new URL(environment.url).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!environment.root || !['localhost', '::1'].includes(hostname) && !/^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(hostname)) throw fail(409, 'LoRA transfer requires a registered local ComfyUI environment.');
  if (typeof body?.modelId !== 'string' || !body.modelId || body.modelId.length > 160) throw fail(400, 'Choose an indexed LoRA asset.');
  const snapshot = library.getFileActionModel(body.modelId), model = snapshot.model;
  if (model.group !== 'loras') throw fail(400, 'Only LoRA assets can be sent to LoRA Studio.');
  if (model.availability !== 'available') throw fail(409, 'Scan this LoRA successfully before sending it to ComfyUI.');
  if (body.fileRevision !== undefined && body.fileRevision !== model.fileRevision) throw fail(409, 'This LoRA changed. Select it again before sending.');
  const source = library.listSources().find(item => item.id === model.sourceId);
  if (!source || !path.isAbsolute(model.path) || !inside(source.path, model.path)) throw fail(409, 'The LoRA is outside its registered model folder.');
  const verify = async () => {
    try {
      const info = await lstat(model.path, { bigint: true }), resolved = await realpath(model.path);
      if (!info.isFile() || info.isSymbolicLink() || key(resolved) !== key(model.path) || signature(info) !== snapshot.signature) throw fail(409, 'The LoRA file changed since it was indexed. Rescan its model folder.');
      return { info, resolved };
    } catch (error) { if (error.statusCode) throw error; throw fail(409, 'The indexed LoRA file is unavailable. Rescan its model folder.'); }
  };
  const before = await verify();
  let resolved;
  try { resolved = await request(environment, 'anythingwhatiwant/lora-assets/resolve', { method: 'POST', body: { path: before.resolved } }); }
  catch (error) {
    if (error.upstreamStatus === 404) throw fail(409, 'Update the AWIW nodes and restart ComfyUI to enable verified LoRA transfer.');
    if (error.upstreamStatus === 409) throw fail(409, 'ComfyUI does not resolve this exact LoRA file. Check its model folders and duplicate filenames.');
    throw error;
  }
  const after = await verify();
  if (!validName(resolved?.name) || typeof resolved.path !== 'string' || !path.isAbsolute(resolved.path) || key(resolved.path) !== key(after.resolved) || resolved.size_bytes !== Number(after.info.size) || resolved.modified_ns !== String(after.info.mtimeNs)) throw fail(409, 'ComfyUI could not verify the same LoRA file. Refresh its model folders and try again.');
  if (library.getFileActionModel(model.id).model.fileRevision !== model.fileRevision) throw fail(409, 'The indexed LoRA changed during verification. Select it again.');
  return { environmentId: environment.id, modelId: model.id, fileRevision: model.fileRevision, nodeType: 'Anythingwhatiwant_LoRAStudio', verified: true,
    lora: { name: resolved.name, strengthModel: 1, strengthClip: 1, trainedWords: trainedWords(model.triggerWords) } };
}
