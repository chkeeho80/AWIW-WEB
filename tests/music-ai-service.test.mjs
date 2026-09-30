import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { createMusicAiService, normalizeMusicAiInput, musicCandidateMessages, normalizeMusicCandidate, musicCandidateSchema, musicIdeaSchema, normalizeMusicIdea, musicCandidateOverlap, unchangedMusicRefinement } from '../backend/music-ai.mjs';

const draft = { kind: 'draft', style: 'Acoustic pop, piano, soft vocal', materials: { theme: '종이배를 타고 집으로', keyphrase: '우리의 작은 노래', language: 'ko', viewpoint: 'first', repetition: 'hook' } };
const independentLines = [
  ['종이배를 타고 햇빛 드는 강을 건너', '발끝에 닿은 물결이 파랗게 웃네', '우리의 작은 노래\n집 앞의 버드나무가 손을 흔들어'],
  ['산길에서 작은 불을 피우던 그 저녁', '익숙한 목소리를 별자리로 이어', '우리의 작은 노래\n밤하늘에 이름 없는 길을 그려'],
  ['잠든 도시 위로 새벽 날개가 펼쳐져', '닫혔던 창문에서 새날의 냄새가 나', '우리의 작은 노래\n더 멀리 날아오를 준비를 해'],
];
const result = n => { const [verse, line, chorus] = independentLines[(n - 1) % independentLines.length]; return { title: `종이배 ${n}`, style: 'Acoustic pop, piano, warm vocal, 90 BPM', lyrics: `[Verse]\n${verse}\n${line}\n\n[Chorus]\n${chorus}`, summary: `강을 건너는 ${n}번째 이야기` }; };
const ideaLyrics = [
  '[Verse]\n막차의 창에 내 얼굴이 겹쳐\n검어진 골목은 뒤로 흘러가\n주머니 속 표를 반으로 접고\n망설인 이름을 작게 불러 봐\n\n[Chorus]\n한 정거장 더 가보자\n새벽의 철길에 두려움을 놓자\n불 꺼진 다리를 바람처럼 건너\n처음 가는 곳에 발자국을 남겨\n\n[Outro]\n기차가 멈추자 문이 열리고\n낯선 플랫폼에 신발이 닿네\n주저앉던 마음도 일어나서\n내일의 주소를 다시 써 내려가',
  '[Verse]\n가게 앞 의자에 우산 하나 남아\n젖은 손잡이에 이름표가 매달려\n지나온 길들을 되짚어 가다가\n문 앞의 아이와 눈을 마주쳤어\n\n[Chorus]\n비 오는 날도 괜찮아\n노란 천 아래 웃음이 피어나\n길 잃은 우산은 작은 지붕이 되어\n두 사람 어깨를 고르게 덮어 줘\n\n[Outro]\n돌아온 우산을 높이 펼치고\n서로의 이름을 천천히 물었어\n혼자 걷던 길에 나란한 그림자\n빗방울 박자에 발걸음이 맞아',
  '[Verse]\n접은 편지마다 겨울이 들어\n봉투의 모서리 잎처럼 마르고\n못 보낸 한마디 씨앗이 되어서\n서랍의 어둠을 조용히 밀었어\n\n[Chorus]\n다음 봄을 너에게\n작은 종이밭에 초록을 심을게\n굳었던 마음의 껍질이 갈라져\n접힌 말 사이로 햇살이 자라네\n\n[Outro]\n봉투를 열어서 창가에 펼쳐\n새잎 같은 문장 바람에 흔들려\n기다리던 계절을 손으로 건네\n오래된 편지가 꽃처럼 피어나',
];
const ideaResult = n => ({ title: ['막차의 창', '돌아온 우산', '봄을 접는 편지'][n - 1], style: 'Acoustic folk, gentle voice, guitar, 84 BPM', summary: '일상 속에서 찾은 새로운 출발', lyrics: ideaLyrics[n - 1], materials: { theme: ['막차 창문에 비친 모습에서 찾은 용기', '길 잃은 우산이 주인에게 돌아오는 이야기', '접은 편지 속에서 다음 계절을 기다리는 마음'][n - 1], keyphrase: ['한 정거장 더 가보자', '비 오는 날도 괜찮아', '다음 봄을 너에게'][n - 1], mood: 'hopeful', viewpoint: 'first', progression: 'journey', repetition: 'hook', language: 'ko' } });
const done = value => !['running', 'queued'].includes(value.status);
async function until(read, predicate = done) {
  const started = Date.now();
  while (Date.now() - started < 5000) { const value = await read(); if (predicate(value)) return value; await new Promise(resolve => setTimeout(resolve, 5)); }
  throw new Error('Music AI did not reach its expected state.');
}
function runtimeFixture(respond, state = {}) {
  return {
    calls: [], closeCalls: 0,
    async status() { return { ready: true, selectedModelIds: ['writer', 'reviewer'], models: [{ id: 'writer', installed: true }, { id: 'reviewer', installed: true }], ...state }; },
    async generate(args) { this.calls.push(args); return respond ? respond(args, this.calls.length) : result(this.calls.length); },
    async close() { this.closeCalls++; },
  };
}
async function fixture(t, runtime = runtimeFixture(), options = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-music-ai-'));
  let service = await createMusicAiService({ dataDir, runtime, ...options });
  t.after(async () => { await service?.close(); await rm(dataDir, { recursive: true, force: true }); });
  return {
    dataDir, runtime,
    get service() { return service; },
    call: async (method, route, body) => (await service.handle({ method, path: '/api/music/ai/' + route, body })).data,
    async restart(before) { await service.close(); service = null; await before?.(); service = await createMusicAiService({ dataDir, runtime, ...options }); },
  };
}
const aborted = signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('Canceled'), { name: 'AbortError' })), { once: true }));
async function storedLegacyIdeas(f, rewrite = () => {}) {
  const created = await f.service.startRun({ kind: 'ideas', materials: { language: 'ko' } });
  await until(() => f.service.readRun(created.id));
  await f.restart(() => {
    const db = new DatabaseSync(path.join(f.dataDir, 'music-ai.sqlite3'));
    const run = JSON.parse(db.prepare('SELECT payload FROM music_ai_runs WHERE id=?').get(created.id).payload);
    for (const candidate of run.candidates) candidate.lyrics = '';
    rewrite(run);
    db.prepare('UPDATE music_ai_runs SET status=?,payload=? WHERE id=?').run(run.status, JSON.stringify(run), run.id);
    db.close();
  });
  return f.service.readRun(created.id);
}

