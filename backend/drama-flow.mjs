// The drama preset (made new 2026-11-30): from an idea to a made scene, on the canvas, step by step, each step shown on the
// canvas and its state on the status bar.
//
//   1. candidates  the AI offers about three stories for the idea, each a card ("스토리 후보"). The person picks one, asks for
//                  new ones, or tells the AI what they think (put the three together, take the second's ending…): the AI then
//                  answers with the candidates that note asks for, as new cards.
//   2. bible       the picked story is written as a story of the Stories menu, as "New story" would: the Story AI drafts its
//                  whole bible from it and the draft is applied. A summary card and a link to the bible go on the canvas.
//   3. scene       the first scene not made yet is written (its flow and lines) and directed (its cuts), as the Stories screen
//                  does; its cuts go on the canvas as cards ("연출"), each with what happens, its shot and its lines.
//   4. making      scene production (scene-production.mjs) films and realizes every cut in order onto this canvas: each cut's
//                  shooting plan (who moves where, the camera, a first frame of the clay set) next to its video, then joined.
// Nothing is approved here: the person follows it on the bar and speaks up with a note where they want something else.
import { randomUUID } from 'node:crypto';

const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (status, message) => Object.assign(new Error(message), { statusCode: status });
const stamp = () => new Date().toISOString();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms).unref?.());
const words = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const DRAMA_STAGES = ['candidates', 'bible', 'scene', 'making', 'done'];

export function candidatePrompt({ idea, candidates = [], notes = [], count = 3, note = '' }) {
  return [
    'You are the head writer of a drama studio that makes long dramas with AI video, one short scene at a time, played by the app\'s own characters. The person has an idea; you offer stories for it.',
    'Write in the language of the idea (Korean when it is Korean). Every story is a long drama (several episodes), told in scenes of under a minute: a hook in its first scene, two or three people at its heart, places that can be built as sets (a home, a café, an office…).',
    'THE IDEA: ' + (idea || '(none: offer stories you think would work)'),
    candidates.length ? 'THE STORIES OFFERED SO FAR (numbered): ' + JSON.stringify(candidates.map(c => ({ no: c.no, title: c.title, logline: c.logline, story: c.story, people: c.people, mood: c.mood }))) : '',
    notes.length ? 'WHAT THE PERSON SAID BEFORE: ' + JSON.stringify(notes.map(n => n.text)) : '',
    note ? 'THE PERSON SAYS NOW: ' + note + '\nDo what they say: if they ask to put stories together, write the one story that does; if they ask to change one, write it changed; if they ask for more, write new ones. Answer with as many stories as their words ask for (usually one when they combine or change, three when they ask for new ones).'
      : 'Offer ' + count + ' stories that differ from each other (and from those offered so far) in what drives them: tone, who is at the heart, how it begins.',
    'Answer with ONE JSON object and nothing else: {"say": one or two sentences to the person, "candidates": [{"title", "logline" (one sentence), "story" (the whole arc in 5 to 8 sentences: how it begins, what grows, the turns, how it ends), "people" [{"name", "who" (age, job, what they want, how they speak)}], "mood" (genre and feeling in a few words), "first" (the first scene in one or two sentences)}]}'
  ].filter(Boolean).join('\n\n');
}
export function readCandidates(text) {
  const s = String(text || ''), a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b < a) throw fail(502, 'AI의 답을 읽지 못했어요.');
  const value = JSON.parse(s.slice(a, b + 1));
  const rows = (Array.isArray(value.candidates) ? value.candidates : []).filter(plain).map(c => ({ title: words(c.title, 80), logline: words(c.logline, 300), story: words(c.story, 2000), mood: words(c.mood, 120), first: words(c.first, 400),
    people: (Array.isArray(c.people) ? c.people : []).filter(plain).slice(0, 6).map(p => ({ name: words(p.name, 40), who: words(p.who, 300) })).filter(p => p.name) })).filter(c => c.title && c.logline).slice(0, 5);
  if (!rows.length) throw fail(502, 'AI가 스토리 후보를 주지 않았어요.');
  return { say: words(value.say, 400), candidates: rows };
}
export const candidateText = c => [c.logline, '', c.story, '', c.people.length ? '인물\n' + c.people.map(p => '· ' + p.name + ' — ' + p.who).join('\n') : '', c.mood ? '분위기 · ' + c.mood : '', c.first ? '첫 장면 · ' + c.first : ''].filter((line, i, all) => line || all[i - 1]).join('\n').trim();

