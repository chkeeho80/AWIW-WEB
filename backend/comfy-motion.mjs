// Motion: a person in a picture does what a person in a reference video does.
// The picture gives the face, the clothes and the place; the video gives only the movement and the expression.
// One ComfyUI engine does the work (SCAIL-2). Everything a person cannot easily do by hand is done here first:
// finding the person in the video and in the picture, framing the video like the picture, and blurring the
// face of the person in the video, so that face does not leak into the result.
import { isObject as plain } from './plain-values.mjs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mediaToolPath as tool } from './media-tools.mjs';
import { createMotionStock } from './comfy-motion-stock.mjs';
import { swapCatalog, swapWorkflow, swapOutput, swapPieces, swapCloserCrop, SWAP_FPS, SWAP_MIN_SECONDS, SWAP_MAX_SECONDS } from './comfy-motion-swap.mjs';
import { requireEngine } from './comfy-engine-state.mjs';
import { waitForComfyPrompt, comfyHistoryError, LOST_CONTACT_MS } from './job-wait.mjs';
import { fail } from './app-error.mjs';
import { COME_TO_NOTHING } from './work-faces.mjs';
import { expectedSeconds } from '../shared/motion-time.js';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export const MOTION_FPS = 24;
// The engine makes 81 frames at a time; a longer stretch is made in pieces that overlap by 5 frames.
export const MOTION_CHUNK = 81, MOTION_OVERLAP = 5, MOTION_STEP = MOTION_CHUNK - MOTION_OVERLAP;
export const MOTION_MAX_SECONDS = 30;
const SIZES = { min: 256, max: 1280 };
const JOB_ID = /^motion_[a-f0-9-]{36}$/;

// How many pieces a stretch of frames needs, and how many frames of the video those pieces read.
export function motionPieces(frames) {
  const wanted = Math.max(MOTION_CHUNK, Math.round(frames));
  // A frame or two over a piece is rounding (3.4 s is 81.6 frames), not a reason for another piece.
  const pieces = Math.max(1, Math.ceil((wanted - MOTION_OVERLAP - 2) / MOTION_STEP));
  return { pieces, frames: pieces * MOTION_STEP + MOTION_OVERLAP };
}

// Model files the engine needs. Each is matched by its name, so another precision of the same file is found too.
// Each file is matched by its name, so another precision of the same file is found too. `component` is the file's
// place in the Model Hub bundle 'scail-2', where a missing file can be downloaded; `bytes` is the default file's size.
export const MOTION_BUNDLE = 'scail-2';
export const MOTION_MODELS = {
  model: { folder: 'diffusion_models', node: 'UNETLoader', field: 'unet_name', match: /scail[_-]?2/i, label: 'SCAIL-2 model', component: 'primary', bytes: 17694586857 },
  dpo: { folder: 'loras', node: 'LoraLoaderModelOnly', field: 'lora_name', match: /scail[_-]?2.*dpo/i, label: 'SCAIL-2 DPO LoRA', component: 'dpo', bytes: 1226936552 },
  fast: { folder: 'loras', node: 'LoraLoaderModelOnly', field: 'lora_name', match: /lightx2v.*i2v.*14b.*480p/i, label: 'LightX2V speed LoRA', component: 'speed', bytes: 738005744 },
  text: { folder: 'text_encoders', node: 'CLIPLoader', field: 'clip_name', match: /umt5[_-]?xxl/i, label: 'UMT5 text encoder', component: 'textEncoder', bytes: 6735906897 },
  vision: { folder: 'clip_vision', node: 'CLIPVisionLoader', field: 'clip_name', match: /clip_vision_h/i, label: 'CLIP vision H', component: 'vision', bytes: 1264219396 },
  vae: { folder: 'vae', node: 'VAELoader', field: 'vae_name', match: /wan[_ .-]?2[._]1[_ ]?vae/i, label: 'Wan 2.1 VAE', component: 'vae', bytes: 253815318 },
  sam: { folder: 'checkpoints', node: 'CheckpointLoaderSimple', field: 'ckpt_name', match: /sam3/i, label: 'SAM 3.1 tracker', component: 'tracker', bytes: 1745546848 },
};
export const MOTION_JUDGE = { label: 'Gemma 4 E4B (stock video screening)', component: 'judge', bytes: 9057782194 };
export const MOTION_NODES = ['WanSCAILToVideo', 'SCAIL2ColoredMask', 'SAM3_VideoTrack', 'SAM3_TrackToMask', 'LoadVideo', 'GetVideoComponents', 'CreateVideo', 'SaveVideo', 'ColorTransfer', 'ImageFromBatch', 'ResizeImageMaskNode', 'MaskToImage'];

const options = (schemas, node, field) => {
  const spec = schemas?.[node]?.input?.required?.[field];
  return Array.isArray(spec?.[0]) ? spec[0] : Array.isArray(spec?.[1]?.options) ? spec[1].options : [];
};
// Prefer the smaller precision that runs fastest here: fp8 first, then the rest in name order.
const pick = (names, match) => {
  const found = names.filter(name => match.test(name));
  return found.sort((a, b) => (/fp8/i.test(b) - /fp8/i.test(a)) || (/rank64/i.test(b) - /rank64/i.test(a)) || a.localeCompare(b))[0] || null;
};
export function motionCatalog(schemas) {
  const missingNodes = MOTION_NODES.filter(name => !schemas?.[name]);
  const models = {}, missingModels = [];
  for (const [key, spec] of Object.entries(MOTION_MODELS)) {
    const name = pick(options(schemas, spec.node, spec.field), spec.match);
    models[key] = name; if (!name) missingModels.push({ key, label: spec.label, folder: spec.folder, component: spec.component, bytes: spec.bytes });
  }
  // A small local vision model, when present, says what kind of video a candidate is (filmed, 3D, graphics…). It is optional.
  // The published file first; a modified variant of the same model only when nothing else is there.
  const judges = options(schemas, 'CLIPLoader', 'clip_name').slice().sort((a, b) => (/heretic|uncensored|abliterat/i.test(a) - /heretic|uncensored|abliterat/i.test(b)) || (b === 'gemma4_e4b_it_fp8_scaled.safetensors') - (a === 'gemma4_e4b_it_fp8_scaled.safetensors'));
  models.judge = schemas?.TextGenerateV2 ? (judges.find(name => /gemma[-_]?4.*e4b/i.test(name)) || judges.find(name => /gemma[-_]?3[-_]12b[-_]it/i.test(name) && !/heretic/i.test(name)) || null) : null;
  const ready = !missingNodes.length && !missingModels.length;
  const optional = models.judge ? [] : [{ key: 'judge', ...MOTION_JUDGE }];
  return { ready, models, missingNodes, missingModels, optional, bundleId: MOTION_BUNDLE, fps: MOTION_FPS, chunkFrames: MOTION_CHUNK, overlapFrames: MOTION_OVERLAP, maxSeconds: MOTION_MAX_SECONDS,
    reason: ready ? '' : missingNodes.length ? `ComfyUI is missing nodes: ${missingNodes.join(', ')}. Update ComfyUI.` : `Model files are missing: ${missingModels.map(row => row.label).join(', ')}.` };
}