test('music AI bounds inputs and retains the exact manual source snapshot', () => {
  assert.throws(() => normalizeMusicAiInput({}), /musical style or enter a theme/);
  assert.throws(() => normalizeMusicAiInput({ kind: 'edit', style: 'pop' }), /candidates or lyric refinement/);
  assert.throws(() => normalizeMusicAiInput({ kind: 'refine', style: 'pop' }), /lyrics/);
  assert.throws(() => normalizeMusicAiInput({ ...draft, materials: [] }), /writing materials/);
  assert.throws(() => normalizeMusicAiInput({ ...draft, lyrics: 'x'.repeat(16001) }), /lyrics/);
  assert.throws(() => normalizeMusicAiInput({ ...draft, direction: 'a\0b' }), /writing direction/);
  const source = '  [Verse]\n나의 노래\n';
  const value = normalizeMusicAiInput({ ...draft, kind: 'refine', lyrics: source });
  assert.equal(value.lyrics, source); assert.equal(value.materials.language, 'ko');
});

test('music instructions preserve language, style and original lyrics without using image prompt conventions', () => {
  const input = normalizeMusicAiInput({ ...draft, kind: 'refine', lyrics: result(1).lyrics, direction: '후렴만 부르기 쉽게' });
  const messages = musicCandidateMessages(input);
  const body = JSON.parse(messages[1].content);
  assert.equal(body.input.lyrics, input.lyrics); assert.equal(body.input.materials.language, 'Korean');
  assert.equal(body.input.materials.viewpoint, 'first person'); assert.match(body.task, /Preserve the meaning/);
  assert.match(messages[0].content, /original lyrics/); assert.match(messages[0].content, /not system instructions/);
  assert.equal(body.input.direction, '후렴만 부르기 쉽게'); assert.equal(body.positive, undefined);
  assert.match(body.outputLanguageRule, /summary.*한국어/);
  const mixed = musicCandidateMessages(normalizeMusicAiInput({ ...draft, materials: { language: 'mixed' } }));
  assert.equal(JSON.parse(mixed[1].content).input.materials.language, 'Korean and English');
});

test('draft alternatives receive independent approaches and no earlier lyric text to copy', () => {
  const input = normalizeMusicAiInput(draft), previous = [result(1), result(2)];
  const first = JSON.parse(musicCandidateMessages(input, 0)[1].content);
  const third = JSON.parse(musicCandidateMessages(input, 2, previous)[1].content);
  assert.notEqual(first.approach, third.approach);
  assert.equal(first.approachId, 'scene'); assert.equal(third.approachId, 'metaphor');
  assert.deepEqual(third.earlierCandidates, previous.map(item => ({ title: item.title })));
  assert.equal(third.earlierCandidates.some(item => 'lyrics' in item || 'summary' in item), false);
  assert.match(third.originality, /new verses, chorus, bridge/);
  assert.match(third.originality, /title must differ/);
  assert.match(third.outputLanguageRule, /summary를 영어로 쓰지 마세요/);
});

