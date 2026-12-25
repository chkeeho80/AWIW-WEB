import { motionText as tr } from './locales/composer-motion.js';
export const FPS = 24;
const CHUNK = 81, STEP = 76;
export const SIZES = { portrait: [640, 1120], landscape: [1120, 640] };
export const LENGTHS = [3.4, 6.5, 9.7, 12.9, 16.0, 19.2, 22.4, 25.5, 28.7];
export const SWAP_LENGTHS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 45, 60];
// Stock sites have no length filter in their search; results carry their length, so it is filtered here.
export const STOCK_LENGTHS = { short: [0, 15], mid: [15, 60], long: [60, Infinity] };
export const STOCK_IDEAS = ['solo dance', 'hip hop dance', 'k-pop dance', 'street dance', 'contemporary dance', 'dance studio', 'full body dance'];
export const BADGE = { solo: ['bSolo', 'ok'], group: ['bGroup', 'bad'], fullBody: ['bFull', 'ok'], partBody: ['bPart', 'warn'], far: ['bFar', 'bad'], face: ['bFace', 'ok'], noPerson: ['bNoPerson', 'bad'],
  aiMade: ['bAi', 'warn'], cg: ['bCg', 'bad'], graphic: ['bGraphic', 'bad'], silhouette: ['bSilhouette', 'warn'], side: ['bSide', 'warn'], back: ['bBack', 'warn'], fixedCamera: ['bFixed', 'ok'], movingCamera: ['bMoving', 'warn'],
  dance: ['bDance', 'ok'], long: ['bLong', 'ok'], short: ['bShort', 'warn'], faceGood: ['faceGood', 'ok'], faceSmall: ['faceSmall', 'warn'], noFace: ['noFace', 'bad'], maskReady: ['maskReady', 'ok'] };
export const SHOWN = ['solo', 'group', 'fullBody', 'partBody', 'far', 'noPerson', 'fixedCamera', 'movingCamera', 'side', 'back', 'silhouette', 'aiMade', 'cg', 'graphic'];

export function motionPieces(seconds) { const frames = Math.max(CHUNK, Math.round(seconds * FPS)); return Math.max(1, Math.ceil((frames - 7) / STEP)); }
export function motionFrames(seconds) { const pieces = motionPieces(seconds); return Math.min(Math.max(CHUNK, Math.round(seconds * FPS)), CHUNK + (pieces - 1) * STEP); }
// Measured on an RTX 5090: 3 s took 2 min 12 s, 12 s (two H3 Relay windows) took 13 min.
// Measured on an RTX 5090: the faster pace (124-frame windows) took 75–83% of the time at 8 s and 20 s.
export function estimateSwapSeconds(seconds, pace = 'detail') { const pieces = Math.max(1, Math.ceil(seconds / 15 - 1e-9)), each = seconds / pieces; return Math.round(pieces * Math.max(120, each * 75 - 90) * (pace === 'fast' && each * 24 > 124 ? 0.78 : 1)); }
export function estimateSeconds(seconds, quality) { return Math.round(25 + motionPieces(seconds) * (quality === 'quality' ? 520 : 105)); }
export const freshDraft = () => ({ engine: 'scail', quality: 'fast', orientation: 'portrait', width: 640, height: 1120, start: 0, seconds: 3.4, prompt: '', options: { frame: true, faces: true, neighbors: true, sound: false } });

export const clock = seconds => { const s = Math.max(0, Math.round(seconds)); const m = Math.floor(s / 60), r = s % 60; return m ? (r ? tr('minSec', { m, s: r }) : tr('min', { n: m })) : tr('secOnly', { s }); };
export const timeText = seconds => { const s = Math.max(0, Number(seconds) || 0); return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };

// key: the step's name in the locale; its `d` twin says the same while it is going on.
const row = (status, key, note, ai, time) => ({status,label:tr(key),doing:tr('d'+key),main:key==='s6'||key==='x3',note,ai,time});
export const settledMotionLook = value => value && !value.loading && !value.error ? value : null;
export function motionSteps(state) {
  const job = state.job;
  if (job ? job.engine === 'swap' : state.draft.engine === 'swap') {
    const stepOf = id => job?.steps?.find(row => row.id === id);
    const took = row => row?.startedAt && row?.finishedAt ? clock((Date.parse(row.finishedAt) - Date.parse(row.startedAt)) / 1000) : '';
    const prepare = stepOf('prepare'), generate = stepOf('generate'), sound = stepOf('sound');
    const seconds = job?.seconds ?? state.draft.seconds, soundOn = job ? job.options?.sound : state.draft.options.sound;
    const soundNote = !soundOn ? tr('x4off') : sound?.status === 'skipped' ? tr('x4none') : '';
    return [
        row(prepare?.status || 'wait', 'x1', tr('x1n', { s: seconds }), false, took(prepare)),
        row(generate?.status || 'wait', 'x2', tr('x2n'), true, ''),
        row(generate?.status || 'wait', 'x3', [tr('x3n'), generate?.status === 'running' && generate.detail?.pieces > 1 ? tr('x3piece', { i: generate.detail.piece, n: generate.detail.pieces }) : Math.ceil(seconds / 15 - 1e-9) > 1 ? tr('x3pieces', { n: Math.ceil(seconds / 15 - 1e-9) }) : ''].filter(Boolean).join(' · '), false, took(generate)),
        row(!soundOn ? 'skipped' : sound?.status || 'wait', 'x4', soundNote, false, took(sound)),
    ];
  }
    const a = job?.analysis || {}, t = job?.timings || {}, stepOf = id => job?.steps?.find(row => row.id === id)?.status || 'wait';
    const s = { analyze: stepOf('analyze'), prepare: stepOf('prepare'), generate: stepOf('generate') };
    const pieces = job?.result?.pieces || job?.steps?.find(item => item.id === 'generate')?.detail?.pieces || motionPieces(state.draft.seconds);
    const generate = job?.steps?.find(item => item.id === 'generate'), genTime = generate?.startedAt && generate?.finishedAt ? (Date.parse(generate.finishedAt) - Date.parse(generate.startedAt)) / 1000 : 0;
    const people = state.refLook?.people || (a.others ? 2 : 1);
    const face = a.baseFace || state.look?.face, facePct = face ? Math.round(face.h * 100) : 0, faceSmall = face && face.h < 0.07;
    const lookDone = Boolean(settledMotionLook(state.look)), frameOn = job ? job.options?.frame : state.draft.options.frame, facesOn = job ? job.options?.faces : state.draft.options.faces;
    const frameNote = !job ? '' : !frameOn ? tr('s3off') : job.crop ? (job.crop.by === 'movement' ? tr('s3fit', { w: job.crop.w, h: job.crop.h }) : tr('s3same')) + ' · ' + tr(a.others ? 'othersOut' : 'noOthers') : '';
    return [
      row(job ? s.analyze : lookDone ? 'done' : 'wait', 's1', lookDone || a.basePerson ? tr('s1n', { n: 1 }) : '', true, t.analyze ? clock(t.analyze) : ''),
      row(face ? (faceSmall ? 'warn' : 'done') : 'wait', 's2', face ? tr('s2n', { p: facePct, v: tr(faceSmall ? 'small' : 'enough') }) : '', false, ''),
      row(!frameOn ? 'skip' : !job ? 'wait' : job.crop || s.prepare === 'done' ? 'done' : s.analyze === 'done' ? 'running' : 'wait', 's3', frameNote, true, t.frame ? clock(t.frame) : ''),
      row(!facesOn ? 'skip' : !job ? 'wait' : job.facesBlurred ? 'done' : s.prepare === 'done' ? 'skip' : s.analyze === 'done' ? 'running' : 'wait', 's4',
        !job ? '' : job.facesBlurred ? tr('s4n', { n: a.blurFrames ?? 0, total: a.totalFrames ?? 0 }) : s.prepare === 'done' && facesOn ? tr('s4none') : '', true, t.blur ? clock(t.blur) : ''),
      row(job ? s.generate : 'wait', 's5', job && s.generate !== 'wait' ? tr('s5n', { n: people }) : '', true, ''),
      row(job ? s.generate : 'wait', 's6', tr('s6n', { mode: tr((job?.quality || state.draft.quality) === 'quality' ? 'qualityMode' : 'fastMode') }), false, genTime ? clock(genTime) : ''),
      row(job && pieces > 1 ? s.generate : 'wait', 's7', pieces > 1 ? tr('s7many', { n: pieces }) : tr('s7n'), false, ''),
    ];
}
