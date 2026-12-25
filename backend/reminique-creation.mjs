import { keyOf, receiptKey } from './reminique-keys.mjs';
// Only explicit Library references belong here. Temporary source IDs, names,
// prompts and paths are not asset identities. Never merge two drafts by title.
import { linkRoles, liveWork } from './reminique-references.mjs';
import { VIDEO_REFERENCE_FIELDS } from './comfy-video-reference-contract.mjs';
import { canvasPromptIds } from './director-canvas-assets.mjs';
import { isAudio, isVideo } from './gallery-media-types.mjs';
import { extname } from 'node:path';

const valid = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id);
const date = at => typeof at === 'string' && Number.isFinite(Date.parse(at)) ? new Date(at).toISOString() : '';
const rows = value => Array.isArray(value) ? value : [];
const outputKey = (environment, prompt, index) => valid(environment) && valid(prompt) && Number.isSafeInteger(index) && index >= 0
  ? JSON.stringify([environment, prompt, index]) : null;

export function mediaKind(name) {
  const format = extname(name).slice(1);
  return isAudio(format) ? 'audio' : isVideo(format) ? 'video' : 'image';
}

// A work is a set of co-references, not a claim that its current inputs made
// its results. A separate receipt names the inputs recorded at export time.
export function creationGraph({identifyReceipts=false,resolveTimelineJobs=false,onImageWork,videoInputs}={}) {
  const receiptKeys=new Map(), boards=new Map(), order=new Map();
  const origins = new Map(), jobs = new Map(), voiceJobs = new Map();
  const catalog = new Map();
  const works = new Map(), outputs = new Map(), pending = [], voice = new Set();
  function work(kind, id, title, at, result) {
    const key = keyOf(kind, id);
    const entry = { key, kind, title: typeof title === 'string' ? title.trim().slice(0, 180) : '', at: date(at), result, members: new Map() };
    // Work identity exists before a draft has its first Library reference.
    const current=!result && kind!=='canvasEarlier';
    if (current && valid(id) && !catalog.has(key)) catalog.set(key,entry);
    return (asset, role, position) => {
      if (!valid(asset) || !valid(id) || (asset===result && role!=='result')) return;
      if (!works.has(key)) works.set(key, entry);
      if (current) catalog.set(key,works.get(key));
      const members = works.get(key).members;
      if (!members.has(asset)) members.set(asset, new Set());
      members.get(asset).add(role);
      if (position!==undefined) {
        if (!order.has(key)) order.set(key,new Map());
        const places=order.get(key);
        if (!places.has(asset)) places.set(asset,[]);
        places.get(asset).push({role,position});
      }
    };
  }

  function media(add, source, role, environment, position) {
    if (source?.kind === 'asset' || source?.kind === 'video-audio') add(source.assetId, role, position);
    if (source?.kind === 'job') {
      const key = outputKey(source.environmentId || environment, source.promptId, source.fileIndex);
      if (key && resolveTimelineJobs) {
        // A focused comparison has no receipt scan. Match only the exact
        // output selected on the saved timeline, never an adjacent render.
        requestJob(source.environmentId || environment,source.promptId,outputs=>{
          add(outputs.find(row=>row.index===source.fileIndex)?.assetId,role,position);
        });
      } else if (key) {
        pending.push({ add, role, key, position });
        // The gallery receipt can outlive a job, and the canvas job ledger
        // can still identify a clip that never had a receipt.
        requestJob(source.environmentId || environment,source.promptId);
      }
    }
  }

  function origin(add, env, id, role) {
    if (!valid(env) || !valid(id) || !/^(edit_|video_ref_)/.test(id)) return;
    const key = JSON.stringify([env,id]);
    if (!origins.has(key)) origins.set(key,{ env,id, uses:[] });
    origins.get(key).uses.push({ add,role });
  }
  // Read submitted settings only. Older motion receipts carry the two source IDs
  // outside settings. A picture-only lookup must not open video or audio records.
  function videoOrigins(add, env, settings, receipt) {
    const imagesOnly = videoInputs === 'image';
    origin(add, env, receipt?.baseSourceId || settings?.sourceId, 'input');
    origin(add, env, settings?.lastSourceId, 'end');
    origin(add, env, receipt?.referenceSourceId || settings?.guideSourceId, 'reference');
    if (!imagesOnly) origin(add, env, settings?.guideAudioSourceId, 'sound');
    for (const {field, media} of VIDEO_REFERENCE_FIELDS) {
      if (imagesOnly && media !== 'image') continue;
      for (const id of rows(settings?.[field])) origin(add, env, id, media === 'audio' ? 'sound' : 'reference');
    }
  }

  async function resolveOrigins(lookup,signal) {
    if (!lookup) return;
    const jobs = [...origins.values()];
    for (let n = 0; n < jobs.length; n += 12) {
      signal?.throwIfAborted();
      await Promise.all(jobs.slice(n,n+12).map(async ({env,id,uses}) => {
        const asset = await lookup(env,id);
        for (const {add,role} of uses) add(asset, role);
      }));
    }
  }
  // The original execution environment travels with each job. Never
  // reinterpret an old output under a draft's currently selected engine.
  function requestJob(env,id,receive) {
    if (!valid(env) || !valid(id)) return;
    if (!jobs.has(env)) jobs.set(env, new Map());
    const requests = jobs.get(env);
    if (!requests.has(id)) requests.set(id, []);
    if (receive) requests.get(id).push(receive);
  }
  async function resolveJobs(lookup, signal, cards = [], links = []) {
    if (!lookup) return;
    for (const {env,prompts,prior,add} of boards.values()) {
      if (!prior.size) continue;
      for (const prompt of prompts) requestJob(env,prompt,rows=>{
        for (const row of rows) if (Number.isSafeInteger(row.index) && row.index>=0 && prior.has(row.assetId)) add(row.assetId,'earlier');
      });
    }
    for (const card of cards) requestJob(card.env,card.prompt,outputs => {
      const asset = outputs.find(result => result.index === card.index)?.assetId;
      if (asset) links.push({ ...card.link, asset });
    });
    for (const [env, requests] of jobs) {
      const ids = [...requests.keys()];
      for (let start = 0; start < ids.length; start += 128) {
        signal?.throwIfAborted();
        const part = ids.slice(start, start + 128);
        const results = await lookup(env, part);
        signal?.throwIfAborted();
        part.forEach((id,index) => {
          const slots=new Map(),unindexed=[];
          for (const row of rows(results[index])) {
            if (!valid(row?.assetId)) continue;
            const key=outputKey(env,id,row.index);
            if (!key) { unindexed.push(row); continue; }
            remember(key,row.assetId);
            slots.set(key,row);
          }
          const unique=[...slots].filter(([key,row])=>outputs.get(key)===row.assetId).map(([,row])=>row);
          for (const receive of requests.get(id)) receive([...unique,...unindexed]);
        });
      }
    }
  }
  // Contradictory identities stay ambiguous, even on a third observation.
  function remember(key,asset) {
    if (key) outputs.set(key,outputs.has(key) && outputs.get(key)!==asset ? null : asset);
  }
  function composers(collections) {
    for (const kind of ['image','music','voice','motion']) {
      for (const item of rows(collections[kind]?.state?.items)) {
        if (!liveWork(item)) continue;
        const s = item.snapshot || {}, edit = s.editor?.basic;
        const add = work(kind, item.id, item.title, item.updatedAt);
        for (const job of new Set(rows(s.jobIds).filter(valid))) {
          if (kind === 'voice') {
            if (!voiceJobs.has(job)) voiceJobs.set(job, []);
            voiceJobs.get(job).push(add);
          }
          if (kind !== 'image' && kind !== 'music') continue;
          requestJob(s.jobEnvironments?.[job], job, outputs => {
            for (const result of outputs) add(result.assetId, 'job');
          });
        }
        if (kind === 'image') {
          if (onImageWork && valid(item.id)) onImageWork(keyOf(kind,item.id),s);
          add(edit?.source?.originalAssetId, 'original');
          add(s.characterEdit?.context?.sourceAssetId, 'reference');
          add(edit?.savedResult?.assetId, 'saved');
        } else if (kind === 'music') {
          add(s.draft?.sourceAssetId, 'input');
          for (const draft of Object.values(s.engineDrafts || {})) {
            if (draft?.sourceAssetId !== s.draft?.sourceAssetId) add(draft?.sourceAssetId, 'draft');
          }
        } else if (kind === 'voice') {
          add(s.source?.assetId, 'input');
          add(s.reference?.assetId, 'reference');
        } else {
          add(s.ref?.assetId, 'reference');
          add(s.base?.assetId, 'input');
          add(s.resultAssetId, 'saved');
        }
      }
    }
  }

  function characters(items) {
    for (const c of items) {
      if (!liveWork(c)) continue;
      const add = work('character', c.id, c.name, c.updatedAt);
      add(c.canonicalId, 'canonical');
      for (const [view, picture] of Object.entries(c.references || {})) {
        const role = ['portrait','front','back','fullbody','fullbodyBack','bodyFront','bodyBack'].includes(view) ? view : 'reference';
        add(picture?.assetId, role);
      }
      for (const picture of rows(c.candidates)) add(picture?.assetId, 'candidate');
      for (const cover of rows(c.covers)) add(cover?.assetId, 'cover');
      for (const outfit of rows(c.outfits)) add(outfit?.assetId, 'outfit');
    }
  }

  function edits(state) {
    const sources = new Map(state.sources.map(s => [s.id, s]));
    const live = new Map();
    for (const item of state.works) {
      if (!liveWork(item)) continue;
      const add = work('edit', item.id, item.name, item.updatedAt);
      add(sources.get(item.sourceId)?.assetId, 'input');
      // A draft placement is visible in history but is not an edit input vote.
      const sound = sources.get(item.settings?.sound?.sourceId);
      if (sound?.mediaType === 'audio') add(sound.assetId, 'sound');
      live.set(item.id, add);
    }
    for (const job of state.jobs) {
      if (job.saved?.assetId) live.get(job.workId)?.(job.saved.assetId, 'saved');
    }
  }

  function videos(projects, videoFile) {
    for (const p of projects) {
      if (!liveWork(p) || p.externalDirector || ['director-external','film','ai-influencer','music-video'].includes(p.workspace)) continue;
      const add = work('video', p.id, p.name, p.updatedAt);
      for (const row of rows(p.clips)) media(add, row.source, 'clip', p.environmentId);
      for (const [index,row] of rows(p.timeline).entries()) media(add, row.source, 'timeline', p.environmentId,index);
      media(add, p.audioTrack?.source, 'sound', p.environmentId);
      for (const scene of rows(p.scenes)) for (const candidate of rows(scene.candidates)) {
        if (!liveWork(candidate)) continue;
        media(add, candidate.continuation?.source, 'input', p.environmentId);
        if (candidate.status !== 'complete') continue;
        let index;
        try { index = videoFile(candidate).fileIndex; } catch { continue; }
        // Only a finished take's submitted inputs, never today's scene draft.
        if (videoInputs && valid(candidate.promptId)) videoOrigins(add, candidate.environmentId, candidate.settings);
        media(add, { kind:'job', environmentId:candidate.environmentId, promptId:candidate.promptId, fileIndex:index }, 'candidate', p.environmentId);
      }
    }
  }

  function director({ works: projects, links, adopted }) {
    const active = new Map();
    for (const p of projects) if (liveWork(p)) active.set(p.id, work('director', p.id, p.title, p.updated_at));
    for (const row of links) {
      const role = ({'scene-take':'take','assembly-preview':'preview','final-result':'final','generated-reference':'reference'})[row.role];
      if (role) active.get(row.workId)?.(row.assetId, role);
    }
    for (const row of adopted || []) active.get(row.project_id)?.(row.asset_id, 'candidate');
  }

  function receipt(type, asset, info, modified) {
    if (!valid(asset) || !info || typeof info !== 'object') return;
    const at = info.createdAt || modified;
    const recorded = kind => {
      const add = work(kind, asset, '', at, asset);
      if (identifyReceipts) receiptKeys.set(keyOf(kind,asset),receiptKey(info));
      add(asset, 'result');
      return add;
    };
    if (['video','sound','sfx','audio'].includes(type)) {
      remember(outputKey(info.environmentId,info.promptId,info.fileIndex),asset);
    }
    if (type === 'image') {
      const add = recorded('imageEdit');
      add(info.sourceAssetId, 'input');
      if (info.originalAssetId !== info.sourceAssetId) add(info.originalAssetId, 'original');
    } else if (type === 'sfx' || type === 'audio') {
      recorded(type==='sfx'?'sfxSave':'audioSave');
    } else if (type === 'sound') {
      if (info.kind === 'voice') {
        voice.add(asset);
        for (const add of voiceJobs.get(info.runId) || []) add(asset, 'saved');
        const add = recorded('voiceSave');
        add(info.source?.assetId, 'input');
        add(info.referenceSource?.assetId, 'reference');
      } else {
        recorded(info.kind === 'radio' ? 'radioSave' : 'musicSave')(info.settings?.sourceAssetId, 'input');
      }
    } else if (type === 'video') {
      if (info.kind === 'video-edit') {
        const add = recorded('editSave');
        add(info.source?.assetId, 'input');
        media(add, info.audioTrack?.source, 'sound');
      } else if (info.kind === 'ai-influencer-assembly') {
        const add = recorded('assembly');
        for (const [index,cut] of rows(info.cuts).entries()) add(cut?.take?.assetId,'clip',index);
      } else {
        const add = recorded(info.kind === 'motion' ? 'motionSave' : 'videoSave');
        videoOrigins(add, info.environmentId, info.settings, info);
      }
    } else if (type === 'film' || type === 'musicVideo') {
      const add = recorded(type === 'film' ? 'filmSave' : 'musicVideo');
      if (type === 'musicVideo') add(info.source?.assetId, 'sound');
      if (type === 'film') media(add,info.audioTrack?.source,'sound',info.environmentId);
      for (const [index,cut] of rows(info.clips).entries()) media(add,cut?.source,'clip',info.environmentId,index);
      for (const cue of [...rows(info.audioMix?.cues), ...rows(info.audioTimeMap)]) media(add, cue?.source, 'sound', info.environmentId);
    }
  }

  function film(board) {
    if (!liveWork(board) || !valid(board.id)) return;
    work('canvas',board.id,board.name,board.updatedAt);
    // The card reader already handles visible slots (including earlier cards).
    // Recover off-card attempts only when the board and gallery agree.
    const cards=new Set(Object.values(board.results||{}).map(result=>result?.promptId));
    boards.set(board.id,{env:board.environmentId,prior:new Set(),
      prompts:canvasPromptIds(board).filter(id=>!cards.has(id)),
      add:work('canvasEarlier',board.id,board.name,board.updatedAt)});
  }
  function earlier(owner,asset) { boards.get(owner)?.prior.add(asset); }
  function films(other) {
    for (const row of other) {
      if (row.kind==='earlier') {
        boards.get(row.owner)?.add(row.asset,'earlier');
      } else if (!['attachment','preview'].includes(row.kind)) {
        const role = row.kind === 'kept' ? 'saved' : row.kind === 'made' ? 'job' : 'reference';
        work('canvas', row.owner, row.title, row.at)(row.asset, role);
      }
    }
  }
  function finish({ resolve, excluded, other, includeSingleFilms = false }) {
    films(other);
    for (const { key, role, add, position } of pending) add(outputs.get(key), role, position);
    for (const [owner] of boards) {
      const prior=works.get(keyOf('canvasEarlier',owner));
      if (!prior) continue;
      for (const [id,roles] of catalog.get(keyOf('canvas',owner)).members) {
        if (roles.has('job') || roles.has('saved')) prior.members.delete(id);
      }
    }
    const ids = new Set(other.map(row => row.asset));
    for (const { members } of works.values()) for (const id of members.keys()) ids.add(id);
    const assets = resolve([...ids].filter(id => valid(id) && !excluded.has(id)));
    const links = [], summaries = new Map();
    for (const [id, asset] of assets) {
      if (asset.media === 'audio' && voice.has(id)) asset.media = 'voice';
    }
    for (const entry of works.values()) {
      const { key, kind, at, result, members } = entry;
      if (result && !assets.has(result)) continue;
      const visible = [...members].filter(([asset]) => assets.has(asset));
      if (!visible.length || (!includeSingleFilms && kind === 'canvas' && visible.length === 1)) continue;
      const cover = visible.find(([,roles]) => roles.has('canonical') || roles.has('result') || roles.has('saved')) || visible[0];
      const summary = { key, kind, at, cover:assets.get(cover[0]), title: result ? assets.get(result).name : entry.title, total: visible.length, receipt: Boolean(result) };
      summaries.set(key, summary);
      for (const [asset, roles] of visible) {
        links.push({asset, kind:'work', owner:key, anchor:linkRoles(roles), at});
      }
    }
    return { assets, links, summaries, catalog, receiptKeys, order };
  }
  return { composers, characters, edits, videos, director, receipt, resolveOrigins, resolveJobs, finish, catalog, films, film, earlier };
}