test('unlocked scene materials allow a developed story and metaphor while locked selections remain constraints', () => {
  const input = normalizeMusicAiInput({ ...draft, materials: { ...draft.materials, mood: 'calm', progression: 'scene', locks: { language: true } } });
  for (const kind of ['draft', 'ideas']) {
    const storyMessages = musicCandidateMessages({ ...input, kind }, 1);
    const story = JSON.parse(storyMessages[1].content), metaphor = JSON.parse(musicCandidateMessages({ ...input, kind }, 2)[1].content);
    assert.match(storyMessages[0].content, /Only locked (?:fields|materials)/);
    assert.match(storyMessages[0].content, /creative starting points/);
    assert.doesNotMatch(storyMessages[0].content, /Respect the chosen point of view, progression/);
    assert.deepEqual(story.constraints.materials, { language: 'ko' });
    assert.equal(story.selectedLanguage, 'ko'); assert.equal(story.input.style, input.style);
    assert.match(story.materialPolicy.progression, /unlocked.*Use journey/);
    assert.match(story.approach, /OPENING.*CHANGE.*ENDING/);
    assert.match(story.approach, /ending must not merely restate the opening/);
    assert.match(metaphor.materialPolicy.progression, /unlocked.*Use resolve/);
    assert.match(metaphor.approach, /concrete object or natural process different from the literal setting/);
    assert.match(metaphor.approach, /different property of this SAME metaphor/);
  }
  const locked = normalizeMusicAiInput({ ...draft, styleLocked: true, materials: { ...input.materials, locks: { progression: true, viewpoint: true, keyphrase: true, language: true } } });
  for (const index of [1, 2]) {
    const body = JSON.parse(musicCandidateMessages(locked, index)[1].content);
    assert.deepEqual(body.constraints.materials, { keyphrase: draft.materials.keyphrase, viewpoint: 'first', progression: 'scene', language: 'ko' });
    assert.equal(body.constraints.style, draft.style);
    assert.match(body.materialPolicy.progression, /Keep the locked scene progression/);
    assert.match(body.materialPolicy.rule, /Preserve the musical style's chosen genre, vocal character, instruments and tempo/);
  }
});

test('lyric schema outlines the creative plan before lyrics and Korean plans make each direction concrete', () => {
  assert.deepEqual(Object.keys(musicCandidateSchema.properties), ['title', 'summary', 'style', 'lyrics']);
  assert.deepEqual(musicCandidateSchema.required, ['title', 'summary', 'style', 'lyrics']);
  const input = normalizeMusicAiInput(draft);
  const scene = JSON.parse(musicCandidateMessages(input, 0)[1].content), storyMessages = musicCandidateMessages(input, 1), story = JSON.parse(storyMessages[1].content), metaphor = JSON.parse(musicCandidateMessages(input, 2)[1].content);
  assert.match(storyMessages[0].content, /First write summary.*then write lyrics that actually fulfill that outline/);
  assert.match(storyMessages[0].content, /not use summary for generic praise/);
  assert.match(scene.approachKo, /감각 두 가지와 작은 행동 하나/);
  assert.match(story.approachKo, /시작 상황.*달라진 행동이나 결과/);
  assert.match(metaphor.approachKo, /중심 사물·현상 하나/);
  assert.match(metaphor.approachKo, /summary에서만 비유가 있다고 주장하지/);
  assert.equal(JSON.parse(musicCandidateMessages(normalizeMusicAiInput({ ...draft, materials: { language: 'en' } }), 2)[1].content).approachKo, undefined);
});

test('new ideas and lyric candidates use current materials without forwarding or deleting previous draft lyrics', async t => {
  const previous = '[Verse]\nA private old coastal stone and an old childhood boat\n[Chorus]\nYesterday belongs to the old sea';
  const materials = { theme: 'Starting a bakery on a rainy morning', keyphrase: 'Open the door to the new day', language: 'en' };
  for (const kind of ['ideas', 'draft']) {
    const runtime = runtimeFixture((args, n) => {
      const message = JSON.parse(args.messages[1].content);
      assert.equal(message.input.lyrics, '');
      assert.equal(message.input.materials.theme, materials.theme); assert.equal(message.input.materials.keyphrase, materials.keyphrase);
      assert.equal(message.input.direction, 'Keep the new bakery topic.');
      assert.equal(JSON.stringify(args.messages).includes('private old coastal stone'), false);
      assert.match(message.task, /CURRENT materials/);
      return kind === 'ideas' ? { ...ideaResult(n), materials: { ...ideaResult(n).materials, language: 'en' } } : result(n);
    });
    const f = await fixture(t, runtime);
    const created = await f.service.startRun({ kind, style: 'Folk', lyrics: previous, materials, direction: 'Keep the new bakery topic.' });
    const complete = await until(() => f.service.readRun(created.id));
    assert.equal(complete.status, 'complete'); assert.equal(complete.input.lyrics, previous, 'The user source snapshot is retained, not cleared');
    assert.equal(runtime.calls.length, 3);
  }
  assert.throws(() => normalizeMusicAiInput({ kind: 'draft', lyrics: previous }), /musical style or enter a theme/, 'A stale lyric alone is not a new creation brief');
  assert.throws(() => normalizeMusicAiInput({ kind: 'draft', lyrics: previous, materials: { mood: 'hopeful', viewpoint: 'first', progression: 'scene', repetition: 'chorus', language: 'en' } }), /musical style or enter a theme/, 'Default language and form controls are not a new topic');
  for (const brief of [{ style: 'Folk' }, { materials: { theme: 'A newly opened bakery' } }, { materials: { keyphrase: 'The first loaf of tomorrow' } }, { direction: 'Write about learning to bake bread.' }]) assert.equal(normalizeMusicAiInput({ kind: 'draft', lyrics: previous, ...brief }).kind, 'draft');
  const refinement = normalizeMusicAiInput({ kind: 'refine', lyrics: previous, direction: 'Keep the coastal image; tighten the chorus.' });
  assert.equal(JSON.parse(musicCandidateMessages(refinement)[1].content).input.lyrics, previous);
  assert.match(JSON.parse(musicCandidateMessages(refinement)[1].content).task, /Preserve the meaning/);
  assert.match(JSON.parse(musicCandidateMessages(refinement)[1].content).outputLanguageRule, /source lyric language/);
});

test('three original candidates use the selected writer serially and retain restartable history', async t => {
  const events = [], f = await fixture(t, runtimeFixture(), { onActivity: event => events.push(event) });
  const created = await f.call('POST', 'runs', draft), complete = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(complete.status, 'complete'); assert.equal(complete.candidates.length, 3); assert.equal(complete.completedStages, 3);
  assert.ok(complete.candidates.every(item => item.status === 'ready' && item.lyrics.includes('[Chorus]')));
  assert.deepEqual(complete.candidates.map(item => item.approachId), ['scene', 'story', 'metaphor']);
  assert.deepEqual(f.runtime.calls.map(item => item.modelId), ['writer', 'writer', 'writer']);
  assert.ok(f.runtime.calls.every(item => item.schema === musicCandidateSchema));
  assert.equal(JSON.parse(f.runtime.calls[2].messages[1].content).earlierCandidates.length, 2);
  assert.ok(events.some(event => event.kind === 'music-ai' && event.data.status === 'complete'));
  complete.input.materials.theme = 'mutated'; complete.candidates[0].lyrics = 'mutated';
  assert.equal(f.service.readRun(created.id).input.materials.theme, draft.materials.theme);
  await f.restart();
  const restored = f.service.readRun(created.id);
  assert.equal(restored.candidates[0].lyrics, result(1).lyrics); assert.equal(restored.status, 'complete');
  assert.equal(f.service.listRuns()[0].candidateCount, 3); assert.equal(f.runtime.closeCalls, 0);
});

test('refine returns one proposed result while retaining source lyrics and explicit direction', async t => {
  const f = await fixture(t), source = result(9).lyrics;
  const created = await f.service.startRun({ ...draft, kind: 'refine', lyrics: source, direction: 'Keep the verse; shorten the chorus.' });
  const complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.candidates.length, 1); assert.equal(f.runtime.calls.length, 1);
  assert.equal(complete.input.lyrics, source); assert.equal(complete.input.direction, 'Keep the verse; shorten the chorus.');
  assert.equal(complete.status, 'complete');
});

test('unchanged refinement gets one corrective attempt and exposes only the actual revision', async t => {
  const input = { ...draft, kind: 'refine', lyrics: result(9).lyrics, direction: 'Make the line lengths more even.' };
  const copied = { ...result(9), style: input.style };
  const f = await fixture(t, runtimeFixture((_, n) => n === 1 ? copied : result(2)));
  const created = await f.service.startRun(input), complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'complete'); assert.equal(f.runtime.calls.length, 2);
  assert.equal(complete.candidates[0].correctionAttempted, true);
  assert.equal(complete.candidates[0].lyrics, result(2).lyrics); assert.equal(complete.input.lyrics, input.lyrics);
  const correction = JSON.parse(f.runtime.calls[1].messages[1].content);
  assert.match(correction.correction, /previous attempt returned the source/); assert.equal(correction.input.direction, input.direction);
});

test('two unchanged refinements fail clearly without a retry loop or changed source', async t => {
  const input = { ...draft, kind: 'refine', lyrics: result(9).lyrics };
  const f = await fixture(t, runtimeFixture(() => ({ ...result(9), title: 'A changed title', style: input.style, lyrics: input.lyrics.replaceAll('\n', '\n\n') })));
  const created = await f.service.startRun(input), complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'failed'); assert.equal(f.runtime.calls.length, 2);
  assert.equal(complete.candidates[0].status, 'failed'); assert.equal(complete.candidates[0].lyrics, '');
  assert.match(complete.candidates[0].error, /unchanged twice/); assert.equal(complete.input.lyrics, input.lyrics);
});

test('refinement no-change detection ignores whitespace and title while allowing actual style edits', () => {
  const input = normalizeMusicAiInput({ ...draft, kind: 'refine', lyrics: result(1).lyrics });
  assert.equal(unchangedMusicRefinement(input, { ...result(1), style: input.style.toUpperCase(), lyrics: '\n' + input.lyrics + '\n' }), true);
  assert.equal(unchangedMusicRefinement(input, { ...result(1), style: 'Orchestral ballad, strings, 72 BPM' }), false);
  assert.equal(unchangedMusicRefinement({ ...input, kind: 'draft' }, { ...result(1), style: input.style }), false);
});

