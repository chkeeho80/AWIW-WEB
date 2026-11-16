import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Create › Motion, "swap the person in the video": the dance video keeps its stage, camera and movement, and only the
// person in it becomes the person (and clothes) of one picture. MiniMax H3 Ref2VA with the Character Swap LoRA, SAM 3.1
// to follow the person, and H3 Relay to make it in windows. The recipe and graph are those of the character swap route of
// chemny/minimax-h3-dance-replica (MIT), see resources/motion/README.md.
export const SWAP_BUNDLE = 'h3-character-swap';
export const SWAP_MIN_SECONDS = 2, SWAP_PIECE_SECONDS = 15, SWAP_MAX_SECONDS = 60, SWAP_FPS = 24;
// One run stays within the published 2–15 s recipe; a longer stretch is made in even pieces of at most 15 s and joined,
// so memory stays what one piece needs (one H3 Relay run keeps every frame in RAM).
export function swapPieces(frames) {
  const count = Math.max(1, Math.ceil(frames / (SWAP_PIECE_SECONDS * SWAP_FPS))), size = Math.floor(frames / count), extra = frames - size * count;
  let at = 0; return Array.from({ length: count }, (_, index) => { const length = size + (index < extra ? 1 : 0), row = { start: at, frames: length }; at += length; return row; });
}
export const SWAP_RECIPE = { steps: 8, loraStrength: 1, adapterStrength: 1, cfg: 1, sampler: 'er_sde', scheduler: 'normal', shiftVideo: 12, shiftAudio: 3,
  attention: 'comfy kitchen attention', activationMemoryGib: 17, resolution: '768', maskExpansion: 64, windowFrames: 175, historyFrames: 18 };
// Each file is found by its own name, so a different checkpoint of the same family is never used silently.
export const SWAP_MODELS = {
  base: { folder: 'diffusion_models', node: 'UNETLoader', field: 'unet_name', match: /^(?:.*[\\/])?minimax_h3_ref2va_pruned_int8_convrot\.safetensors$/i, label: 'MiniMax H3 Ref2VA', component: 'primary', bytes: 20970379616 },
  adapter: { folder: 'loras', node: 'LoraLoaderModelOnly', field: 'lora_name', match: /^(?:.*[\\/])?h3_character_swap_v1\.5\.safetensors$/i, label: 'H3 Character Swap LoRA v1.5', component: 'swap', bytes: 155110792 },
  turbo: { folder: 'loras', node: 'LoraLoaderModelOnly', field: 'lora_name', match: /^(?:.*[\\/])?minimax_h3_fl2v_turbo_8step_v1\.0_768p_comfyui_bf16\.safetensors$/i, label: 'H3 FL2V Turbo 8-step', component: 'turbo', bytes: 1956193000 },
  text: { folder: 'text_encoders', node: 'CLIPLoader', field: 'clip_name', match: /^(?:.*[\\/])?qwen3vl_32b_minimax_h3_nvfp4_awq\.safetensors$/i, label: 'H3 Qwen3-VL text encoder', component: 'textEncoder', bytes: 15687142551 },
  vae: { folder: 'vae', node: 'VAELoader', field: 'vae_name', match: /^(?:.*[\\/])?minimax_h3_video_vae_fp16\.safetensors$/i, label: 'H3 video VAE', component: 'videoVae', bytes: 5207808496 },
  audioVae: { folder: 'vae', node: 'VAELoader', field: 'vae_name', match: /^(?:.*[\\/])?minimax_h3_audio_vae_fp32\.safetensors$/i, label: 'H3 audio VAE', component: 'audioVae', bytes: 605254808 },
  sam: { folder: 'checkpoints', node: 'CheckpointLoaderSimple', field: 'ckpt_name', match: /^(?:.*[\\/])?sam3\.1_multiplex_fp16\.safetensors$/i, label: 'SAM 3.1 tracker', component: 'tracker', bytes: 1745546848 },
};
export const SWAP_NODES = ['UNETLoader', 'MiniMaxH3SigmaShift', 'ModelAttentionBackend', 'SelectCLIPDevice', 'MiniMaxH3ReferenceToVideo', 'MiniMaxH3AddGuide', 'LTXVSeparateAVLatent',
  'SAM3_Detect', 'SAM3_VideoTrack', 'SAM3_TrackToMask', 'StartLoop', 'EndLoop', 'LoadVideo', 'CreateVideo', 'SaveVideo',
  'H3RelayPrepareSource', 'H3RelayTextMemory', 'H3RelaySelectMask', 'H3RelayRecoverMasks', 'H3RelayExpandMask', 'H3RelayWindowPlan', 'H3RelayWindowInputs',
  'H3RelayApplyHistory', 'H3RelayApplyEditMask', 'H3RelaySamplingMemory', 'H3RelayAppendWindow', 'H3RelayFinishWindows'];
export const SWAP_RELAY = { name: 'H3 Relay', repository: 'https://github.com/akatz-ai/h3-relay', revision: 'e2a7665b6eb8ea37a88c0de2c9c6b69a8f7c9220' };
// What the picture and the video are for, said to the model in the words the recipe was made with.
export const SWAP_PROMPT = "Use <Picture 1> for the adult character's appearance and <Video 1> for the original dance performance and scene. Preserve the photo's face, hair and clothing while following the original motion and expression amplitude.";