// --- analysis: where the person is in the video and in the picture, and where the faces are ---------------------
// It runs on a small, slow copy of the video (8 frames a second): enough to find a person, quick to read back.
export const ANALYSIS_FPS = 8, ANALYSIS_EDGE = 256;
export function analysisWorkflow({ video, image, models }) {
  const small = (id, input) => ({ class_type: 'ResizeImageMaskNode', inputs: { input, resize_type: 'scale longer dimension', 'resize_type.longer_size': ANALYSIS_EDGE, scale_method: 'area' } });
  const preview = (images, prefix) => ({ class_type: 'PreviewImage', inputs: { images } });
  const graph = {
    1: { class_type: 'LoadVideo', inputs: { file: video } },
    2: { class_type: 'GetVideoComponents', inputs: { video: ['1', 0] } },
    3: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: models.sam } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: 'human', clip: ['3', 1] } },
    5: { class_type: 'CLIPTextEncode', inputs: { text: 'face', clip: ['3', 1] } },
    6: { class_type: 'SAM3_VideoTrack', inputs: { detection_threshold: 0.5, max_objects: 4, detect_interval: 1, images: ['2', 0], model: ['3', 0], conditioning: ['4', 0] } },
    // The person the video is about is the biggest one; the second biggest says whether anyone else is there.
    7: { class_type: 'SCAIL2ColoredMask', inputs: { object_indices: '0', sort_by: 'area', replacement_mode: false, driving_track_data: ['6', 0] } },
    8: { class_type: 'SCAIL2ColoredMask', inputs: { object_indices: '1', sort_by: 'area', replacement_mode: false, driving_track_data: ['6', 0] } },
    9: { class_type: 'SAM3_VideoTrack', inputs: { detection_threshold: 0.4, max_objects: 4, detect_interval: 1, images: ['2', 0], model: ['3', 0], conditioning: ['5', 0] } },
    10: { class_type: 'SAM3_TrackToMask', inputs: { track_data: ['9', 0], object_indices: '' } },
    11: { class_type: 'MaskToImage', inputs: { mask: ['10', 0] } },
    12: small(12, ['7', 0]), 13: preview(['12', 0]),
    14: small(14, ['8', 0]), 15: preview(['14', 0]),
    16: small(16, ['11', 0]), 17: preview(['16', 0]),
    20: { class_type: 'LoadImage', inputs: { image } },
    21: { class_type: 'SAM3_VideoTrack', inputs: { detection_threshold: 0.5, max_objects: 4, detect_interval: 1, images: ['20', 0], model: ['3', 0], conditioning: ['4', 0] } },
    22: { class_type: 'SCAIL2ColoredMask', inputs: { object_indices: '0', sort_by: 'area', replacement_mode: false, driving_track_data: ['21', 0] } },
    23: { class_type: 'SAM3_VideoTrack', inputs: { detection_threshold: 0.4, max_objects: 4, detect_interval: 1, images: ['20', 0], model: ['3', 0], conditioning: ['5', 0] } },
    24: { class_type: 'SAM3_TrackToMask', inputs: { track_data: ['23', 0], object_indices: '' } },
    25: { class_type: 'MaskToImage', inputs: { mask: ['24', 0] } },
    26: small(26, ['22', 0]), 27: preview(['26', 0]),
    28: small(28, ['25', 0]), 29: preview(['28', 0]),
  };
  // Looking at a stock video before choosing it needs no picture.
  if (!image) for (let id = 20; id <= 29; id++) delete graph[id];
  // Looking at the picture alone needs no video.
  if (!video) for (const id of [1, 2, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]) delete graph[id];
  return graph;
}

// What a look at a video says about following it: one person or several, the whole body or part of it, a face or not.
export function scanBadges({ person, second, face, frames }) {
  const lit = value => value ? value.frames.filter(frame => frame.some(v => v > 40)).length : 0;
  const seen = lit(person), others = lit(second), faces = lit(face), total = frames || 1, badges = [];
  if (!seen || seen < total * 0.5) return { badges: ['noPerson'], people: 0 };
  badges.push(others > total * 0.25 ? 'group' : 'solo');
  const body = typicalBox(person.frames, person.width, person.height);
  if (body && body.h < 0.3) badges.push('far');
  else if (body && body.h > 0.45 && body.y + body.h < 0.97) badges.push('fullBody'); else badges.push('partBody');
  if (faces > total * 0.5) badges.push('face');
  return { badges, people: others > total * 0.25 ? 2 : 1, body };
}
export const ANALYSIS_OUTPUTS = { person: '13', second: '15', face: '17', basePerson: '27', baseFace: '29' };

// A box around everything bright in a set of small gray frames, as fractions of the frame.
export function boxOf(frames, width, height, threshold = 40) {
  let left = width, top = height, right = -1, bottom = -1, lit = 0;
  for (const frame of frames) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (frame[y * width + x] < threshold) continue; lit++;
    if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y;
  }
  if (right < 0) return null;
  return { x: left / width, y: top / height, w: (right - left + 1) / width, h: (bottom - top + 1) / height, lit: lit / (frames.length * width * height) };
}

// The face in a typical frame: the middle value of each frame's face box, so a turn of the head or a missed frame does not move it.
export function typicalBox(frames, width, height, threshold = 40) {
  const boxes = frames.map(frame => boxOf([frame], width, height, threshold)).filter(Boolean);
  if (!boxes.length) return null;
  const middle = key => { const values = boxes.map(box => key(box)).sort((a, b) => a - b); return values[Math.floor(values.length / 2)]; };
  const h = middle(box => box.h), w = middle(box => box.w), cx = middle(box => box.x + box.w / 2), top = middle(box => box.y);
  return { x: cx - w / 2, y: top, w, h, frames: boxes.length };
}

// Where to cut the video so the person sits in it as the person sits in the picture.
// The scale comes from the faces when both are known (a knee-up picture gets a knee-up cut), otherwise from the bodies.
// The place comes from the whole stretch the person moves through: the highest the head goes sits where the head
// sits in the picture, and the middle of the movement sits where the person sits, so a jump or a turn stays inside.
// Returned in pixels of the video, inside it, in the shape of the result.
export function framingCrop({ video, person, basePerson, face, baseFace, aspect }) {
  const [W, H] = video;
  if (!person && !face) return null;
  let ch;
  if (face && baseFace && face.h > 0 && baseFace.h > 0) ch = face.h * H / baseFace.h;
  else if (person && basePerson) ch = person.h * H / Math.max(0.2, Math.min(1, basePerson.h));
  else return null;
  ch = Math.min(ch, H, W / aspect); const cw = ch * aspect;
  const anchorX = basePerson ? basePerson.x + basePerson.w / 2 : baseFace ? baseFace.x + baseFace.w / 2 : 0.5;
  const anchorTop = basePerson ? basePerson.y : baseFace ? Math.max(0, baseFace.y - baseFace.h * 0.25) : 0.05;
  const cx = person ? (person.x + person.w / 2) * W : (face.x + face.w / 2) * W;
  const top = person ? person.y * H : Math.max(0, face.y * H - face.h * H * 0.25);
  let x = cx - (anchorX - 0.5) * cw - cw / 2, y = top - anchorTop * ch;
  x = Math.max(0, Math.min(W - cw, x)); y = Math.max(0, Math.min(H - ch, y));
  const even = value => Math.max(2, Math.round(value / 2) * 2);
  return { x: Math.round(x), y: Math.round(y), w: even(cw), h: even(ch), by: face && baseFace ? 'face' : 'person' };
}

// The cut's place over time: each analysed frame's person box, smoothed over about half a second, so the cut glides.
export function followPath({ crop, video, person, basePerson, baseFace, fps }) {
  const [W, H] = video;
  if (!person?.frames?.length) return [{ t: 0, x: crop.x, y: crop.y }];
  const anchorX = basePerson ? basePerson.x + basePerson.w / 2 : baseFace ? baseFace.x + baseFace.w / 2 : 0.5;
  const anchorTop = basePerson ? basePerson.y : baseFace ? Math.max(0, baseFace.y - baseFace.h * 0.25) : 0.05;
  let last = null;
  const raw = person.frames.map(frame => { const box = boxOf([frame], person.width, person.height); if (box) last = box; return last; });
  const firstSeen = raw.find(Boolean); if (!firstSeen) return [{ t: 0, x: crop.x, y: crop.y }];
  const boxes = raw.map(box => box || firstSeen), half = Math.max(1, Math.round(fps / 4));
  return boxes.map((_, index) => {
    const near = boxes.slice(Math.max(0, index - half), index + half + 1), mean = key => near.reduce((sum, box) => sum + key(box), 0) / near.length;
    const cx = mean(box => box.x + box.w / 2) * W, top = mean(box => box.y) * H;
    const x = Math.round(Math.max(0, Math.min(W - crop.w, cx - (anchorX - 0.5) * crop.w - crop.w / 2)));
    const y = Math.round(Math.max(0, Math.min(H - crop.h, top - anchorTop * crop.h)));
    return { t: index / fps, x, y };
  });
}

// How much of the person a picture shows, from the person's box and the face's box (fractions of the frame).
export function framingOf(body, face) {
  if (!body) return '';
  if (face && face.h >= 0.3) return 'closeUp';
  if (body.y + body.h < 0.97) return 'fullBody';
  return face && face.h >= 0.14 ? 'upperBody' : 'kneeUp';
}
export const JUDGE_PROMPT = 'These two pictures are frames from one short stock video (an early frame and a later one). Answer with one JSON object only, no other words: '
  + '{"kind": "real" | "ai" | "3d" | "graphic" | "silhouette" | "none", "people": number of people, "view": "front" | "side" | "back", "camera": "fixed" | "moving"}. '
  + 'kind: real = a real person filmed by a camera; ai = looks real but has the smooth look of an AI-made video; 3d = a 3D, CG, cartoon or animated character; '
  + 'graphic = abstract graphics, lights or effects with no real body; silhouette = a person seen only as a flat solid shape; none = no person. '
  + 'view: which way the main person mostly faces. camera: fixed if the background stays in place between the two frames, moving if it shifts.';