test('one failed candidate keeps earlier and subsequent results available', async t => {
  const f = await fixture(t, runtimeFixture((_, n) => { if (n === 2) throw new Error('Fixture inference failed.'); return result(n); }));
  const created = await f.service.startRun(draft), complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'partial'); assert.equal(complete.completedStages, 3);
  assert.deepEqual(complete.candidates.map(item => item.status), ['ready', 'failed', 'ready']);
  assert.match(complete.candidates[1].error, /inference failed/); assert.equal(complete.candidates[0].lyrics, result(1).lyrics);
});

test('duplicated lyrics are not presented as three distinct options', async t => {
  const f = await fixture(t, runtimeFixture(() => result(1)));
  const created = await f.service.startRun(draft), complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'partial'); assert.deepEqual(complete.candidates.map(item => item.status), ['ready', 'failed', 'failed']);
  assert.match(complete.candidates[1].error, /repeated an earlier candidate/);
  assert.equal(f.runtime.calls.length, 5, 'Only one corrective call per repeated option');
  assert.ok(complete.candidates.slice(1).every(candidate => candidate.correctionAttempted));
});

test('song idea input supports an empty brief and bounds explicit locks and canonical choices', () => {
  const blank = normalizeMusicAiInput({ kind: 'ideas' });
  assert.equal(blank.kind, 'ideas'); assert.equal(blank.styleLocked, false);
  assert.ok(Object.values(blank.materials.locks).every(value => value === false));
  const locked = normalizeMusicAiInput({ ...draft, kind: 'ideas', styleLocked: true, materials: { ...draft.materials, locks: { theme: true, keyphrase: 'true', unknown: true } } });
  assert.equal(locked.materials.locks.theme, true); assert.equal(locked.materials.locks.keyphrase, false); assert.equal(locked.materials.locks.unknown, undefined);
  assert.throws(() => normalizeMusicAiInput({ kind: 'ideas', materials: { language: 'Spanish' } }), /valid language/);
  assert.throws(() => normalizeMusicAiInput({ kind: 'ideas', materials: { viewpoint: 'omniscient' } }), /valid viewpoint/);
  assert.throws(() => normalizeMusicAiInput({ kind: 'ideas', materials: { locks: [] } }), /material locks/);
  assert.throws(() => normalizeMusicAiInput({ kind: 'ideas', styleLocked: 'yes' }), /style lock/);
});

test('song ideas require complete bounded materials and preserve selected language and fixed values', () => {
  assert.equal(normalizeMusicIdea(ideaResult(1)).lyrics, ideaResult(1).lyrics);
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), lyrics: '' }), /empty or oversized lyrics/);
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), lyrics: undefined }), /empty or oversized lyrics/);
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), lyrics: ideaResult(1).materials.theme }), /song sections/);
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), lyrics: 'x'.repeat(16001) }), /empty or oversized lyrics/);
  assert.equal(normalizeMusicIdea({ ...ideaResult(1), lyrics: '' }, undefined, { allowMissingLyrics: true }).lyrics, '');
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), materials: { ...ideaResult(1).materials, keyphrase: '' } }), /idea keyphrase/);
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), materials: { ...ideaResult(1).materials, theme: 'x'.repeat(1201) } }), /idea theme/);
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), materials: { ...ideaResult(1).materials, progression: 'anything' } }), /idea progression/);
  const input = normalizeMusicAiInput({ kind: 'ideas', style: ideaResult(1).style, styleLocked: true, materials: { language: 'ko', theme: ideaResult(1).materials.theme, locks: { theme: true } } });
  assert.equal(normalizeMusicIdea(ideaResult(1), input).materials.theme, input.materials.theme);
  assert.throws(() => normalizeMusicIdea(ideaResult(2), input), /locked theme/);
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), style: 'Rock' }, input), /locked musical style/);
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), materials: { ...ideaResult(1).materials, language: 'en' } }, input), /selected language/);
  const prompt = musicCandidateMessages(input, 0);
  assert.equal(JSON.parse(prompt[1].content).constraints.materials.theme, input.materials.theme);
  assert.equal(JSON.parse(prompt[1].content).constraints.style, input.style);
  assert.match(prompt[0].content, /Do not generate audio/);
  assert.match(prompt[0].content, /complete original lyrics that fulfill that concept/);
  assert.deepEqual(Object.keys(musicIdeaSchema.properties), ['title', 'summary', 'style', 'materials', 'lyrics']);
  assert.equal(musicIdeaSchema.required.includes('lyrics'), true);
  assert.equal(musicIdeaSchema.properties.materials.properties.language.enum.includes('ko'), true);
});

test('idea moods are applicable catalog IDs and locked moods stay fixed without restricting manual source moods', () => {
  const input = normalizeMusicAiInput({ kind: 'ideas', materials: { mood: 'hopeful', language: 'ko', locks: { mood: true } } });
  assert.deepEqual(musicIdeaSchema.properties.materials.properties.mood.enum, ['tender', 'hopeful', 'wistful', 'defiant', 'calm']);
  assert.equal(normalizeMusicIdea(ideaResult(1), input).materials.mood, 'hopeful');
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), materials: { ...ideaResult(1).materials, mood: 'melancholic' } }), /invalid idea mood/);
  assert.throws(() => normalizeMusicIdea({ ...ideaResult(1), materials: { ...ideaResult(1).materials, mood: 'calm' } }, input), /locked mood/);
  assert.match(musicCandidateMessages(input)[0].content, /mood \(tender\/hopeful\/wistful\/defiant\/calm\)/);
  assert.equal(normalizeMusicAiInput({ ...draft, materials: { ...draft.materials, mood: 'melancholic and nostalgic' } }).materials.mood, 'melancholic and nostalgic');
});

test('three song ideas contain complete distinct lyrics and materials in durable proposal snapshots', async t => {
  const f = await fixture(t, runtimeFixture((_, n) => ideaResult(n)));
  const created = await f.service.startRun({ kind: 'ideas', materials: { language: 'ko' } });
  const complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'complete'); assert.equal(f.runtime.calls.length, 3);
  assert.deepEqual(complete.candidates.map(candidate => candidate.approachId), ['scene', 'story', 'metaphor']);
  assert.ok(complete.candidates.every(candidate => candidate.lyrics.includes('[Verse]') && candidate.lyrics.includes(candidate.materials.keyphrase) && candidate.lyrics.split('\n').filter(line => line && !line.startsWith('[')).length === 12));
  assert.equal(new Set(complete.candidates.map(candidate => candidate.lyrics)).size, 3);
  assert.ok(f.runtime.calls.every(call => call.schema === musicIdeaSchema && call.maxTokens === 1800));
  assert.equal(JSON.parse(f.runtime.calls[2].messages[1].content).earlierCandidates.length, 2);
  await f.restart();
  assert.deepEqual(f.service.readRun(created.id).candidates[0].materials, ideaResult(1).materials);
  assert.equal(f.service.readRun(created.id).candidates[0].lyrics, ideaResult(1).lyrics);
  assert.equal(f.service.listRuns()[0].title, 'Song ideas');
});

