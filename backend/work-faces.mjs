import { stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { caseKey } from './file-paths.mjs';
import { isMadeWork } from '../shared/composer-work-summary.js';

/** The ways a job ends without a result. */
export const COME_TO_NOTHING = new Set(['failed', 'canceled', 'cancelled', 'interrupted']);

const WAITING = Symbol('waiting'), FACES = 6, MEDIA = /\.(?:png|jpe?g|webp|avif|mp4|webm|mov|mkv|wav|mp3|flac|ogg|opus|m4a)$/i, SOUND = /\.(?:wav|mp3|flac|ogg|opus|m4a)$/i, MOVING = /\.(?:mp4|webm|mov|mkv)$/i, list = value => Array.isArray(value) ? value : [];

// The pictures (or clips, or sounds) a saved work is known by in the list of works: its newest results that are still in the
// Library. Nothing is generated, indexed or opened here.
export function createWorkFaces({ gallery, outputRoots, jobFiles, ownComfy = () => false, motionAssets, voiceRun }) {
  // A result counts only where a ComfyUI saved it, at exactly its recorded folder and name. A same-name copy in a backup folder
  // is not it, and a file written after its job finished is a newer picture that took the same name. One that is there but not yet
  // in the Library, which takes in new files a moment after they are saved, is WAITING.
  async function assetsOf(files) {
    const roots = await outputRoots();
    const places = files.map(file => roots.map(root => resolve(root, file.subfolder || '.', file.filename)).filter((full, at) => caseKey(full).startsWith(caseKey(roots[at] + sep))));
    const found = gallery.assetsAtFiles(places.flat()); let at = 0;
    return Promise.all(places.map(async (options, index) => {
      const rows = found.slice(at, at += options.length), hit = rows.findIndex(Boolean), { finishedAt } = files[index];
      const finished = Date.parse(finishedAt || '') || Infinity, written = file => stat(file).then(info => info.mtimeMs <= finished + 5000, () => false);
      if (hit >= 0) return await written(options[hit]) ? rows[hit].assetId : null;
      return (await Promise.all(options.map(written))).some(Boolean) ? WAITING : null;
    }));
  }
  // What an edit without a saved result shows: the picture it is about, which may have been brought in from outside the Library.
  function picturesOf(snapshot) {
    const editor = snapshot.editor || {}, { basic = {}, ai = {} } = editor, sources = [basic.source, ai.source, editor.source].filter(Boolean);
    const ids = [basic.savedResult?.assetId, snapshot.fix?.root?.assetId, ...sources.flatMap(source => [source.sourceAssetId, source.originalAssetId]), snapshot.clip?.source?.assetId];
    return { ids: ids.filter(id => typeof id === 'string' && id), source: sources.find(source => typeof source.url === 'string' && source.url.startsWith('/api/')) };
  }
  return async function faces(kind, items) {
    const rows = items.map(item => ({ item, id: item.id, snapshot: item.snapshot || {}, runs: [...new Set(list(item.snapshot?.jobIds))].filter(id => typeof id === 'string' && !list(item.snapshot.hiddenJobIds).includes(id)).reverse() }));
    // A work whose every try failed or was stopped, and that nothing else makes a work, is still only writing.
    const failed = new Set(), unmade = (item, runs) => runs.length > 0 && runs.every(run => failed.has(run)) && !isMadeWork({ ...item, snapshot: { ...item.snapshot, jobIds: [] } });
    const answer = shown => { for (const { item, runs } of rows) if (unmade(item, runs)) shown[item.id].unmade = true; return shown; };
    if (kind === 'voice') return answer(Object.fromEntries(rows.map(row => [row.id, row.runs.flatMap(id => {
      const run = voiceRun(id), url = '/api/voice/runs/' + encodeURIComponent(id);
      if (COME_TO_NOTHING.has(run?.status)) failed.add(id);
      return run?.kind === 'tts' && run.status === 'complete' ? [{ id, media: 'audio', url: url + '/file', wave: url + '/waveform' }] : [];
    })]).map(([id, faces]) => [id, { count: faces.length, faces: faces.slice(0, FACES) }])));
    const wanted = new Map(), waiting = new Set(), direct = new Map();
    if (kind === 'motion') for (const [run, assetId] of Object.entries(motionAssets(rows.flatMap(row => row.runs)))) assetId ? wanted.set(run, assetId) : failed.add(run);
    else {
      const asked = new Map();
      for (const { snapshot, runs } of rows) for (const run of runs) {
        const owner = snapshot.jobEnvironments?.[run] || snapshot.environmentId;
        if (owner) asked.set(owner, [...(asked.get(owner) || []), run]);
      }
      const files = [];
      for (const [owner, runs] of asked) for (const [index, job] of jobFiles(owner, runs).entries()) {
        if (job?.failed) { failed.add(runs[index]); continue; }
        const file = job?.files.find(row => MEDIA.test(row.filename));
        if (file) files.push({ run: runs[index], owner, finishedAt: job.finishedAt, ...file });
      }
      for (const [index, assetId] of (await assetsOf(files)).entries()) {
        const { run, owner, filename, index: at } = files[index];
        if (assetId === WAITING) waiting.add(run); else if (assetId) wanted.set(run, assetId);
        // A ComfyUI of one's own saves where the app may not know the folder: the result is asked of that ComfyUI, not said to be gone.
        else if (ownComfy(owner)) direct.set(run, { id: run, media: SOUND.test(filename) ? 'audio' : MOVING.test(filename) ? 'video' : 'image', url: `/api/comfy/environments/${encodeURIComponent(owner)}/output?promptId=${encodeURIComponent(run)}&index=${at}` });
      }
    }
    const works = rows.map(row => ({ id: row.id, waiting: row.runs.some(run => waiting.has(run)), made: row.runs.filter(run => wanted.has(run) || direct.has(run)).map(run => ({ id: run, assetId: wanted.get(run) })), own: picturesOf(row.snapshot) }));
    const ids = [...new Set(works.flatMap(({ made, own }) => made.length ? made.slice(0, FACES).flatMap(face => face.assetId || []) : own.ids))];
    const records = new Map(gallery.productionCatalog({ assetIds: ids }).items.filter(row => row.availability !== 'missing').map(row => [row.id, row]));
    const faceOf = (id, assetId) => {
      const { mediaType, mediaUrl, thumbnailUrl, width, height } = records.get(assetId);
      return { id, assetId, media: mediaType, url: mediaUrl, ...(mediaType === 'audio' ? { wave: mediaUrl.replace(/\/file$/, '/waveform') } : { thumb: thumbnailUrl, width, height }) };
    };
    return answer(Object.fromEntries(works.map(({ id, made, own, waiting }) => {
      if (made.length) return [id, { count: made.length, waiting, faces: made.slice(0, FACES).filter(face => direct.has(face.id) || records.has(face.assetId)).map(face => direct.get(face.id) || faceOf(face.id, face.assetId)) }];
      const known = own.ids.find(assetId => records.has(assetId)), { source } = own;
      return [id, { count: 0, waiting, faces: known ? [faceOf(known, known)] : source ? [{ id: source.id, media: 'image', url: source.url, width: source.width, height: source.height }] : [] }];
    })));
  };
}