export function judgeWorkflow({ images, model }) {
  const graph = { 1: { class_type: 'CLIPLoader', inputs: { clip_name: model, type: 'ltxv', device: 'default' } } };
  const generator = { clip: ['1', 0], prompt: JUDGE_PROMPT, max_length: 160, sampling_mode: 'off', thinking: false, mtp: 'off' };
  images.forEach((image, index) => { graph[10 + index] = { class_type: 'LoadImage', inputs: { image } }; generator[`images.image${index + 1}`] = [String(10 + index), 0]; });
  graph[2] = { class_type: 'TextGenerateV2', inputs: generator };
  graph[3] = { class_type: 'PreviewAny', inputs: { source: ['2', 0] } };
  return graph;
}
// What the vision model said, as badges. Anything it did not say clearly says nothing.
export function judgeBadges(text) {
  let value; try { value = JSON.parse(String(text).match(/\{[\s\S]*\}/)?.[0] || ''); } catch { return []; }
  const badges = [];
  const kind = { ai: 'aiMade', '3d': 'cg', graphic: 'graphic', silhouette: 'silhouette', none: 'noPerson' }[value?.kind];
  if (kind) badges.push(kind);
  if (value?.view === 'side') badges.push('side'); else if (value?.view === 'back') badges.push('back');
  if (value?.camera === 'fixed') badges.push('fixedCamera'); else if (value?.camera === 'moving') badges.push('movingCamera');
  return badges;
}

// The cut made before the engine reads the video: the shape of the result, still like a fixed camera, holding everything
// the person does in the stretch with a little room around it. It never zooms in to copy the picture's framing: the engine
// already frames the person as the picture does, and a closer cut only makes small movements look large and shaky.
export function envelopeCrop({ video, person, aspect, margin = 0.08 }) {
  const [W, H] = video;
  if (!person) return null;
  const left = Math.max(0, (person.x - margin) * W), right = Math.min(W, (person.x + person.w + margin) * W);
  const top = Math.max(0, (person.y - margin) * H), bottom = Math.min(H, (person.y + person.h + margin / 2) * H);
  let ch = bottom - top, cw = ch * aspect;
  if (cw < right - left) { cw = right - left; ch = cw / aspect; }
  if (ch > H) { ch = H; cw = ch * aspect; }
  if (cw > W) { cw = W; ch = cw / aspect; }
  let x = (left + right) / 2 - cw / 2, y = top - Math.max(0, ch - (bottom - top)) * 0.25;
  x = Math.max(0, Math.min(W - cw, x)); y = Math.max(0, Math.min(H - ch, y));
  const even = value => Math.max(2, Math.floor(value / 2) * 2);
  return { x: Math.round(x), y: Math.round(y), w: even(cw), h: even(ch), by: 'movement' };
}

// --- the engine graph: the picture does what the video does, piece after piece -----------------------------------
export function motionWorkflow({ video, image, models, width, height, pieces, frames = 0, people = '0', prompt, negative = '', quality = 'fast', seed = 1, prefix, audio = false }) {
  const fast = quality !== 'quality', steps = fast ? 6 : 40, cfg = fast ? 1 : 5;
  const graph = {
    1: { class_type: 'LoadVideo', inputs: { file: video } },
    2: { class_type: 'GetVideoComponents', inputs: { video: ['1', 0] } },
    3: { class_type: 'LoadImage', inputs: { image } },
    4: { class_type: 'UNETLoader', inputs: { unet_name: models.model, weight_dtype: 'default' } },
    5: { class_type: 'LoraLoaderModelOnly', inputs: { lora_name: models.dpo, strength_model: 1, model: ['4', 0] } },
    6: fast ? { class_type: 'LoraLoaderModelOnly', inputs: { lora_name: models.fast, strength_model: 0.8, model: ['5', 0] } } : null,
    7: { class_type: 'ModelSamplingSD3', inputs: { shift: 5, model: [fast ? '6' : '5', 0] } },
    8: { class_type: 'CLIPLoader', inputs: { clip_name: models.text, type: 'wan', device: 'default' } },
    9: { class_type: 'CLIPTextEncode', inputs: { text: prompt || '', clip: ['8', 0] } },
    10: { class_type: 'CLIPTextEncode', inputs: { text: negative, clip: ['8', 0] } },
    11: { class_type: 'CLIPVisionLoader', inputs: { clip_name: models.vision } },
    12: { class_type: 'CLIPVisionEncode', inputs: { crop: 'none', clip_vision: ['11', 0], image: ['3', 0] } },
    13: { class_type: 'VAELoader', inputs: { vae_name: models.vae } },
    14: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: models.sam } },
    15: { class_type: 'CLIPTextEncode', inputs: { text: 'human', clip: ['14', 1] } },
    16: { class_type: 'SAM3_VideoTrack', inputs: { detection_threshold: 0.5, max_objects: 4, detect_interval: 1, images: ['3', 0], model: ['14', 0], conditioning: ['15', 0] } },
    17: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    18: { class_type: 'BasicScheduler', inputs: { scheduler: 'simple', steps, denoise: 1, model: [fast ? '6' : '5', 0] } },
  };
  if (!fast) delete graph[6];
  const decoded = [];
  for (let piece = 0; piece < pieces; piece++) {
    const k = 100 + piece * 20, id = n => String(k + n);
    graph[id(0)] = { class_type: 'ImageFromBatch', inputs: { image: ['2', 0], batch_index: piece * MOTION_STEP, length: MOTION_CHUNK } };
    graph[id(1)] = { class_type: 'ResizeImageMaskNode', inputs: { input: [id(0), 0], resize_type: 'scale dimensions', 'resize_type.width': width, 'resize_type.height': height, 'resize_type.crop': 'center', scale_method: 'area' } };
    graph[id(2)] = { class_type: 'SAM3_VideoTrack', inputs: { detection_threshold: 0.5, max_objects: 4, detect_interval: 1, images: [id(1), 0], model: ['14', 0], conditioning: ['15', 0] } };
    graph[id(3)] = { class_type: 'SCAIL2ColoredMask', inputs: { object_indices: people, sort_by: 'area', replacement_mode: false, driving_track_data: [id(2), 0], ref_track_data: ['16', 0] } };
    graph[id(4)] = { class_type: 'WanSCAILToVideo', inputs: { width, height, length: MOTION_CHUNK, batch_size: 1, pose_strength: 1, pose_start: 0, pose_end: 1, video_frame_offset: 0,
      previous_frame_count: MOTION_OVERLAP, replacement_mode: false, positive: ['9', 0], negative: ['10', 0], vae: ['13', 0], pose_video: [id(1), 0], pose_video_mask: [id(3), 0],
      reference_image: ['3', 0], reference_image_mask: [id(3), 1], clip_vision_output: ['12', 0], ...(piece ? { previous_frames: [decoded[piece - 1].raw, 0] } : {}) } };
    graph[id(5)] = { class_type: 'SamplerCustom', inputs: { add_noise: true, noise_seed: seed + piece, cfg, model: ['7', 0], positive: [id(4), 0], negative: [id(4), 1], sampler: ['17', 0], sigmas: ['18', 0], latent_image: [id(4), 2] } };
    graph[id(6)] = { class_type: 'VAEDecode', inputs: { samples: [id(5), 1], vae: ['13', 0] } };
    if (!piece) { decoded.push({ raw: id(6), kept: id(6) }); continue; }
    // A later piece starts on the last frames of the one before: those are dropped, and its colours follow the frame it continues.
    graph[id(7)] = { class_type: 'ImageFromBatch', inputs: { image: [id(6), 0], batch_index: MOTION_OVERLAP, length: 4096 } };
    graph[id(8)] = { class_type: 'ImageFromBatch', inputs: { image: [decoded[piece - 1].raw, 0], batch_index: -1, length: 1 } };
    graph[id(9)] = { class_type: 'ColorTransfer', inputs: { image_target: [id(7), 0], image_ref: [id(8), 0], method: 'reinhard_lab', source_stats: 'per_frame', strength: 1 } };
    decoded.push({ raw: id(6), kept: id(9) });
  }
  let images = decoded[0].kept;
  if (decoded.length > 1) {
    graph[90] = { class_type: 'BatchImagesNode', inputs: Object.fromEntries(decoded.map((row, index) => [`images.image${index}`, [row.kept, 0]])) };
    images = '90';
  }
  // The pieces cover a little more than was asked for; the result keeps exactly the asked length.
  if (frames > 0 && frames < MOTION_CHUNK + (pieces - 1) * MOTION_STEP) { graph[89] = { class_type: 'ImageFromBatch', inputs: { image: [images, 0], batch_index: 0, length: frames } }; images = '89'; }
  graph[91] = { class_type: 'CreateVideo', inputs: { images: [images, 0], fps: MOTION_FPS, ...(audio ? { audio: ['2', 1] } : {}) } };
  graph[92] = { class_type: 'SaveVideo', inputs: { video: ['91', 0], filename_prefix: prefix, format: 'auto', codec: 'auto' } };
  return graph;
}