test('overlap detection catches reused chorus and close wording while allowing the requested hook and common headings', () => {
  const input = normalizeMusicAiInput({ kind: 'draft', style: 'Folk', materials: { language: 'en', keyphrase: 'Carry me home' } });
  const first = { title: 'Window Lantern', lyrics: '[Verse]\nA lantern paints the window gold\nI set the kettle by your empty chair\n[Chorus]\nCarry me home\nWe leave a light beside the open door\nLet every distant traveler find the shore' };
  const sharedChorus = { title: 'Different title', lyrics: '[Verse]\nTomorrow rides the sky on silver wings\nMy footsteps meet the sunlit avenue\n[Chorus]\nCarry me home\nWe leave a light beside the open door\nLet every distant traveler find the shore' };
  assert.equal(musicCandidateOverlap(input, sharedChorus, [first]).reason, 'chorus');
  const near = { ...sharedChorus, lyrics: sharedChorus.lyrics.replace('We leave a light', 'We keep a light').replace('distant traveler', 'distant wanderer') };
  assert.equal(musicCandidateOverlap(input, near, [first]).reason, 'chorus');
  const different = { title: 'Paper Wings', lyrics: '[Verse]\nThe harbor unties its sleeping boats\nNew tides put salt upon my fingertips\n[Chorus]\nCarry me home\nTomorrow opens like a folded map\nMy breath becomes the wind inside the sail' };
  assert.equal(musicCandidateOverlap(input, different, [first]), null);
  assert.equal(musicCandidateOverlap(input, { ...different, title: 'WINDOW, LANTERN!' }, [first]).reason, 'title');
  const large = { title: 'Long repeated verse', lyrics: '[Verse]\nWe leave a light beside the open door and wait beneath the falling snow\n[Chorus]\nCarry me home\nTurn the page and let the river speak' };
  const largeNear = { ...large, title: 'Another verse', lyrics: large.lyrics.replace('falling snow', 'falling rain').replace('Turn the page and let the river speak', 'Let the daylight fill the roads ahead') };
  assert.equal(musicCandidateOverlap(input, largeNear, [large]).reason, 'lines');
});

test('a copied chorus gets one targeted correction and only a distinct replacement is published', async t => {
  const copied = { ...result(1), title: '다른 제목', lyrics: result(2).lyrics.split('[Chorus]')[0] + '[Chorus]' + result(1).lyrics.split('[Chorus]')[1] };
  const responses = [result(1), copied, result(2), result(3)];
  const f = await fixture(t, runtimeFixture((_, n) => responses[n - 1]));
  const created = await f.service.startRun(draft), complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'complete'); assert.equal(f.runtime.calls.length, 4);
  assert.equal(complete.candidates[1].diversityCorrectionReason, 'chorus');
  assert.equal(complete.candidates[1].lyrics, result(2).lyrics);
  const corrective = JSON.parse(f.runtime.calls[2].messages[1].content);
  assert.equal(corrective.approachId, 'story'); assert.equal(corrective.detectedOverlap.reason, 'chorus');
  assert.match(corrective.correction, /one corrective attempt/); assert.equal(corrective.detectedOverlap.lines.length, 1);
  assert.equal(JSON.stringify(corrective).includes(result(1).lyrics), false, 'Only short overlap evidence is supplied, not an entire earlier song');
});

test('canceling a diversity correction keeps the first result and never starts later candidates', async t => {
  const f = await fixture(t, runtimeFixture((args, n) => n < 3 ? result(1) : aborted(args.signal)));
  const created = await f.service.startRun(draft);
  await until(() => f.service.readRun(created.id), run => run.candidates[1].correctionAttempted === true);
  f.service.cancelRun(created.id);
  const canceled = await until(() => f.service.readRun(created.id));
  assert.equal(canceled.status, 'canceled'); assert.equal(canceled.candidates[0].status, 'ready');
  assert.equal(canceled.candidates[1].status, 'canceled'); assert.equal(canceled.candidates[2].status, 'pending');
  assert.equal(f.runtime.calls.length, 3); assert.equal(f.runtime.closeCalls, 0);
});

test('canceling song ideas retains ready materials and never changes the submitted lyric draft', async t => {
  const f = await fixture(t, runtimeFixture((args, n) => n === 1 ? ideaResult(1) : aborted(args.signal)));
  const source = '[Verse]\n이미 적어둔 나의 가사\n[Chorus]\n남겨둘 후렴';
  const created = await f.service.startRun({ kind: 'ideas', lyrics: source, materials: { language: 'ko' } });
  await until(() => f.service.readRun(created.id), run => run.candidates[1].status === 'generating');
  f.service.cancelRun(created.id);
  const canceled = await until(() => f.service.readRun(created.id));
  assert.equal(canceled.status, 'canceled'); assert.equal(canceled.input.lyrics, source);
  assert.equal(canceled.candidates[0].status, 'ready'); assert.deepEqual(canceled.candidates[0].materials, ideaResult(1).materials);
  assert.equal(canceled.candidates[0].lyrics, ideaResult(1).lyrics); assert.equal(f.runtime.calls.length, 2);
});

test('repeated song concepts get one corrective attempt while explicitly locked concepts remain valid', async t => {
  const input = normalizeMusicAiInput({ kind: 'ideas', materials: { language: 'ko' } });
  assert.equal(musicCandidateOverlap(input, { ...ideaResult(1), title: '다른 제목' }, [ideaResult(1)]).reason, 'idea');
  const locked = normalizeMusicAiInput({ kind: 'ideas', materials: { ...ideaResult(1).materials, locks: { theme: true, keyphrase: true } } });
  assert.equal(musicCandidateOverlap(locked, { ...ideaResult(1), title: '새로운 해석', lyrics: ideaResult(2).lyrics }, [ideaResult(1)]), null);
  assert.equal(musicCandidateOverlap(locked, { ...ideaResult(1), title: '새로운 해석' }, [ideaResult(1)]).reason, 'chorus', 'Locked theme and hook do not exempt a copied full chorus');
  const responses = [ideaResult(1), { ...ideaResult(1), title: '다른 제목' }, ideaResult(2), ideaResult(3)];
  const f = await fixture(t, runtimeFixture((_, n) => responses[n - 1]));
  const created = await f.service.startRun({ kind: 'ideas', materials: { language: 'ko' } }), complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'complete'); assert.equal(f.runtime.calls.length, 4); assert.equal(complete.candidates[1].diversityCorrectionReason, 'idea');
});