const options = (schemas, node, field) => {
  const spec = schemas?.[node]?.input?.required?.[field];
  return Array.isArray(spec?.[0]) ? spec[0] : Array.isArray(spec?.[1]?.options) ? spec[1].options : [];
};
export function swapCatalog(schemas) {
  const missingNodes = SWAP_NODES.filter(name => !schemas?.[name]);
  const models = {}, missingModels = [];
  for (const [key, spec] of Object.entries(SWAP_MODELS)) {
    const name = options(schemas, spec.node, spec.field).find(row => spec.match.test(row)) || null;
    models[key] = name; if (!name) missingModels.push({ key, label: spec.label, folder: spec.folder, component: spec.component, bytes: spec.bytes });
  }
  const relayMissing = missingNodes.some(name => name.startsWith('H3Relay'));
  const ready = !missingNodes.length && !missingModels.length;
  return { ready, models, missingNodes, missingModels, bundleId: SWAP_BUNDLE, relay: relayMissing ? SWAP_RELAY : null,
    minSeconds: SWAP_MIN_SECONDS, maxSeconds: SWAP_MAX_SECONDS, pieceSeconds: SWAP_PIECE_SECONDS, fps: SWAP_FPS,
    reason: ready ? '' : relayMissing ? 'ComfyUI needs the H3 Relay nodes.' : missingNodes.length ? `ComfyUI is missing nodes: ${missingNodes.join(', ')}. Update ComfyUI.` : `Model files are missing: ${missingModels.map(row => row.label).join(', ')}.` };
}

const graphFile = fileURLToPath(new URL('../resources/motion/h3-character-swap-api.json', import.meta.url));
let template = null;
const base = () => (template ||= JSON.parse(fs.readFileSync(graphFile, 'utf8')));
// The graph as published, with this job's files, seed and length; nothing else of the recipe changes.
// tune: { windowFrames } changes the relay window (17n+5 frames). ComfyUI's Sol sparse attention was tried and was slower here (RTX 5090).
export function swapWorkflow({ video, image, models, seconds, seed, prefix, prompt = SWAP_PROMPT, maskExpansion = SWAP_RECIPE.maskExpansion, tune = {} }) {
  if (!(seconds >= SWAP_MIN_SECONDS && seconds <= SWAP_PIECE_SECONDS + 1e-6)) throw Object.assign(new Error(`One run makes ${SWAP_MIN_SECONDS}–${SWAP_PIECE_SECONDS} seconds.`), { statusCode: 400 });
  const g = structuredClone(base()), r = SWAP_RECIPE, set = (id, values) => Object.assign(g[id].inputs, values);
  set('model', { unet_name: models.base }); set('text', { clip_name: models.text }); set('video_vae', { vae_name: models.vae }); set('audio_vae', { vae_name: models.audioVae });
  set('sam', { ckpt_name: models.sam }); set('source', { file: video }); set('reference', { image });
  set('shift', { shift_video: r.shiftVideo, shift_audio: r.shiftAudio });
  set('turbo', { lora_name: models.turbo, strength_model: r.loraStrength }); set('adapter', { lora_name: models.adapter, strength_model: r.adapterStrength });
  set('attention', { attention: r.attention }); set('prepare', { resolution: r.resolution, duration_seconds: Math.round(seconds * 1000) / 1000 });
  set('plan', { seed, window_frames: String(tune.windowFrames || r.windowFrames), history_frames: String(r.historyFrames) });
  set('expand_mask', { expansion_px: maskExpansion }); set('reference_conditioning', { prompt });
  set('sampling_memory', { activation_memory_gib: r.activationMemoryGib }); set('guider', { cfg: r.cfg });
  set('sampler', { sampler_name: r.sampler }); set('schedule', { scheduler: r.scheduler, steps: r.steps });
  delete g.video.inputs.audio; set('save', { filename_prefix: prefix });
  delete g.mask_preview;
  return g;
}
// "Closer, upright": a fixed crop around everywhere the person goes, as tall as the video and at least 9:16,
// widened only as far as the movement needs. The engine then spends its pixels on the person instead of the sides.
// Returns null when the crop would gain little (a person who already fills most of the width).
export function swapCloserCrop({ video, body, margin = 0.06 }) {
  const [W, H] = video; if (!body || !(body.w > 0) || !(body.h > 0)) return null;
  const even = value => Math.max(2, Math.floor(value / 2) * 2);
  const need = (body.w + margin * 2) * W, width = Math.min(W, Math.max(H * 9 / 16, need));
  if (width > W * 0.8) return null;
  const centre = (body.x + body.w / 2) * W, x = Math.max(0, Math.min(W - width, centre - width / 2));
  return { x: Math.floor(x / 2) * 2, y: 0, w: even(width), h: even(H), gain: Math.round(W / width * 100) / 100 };
}
export const swapOutput = outputs => { const saved = outputs?.save; return [...(saved?.videos || []), ...(saved?.images || []), ...(saved?.gifs || [])][0] || null; };