export function createDramaFlow({ think, stories, production, canvas, people, places }) {
  const running = new Map();
  const state = id => canvas.owned(id).drama || null;
  const set = (id, patch) => canvas.update(id, board => { board.drama = { ...(board.drama || {}), ...patch, at: stamp() }; });
  const story = (method, path, body = {}) => stories.handle({ method, path: '/api/canvas/stories' + path, body }).then(r => r?.data);
  function work(id, task) { // one step at a time on a canvas; its failure is said on the bar, never lost
    if (running.has(id)) throw fail(409, '이 캔버스는 지금 한 단계를 진행하고 있어요. 끝난 뒤에 다시 해 주세요.');
    const job = (async () => { try { await task(); } catch (error) { await set(id, { busy: false, step: '', error: words(error?.message || error, 400) }).catch(() => {}); } finally { running.delete(id); } })();
    running.set(id, job); return job;
  }

  // 1. candidates ------------------------------------------------------------------------------------------------------------
  async function offer(id, { note = '', count = 3 } = {}) {
    const now = state(id);
    await set(id, { busy: true, error: '', step: note ? 'AI가 의견대로 후보를 다시 쓰는 중' : '스토리 후보를 만드는 중' });
    const answer = readCandidates(await think({ provider: now.ai.provider, model: now.ai.model, reasoning: now.ai.reasoning, prompt: candidatePrompt({ idea: now.idea, candidates: now.candidates || [], notes: now.notes || [], count, note }) }));
    const first = (now.candidates || []).length, made = answer.candidates.map((c, i) => ({ ...c, no: first + i + 1, ...(note ? { from: note } : {}) }));
    const column = (now.candidates || []).length ? Math.max(...now.candidates.map(c => c.x ?? 0)) + 440 : 0;
    const ops = made.map((c, i) => ({ op: 'add', ref: 'c' + i, kind: 'text', title: ('후보 ' + c.no + ' · ' + c.title).slice(0, 120), text: candidateText(c), x: (note ? column : (c.no - 1) * 440), y: (note ? i * 620 : 0) + 200 }));   // (below the bar)
    ops.push({ op: 'group', name: '스토리 후보', ids: made.map((_, i) => 'c' + i) });
    const refs = (await canvas.apply(id, { ops })).refs || {};
    const kept = made.map((c, i) => ({ ...c, cardId: refs['c' + i], x: ops[i].x }));
    await set(id, { busy: false, step: '', stage: 'candidates', say: answer.say, candidates: [...(now.candidates || []), ...kept], ...(note ? { notes: [...(now.notes || []), { text: note, at: stamp() }] } : {}) });
  }

  // 2. bible ---------------------------------------------------------------------------------------------------------------
  async function askStory(storyId, body, what) {
    const askId = (await story('POST', '/' + storyId + '/ask', body)).asks?.at(-1)?.id;
    for (let i = 0; i < 360; i += 1) { await wait(5000);
      const ask = (await story('GET', '/' + storyId)).asks?.find(row => row.id === askId);
      if (ask?.status === 'failed') throw fail(502, what + ' 실패: ' + (ask.error || '')); if (ask?.status === 'cancelled') throw fail(409, what + '이(가) 취소됐어요.');
      if (ask?.status === 'done') { await story('POST', '/' + storyId + '/apply-all', { askId }); return { story: await story('GET', '/' + storyId), say: ask.say || '' }; } }
    throw fail(504, what + '이(가) 너무 오래 걸려요.');
  }
  const aiOf = now => ({ provider: now.ai.provider, model: now.ai.model, reasoning: now.ai.reasoning });
  async function bible(id, no) {
    const now = state(id), pick = (now.candidates || []).find(c => c.no === no); if (!pick) throw fail(404, '그 후보가 없어요.');
    await set(id, { busy: true, error: '', stage: 'bible', picked: no, step: '「' + pick.title + '」 스토리를 스토리 메뉴에 만드는 중' });
    const made = await story('POST', '', { title: pick.title });
    await set(id, { storyId: made.id, step: '「' + pick.title + '」 스토리 바이블을 쓰는 중 (몇 분 걸려요)' });
    const text = '"' + pick.title + '"의 바이블 전체 초안을 이 스토리로 짜 줘:\n' + candidateText(pick) + (now.idea ? '\n\n처음 아이디어: ' + now.idea : '') + ((now.notes || []).length ? '\n\n그동안 한 말: ' + now.notes.map(n => n.text).join(' / ') : '');
    const { story: written } = await askStory(made.id, { scope: 'story', text, people: await people(), places: await places(), ai: aiOf(now) }, '바이블 쓰기');
    await summary(id, written);
    await scene(id);
  }
  async function summary(id, written) {
    const scenes = written.episodes.flatMap(ep => ep.scenes.map((sc, i) => ({ ep: ep.no, no: i + 1, title: sc.title, line: sc.line })));
    const text = [written.logline, '', '인물 · ' + (written.cast || []).map(c => (c.role || '')).filter(Boolean).join(', '), '', ...written.episodes.map(ep => ep.no + '화 「' + ep.title + '」 · ' + ep.scenes.length + '장면')].join('\n').trim();
    const refs = (await canvas.apply(id, { ops: [{ op: 'add', ref: 'b', kind: 'text', title: ('스토리 바이블 · ' + written.title).slice(0, 120), text, x: 0, y: 700 }] })).refs || {};
    await set(id, { busy: false, step: '', stage: 'scene', bibleCard: refs.b, scenes: scenes.slice(0, 40) });
  }

  // 3. scene: the first scene not made yet, written and directed ------------------------------------------------------------
  async function scene(id) {
    const now = state(id), written = await story('GET', '/' + now.storyId);
    const all = written.episodes.flatMap(ep => ep.scenes.map((sc, i) => ({ ep, sc, i }))), next = now.chosenScene ? all.find(row => row.sc.id === now.chosenScene) : all.find(row => row.sc.state !== 'done' && (!row.sc.canvasId || row.sc.canvasId === id));
    if (!next) throw fail(409, '이 스토리에는 만들 장면이 남아 있지 않아요.');
    await canvas.tie(id, now.storyId, next.sc.id);
    const label = next.ep.no + '화 ' + (next.i + 1) + '장면 「' + next.sc.title + '」';
    await set(id, { busy: true, error: '', stage: 'scene', sceneId: next.sc.id, sceneLabel: label, step: label + ' 이야기를 쓰는 중' });
    let current = next.sc;
    if (!current.flow?.length || !current.lines?.length) current = (await askStory(now.storyId, { scope: 'scene', sceneId: current.id, text: '', people: await people(), places: await places(), ai: aiOf(now) }, '장면 쓰기')).story.episodes.flatMap(ep => ep.scenes).find(sc => sc.id === next.sc.id);
    // Where it is shot: a set of the Set studio. Without one the flow waits on the bar with the sets there are to choose from
    // (and the Set studio to make one); choosing one goes on from here.
    if (!current.place?.setId) { const sets = await places();
      await set(id, { busy: false, step: '', needPlace: true, sets: sets.map(row => ({ setId: row.setId, name: row.name, cameras: row.cameras.length })), say: label + '을(를) 찍을 세트를 골라 주세요.' + (sets.length ? '' : ' 세트 스튜디오에 무대 사진이 있는 세트가 아직 없어요.') });
      return; }
    await set(id, { needPlace: false });
    if (!current.cuts?.length) { await set(id, { step: label + ' 연출(컷)을 쓰는 중' });
      current = (await askStory(now.storyId, { scope: 'direction', sceneId: current.id, text: '', people: await people(), places: await places(), ai: aiOf(now) }, '연출 쓰기')).story.episodes.flatMap(ep => ep.scenes).find(sc => sc.id === next.sc.id); }
    // The direction on the canvas at once, a card a cut: what happens, what it must show, the shot (the making fills the rest).
    const cards = await canvas.direction(id, now.storyId, current.id, label);
    await set(id, { busy: false, step: '', stage: 'making', directionCards: cards });
    await make(id);
  }

  // 4. making ---------------------------------------------------------------------------------------------------------------
  async function make(id) {
    const now = state(id);
    await set(id, { busy: true, error: '', stage: 'making', step: '촬영 계획을 세우는 중' });
    const row = await production.create({ storyId: now.storyId, sceneId: now.sceneId, ai: now.ai, boardId: id, environmentId: canvas.owned(id).environmentId, auto: true });
    await set(id, { productionId: row.id, busy: false, step: '' });
  }

  async function start(id, body) {
    if (typeof think !== 'function') throw fail(503, 'AI가 연결되지 않았어요.');
    const ai = { provider: body.provider || 'claude', model: String(body.model || ''), reasoning: String(body.reasoning || '') };
    // A scene of a story there is already ("storyId|sceneId"): no candidates and no bible to write — its story is summed up
    // on the canvas and the flow starts at the scene.
    const [storyId, sceneId] = String(plain(body.options) && body.options.scene || '').split('|');
    if (storyId && sceneId) {
      const written = await story('GET', '/' + storyId); if (!written?.episodes?.some(ep => ep.scenes.some(sc => sc.id === sceneId))) throw fail(404, '그 장면을 찾지 못했어요.');
      await canvas.update(id, board => { board.preset = { id: 'drama', flow: 'stages', options: {} }; board.drama = { stage: 'scene', idea: words(body.text, 2000), ai, candidates: [], notes: [], storyId, chosenScene: sceneId, busy: true, step: '스토리를 불러오는 중', at: stamp() }; });
      work(id, async () => { await summary(id, written); await scene(id); });
      return { drama: true, started: true };
    }
    await canvas.update(id, board => { board.preset = { id: 'drama', flow: 'stages', options: plain(body.options) ? body.options : {} }; board.drama = { stage: 'candidates', idea: words(body.text, 2000), ai, candidates: [], notes: [], busy: true, step: '스토리 후보를 만드는 중', at: stamp() }; });
    work(id, () => offer(id));
    return { drama: true, started: true };
  }
  async function handle(id, body) {
    const now = state(id); if (!now) throw fail(409, '이 캔버스는 드라마 프리셋으로 시작하지 않았어요.');
    const what = String(body?.do || '');
    if (what === 'more') { work(id, () => offer(id, { count: 3 })); return { ok: true }; }
    if (what === 'note') { const note = words(body.text, 1500); if (!note) throw fail(400, 'AI에게 할 말을 적어 주세요.'); work(id, () => offer(id, { note })); return { ok: true }; }
    if (what === 'pick') { const no = Number(body.no); work(id, () => bible(id, no)); return { ok: true }; }
    // The set a scene is shot in, chosen on the bar: written into the story (the scene's place, and a stage of the story).
    if (what === 'place') { const setId = String(body.setId || ''), pick = (now.sets || []).find(row => row.setId === setId); if (!pick || !now.storyId || !now.sceneId) throw fail(400, '목록에 있는 세트를 골라 주세요.');
      work(id, async () => { const written = await story('GET', '/' + now.storyId);
        const episodes = written.episodes.map(ep => ({ ...ep, scenes: ep.scenes.map(sc => sc.id === now.sceneId ? { ...sc, place: { setId, cameras: [] } } : sc) }));
        const stages = written.stages.some(row => row.setId === setId) ? written.stages : [...written.stages, { name: pick.name, setId, note: '' }];
        await story('POST', '/' + now.storyId, { set: { episodes, stages } }); await scene(id); });
      return { ok: true }; }
    if (what === 'again') { // the step that stopped, once more
      if (now.stage === 'candidates') work(id, () => offer(id)); else if (now.stage === 'bible' && now.picked) work(id, () => bible(id, now.picked)); else if (now.stage === 'scene') work(id, () => scene(id)); else if (now.stage === 'making') work(id, () => make(id));
      return { ok: true }; }
    throw fail(400, '드라마 프리셋에서 할 수 없는 요청이에요.');
  }
  return { start, handle, busy: id => running.has(id) };
}