// --- media helpers ------------------------------------------------------------------------------------------------
function execute(binary, args, { input, cwd, limit = 64 * 1024 * 1024, timeoutMs = 10 * 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { windowsHide: true, ...(cwd ? { cwd } : {}), stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const chunks = []; let total = 0, diagnostic = '', failure;
    const timer = setTimeout(() => { failure = fail(504, 'Preparing the video took too long.'); child.kill(); }, timeoutMs);
    child.stdout.on('data', chunk => { total += chunk.length; if (total > limit) { failure = fail(413, 'The prepared media was too large.'); child.kill(); } else chunks.push(chunk); });
    child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk.toString()).slice(-2000); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => { clearTimeout(timer); if (failure || code !== 0) reject(failure ?? fail(422, `The video could not be prepared (${code}). ${diagnostic.slice(-400)}`)); else resolve(Buffer.concat(chunks)); });
    if (input) child.stdin.end(input);
  });
}
const rate = value => { const [a, b = 1] = String(value || 0).split('/').map(Number); return b ? a / b : 0; };

export async function createComfyMotion({ directory, getEnvironment, request, check, submit, cancel, sources, ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'), pollMs = 1500, random = Math.random, now = () => new Date(), stockFetch, getOutputLocation, indexVideoAsset }) {
  const jobsFile = path.join(directory, 'jobs.json'), work = path.join(directory, 'work');
  const stock = await createMotionStock({ directory: path.join(directory, 'stock'), ...(stockFetch ? { fetch: stockFetch } : {}) });
  let jobs = [], saving = Promise.resolve(), closed = false; const running = new Map();
  const ready = (async () => {
    await fs.mkdir(work, { recursive: true });
    try { jobs = JSON.parse(await fs.readFile(jobsFile, 'utf8')); if (!Array.isArray(jobs)) jobs = []; } catch { jobs = []; }
    // A job the app was making when it closed did not finish.
    for (const job of jobs) if (['queued', 'running'].includes(job.status)) Object.assign(job, { status: 'failed', error: 'The app closed while this was being made.' });
  })();
  const save = () => (saving = saving.then(() => fs.writeFile(jobsFile, JSON.stringify(jobs, null, 1))).catch(() => {}));
  const view = job => structuredClone({ ...job, work: undefined });

  // How long the last ones took here, newest first, without the time they stood behind other work: what a new one is expected
  // to take is measured against these.
  const about = job => ({ engine: job.engine || 'scail', seconds: job.seconds, quality: job.quality, pace: job.options?.tune?.windowFrames ? 'fast' : 'detail', width: job.width, height: job.height });
  const pastRuns = environmentId => jobs.filter(job => job.environmentId === environmentId && job.status === 'done' && job.startedAt && job.finishedAt).slice(-20).reverse()
    .map(job => ({ ...about(job), took: Math.round((Date.parse(job.finishedAt) - Date.parse(job.startedAt)) / 1000 - (job.waited || 0)) }));

  // A job waits for a ComfyUI that is still starting (right after the app starts); any other state answers at once.
  async function catalog(environmentId, { wait = 0 } = {}) {
    const environment = getEnvironment(environmentId); let connection = await check(environment);
    for (let tries = 0; connection.engineState === 'starting' && tries < wait; tries++) { await delay(2000); connection = await check(environment); }
    requireEngine(connection);
    // One reading of ComfyUI answers for both ways of making: the picture moving (SCAIL-2) and the person swapped (H3).
    const schemas = await request(environment, 'object_info');
    return { ...motionCatalog(schemas), swap: swapCatalog(schemas), past: pastRuns(environmentId) };
  }
  async function probe(file) {
    const out = JSON.parse((await execute(ffprobePath, ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,avg_frame_rate:format=duration', '-of', 'json', file])).toString());
    const video = (out.streams || []).find(row => row.codec_type === 'video'), audio = (out.streams || []).some(row => row.codec_type === 'audio');
    if (!video) throw fail(422, 'The reference has no picture.');
    return { width: video.width, height: video.height, fps: rate(video.avg_frame_rate), duration: Number(out.format?.duration) || 0, audio };
  }
  async function upload(environment, buffer, name, type) {
    const formData = new FormData(); formData.set('image', new Blob([buffer], { type }), name);
    // LoadVideo only lists files at the top of the input folder, so these stay there under an awiw_motion_ name.
    formData.set('type', 'input'); formData.set('overwrite', 'true');
    const result = await request(environment, 'upload/image', { method: 'POST', formData });
    if (result?.name !== name) throw fail(502, 'ComfyUI did not confirm the upload.');
    return name;
  }
  // What was put into ComfyUI's input folder for one job or one look is taken out again when it is over, so the folder does
  // not fill up with every picture and clip ever used. Only this feature's own files, and only on a ComfyUI on this computer.
  async function clearInputs(environment, names) {
    if (!environment?.root || typeof environment.root !== 'string') return;
    const folder = path.join(environment.root, 'input');
    for (const name of new Set(names)) if (/^awiw_motion_[\w.-]+$/.test(name)) await fs.rm(path.join(folder, name), { force: true }).catch(() => {});
  }
  async function run(environment, prompt, name, job, signal, expectedSeconds) {
    const sent = Date.now(), submitted = await submit(environment, { prompt, name, ...(expectedSeconds ? { expectedSeconds } : {}) });
    const promptId = submitted?.prompt_id || submitted?.job?.promptId; if (typeof promptId !== 'string') throw fail(502, 'ComfyUI did not start the work.');
    job.promptIds = [...(job.promptIds || []), promptId]; save();
    // Stopping cancels this prompt only (it used to interrupt whatever ComfyUI was running). Motion has no time limit,
    // but lost contact is not waited on forever.
    const history = await waitForComfyPrompt({ request, item: environment, promptId, signal, cancel, intervalMs: pollMs, sleepFirst: true,
      readErrorsMs: LOST_CONTACT_MS, stopped: () => fail(499, 'Stopped.', 'motion_stopped') });
    const begun = history.status?.messages?.find(row => row[0] === 'execution_start')?.[1]?.timestamp;
    if (begun > sent) job.waited = Math.round((job.waited || 0) + (begun - sent) / 1000);
    const error = comfyHistoryError(history);
    if (error !== null) throw fail(409, error || 'The engine could not make this.');
    return { promptId, outputs: history.outputs || {} };
  }
  async function readOutput(environment, file) {
    const query = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder || '', type: file.type || 'output' });
    return (await request(environment, `view?${query}`, { binary: true, maxBytes: 512 * 1024 * 1024 })).buffer;
  }
  // Small gray frames from preview images, decoded by ffmpeg.
  async function grayFrames(environment, images) {
    const frames = []; let width = 0, height = 0;
    for (const file of images) {
      const png = await readOutput(environment, file);
      const head = await execute(ffprobePath, ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', '-'], { input: png });
      [width, height] = head.toString().trim().split(',').map(Number);
      // Masks come coloured (one colour per person, often pure blue), so the brightest channel says whether a pixel is lit.
      const rgb = await execute(ffmpegPath, ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { input: png });
      const gray = Buffer.alloc(rgb.length / 3);
      for (let index = 0; index < gray.length; index++) gray[index] = Math.max(rgb[index * 3], rgb[index * 3 + 1], rgb[index * 3 + 2]);
      frames.push(gray);
    }
    return { frames, width, height, files: images };
  }
  const step = (job, id, patch) => { const row = job.steps.find(item => item.id === id); Object.assign(row, patch); if (patch.status === 'running' && (row.status !== 'running' || !row.startedAt)) row.startedAt = now().toISOString(); if (['done', 'skipped', 'failed'].includes(patch.status)) row.finishedAt = now().toISOString(); save(); };

  // "Swap the person in the video": the video keeps its stage, camera and timing; only its person becomes the picture's.
  async function makeSwap(job, signal) {
    const environment = getEnvironment(job.environmentId), dir = path.join(work, job.id); await fs.mkdir(dir, { recursive: true });
    const all = await catalog(job.environmentId, { wait: 15 }), cat = all.swap;
    if (!cat?.ready) throw fail(409, cat?.reason || 'This way of making is not ready.');
    const base = await sources.read(job.environmentId, job.baseSourceId), reference = await sources.read(job.environmentId, job.referenceSourceId);
    if (base.mediaType && base.mediaType !== 'image' && !/^image\//.test(base.mimeType || 'image/')) throw fail(400, 'The person must be a picture.');
    const referenceFile = reference.path || path.join(dir, 'reference.mp4'); if (!reference.path) await fs.writeFile(referenceFile, reference.buffer);
    const info = await probe(referenceFile); if (job.start >= info.duration) throw fail(400, 'The stretch starts after the reference ends.');
    step(job, 'prepare', { status: 'running' });
    // The stretch at 24 fps with its own sound; a video that ends early holds its last frame.
    const frames = Math.round(job.seconds * SWAP_FPS), clip = path.join(dir, 'clip.mp4');
    await execute(ffmpegPath, ['-v', 'error', '-y', '-ss', String(job.start), '-i', referenceFile, '-vf', `fps=${SWAP_FPS},tpad=stop_mode=clone:stop_duration=${job.seconds.toFixed(3)}`, '-frames:v', String(frames),
      '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', ...(info.audio ? ['-c:a', 'aac', '-t', (frames / SWAP_FPS).toFixed(3)] : ['-an']), clip]);
    const tag = job.id.slice(7), imageRef = await upload(environment, base.buffer, `awiw_motion_base_${tag}.png`, 'image/png');
    if (job.options.frame) {
      // SAM finds everywhere the person goes in the stretch; the crop keeps all of it, upright, so the person fills the picture.
      const small = path.join(dir, 'analysis.mp4');
      await execute(ffmpegPath, ['-v', 'error', '-y', '-i', clip, '-vf', `fps=${ANALYSIS_FPS},scale=${ANALYSIS_EDGE * 2}:-2`, '-an', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', small]);
      const scanRef = await upload(environment, await fs.readFile(small), `awiw_motion_scan_${tag}.mp4`, 'video/mp4');
      const { outputs } = await run(environment, analysisWorkflow({ video: scanRef, models: all.models }), 'Motion · finding the person', job, signal);
      const images = outputs[ANALYSIS_OUTPUTS.person]?.images || [], person = images.length ? await grayFrames(environment, images) : null;
      const body = person ? boxOf(person.frames, person.width, person.height) : null, shape = await probe(clip);
      const crop = swapCloserCrop({ video: [shape.width, shape.height], body });
      job.analysis = { person: body, crop };
      if (!body) job.warnings.push('noPersonInReference');
      else if (crop) {
        const closer = path.join(dir, 'closer.mp4');
        await execute(ffmpegPath, ['-v', 'error', '-y', '-i', clip, '-vf', `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`, '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'copy', closer]);
        await fs.rename(closer, clip);
      } else job.warnings.push('closerNoGain');
    }
    await fs.copyFile(clip, path.join(work, `${job.id}.mp4`)); job.prepared = true;
    const { width, height } = await probe(clip); job.expectedSeconds = expectedSeconds({ ...about(job), width, height }, pastRuns(job.environmentId));
    step(job, 'prepare', { status: 'done' });

    step(job, 'generate', { status: 'running' });
    const seed = Number.isInteger(job.options.seed) ? job.options.seed : Math.floor(random() * 2 ** 31), prefix = `video/Motion/${job.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'Motion'}`;
    const location = getOutputLocation ? await getOutputLocation(job.environmentId).catch(() => null) : null;
    const savedOf = file => location?.browseable ? path.join(location.root, ...String(file.subfolder || '').split(/[\\/]/).filter(Boolean), file.filename) : null;
    // Each piece is its own run with the same picture, seed and recipe; the pieces are joined frame-exactly afterwards.
    const pieces = swapPieces(frames), made = [], resultFile = path.join(work, `${job.id}.result.mp4`);
    let promptId = '', file = null;
    for (const [index, piece] of pieces.entries()) {
      step(job, 'generate', { status: 'running', detail: { piece: index + 1, pieces: pieces.length } });
      let input = clip;
      if (pieces.length > 1) {
        input = path.join(dir, `piece-${index}.mp4`);
        await execute(ffmpegPath, ['-v', 'error', '-y', '-i', clip, '-vf', `select='between(n\\,${piece.start}\\,${piece.start + piece.frames - 1})',setpts=N/${SWAP_FPS}/TB`, '-frames:v', String(piece.frames), '-an',
          '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', input]);
      }
      const name = pieces.length > 1 ? `awiw_motion_ref_${tag}_p${index}.mp4` : `awiw_motion_ref_${tag}.mp4`;
      const videoRef = await upload(environment, await fs.readFile(input), name, 'video/mp4');
      const done = await run(environment, swapWorkflow({ video: videoRef, image: imageRef, models: cat.models, seconds: piece.frames / SWAP_FPS, seed, prefix, tune: job.options.tune || {} }), `Motion · ${job.title}${pieces.length > 1 ? ` · ${index + 1}/${pieces.length}` : ''}`, job, signal,
        // The relay reports almost no sampler steps, so its progress is told by the time it is expected to take.
        job.expectedSeconds / pieces.length);
      const output = swapOutput(done.outputs); if (!output) throw fail(409, 'The engine finished without a video.');
      const local = path.join(dir, `made-${index}.mp4`); await fs.writeFile(local, await readOutput(environment, output));
      made.push({ local, file: output }); if (!index) { promptId = done.promptId; file = output; }
    }
    if (made.length === 1) await fs.copyFile(made[0].local, resultFile);
    else {
      // The engine's own sound is never used, so only the pictures are joined.
      await execute(ffmpegPath, ['-v', 'error', '-y', ...made.flatMap(row => ['-i', row.local]), '-filter_complex', `${made.map((_, index) => `[${index}:v]`).join('')}concat=n=${made.length}:v=1:a=0[v]`,
        '-map', '[v]', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', resultFile]);
      // The whole video takes the first piece's place in the output folder; the other pieces' files go.
      const first = savedOf(file); if (first) await fs.copyFile(resultFile, first).catch(() => {});
      for (const row of made.slice(1)) { const extra = savedOf(row.file); if (extra) await fs.rm(extra, { force: true }).catch(() => {}); }
    }
    const shape = await probe(resultFile); job.width = shape.width; job.height = shape.height;
    job.result = { promptId, file: { filename: file.filename, subfolder: file.subfolder || '', type: file.type || 'output' }, frames, seconds: Math.round(frames / SWAP_FPS * 100) / 100, pieces: pieces.length, seed, engine: 'h3-character-swap' };
    step(job, 'generate', { status: 'done' });
    // The music of the reference goes back on, untouched; the engine's own sound is not used.
    const saved = savedOf(job.result.file);
    if (job.options.sound && info.audio) {
      step(job, 'sound', { status: 'running' });
      const withSound = path.join(dir, 'sound.mp4');
      try {
        await execute(ffmpegPath, ['-v', 'error', '-y', '-i', resultFile, '-i', clip, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'copy', '-shortest', withSound]);
        await fs.copyFile(withSound, resultFile); if (saved) await fs.copyFile(withSound, saved).catch(() => {});
        job.result.sound = true; step(job, 'sound', { status: 'done' });
      } catch { job.warnings.push('soundFailed'); step(job, 'sound', { status: 'failed' }); }
    } else step(job, 'sound', { status: 'skipped' });
    try {
      if (saved && typeof indexVideoAsset === 'function') {
        const asset = await indexVideoAsset(saved, { outputRoot: location.root, videoGeneration: { version: 1, kind: 'motion', runId: job.id, createdAt: job.createdAt, environmentId: job.environmentId, promptId, engine: 'h3-character-swap',
          baseSourceId: job.baseSourceId, referenceSourceId: job.referenceSourceId, start: job.start, seconds: job.seconds, width: job.width, height: job.height, options: job.options, ...(job.source ? { referenceSource: job.source } : {}) } });
        if (asset?.assetId) job.result.assetId = asset.assetId;
      }
    } catch { job.warnings.push('assetNotRegistered'); }
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }

  async function make(job, signal) {
    if (job.engine === 'swap') return makeSwap(job, signal);
    const environment = getEnvironment(job.environmentId), dir = path.join(work, job.id); await fs.mkdir(dir, { recursive: true });
    const cat = await catalog(job.environmentId, { wait: 15 }); if (!cat.ready) throw fail(409, cat.reason);
    const base = await sources.read(job.environmentId, job.baseSourceId), reference = await sources.read(job.environmentId, job.referenceSourceId);
    if (base.mediaType && base.mediaType !== 'image' && !/^image\//.test(base.mimeType || 'image/')) throw fail(400, 'The base must be a picture.');
    const referenceFile = reference.path || path.join(dir, 'reference.mp4'); if (!reference.path) await fs.writeFile(referenceFile, reference.buffer);
    const info = await probe(referenceFile), asked = Math.round(job.seconds * MOTION_FPS), { pieces, frames: read } = motionPieces(asked), frames = Math.min(asked, read);
    if (job.start >= info.duration) throw fail(400, 'The stretch starts after the reference ends.');
    // The stretch, at the engine's frame rate. If the video ends early its last frame is held, so every piece has its frames.
    const trimmed = path.join(dir, 'stretch.mp4');
    await execute(ffmpegPath, ['-v', 'error', '-y', '-ss', String(job.start), '-i', referenceFile, '-vf', `fps=${MOTION_FPS},tpad=stop_mode=clone:stop_duration=${(read / MOTION_FPS).toFixed(3)}`, '-frames:v', String(read), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', ...(job.options.sound ? ['-c:a', 'aac', '-t', (read / MOTION_FPS).toFixed(3)] : ['-an']), trimmed]);
    const imageName = `awiw_motion_base_${job.id.slice(7)}.png`, imageRef = await upload(environment, base.buffer, imageName, 'image/png');

    let prepared = trimmed;
    if (job.options.frame || job.options.faces) {
      step(job, 'analyze', { status: 'running' }); const clock = () => Date.now(); let started = clock();
      const small = path.join(dir, 'analysis.mp4');
      await execute(ffmpegPath, ['-v', 'error', '-y', '-i', trimmed, '-vf', `fps=${ANALYSIS_FPS},scale=${ANALYSIS_EDGE * 2}:-2`, '-an', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', small]);
      const videoRef = await upload(environment, await fs.readFile(small), `awiw_motion_scan_${job.id.slice(7)}.mp4`, 'video/mp4');
      const { outputs } = await run(environment, analysisWorkflow({ video: videoRef, image: imageRef, models: cat.models }), 'Motion · finding the person', job, signal);
      const take = async key => { const images = outputs[ANALYSIS_OUTPUTS[key]]?.images || []; return images.length ? grayFrames(environment, images) : null; };
      const person = await take('person'), second = await take('second'), face = await take('face'), basePerson = await take('basePerson'), baseFace = await take('baseFace');
      const box = value => value ? boxOf(value.frames, value.width, value.height) : null;
      job.analysis = { face: face ? typicalBox(face.frames, face.width, face.height) : null, person: box(person), others: Boolean(box(second)), basePerson: box(basePerson), baseFace: box(baseFace), faceFrames: face ? face.frames.filter(frame => frame.some(v => v > 40)).length : 0, frames: person?.frames.length || 0 };
      job.analysis.faceHeight = job.analysis.baseFace?.h ?? null;
      job.analysis.baseFraming = framingOf(job.analysis.basePerson, job.analysis.baseFace);
      job.analysis.refFraming = framingOf(person ? typicalBox(person.frames, person.width, person.height) : null, job.analysis.face);
      job.analysis.blurFrames = job.analysis.frames ? Math.round(job.analysis.faceFrames / job.analysis.frames * frames) : 0; job.analysis.totalFrames = frames;
      job.timings = { analyze: (clock() - started) / 1000 }; started = clock();
      step(job, 'analyze', { status: 'done', detail: job.analysis });
      // The face the result gets comes from the picture alone: a small face in the picture gives an unsure face.
      if (job.analysis.faceHeight !== null && job.analysis.faceHeight < 0.07) job.warnings.push('faceSmall');
      if (!job.analysis.basePerson) job.warnings.push('noPersonInBase');
      if (!job.analysis.person) job.warnings.push('noPersonInReference');

      if (job.options.faces && face && job.analysis.faceFrames) {
        // The face masks, held over the full frame rate and grown a little, blur the face of the person in the reference.
        const maskFile = path.join(dir, 'faces.mp4'), faceless = path.join(dir, 'faceless.mp4');
        await execute(ffmpegPath, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${face.width}x${face.height}`, '-r', String(ANALYSIS_FPS), '-i', 'pipe:0', '-vf', `fps=${MOTION_FPS},format=gray`, '-c:v', 'libx264', '-crf', '10', '-pix_fmt', 'yuv420p', maskFile], { input: Buffer.concat(face.frames) });
        try {
          await execute(ffmpegPath, ['-v', 'error', '-y', '-i', trimmed, '-i', maskFile, '-filter_complex',
            `[1:v][0:v]scale2ref[m][v0];[m]format=gray,lut=y='if(gt(val,40),255,0)',gblur=sigma=12,lut=y='min(255,val*3)'[mask];[v0]split[a][b];[b]boxblur=24:3[blur];[a][blur][mask]maskedmerge[out]`,
            '-map', '[out]', '-frames:v', String(read), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', ...(job.options.sound ? ['-map', '0:a?', '-c:a', 'copy'] : ['-an']), faceless]);
          prepared = faceless; job.facesBlurred = true;
        } catch { job.warnings.push('faceBlurFailed'); }
        job.timings.blur = (clock() - started) / 1000; started = clock();
      }
      if (job.options.frame) {
        const crop = envelopeCrop({ video: [info.width, info.height], person: job.analysis.person, aspect: job.width / job.height });
        if (crop) {
          const framed = path.join(dir, 'framed.mp4');
          await execute(ffmpegPath, ['-v', 'error', '-y', '-i', prepared, '-vf', `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y},scale=${job.width}:${job.height}`, '-frames:v', String(read), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', ...(job.options.sound ? ['-c:a', 'copy'] : ['-an']), framed]);
          prepared = framed; job.crop = crop;
          job.timings.frame = (clock() - started) / 1000;
        }
      }
    } else { step(job, 'analyze', { status: 'skipped' }); }
    // The prepared reference is kept, so the screen can show what the engine followed (framed, faces blurred).
    await fs.copyFile(prepared, path.join(work, `${job.id}.mp4`)); job.prepared = true;
    step(job, 'prepare', { status: 'done' });

    step(job, 'generate', { status: 'running', detail: { pieces } });
    const videoRef = await upload(environment, await fs.readFile(prepared), `awiw_motion_ref_${job.id.slice(7)}.mp4`, 'video/mp4');
    const seed = job.options.seed ?? Math.floor(random() * 2 ** 31);
    const prefix = `video/Motion/${job.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'Motion'}`;
    const { promptId, outputs } = await run(environment, motionWorkflow({ video: videoRef, image: imageRef, models: cat.models, width: job.width, height: job.height, pieces, frames, people: job.options.neighbors ? '0' : '',
      prompt: job.prompt, quality: job.quality, seed, prefix, audio: job.options.sound }), `Motion · ${job.title}`, job, signal);
    const saved = outputs['92'];
    const file = [...(saved?.videos || []), ...(saved?.images || []), ...(saved?.gifs || [])][0];
    if (!file) throw fail(409, 'The engine finished without a video.');
    job.result = { promptId, file: { filename: file.filename, subfolder: file.subfolder || '', type: file.type || 'output' }, frames: frames, seconds: Math.round(frames / MOTION_FPS * 100) / 100, pieces, seed };
    await fs.writeFile(path.join(work, `${job.id}.result.mp4`), await readOutput(environment, job.result.file));
    // The result is registered in Assets at once, with what made it, so it can be opened and reused like any video.
    try {
      const location = getOutputLocation ? await getOutputLocation(job.environmentId) : null;
      if (location?.browseable && typeof indexVideoAsset === 'function') {
        const filename = path.join(location.root, ...String(job.result.file.subfolder || '').split(/[\\/]/).filter(Boolean), job.result.file.filename);
        const asset = await indexVideoAsset(filename, { outputRoot: location.root, videoGeneration: { version: 1, kind: 'motion', runId: job.id, createdAt: job.createdAt, environmentId: job.environmentId, promptId, engine: 'scail-2', quality: job.quality,
          baseSourceId: job.baseSourceId, referenceSourceId: job.referenceSourceId, start: job.start, seconds: job.seconds, width: job.width, height: job.height, options: job.options, ...(job.source ? { referenceSource: job.source } : {}) } });
        if (asset?.assetId) job.result.assetId = asset.assetId;
      }
    } catch (error) { job.warnings.push('assetNotRegistered'); }
    step(job, 'generate', { status: 'done', detail: { pieces } });
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }

  async function start(environmentId, body) {
    await ready; getEnvironment(environmentId);
    if (!plain(body)) throw fail(400, 'Say what to make.');
    const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
    const num = (value, lo, hi, fallback) => Number.isFinite(Number(value)) ? Math.min(hi, Math.max(lo, Number(value))) : fallback;
    if (typeof body.baseSourceId !== 'string' || typeof body.referenceSourceId !== 'string') throw fail(400, 'Choose a base picture and a reference video.');
    // A caller that did not hear back sends the same requestId again and gets the same job, never a second one.
    const requestId = typeof body.requestId === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(body.requestId) ? body.requestId : '';
    if (requestId) { const same = jobs.find(row => row.environmentId === environmentId && row.requestId === requestId); if (same) return view(same); }
    const width = Math.round(num(body.width, SIZES.min, SIZES.max, 640) / 32) * 32, height = Math.round(num(body.height, SIZES.min, SIZES.max, 1120) / 32) * 32;
    const engine = body.engine === 'swap' ? 'swap' : 'scail';
    const seconds = engine === 'swap' ? num(body.seconds, SWAP_MIN_SECONDS, SWAP_MAX_SECONDS, 8) : num(body.seconds, MOTION_CHUNK / MOTION_FPS, MOTION_MAX_SECONDS, MOTION_CHUNK / MOTION_FPS);
    const opts = plain(body.options) ? body.options : {};
    const job = { id: `motion_${randomUUID()}`, environmentId, ...(requestId ? { requestId } : {}), status: 'queued', createdAt: now().toISOString(), title: text(body.title, 80) || 'Motion', engine,
      baseSourceId: body.baseSourceId, referenceSourceId: body.referenceSourceId, start: num(body.start, 0, 3600, 0), seconds, width, height,
      quality: body.quality === 'quality' ? 'quality' : 'fast', prompt: text(body.prompt, 2000),
      options: { frame: engine === 'swap' ? opts.frame === true : opts.frame !== false, faces: opts.faces !== false, neighbors: opts.neighbors !== false, sound: engine === 'swap' ? opts.sound !== false : opts.sound === true,
        // Engine tuning under trial (swap only): the relay window length.
        ...(engine === 'swap' && [124, 141, 158].includes(opts.windowFrames) ? { tune: { windowFrames: opts.windowFrames } } : {}),
        ...(Number.isInteger(opts.seed) && opts.seed >= 0 && opts.seed < 2 ** 31 ? { seed: opts.seed } : {}) },
      source: stock.attribution(body.referenceSourceId) || (plain(body.source) ? { site: text(body.source.site, 40), id: text(String(body.source.id ?? ''), 40), author: text(body.source.author, 80), page: text(body.source.page, 300), license: text(body.source.license, 120) } : null),
      warnings: [], steps: engine === 'swap' ? [{ id: 'prepare', status: 'waiting' }, { id: 'generate', status: 'waiting' }, { id: 'sound', status: 'waiting' }]
        : [{ id: 'analyze', status: 'waiting' }, { id: 'prepare', status: 'waiting' }, { id: 'generate', status: 'waiting' }] };
    // A swap keeps the size of its video, which is read once it has been cut.
    job.expectedSeconds = expectedSeconds({ ...about(job), ...(engine === 'swap' ? { width: 0, height: 0 } : {}) }, pastRuns(environmentId));
    jobs.push(job);
    // Only the latest jobs are remembered; the videos kept for older ones go with them.
    while (jobs.length > 200) { const old = jobs.shift(); for (const end of ['.mp4', '.result.mp4', '.thumb.jpg']) fs.rm(path.join(work, `${old.id}${end}`), { force: true }).catch(() => {}); }
    save();
    const controller = new AbortController(); running.set(job.id, controller);
    (async () => {
      job.status = 'running'; job.startedAt = now().toISOString(); save();
      try { await make(job, controller.signal); job.status = 'done'; }
      catch (error) { job.status = error.code === 'motion_stopped' ? 'stopped' : 'failed'; job.error = error.message; for (const row of job.steps) if (row.status === 'running') row.status = 'failed'; }
      finally { job.finishedAt = now().toISOString(); running.delete(job.id); save();
        const tag = job.id.slice(7); await clearInputs(getEnvironment(job.environmentId), [`awiw_motion_base_${tag}.png`, `awiw_motion_scan_${tag}.mp4`, `awiw_motion_ref_${tag}.mp4`, ...Array.from({ length: 4 }, (_, index) => `awiw_motion_ref_${tag}_p${index}.mp4`)]).catch(() => {}); }
    })();
    return view(job);
  }
  const find = (environmentId, id) => { if (!JOB_ID.test(id)) throw fail(404, 'This motion job was not found.'); const job = jobs.find(row => row.id === id && row.environmentId === environmentId); if (!job) throw fail(404, 'This motion job was not found.'); return job; };

  // A quick look at a video: who is in it (SAM3) and what kind of video it is (the small vision model, when present).
  async function lookAtVideo(environmentId, file, key, label) {
    const environment = getEnvironment(environmentId), cat = await catalog(environmentId, { wait: 10 }); if (!cat.ready) throw fail(409, cat.reason);
    const dir = path.join(work, `look-${randomUUID()}`); await fs.mkdir(dir, { recursive: true });
    const tag = String(key).replace(/\W/g, '').slice(-48);
    try {
      const small = path.join(dir, 'look.mp4');
      await execute(ffmpegPath, ['-v', 'error', '-y', '-t', '6', '-i', file, '-vf', `fps=3,scale=${ANALYSIS_EDGE * 2}:-2`, '-an', '-c:v', 'libx264', '-crf', '22', '-pix_fmt', 'yuv420p', small]);
      const ref = await upload(environment, await fs.readFile(small), `awiw_motion_look_${tag}.mp4`, 'video/mp4');
      const { outputs } = await run(environment, analysisWorkflow({ video: ref, models: cat.models }), label, {}, new AbortController().signal);
      const take = async id => { const images = outputs[id]?.images || []; return images.length ? grayFrames(environment, images) : null; };
      const person = await take(ANALYSIS_OUTPUTS.person), second = await take(ANALYSIS_OUTPUTS.second), face = await take(ANALYSIS_OUTPUTS.face);
      const seen = scanBadges({ person, second, face, frames: person?.frames.length || 0 });
      const typical = person ? typicalBox(person.frames, person.width, person.height) : null, faceBox = face ? typicalBox(face.frames, face.width, face.height) : null;
      let judged = [];
      if (cat.models.judge) {
        try {
          const duration = (await probe(file)).duration || 1, names = [];
          for (const [index, at] of [Math.min(0.5, duration / 4), duration * 0.7].entries()) {
            const still = await execute(ffmpegPath, ['-v', 'error', '-ss', at.toFixed(2), '-i', file, '-frames:v', '1', '-vf', 'scale=448:-2', '-f', 'image2', '-c:v', 'png', 'pipe:1']);
            names.push(await upload(environment, still, `awiw_motion_look_${tag}_${index}.png`, 'image/png'));
          }
          const answer = await run(environment, judgeWorkflow({ images: names, model: cat.models.judge }), `${label} (kind)`, {}, new AbortController().signal);
          const text = Object.values(answer.outputs).flatMap(row => [row?.text].flat()).filter(value => typeof value === 'string').join(' ');
          judged = judgeBadges(text);
        } catch { judged = []; }
      }
      const badges = [...new Set([...seen.badges.filter(key => !(judged.includes('noPerson') && key !== 'noPerson')), ...judged])];
      return { ...seen, badges, framing: framingOf(typical, faceBox) };
    } finally { await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); await clearInputs(environment, [`awiw_motion_look_${tag}.mp4`, `awiw_motion_look_${tag}_0.png`, `awiw_motion_look_${tag}_1.png`]); }
  }
  const scans = new Map();
  function scan(environmentId, siteId, itemId) {
    const key = `${siteId}:${itemId}`; if (scans.has(key)) return scans.get(key);
    const task = (async () => { const { path: file } = await stock.preview(siteId, itemId); return { site: siteId, id: String(itemId), ...await lookAtVideo(environmentId, file, `${siteId}_${itemId}`, 'Motion · looking at a stock video') }; })();
    scans.set(key, task); task.catch(() => scans.delete(key));
    return task;
  }
  function lookAtReference(environmentId, sourceId) {
    if (typeof sourceId !== 'string' || !sourceId) throw fail(400, 'Choose a reference video.');
    const key = `source:${sourceId}`; if (scans.has(key)) return scans.get(key);
    const task = (async () => {
      const value = await sources.read(environmentId, sourceId); let file = value.path;
      if (!file) { file = path.join(work, `${sourceId.replace(/\W/g, '')}.look.mp4`); await fs.writeFile(file, value.buffer); }
      const info = await probe(file);
      return { sourceId, duration: info.duration, width: info.width, height: info.height, fps: Math.round(info.fps * 100) / 100, ...await lookAtVideo(environmentId, file, sourceId, 'Motion · looking at the reference') };
    })();
    scans.set(key, task); task.catch(() => scans.delete(key));
    return task;
  }
  // A strip of frames across the whole reference, to choose the stretch on.
  async function strip(environmentId, sourceId) {
    const file = path.join(work, `strip-${String(sourceId).replace(/\W/g, '').slice(-60)}.jpg`);
    try { await fs.access(file); return file; } catch { /* Made below. */ }
    const value = await sources.read(environmentId, sourceId); let video = value.path;
    if (!video) { video = path.join(work, `${String(sourceId).replace(/\W/g, '')}.strip.mp4`); await fs.writeFile(video, value.buffer); }
    const duration = (await probe(video)).duration || 1, count = 12;
    await execute(ffmpegPath, ['-v', 'error', '-y', '-i', video, '-vf', `fps=${(count / duration).toFixed(4)},scale=-2:120,tile=${count}x1`, '-frames:v', '1', '-q:v', '4', file]);
    return file;
  }
  // The base picture, looked at as soon as it is chosen: is there one person, and is the face big enough to keep.
  const looks = new Map();
  async function lookAtBase(environmentId, sourceId) {
    if (typeof sourceId !== 'string' || !sourceId) throw fail(400, 'Choose a base picture.');
    if (looks.has(sourceId)) return looks.get(sourceId);
    const task = (async () => {
      const environment = getEnvironment(environmentId), cat = await catalog(environmentId, { wait: 10 }); if (!cat.ready) throw fail(409, cat.reason);
      const base = await sources.read(environmentId, sourceId);
      const imageRef = await upload(environment, base.buffer, `awiw_motion_base_${sourceId.replace(/\W/g, '').slice(-40)}.png`, 'image/png');
      const { outputs } = await run(environment, analysisWorkflow({ image: imageRef, models: cat.models }), 'Motion · looking at the picture', {}, new AbortController().signal)
        .finally(() => clearInputs(environment, [imageRef]));
      const take = async id => { const images = outputs[id]?.images || []; return images.length ? grayFrames(environment, images) : null; };
      const person = await take(ANALYSIS_OUTPUTS.basePerson), face = await take(ANALYSIS_OUTPUTS.baseFace);
      const body = person ? boxOf(person.frames, person.width, person.height) : null, faceBox = face ? boxOf(face.frames, face.width, face.height) : null;
      const badges = [];
      if (!body) badges.push('noPerson'); else badges.push('maskReady');
      if (!faceBox) badges.push('noFace'); else badges.push(faceBox.h < 0.07 ? 'faceSmall' : 'faceGood');
      const framing = framingOf(body, faceBox);
      return { sourceId, person: body, face: faceBox, badges, framing, width: person?.width || 0, height: person?.height || 0 };
    })();
    looks.set(sourceId, task); task.catch(() => looks.delete(sourceId));
    return task;
  }
  const fileOf = async (file, mime, name) => { const handle = await fs.open(file, 'r'), size = (await handle.stat()).size; return { file: { handle, mime, mimeType: mime, filename: name, path: file, size, cacheKey: `motion-stock-${path.basename(file)}-${size}` } }; };
  async function stockRoute({ method, environmentId, rest, body, query }) {
    if (rest === 'sites' && method === 'GET') return { data: { items: stock.sites() } };
    let match = rest.match(/^keys\/([a-z]+)$/);
    if (match && method === 'PUT') return { data: { items: await stock.setKey(match[1], body?.key) } };
    if (rest === 'search' && method === 'GET') return { data: await stock.search(query.get('site'), query.get('q'), query.get('page')) };
    match = rest.match(/^([a-z]+)\/([\w-]{1,40})\/(thumb|preview|scan|import)$/);
    if (!match) return null;
    const [, siteId, itemId, action] = match;
    if (action === 'thumb' && ['GET', 'HEAD'].includes(method)) { const value = await stock.thumb(siteId, itemId); return fileOf(value.path, value.mime, 'thumb.jpg'); }
    if (action === 'preview' && ['GET', 'HEAD'].includes(method)) { const value = await stock.preview(siteId, itemId); return fileOf(value.path, value.mime, 'preview.mp4'); }
    if (action === 'scan' && method === 'POST') return { data: await scan(environmentId, siteId, itemId) };
    if (action === 'import' && method === 'POST') {
      const value = await stock.download(siteId, itemId);
      const saved = await sources.source(environmentId, { dataUrl: `data:video/mp4;base64,${value.buffer.toString('base64')}`, name: value.name, mediaType: 'video', purpose: 'motion' });
      await stock.noteImport(saved.id, value.source);
      return { status: 201, data: { ...saved, source: value.source } };
    }
    throw fail(405, 'This stock action does not support that method.');
  }

  async function handle({ method, path: route, body = {}, query = new URLSearchParams() }) {
    const stockMatch = route.match(/^\/api\/comfy\/environments\/([^/]+)\/motion\/stock\/(.+)$/);
    if (stockMatch) { await ready; getEnvironment(stockMatch[1]); return stockRoute({ method, environmentId: stockMatch[1], rest: stockMatch[2], body, query: query instanceof URLSearchParams ? query : new URLSearchParams(query || {}) }); }
    const extra = route.match(/^\/api\/comfy\/environments\/([^/]+)\/motion\/(look-reference|strip)(?:\/([^/]+))?$/);
    if (extra) {
      await ready; getEnvironment(extra[1]);
      if (extra[2] === 'look-reference' && method === 'POST') return { data: await lookAtReference(extra[1], body?.referenceSourceId) };
      if (extra[2] === 'strip' && extra[3] && ['GET', 'HEAD'].includes(method)) return fileOf(await strip(extra[1], decodeURIComponent(extra[3])), 'image/jpeg', 'strip.jpg');
      throw fail(405, 'This motion action does not support that method.');
    }
    const lookMatch = route.match(/^\/api\/comfy\/environments\/([^/]+)\/motion\/look$/);
    if (lookMatch && method === 'POST') { await ready; getEnvironment(lookMatch[1]); return { data: await lookAtBase(lookMatch[1], body?.baseSourceId) }; }
    const match = route.match(/^\/api\/comfy\/environments\/([^/]+)\/motion\/(catalog|jobs)(?:\/([^/]+)(?:\/(stop|file|prepared|thumb))?)?$/);
    if (!match) return null;
    await ready;
    const [, environmentId, action, id, sub] = match; getEnvironment(environmentId);
    if (action === 'catalog' && method === 'GET' && !id) return { data: await catalog(environmentId) };
    if (action === 'jobs' && method === 'GET' && !id) return { data: { items: jobs.filter(row => row.environmentId === environmentId).slice(-50).reverse().map(view) } };
    if (action === 'jobs' && method === 'POST' && !id) return { status: 202, data: await start(environmentId, body) };
    if (action === 'jobs' && method === 'GET' && id && !sub) return { data: view(find(environmentId, decodeURIComponent(id))) };
    if (action === 'jobs' && method === 'POST' && id && sub === 'stop') { const job = find(environmentId, decodeURIComponent(id)); running.get(job.id)?.abort(); return { data: view(job) }; }
    if (action === 'jobs' && ['GET', 'HEAD'].includes(method) && id && sub === 'thumb') {
      // A still from the result, for the list of takes.
      const job = find(environmentId, decodeURIComponent(id)); if (!job.result) throw fail(404, 'This video is not ready.');
      const still = path.join(work, `${job.id}.thumb.jpg`);
      try { await fs.access(still); } catch { await execute(ffmpegPath, ['-v', 'error', '-y', '-ss', '1', '-i', path.join(work, `${job.id}.result.mp4`), '-frames:v', '1', '-vf', 'scale=-2:240', '-q:v', '4', still]); }
      return fileOf(still, 'image/jpeg', 'take.jpg');
    }
    if (action === 'jobs' && ['GET', 'HEAD'].includes(method) && id && (sub === 'file' || sub === 'prepared')) {
      const job = find(environmentId, decodeURIComponent(id)), file = path.join(work, `${job.id}${sub === 'file' ? '.result' : ''}.mp4`);
      if (sub === 'file' ? !job.result : !job.prepared) throw fail(404, 'This video is not ready.');
      const handle = await fs.open(file, 'r').catch(() => { throw fail(404, 'This video is no longer kept.'); });
      const size = (await handle.stat()).size;
      return { file: { handle, mime: 'video/mp4', mimeType: 'video/mp4', filename: sub === 'file' ? job.result.file.filename : 'reference.mp4', path: file, size, cacheKey: `motion-${job.id}-${sub}-${size}` } };
    }
    throw fail(405, 'This motion action does not support that method.');
  }
  // For other owners in the app (the Director canvas): the same jobs, read, stopped and their result file.
  const get = async (environmentId, id) => { await ready; return view(find(environmentId, id)); };
  const stop = async (environmentId, id) => { await ready; const job = find(environmentId, id); running.get(job.id)?.abort(); return view(job); };
  const file = async (environmentId, id) => { await ready; const job = find(environmentId, id); if (!job.result) throw fail(404, 'This video is not ready.'); return fs.readFile(path.join(work, `${job.id}.result.mp4`)); };
  // Motion models stay loaded between takes; the shared memory owner lets them go once nothing has used ComfyUI for a while.
  return { busy: environmentId => jobs.some(row => running.has(row.id) && (!environmentId || row.environmentId === environmentId)), catalog, start, get, stop, file, handle,
    resultAssets: ids => { const wanted = new Set(ids); return Object.fromEntries(jobs.flatMap(job => wanted.has(job.id) && job.result?.assetId ? [[job.id, job.result.assetId]] : wanted.has(job.id) && COME_TO_NOTHING.has(job.status) ? [[job.id, null]] : [])); }, list: environmentId => jobs.filter(row => row.environmentId === environmentId).map(view),
    busy: environmentId => [...running.keys()].some(id => jobs.find(row => row.id === id)?.environmentId === environmentId),
    async close() { closed = true; for (const controller of running.values()) controller.abort(); await saving; } };
}