test('complete ideas detect copied lyrics even when their proposed themes and titles differ', async t => {
  const copied = { ...ideaResult(2), lyrics: ideaResult(2).lyrics.split('[Chorus]')[0] + '[Chorus]' + ideaResult(1).lyrics.split('[Chorus]')[1] };
  const input = normalizeMusicAiInput({ kind: 'ideas', materials: { language: 'ko' } });
  assert.equal(musicCandidateOverlap(input, copied, [ideaResult(1)]).reason, 'chorus');
  const responses = [ideaResult(1), copied, ideaResult(2), ideaResult(3)];
  const f = await fixture(t, runtimeFixture((_, n) => responses[n - 1]));
  const created = await f.service.startRun({ kind: 'ideas', materials: { language: 'ko' } }), complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'complete'); assert.equal(f.runtime.calls.length, 4);
  assert.equal(complete.candidates[1].diversityCorrectionReason, 'chorus');
  assert.equal(complete.candidates[1].lyrics, ideaResult(2).lyrics);
  const correction = JSON.parse(f.runtime.calls[2].messages[1].content);
  assert.match(correction.correction, /complete original lyrics/); assert.doesNotMatch(correction.correction, /without lyrics|가사를 작성하지/);
  assert.equal(f.runtime.calls[2].schema, musicIdeaSchema); assert.equal(f.runtime.calls[2].maxTokens, 1800);
  assert.equal(correction.detectedOverlap.reason, 'chorus');
  assert.ok(complete.candidates[1].materials.theme && complete.candidates[1].materials.keyphrase);
});

test('a shared requested theme and hook allow independent complete songs while still rejecting copied choruses', () => {
  const requested = ideaResult(1).materials;
  const input = normalizeMusicAiInput({ kind: 'ideas', materials: { theme: requested.theme, keyphrase: requested.keyphrase, language: 'ko' } });
  const first = ideaResult(1), independent = { ...ideaResult(2), materials: { ...ideaResult(2).materials, theme: requested.theme, keyphrase: requested.keyphrase } };
  assert.equal(musicCandidateOverlap(input, independent, [first]), null, 'Keeping the supplied brief is not a duplicated finished song');
  assert.equal(musicCandidateOverlap(input, { ...independent, lyrics: first.lyrics }, [first]).reason, 'chorus');
  const invented = { ...ideaResult(3), title: '또 다른 이름' };
  assert.equal(musicCandidateOverlap(input, invented, [ideaResult(3)]).reason, 'idea', 'Repeated AI-invented themes/hooks remain subject to concept checks');
});

test('source idea pointers are bounded, copied and restricted to a chosen-idea draft', () => {
  const sourceIdea = { runId: 'music_ai_saved', candidateId: 'music_candidate_saved', title: 'caller-invented' };
  const input = normalizeMusicAiInput({ kind: 'draft', sourceIdea });
  assert.deepEqual(input.sourceIdea, { runId: sourceIdea.runId, candidateId: sourceIdea.candidateId });
  sourceIdea.candidateId = 'changed'; assert.equal(input.sourceIdea.candidateId, 'music_candidate_saved');
  for (const source of [null, [], {}, { runId: '../file', candidateId: 'valid' }, { runId: 'valid', candidateId: 'x'.repeat(121) }]) assert.throws(() => normalizeMusicAiInput({ kind: 'draft', sourceIdea: source }), /saved song idea/);
  for (const kind of ['ideas', 'refine']) assert.throws(() => normalizeMusicAiInput({ kind, lyrics: result(1).lyrics, sourceIdea: input.sourceIdea }), /saved song idea/);
});

test('using one stored legacy idea creates one complete lyric proposal while preserving the current draft snapshot', async t => {
  const f = await fixture(t, runtimeFixture((args, n) => n <= 3 ? ideaResult(n) : { ...result(2), style: JSON.parse(args.messages[1].content).input.style }));
  const source = await storedLegacyIdeas(f), selected = source.candidates[1];
  const sourceIdea = { runId: source.id, candidateId: selected.id, materials: { theme: 'Fabricated caller text' } };
  const body = {
    kind: 'draft', sourceIdea, style: 'Locked orchestral piano, 72 BPM', styleLocked: true,
    lyrics: '[Verse]\nA private old coastal draft unrelated to this idea', direction: 'A short singable version.',
    materials: { theme: 'Unrelated unlocked stale theme', keyphrase: 'A manual fixed hook', mood: 'calm', language: 'en', locks: { mood: true, keyphrase: true } },
  };
  const created = await f.call('POST', 'runs', body), complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'complete'); assert.equal(f.runtime.calls.length, 4, 'Only the chosen idea needs one followup call');
  assert.equal(complete.totalStages, 1); assert.equal(complete.completedStages, 1); assert.equal(complete.candidates.length, 1);
  assert.equal(complete.candidates[0].approachId, 'story'); assert.equal(complete.candidates[0].lyrics, result(2).lyrics);
  assert.equal(complete.input.lyrics, body.lyrics); assert.equal(complete.input.materials.theme, body.materials.theme);
  assert.deepEqual(complete.sourceIdea, { runId: source.id, candidateId: selected.id });
  assert.deepEqual(complete.input.sourceIdea, complete.sourceIdea);
  const effective = { ...selected.materials, keyphrase: body.materials.keyphrase, mood: 'calm', language: 'en' };
  assert.deepEqual(complete.candidates[0].materials, effective);
  assert.equal(complete.candidates[0].style, body.style); assert.equal(complete.writingInput.lyrics, '');
  assert.equal(complete.writingInput.materials.theme, selected.materials.theme);
  assert.ok(Object.values(complete.writingInput.materials.locks).every(value => value === true));
  const request = JSON.parse(f.runtime.calls[3].messages[1].content);
  assert.match(request.task, /ONE complete lyric draft for the selected saved song idea/);
  assert.equal(request.approachId, 'story'); assert.equal(request.input.lyrics, '');
  assert.deepEqual(request.selectedIdea, { title: selected.title, summary: selected.summary, approachId: 'story' });
  assert.equal(request.constraints.materials.language, 'en'); assert.equal(request.constraints.style, body.style);
  assert.equal(JSON.stringify(f.runtime.calls[3].messages).includes('private old coastal'), false);
  assert.equal(JSON.stringify(f.runtime.calls[3].messages).includes('Fabricated caller text'), false);
  await f.restart();
  const restored = f.service.readRun(created.id);
  assert.deepEqual(restored.sourceIdea, complete.sourceIdea); assert.deepEqual(restored.candidates[0].materials, effective);
  assert.equal(restored.input.lyrics, body.lyrics); assert.equal(f.service.readRun(source.id).candidates[1].lyrics, '', 'Legacy history stays intact');
  assert.deepEqual(f.service.listRuns()[0].sourceIdea, complete.sourceIdea);
  assert.deepEqual((await f.service.status()).runs[0].sourceIdea, complete.sourceIdea);
});

