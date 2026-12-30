import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { HOME_MEDIA_KINDS, HOME_MEDIA_MODELS } from './home-media.mjs';
import { FIRST_PICTURE_MODELS } from './first-picture.mjs';
import { waitForJob } from './job-wait.mjs';
import { checkPictureProposal, pictureTask } from './reminique-picture.mjs';
import { namesVideo, videoTask } from './reminique-video.mjs';
import { musicTask, namesMusic } from './reminique-music.mjs';
import { namesVoice, voiceTask } from './reminique-voice.mjs';
import { reconcileDraft } from './reminique-draft-meaning.mjs';
import { hintInstruction, hintSchema, readCreativeIntent } from './reminique-creative-intent.mjs';
import { namesSfx, sfxTask } from './reminique-sfx.mjs';
import { fail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

// Home's one-shot making: one sentence becomes one finished result, saved as
// an asset. Every result made here is remembered so Home's sky shows Home's
// own results first, newest nearest.
export const HOME_KINDS = Object.freeze(['image', ...HOME_MEDIA_KINDS]);
const ACTIVE = ['downloading', 'preparing', 'generating', 'saving', 'aligning'];
const MODEL_IDS = [...FIRST_PICTURE_MODELS.map(item => item.id), ...Object.values(HOME_MEDIA_MODELS).flat().map(item => item.id)];

// One answer from the app AI turns the sentence into everything Home needs.
export const HOME_SUGGESTION_SCHEMA = Object.freeze({ type: 'object', additionalProperties: false, required: ['kind', 'model', 'prompt', 'reason'],
  properties: { kind: { type: 'string', enum: HOME_KINDS }, model: { type: 'string', enum: MODEL_IDS }, prompt: { type: 'string', minLength: 1, maxLength: 3000 },
    lyrics: { type: 'string', maxLength: 6000 }, shape: { type: 'string', enum: ['square', 'portrait', 'landscape'] }, seconds: { type: 'number', minimum: 1, maximum: 240 },
    generateAudio: { type: 'boolean' },
    instruction: { type: 'string', maxLength: 400 },
    reason: { type: 'string', maxLength: 300 }, intentHints: hintSchema } });
const KIND_RULES = {
  image: 'image: a still picture. prompt = one rich English paragraph (subject, setting, light, framing, style), no negative prompt, no model names. shape = what the picture wants.',
  video: 'video: one continuous shot. prompt = one English paragraph describing subject, action, setting, light, camera framing and movement. Set shape, seconds (3-15) and generateAudio. Respect requested framing, duration and audio. Without audio, describe only visible details. No music alone does not exclude other sounds. Default to landscape, 5-8 seconds and audio on. Use ltx23 under 5 seconds.',
  music: 'music: a song or instrumental. prompt = English style tags: genre, mood, instruments, tempo, vocal type (e.g. "lo-fi hip hop, mellow, rhodes piano, vinyl crackle, 80 bpm, instrumental"). lyrics = full lyrics with [Verse]/[Chorus]/[Bridge] section titles in the language of the idea for a song, or empty for an instrumental. yue2 for sung songs, ace-step-1.5 for instrumentals/background music. Include integer bpm (10-300) matching the style tags. Respect the requested seconds (10-240), genre and vocal choice. Default to 60-150 seconds. YuE2 needs about 9 seconds per lyric line after a 20 second intro. Fit the lyrics into the requested time, with at most 16 lines. Do not lengthen a requested song.',
  sfx: 'sfx: one sound effect or ambience. Write only the requested sound sources, actions, distance, intensity and environment in English. No soundtrack, lyrics or speech. Set seconds to the requested total duration (1-30 including fractions), default 6. Put the duration only in seconds.',
  voice: 'voice: one spoken line. prompt = EXACTLY the words to say, in the language they should be spoken (keep quoted words verbatim; otherwise write the natural line the idea asks for). instruction = the direction, written in {language}: who speaks (age, man or woman, what the voice is like) and how they say it (feeling, situation, pace), such as a man around thirty with a warm, low voice, gently teasing, unhurried. Follow every voice, feeling and pace the idea asks for. Keep the direction outside the spoken text.',
};
const LIMIT = 200;

export function createHomeCreate({ dataDir, picture, media, ask, modelExperience, readPairAdvice, assetExists = null, now = () => new Date(), sleep = ms => new Promise(done => setTimeout(done, ms)) }) {
  const file = resolve(dataDir, 'home', 'creations.json'), makingFile = resolve(dataDir, 'home', 'making.json');
  let creations = null, loading = null, current = null, writing = Promise.resolve();

  async function load() {
    if (!creations) await (loading ??= readList().finally(() => { loading = null; }));
    return creations;
  }
  async function readList() {
    let text;
    try { text = await readFile(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; creations = []; return; }
    let items;
    try { ({ items } = JSON.parse(text)); } catch { /* Damaged: put aside below. */ }
    // A list that cannot be read is kept under another name, and a new one begins.
    if (!Array.isArray(items)) await rename(file, `${file}.damaged-${Date.now()}`);
    creations = Array.isArray(items) ? items.filter(item => typeof item?.assetId === 'string') : [];
  }
  // One write at a time; one that was refused does not hold up the next.
  function inTurn(work) { return writing = writing.catch(() => {}).then(work); }
  async function write(path, value) {
    await mkdir(dirname(path), { recursive: true });
    const temp = path + '.tmp';
    await writeFile(temp, JSON.stringify(value, null, 1));
    await replaceAtomicFile(temp, path);
  }
  const save = () => inTurn(() => write(file, { version: 1, items: creations }));
  async function remember(entry) {
    await load();
    if (!creations.some(item => item.assetId === entry.assetId)) creations.unshift(entry);
    creations.length = Math.min(creations.length, LIMIT);
    await save();
  }

  // The running job is the engine's job (pictures, or every other kind) plus
  // what Home asked for.
  async function job() {
    if (!current) return null;
    const inner = current.kind === 'image' ? picture.job() : media.job();
    // First picture can take over this engine between two Home polls. Do
    // not keep polling the initial status or expose controls for its new job.
    if (!inner || inner.id !== current.innerId)
      return { ...current, status: ACTIVE.includes(current.status) ? 'stopped' : current.status };
    const view = { ...current, status: inner.status, download: inner.download || null, progress: inner.progress || null, error: inner.error || null, result: null };
    const made = current.kind === 'image'
      ? inner.status === 'complete' && inner.image?.assetId && { kind: 'image', assetId: inner.image.assetId, url: inner.image.url, assetUrl: inner.image.assetUrl }
      : inner.status === 'complete' && inner.result?.assetId && { ...inner.result, assetUrl: inner.result.url };
    if (!ACTIVE.includes(inner.status)) {
      current.status = view.status;
      current.error = view.error;
      current.result = made || null;
      if (!made) forget();
    }
    if (made) {
      view.result = made;
      if (inner.review) view.review = inner.review;
      if (!current.remembered) {
        const mine = current;
        mine.remembered = true;
        // (A refused write is tried again at the next look; what was made is shown all the same.)
        await remember({ assetId: made.assetId, kind: mine.kind, idea: mine.idea, model: mine.model, createdAt: now().toISOString(),
          ...(made.lyrics ? { lyrics: made.lyrics } : {}) }).then(() => { if (mine === current) forget(); }, () => { mine.remembered = false; });
      }
    }
    return view;
  }

  // A picture goes on being made when the app is started again; what Home asked for is kept beside it until it is done.
  const forget = () => { void inTurn(() => rm(makingFile, { force: true })).catch(() => {}); };
  // (Reading it is what records it, also when nobody is watching Home; the picture or media service does the waiting on the engine itself.)
  function follow(mine) {
    void waitForJob({ read: job, intervalMs: 1500, sleep: ms => sleep(ms), done: view => current !== mine || !view || !ACTIVE.includes(view.status) }).catch(() => {});
  }
  try {
    const kept = JSON.parse(readFileSync(makingFile, 'utf8'));
    if (kept.kind === 'image' && kept.innerId && picture.job()?.id === kept.innerId) { current = kept; follow(current); } else forget();
  } catch { /* Nothing was being made. */ }

  async function suggest({ idea, kind = 'auto', language = 'ko', writerChoice, suggestPair } = {}) {
    if (kind !== 'auto' && !HOME_KINDS.includes(kind)) throw fail(400, 'Choose one of the kinds Home can make.', 'invalid-kind');
    const text = typeof idea === 'string' ? idea.trim() : '';
    if (!text || text.length > 600) throw fail(400, 'Describe it in a sentence or two.', 'invalid-idea');
    const medium=kind!=='auto'?kind:namesSfx(text)?'sfx':namesVoice(text)?'voice':
      namesMusic(text)?'music':namesVideo(text)?'video':'auto';
    const clip=medium==='video',song=medium==='music',speech=medium==='voice',effect=medium==='sfx';
    const receipt = modelExperience?.begin(text);
    const creativeTask = effect ? sfxTask(text,receipt,language) : speech ? voiceTask(text,receipt) : song ? musicTask(text,receipt,language) : clip ? videoTask(text,receipt) :
      pictureTask(({auto:'home',image:'picture'})[kind],text,receipt);
    receipt?.guide?.(creativeTask,medium);
    if (clip && (creativeTask.seconds<3 || creativeTask.seconds>15))
      throw fail(400,language==='en'?'Home makes clips of 3 to 15 seconds.':'홈에서는 3~15초 길이의 영상을 만들 수 있어요.','video-duration');
    const [pictures, others] = await Promise.all([picture.models(), media.models()]);
    const models = { image: pictures.items.map(item => ({ ...item, strengths: FIRST_PICTURE_MODELS.find(row => row.id === item.id)?.strengths })), ...others };
    const kinds = medium === 'auto' ? HOME_KINDS : [medium];
    if (suggestPair===true && readPairAdvice && (medium==='image'||medium==='auto')) {
      const owned=pictures.items.filter(item=>item.owned===true).map(item=>item.id);
      if (owned.length) creativeTask.readPairHint=(revision,signal)=>readPairAdvice({
        surface:medium==='image'?'home-image':'home',text,owned,revision,
      },signal);
    }
    const properties={ ...HOME_SUGGESTION_SCHEMA.properties,kind:{type:'string',enum:kinds} };
    if (HOME_MEDIA_KINDS.includes(medium)) properties.model={type:'string',enum:models[medium].map(item=>item.id)};
    if (kinds.includes('music')) properties.bpm={type:'integer',minimum:10,maximum:300};
    const schema={...HOME_SUGGESTION_SCHEMA,properties};
    if (creativeTask.needsLyrics) {
      // A style description cannot substitute for actual words to sing.
      schema.required=[...schema.required,'lyrics'];
      properties.lyrics={...properties.lyrics,minLength:1};
    }
    const list = kinds.map(name => KIND_RULES[name].replace('{language}', language==='ko'?'Korean, the language the person reads (it is put into English before it is used)':'English') + '\n  models: ' + models[name].map(item => `${item.id} (${item.name}: ${item.strengths}${item.owned ? ' On this PC.' : item.owned === false ? ' Needs a download first.' : ''})`).join('; ')).join('\n- ');
    let data, brain;
    const unwritten = kind => ({ kind, model: (models[kind].find(item => item.owned) || models[kind][0]).id, prompt: text, reason: '' });
    const writer = modelExperience?.writer?.({
      source:'home',kind,text,language,choice:writerChoice,task:creativeTask,
    });
    if (writerChoice!==undefined && !writer) throw fail(400,'Invalid writer choice.','invalid-writer-choice');
    try {
      const answer = await ask({ maxTokens: 2400,
        creativeTask,writer,
        system: 'You are the making partner on the home screen of a local creative app. From one sentence, decide ' + (kinds.length>1 ? 'what kind of thing the person wants (image, video, music, sfx or voice; a still picture when unclear) and ' : '') + 'how to make it with one local model. Prefer a model already on this PC when it suits about as well. Keep any people adults. Give the reason in one short sentence in ' + (language === 'en' ? 'English' : 'Korean') + ', naming the model by its display name.\n\nKinds:\n- ' + list + hintInstruction,
        prompt: `Idea: ${text}`+(creativeTask.needsLyrics?'\nInclude the actual words to sing in the required lyrics field. Follow any requested language and line count.':''), schema });
      if (answer.writerOffer) return HOME_MEDIA_KINDS.includes(medium) ? {writerOffer:{...answer.writerOffer,medium}} : answer;
      ({ data, brain } = answer);
      if (brain.writerReason==='original') data = unwritten(medium==='auto' ? 'image' : medium);
    } catch (error) {
      if (error.code !== 'no-ai') throw error;
      // Without an AI the sentence itself is the prompt for the chosen kind.
      data = unwritten(medium === 'auto' ? 'image' : medium); brain = { kind: 'none' };
    }
    const {intentHints,...draft} = data;
    const intent = readCreativeIntent(text,draft.kind,intentHints);
    receipt?.compare?.(intent,draft);
    data = draft;
    const {defaults} = creativeTask;
    if (clip && data.kind!=='video') throw fail(422,'A video draft was expected.','invalid-ai-output');
    if (speech && data.kind!=='voice') throw fail(422,'A voice draft was expected.','invalid-ai-output');
    if (effect && data.kind!=='sfx') throw fail(422,'A sound effect draft was expected.','invalid-ai-output');
    if (song && data.kind!=='music') throw fail(422,'A music draft was expected.','invalid-ai-output');
    if (!models[data.kind]?.some(item => item.id === data.model)) data.model = models[data.kind][0].id;
    // Use the same defaults when the model omits or contradicts a field.
    // Never reapply them to the final create request.
    if (data.kind==='sfx') {
      const task=effect?creativeTask:sfxTask(text,undefined,language);
      data=task.check(data,brain,intent);
      if (!effect) Object.assign(data,receipt?.(data,brain));
      await receipt?.audioSuggestion?.(data,task);
    }
    if (data.kind==='voice') {
      const task=speech?creativeTask:voiceTask(text);
      data=task.check(data,brain,intent);
      if (!speech) Object.assign(data,receipt?.(data,brain));
      const instruction=await receipt?.voiceSuggestion?.(data,task);
      if(instruction)data.editSuggestions={...data.editSuggestions,instruction};
      else await receipt?.audioSuggestion?.(data,task);
    }
    if (data.kind==='music') {
      const task=song?creativeTask:musicTask(text,undefined,language);
      data=task.check(data,brain,intent);
      if (!song) Object.assign(data,receipt?.(data,brain));
    }
    if (data.kind === 'video') {
      const task=clip?creativeTask:videoTask(text);
      data=task.check(data,brain,intent);
      if (!clip) Object.assign(data,receipt?.(data,brain));
      if (data.seconds<5 && data.model==='minimax-h3') {
        if (/minimax|\bh3\b|미니맥스/i.test(text))
          throw fail(400,language==='en'?'MiniMax H3 needs at least 5 seconds.':'MiniMax H3는 5초 이상으로 요청해 주세요.','video-duration');
        data={...data,model:'ltx23',reason:''};
      }
    }
    if (data.kind === 'image') {
      const checks = [], verified = [];
      data = checkPictureProposal(text, data, brain.kind === 'none' ? null : defaults, receipt && checks, receipt && verified);
      reconcileDraft('image',text,intent,draft,data,brain);
      const alternative = await receipt?.alternative?.(data,checks,models.image);
      if (alternative) data.pictureAlternative = alternative;
      Object.assign(data, receipt?.(data, brain, checks, verified));
    }
    return { ...data, intent, shape: data.shape || (data.kind === 'image' ? 'square' : 'landscape'), brain, models: models[data.kind], environment: pictures.environment };
  }

  async function create({ kind = 'image', idea = '', model, prompt, shape, editedFields, reviewedPicks, pictureReceipt, videoReceipt, musicReceipt, voiceReceipt, sfxReceipt, generateAudio=true, lyrics, seconds, bpm, instruction } = {}) {
    if (!HOME_KINDS.includes(kind)) throw fail(400, 'Choose one of the kinds Home can make.', 'invalid-kind');
    const running = await job();
    if (running && ACTIVE.includes(running.status)) throw fail(409, 'Home is already making something.', 'busy');
    const text = typeof idea === 'string' ? idea.trim().slice(0, 600) : '';
    const name = 'Home ' + (text.slice(0, 40) || kind);
    if((kind==='voice'||kind==='sfx')&&modelExperience?.validateAudio&&
      !await modelExperience.validateAudio(kind==='voice'?voiceReceipt:sfxReceipt,text,{kind,model,prompt,instruction,seconds},reviewedPicks))
      throw fail(409,'추천 근거가 변경됐어요. 다시 확인해 주세요.','stale-audio-choice');
    const started = kind === 'image' ? await picture.create({ model, prompt, shape, name, pictureReceipt, editedFields, reviewedPicks })
      : await media.create({ kind, model, prompt, shape, lyrics, seconds, bpm, generateAudio, instruction, name },
        final=>modelExperience?.claim(({video:videoReceipt,music:musicReceipt,voice:voiceReceipt,sfx:sfxReceipt})[kind],final,editedFields,reviewedPicks));
    current = { id: started.id, innerId: started.id, kind, idea: text, model: started.model || model, prompt: started.prompt, shape: started.shape,
      ...(kind === 'image' ? {} : { seconds: started.seconds, lyrics: started.lyrics || '' }),
      startedAt: started.startedAt, status: started.status };
    if (kind==='video') current.generateAudio=started.generateAudio;
    if (kind==='music') current.bpm=started.bpm;
    if (kind==='voice') current.instruction=started.instruction;
    if (kind==='image') { const mine={...current}; await inTurn(() => write(makingFile,mine)).catch(() => {}); }
    follow(current);
    return job();
  }
  async function stop() {
    const running = await job();
    if (running && ACTIVE.includes(running.status)) (current.kind === 'image' ? picture : media).stop();
    return job();
  }
  // A result deleted from the assets since is forgotten here too, so the sky
  // never shows an empty star for it. Only a definite "not found" counts.
  async function sky() {
    const list = await load();
    if (assetExists) {
      const gone = new Set();
      await Promise.all(list.map(async item => { try { if (await assetExists(item.assetId) === false) gone.add(item.assetId); } catch {} }));
      if (gone.size) { creations = list.filter(item => !gone.has(item.assetId)); await save(); }
    }
    return { items: creations.slice() };
  }

  async function handle(method, pathname, body = {}) {
    const route = { '/api/home/sky': ['GET', sky], '/api/home/suggest': ['POST', () => suggest(body)], '/api/home/create': ['POST', () => create(body)],
      '/api/home/job': ['GET', async () => ({ job: await job() })], '/api/home/stop': ['POST', async () => ({ job: await stop() })] }[pathname];
    if (!route) return undefined;
    if (method !== route[0]) throw fail(405, 'Use ' + route[0] + '.', 'method');
    return route[1]();
  }
  return { kinds: HOME_KINDS, sky, suggest, create, job, stop, handle };
}