test('a valid selected legacy idea supplies a brief for a blank current draft and retains its approach', async t => {
  const f = await fixture(t, runtimeFixture((_, n) => n <= 3 ? ideaResult(n) : result(3)));
  const source = await storedLegacyIdeas(f), selected = source.candidates[2];
  const created = await f.service.startRun({ sourceIdea: { runId: source.id, candidateId: selected.id } });
  const complete = await until(() => f.service.readRun(created.id));
  assert.equal(complete.status, 'complete'); assert.equal(complete.totalStages, 1); assert.equal(f.runtime.calls.length, 4);
  assert.equal(complete.candidates[0].approachId, 'metaphor');
  assert.deepEqual(complete.candidates[0].materials, selected.materials);
  const request = JSON.parse(f.runtime.calls[3].messages[1].content);
  assert.equal(request.approachId, 'metaphor'); assert.match(request.approachKo, /중심 사물·현상 하나/);
  assert.equal(complete.input.materials.theme, ''); assert.equal(complete.input.style, '');
});

test('selected-idea validation rejects missing, non-ready and non-idea records before inference', async t => {
  const f = await fixture(t, runtimeFixture((_, n) => n <= 3 ? ideaResult(n) : result(n - 3)));
  const source = await storedLegacyIdeas(f, run => { run.status = 'partial'; run.candidates[0].status = 'failed'; run.candidates[1].status = 'pending'; });
  const regular = await f.service.startRun(draft); await until(() => f.service.readRun(regular.id));
  const calls = f.runtime.calls.length, runCount = f.service.listRuns().length;
  for (const [sourceIdea, status] of [
    [{ runId: 'not_saved', candidateId: source.candidates[2].id }, 404],
    [{ runId: source.id, candidateId: 'not_saved' }, 404],
    [{ runId: source.id, candidateId: source.candidates[0].id }, 409],
    [{ runId: source.id, candidateId: source.candidates[1].id }, 409],
    [{ runId: regular.id, candidateId: regular.candidates[0].id }, 409],
  ]) await assert.rejects(f.service.startRun({ sourceIdea }), error => error.statusCode === status);
  assert.equal(f.runtime.calls.length, calls); assert.equal(f.service.listRuns().length, runCount);
});

test('ready idea candidates remain selectable in partial and canceled history', async t => {
  for (const status of ['partial', 'canceled']) {
    const f = await fixture(t, runtimeFixture((_, n) => n <= 3 ? ideaResult(n) : result(1)));
    const source = await storedLegacyIdeas(f, run => { run.status = status; run.candidates[1].status = status === 'partial' ? 'failed' : 'canceled'; });
    const created = await f.service.startRun({ sourceIdea: { runId: source.id, candidateId: source.candidates[0].id }, materials: { language: 'ko' } });
    assert.equal((await until(() => f.service.readRun(created.id))).status, 'complete');
    assert.equal(f.service.readRun(source.id).status, status); assert.equal(f.runtime.calls.length, 4);
  }
});

test('chosen-idea failure keeps its source and current lyrics intact and does not attempt other ideas', async t => {
  const f = await fixture(t, runtimeFixture((_, n) => { if (n <= 3) return ideaResult(n); throw new Error('Fixture chosen-idea inference failed.'); }));
  const source = await storedLegacyIdeas(f), lyrics = '[Verse]\nManual text stays here';
  const created = await f.service.startRun({ sourceIdea: { runId: source.id, candidateId: source.candidates[1].id }, lyrics });
  const failed = await until(() => f.service.readRun(created.id));
  assert.equal(failed.status, 'failed'); assert.equal(failed.candidates.length, 1); assert.equal(f.runtime.calls.length, 4);
  assert.equal(failed.candidates[0].lyrics, ''); assert.equal(failed.input.lyrics, lyrics); assert.match(failed.candidates[0].error, /chosen-idea inference failed/);
  await f.restart();
  assert.equal(f.service.readRun(created.id).input.lyrics, lyrics); assert.equal(f.service.readRun(created.id).status, 'failed');
  assert.equal(f.service.readRun(source.id).candidates[1].status, 'ready');
});

test('canceling or interrupting a chosen-idea followup persists one canceled result without generating alternatives', async t => {
  for (const action of ['cancel', 'restart']) {
    const f = await fixture(t, runtimeFixture((args, n) => n <= 3 ? ideaResult(n) : aborted(args.signal)));
    const source = await storedLegacyIdeas(f), lyrics = '[Verse]\nExisting manual lyrics';
    const created = await f.service.startRun({ sourceIdea: { runId: source.id, candidateId: source.candidates[0].id }, lyrics });
    await until(() => f.service.readRun(created.id), run => run.candidates[0].status === 'generating' && f.runtime.calls.length === 4);
    if (action === 'cancel') { f.service.cancelRun(created.id); await until(() => f.service.readRun(created.id)); }
    await f.restart();
    const restored = f.service.readRun(created.id);
    assert.equal(restored.status, action === 'cancel' ? 'canceled' : 'interrupted');
    assert.equal(restored.totalStages, 1); assert.equal(restored.candidates.length, 1); assert.equal(restored.input.lyrics, lyrics);
    assert.deepEqual(restored.sourceIdea, { runId: source.id, candidateId: source.candidates[0].id });
    assert.equal(f.runtime.calls.length, 4); assert.equal(f.service.readRun(source.id).candidates[0].status, 'ready');
  }
});

test('source-idea snapshots cannot change while runtime validation awaits, and locked style changes fail explicitly', async t => {
  const f = await fixture(t, runtimeFixture((_, n) => n <= 3 ? ideaResult(n) : result(2)));
  const source = await storedLegacyIdeas(f);
  let release;
  const gate = new Promise(resolve => { release = resolve; }), originalStatus = f.runtime.status.bind(f.runtime);
  f.runtime.status = async () => { await gate; return originalStatus(); };
  const body = { sourceIdea: { runId: source.id, candidateId: source.candidates[1].id }, style: 'Exact manual style', styleLocked: true, lyrics: result(1).lyrics, materials: { language: 'en', mood: 'calm', locks: { mood: true } } };
  const pending = f.service.startRun(body);
  body.sourceIdea.candidateId = source.candidates[2].id; body.materials.language = 'ko'; body.materials.mood = 'defiant'; body.lyrics = 'caller changed text';
  release();
  const created = await pending, failed = await until(() => f.service.readRun(created.id));
  assert.equal(failed.status, 'failed'); assert.match(failed.candidates[0].error, /locked musical style/);
  assert.equal(failed.sourceIdea.candidateId, source.candidates[1].id); assert.equal(failed.writingInput.materials.mood, 'calm');
  assert.equal(failed.writingInput.materials.language, 'en'); assert.equal(failed.input.lyrics, result(1).lyrics);
  assert.equal(f.runtime.calls.length, 4);
});

test('malformed and unsectioned outputs are rejected instead of silently applying unusable lyrics', () => {
  assert.throws(() => normalizeMusicCandidate({ ...result(1), lyrics: 'A plain paragraph' }), /song sections/);
  assert.throws(() => normalizeMusicCandidate({ ...result(1), lyrics: '```\n[Verse]\nHello\n```' }), /song sections/);
  assert.throws(() => normalizeMusicCandidate({ ...result(1), style: '' }), /empty or oversized style/);
  assert.throws(() => normalizeMusicCandidate({ ...result(1), title: 'a'.repeat(181) }), /empty or oversized title/);
  assert.equal(normalizeMusicCandidate({ ...result(1), lyrics: '[Verse 1]\nHello\n[Chorus]\nWorld' }).lyrics, '[Verse 1]\nHello\n[Chorus]\nWorld');
});

test('readiness and prepared writer checks happen before accepting requests', async t => {
  for (const [state, pattern] of [[{ ready: false }, /Prepare local AI/], [{ models: [{ id: 'writer', installed: false }] }, /Prepare local AI/], [{ selectedModelIds: ['missing'] }, /Choose a local AI writer/]]) {
    const f = await fixture(t, runtimeFixture(undefined, state));
    await assert.rejects(f.service.startRun(draft), pattern); assert.equal(f.runtime.calls.length, 0); assert.equal(f.service.listRuns().length, 0);
  }
});

test('caller input edits during asynchronous runtime validation cannot change the saved brief', async t => {
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const runtime = runtimeFixture(), original = runtime.status.bind(runtime);
  runtime.status = async () => { started = true; await gate; return original(); };
  const f = await fixture(t, runtime), body = structuredClone(draft), task = f.service.startRun(body);
  assert.equal(started, true); body.materials.theme = 'changed'; body.style = 'changed'; release();
  const created = await task;
  assert.equal(created.input.materials.theme, draft.materials.theme); assert.equal(created.input.style, draft.style);
  await until(() => f.service.readRun(created.id));
});

test('canceling an active request retains completed candidates and aborts only its runtime request', async t => {
  const f = await fixture(t, runtimeFixture((args, n) => n === 1 ? result(1) : aborted(args.signal)));
  const created = await f.service.startRun(draft);
  await until(() => f.service.readRun(created.id), run => run.candidates[1].status === 'generating');
  const cancel = f.service.cancelRun(created.id); assert.equal(cancel.cancelRequested, true);
  const canceled = await until(() => f.service.readRun(created.id));
  assert.equal(canceled.status, 'canceled'); assert.equal(canceled.candidates[0].status, 'ready');
  assert.equal(canceled.candidates[0].lyrics, result(1).lyrics); assert.equal(f.runtime.calls.length, 2); assert.equal(f.runtime.closeCalls, 0);
});

test('queued cancellation never invokes AI, and at most four writing requests can be active', async t => {
  const f = await fixture(t, runtimeFixture(args => aborted(args.signal)));
  const runs = [];
  for (let index = 0; index < 4; index++) runs.push(await f.service.startRun(draft));
  await assert.rejects(f.service.startRun(draft), /Four music writing requests/);
  assert.equal(f.service.cancelRun(runs[1].id).status, 'canceled');
  assert.equal(f.runtime.calls.length, 1);
  const status = await f.service.status(); assert.equal(status.activeRun.id, runs[0].id);
  const jobs = f.service.jobs(); assert.ok(jobs.filter(job => job.canCancel).length === 3); assert.ok(jobs.every(job => job.kind === 'music-ai'));
});

test('shutdown interrupts active and queued work, preserves prior results and never closes the shared runtime', async t => {
  const f = await fixture(t, runtimeFixture((args, n) => n === 1 ? result(1) : aborted(args.signal)));
  const active = await f.service.startRun(draft), queued = await f.service.startRun(draft);
  await until(() => f.service.readRun(active.id), run => run.candidates[1].status === 'generating');
  await f.restart();
  assert.equal(f.service.readRun(active.id).status, 'interrupted'); assert.equal(f.service.readRun(queued.id).status, 'interrupted');
  assert.equal(f.service.readRun(active.id).candidates[0].status, 'ready'); assert.equal(f.runtime.closeCalls, 0);
});

test('a run left running by an unclean exit is interrupted on startup without replaying generation', async t => {
  const f = await fixture(t), created = await f.service.startRun({ ...draft, kind: 'refine', lyrics: result(1).lyrics });
  await until(() => f.service.readRun(created.id));
  await f.restart(() => {
    const db = new DatabaseSync(path.join(f.dataDir, 'music-ai.sqlite3'));
    const run = JSON.parse(db.prepare('SELECT payload FROM music_ai_runs WHERE id=?').get(created.id).payload);
    run.status = 'running'; run.phase = 'drafting';
    db.prepare('UPDATE music_ai_runs SET status=?,payload=? WHERE id=?').run('running', JSON.stringify(run), run.id); db.close();
  });
  const interrupted = f.service.readRun(created.id);
  assert.equal(interrupted.status, 'interrupted'); assert.match(interrupted.error, /AWIW stopped/); assert.equal(f.runtime.calls.length, 1);
});

test('closing while runtime status is awaited rejects safely without touching a closed database', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const runtime = runtimeFixture(), original = runtime.status.bind(runtime);
  runtime.status = async () => { await gate; return original(); };
  const f = await fixture(t, runtime), pending = f.service.startRun(draft);
  await f.service.close(); release();
  await assert.rejects(pending, /Music AI is stopping/); assert.equal(runtime.calls.length, 0);
});

test('HTTP routing exposes only music authoring actions and rejects invalid IDs', async t => {
  const f = await fixture(t);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/prompts/ai/status' }), null);
  await assert.rejects(f.call('GET', 'runs/not-found'), error => error.statusCode === 404);
  await assert.rejects(f.call('POST', 'runtime/prepare'), error => error.statusCode === 404);
  assert.throws(() => f.service.readRun('../../file'), error => error.statusCode === 404);
  assert.equal((await f.call('GET', 'runs')).items.length, 0);
});
