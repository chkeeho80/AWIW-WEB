import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createActivityStore, ACTIVITY_SCOPES } from '../backend/activity-store.mjs';
import { createActivityService } from '../backend/activity.mjs';

async function fixture(t, service = false) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-activity-test-'));
  let now = Date.parse('2026-09-25T12:00:00.000Z');
  const create = () => (service ? createActivityService : createActivityStore)({ dataDir, clock: () => now, pollMs: 3600000 });
  const instances = [await create()];
  t.after(async () => {
    for (const instance of instances) instance.close();
    const child = relative(tmpdir(), dataDir);
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { value: instances[0], dataDir, advance: ms => now += ms, async reopen() { instances.at(-1).close(); const next = await create(); instances.push(next); return next; } };
}
const record = (id, status = 'complete', extra = {}) => ({ id, domain: 'assets', action: 'scan', status, titleEn: 'Gallery scan', titleKo: '갤러리 스캔', target: 'Pictures', createdAt: '2026-09-25T11:59:00Z', updatedAt: '2026-09-25T11:59:00Z', detail: { facts: [], errors: [] }, ...extra });

test('external Film assembly has its own title and never exposes a nonexistent shot or legacy cancel action', async t => {
  const { value: service } = await fixture(t, true);
  const captured = service.capture({ kind: 'director-operation', data: { id: 'film-render-one', projectId: 'film-one', status: 'running', phase: 'rendering' } });
  const item = service.store.read(captured.id);
  assert.equal(item.titleEn, 'Director film assembly'); assert.deepEqual(item.controls, []);
  assert.equal(item.detail.facts.some(fact => fact.labelEn === 'Shot'), false);
  assert.ok(!JSON.stringify(item).includes('undefined'));
});

test('external Director operations distinguish unknown/native success and expose no legacy planning cancel', async t => {
  const f = await fixture(t, true), service = f.value;
  const data = { id: 'external-op', operationId: 'external-op', projectId: 'external-work', shotId: 'shot-one', title: 'A window',
    status: 'running', phase: 'native-dispatch-prepared', createdAt: '2026-09-25T11:59:00Z' };
  const captured = service.capture({ kind: 'director-operation', data });
  for (const [native, expected] of [['running', 'running'], ['canceling', 'running'], ['unknown', 'interrupted'], ['succeeded', 'complete']]) {
    service.capture({ kind: 'director-operation', data: { ...data, status: native, phase: native } });
    const item = service.store.read(captured.id);
    assert.equal(item.status, expected); assert.equal(item.route, '#director/film');
    assert.equal(item.titleEn, 'Director shot generation'); assert.deepEqual(item.controls, []);
    assert.equal(item.detail.operationId, data.operationId); assert.equal(item.progress, null);
    if (native === 'unknown') assert.match(item.detail.message, /without resubmitting/);
  }
  const reopened = await f.reopen();
  assert.equal(reopened.store.read(captured.id).status, 'complete');
  assert.deepEqual(reopened.store.read(captured.id).controls, []);
});

test('Director planning records progress and its own cancel target without affecting video generation', async t => {
  const { value: service } = await fixture(t, true);
  const data = { id: 'director-ai-one', projectId: 'director-one', operation: 'plan', title: 'A short story', status: 'running', phase: 'shots', completedStages: 1, totalStages: 4, createdAt: '2026-10-07T01:00:00Z' };
  service.capture({ kind: 'director-ai', data });
  const item = service.store.list({ scope: 'director-ai' }).items[0];
  assert.equal(item.route, '#director/film');
  assert.equal(item.target, data.title);
  assert.deepEqual(item.progress, { completed: 1, total: 4, unit: 'stages' });
  assert.equal(item.controls[0].url, '/api/director/projects/director-one/cancel-ai');
  service.capture({ kind: 'director-ai', data: { ...data, status: 'complete', completedStages: 4 } });
  assert.equal(service.store.read(item.id).controls.length, 0);
  assert.equal(service.store.list({ scope: 'director-ai', view: 'history' }).total, 1);
});

test('Music AI authoring is cancellable in Tasks and keeps its Composer route in history',async t=>{
 const {value:service}=await fixture(t,true);
 const data={id:'music_ai_one',kind:'draft',status:'running',phase:'drafting',createdAt:'2026-09-28T01:00:00Z',completedStages:1,totalStages:3};
 service.capture({kind:'music-ai',data});
 const item=service.store.list({scope:'music-ai'}).items[0];
 assert.equal(item.route,'#composer/music');assert.equal(item.titleEn,'Lyric candidates');assert.equal(item.titleKo,'가사 후보 생성');
 assert.equal(service.store.read(item.id).controls[0].url,'/api/music/ai/runs/music_ai_one/cancel');
 service.capture({kind:'music-ai',data:{...data,status:'complete',completedStages:3}});
 assert.equal(service.store.read(item.id).controls.length,0);
 assert.equal(service.store.list({scope:'music-ai',view:'history'}).total,1);
 assert.equal(service.store.list({scope:'prompt-ai',view:'history'}).total,0);
});

test('Music idea suggestions and lyric actions keep distinct bilingual history labels across restart',async t=>{
 const f=await fixture(t,true),service=f.value;
 for(const [kind,phase,totalStages] of [['ideas','ideating',3],['draft','drafting',3],['refine','refining',1]]){
  const data={id:'music_'+kind,kind,status:'running',phase,createdAt:'2026-09-30T01:00:00Z',completedStages:0,totalStages};
  service.capture({kind:'music-ai',data});
  const item=service.store.list({scope:'music-ai'}).items.find(row=>row.controls[0]?.url==='/api/music/ai/runs/music_'+kind+'/cancel');
  assert.ok(item);assert.equal(item.controls[0].url,'/api/music/ai/runs/music_'+kind+'/cancel');
  service.capture({kind:'music-ai',data:{...data,status:'complete',completedStages:totalStages}});
 }
 const restored=await f.reopen();
 const labels=restored.store.list({scope:'music-ai',view:'history'}).items.map(row=>[row.titleEn,row.titleKo]).sort();
 assert.deepEqual(labels,[['Lyric candidates','가사 후보 생성'],['Lyrics refinement','가사 다듬기'],['Song idea suggestions','곡 아이디어 추천']].sort());
 assert.ok(restored.store.list({scope:'music-ai',view:'history'}).items.every(row=>row.route==='#composer/music'&&row.controls.length===0));
});

test('Radio AI assistance keeps its action, candidate progress and partial results in durable activity history',async t=>{
 const f=await fixture(t,true),service=f.value;
 const kinds=[['ideas','Radio story ideas','라디오 이야기 아이디어',3],['script','Radio script candidates','라디오 대본 후보',3],['polish','Radio dialogue refinement','라디오 대사 다듬기',1],['performance','Radio acting and pauses','라디오 연기·쉼 추천',1]];
 for(const [kind,titleEn,titleKo,totalStages] of kinds){
  const data={id:'radio_'+kind,kind,title:'The station after midnight',status:'running',phase:{script:'writing',polish:'polishing'}[kind]||kind,createdAt:'2026-09-30T01:00:00Z',completedStages:0,totalStages,candidateCount:0};
  const initial=service.capture({kind:'radio-ai',data});
  const item=service.store.read(initial.id);
  assert.equal(item.titleEn,titleEn);assert.equal(item.titleKo,titleKo);assert.equal(item.target,data.title);
  assert.equal(item.route,'#director/radio');assert.deepEqual(item.progress,{completed:0,total:totalStages,unit:totalStages>1?'candidates':'stages'});
  const phase=item.detail.facts.find(fact=>fact.labelEn==='Phase');
  assert.ok(phase.valueEn && phase.valueKo);assert.notEqual(phase.valueEn,phase.valueKo);
  assert.deepEqual(item.controls,[{action:'cancel',labelEn:'Cancel',labelKo:'취소',method:'POST',url:'/api/radio/ai/runs/radio_'+kind+'/cancel',body:{}}]);
  const partial=kind==='script';
  service.capture({kind:'radio-ai',data:{...data,status:partial?'partial':'complete',completedStages:partial?1:totalStages,candidateCount:partial?1:totalStages,error:partial?'The next option could not finish.':''}});
  const terminal=service.store.read(initial.id);
  assert.equal(terminal.controls.length,0);assert.equal(terminal.progress.completed,partial?1:totalStages);
  assert.equal(terminal.detail.facts.find(fact=>fact.labelEn==='Ready suggestions').value,String(partial?1:totalStages));
 }
 const restored=await f.reopen(),rows=restored.store.list({scope:'radio-ai',view:'history'}).items;
 assert.equal(rows.length,4);assert.equal(restored.store.list({scope:'music-ai',view:'history'}).total,0);
 const partial=rows.find(row=>row.titleEn==='Radio script candidates');
 assert.equal(partial.status,'partial');assert.deepEqual(partial.progress,{completed:1,total:3,unit:'candidates'});
 assert.match(restored.store.read(partial.id).detail.errors[0].message,/next option/);
 assert.ok(rows.every(row=>row.route==='#director/radio'&&row.controls.length===0));
});

test('Legacy Radio writing events remain readable without invented stage progress',async t=>{
 const {value:service}=await fixture(t,true);
 const record=service.capture({kind:'radio-ai',data:{id:'radio_legacy',status:'complete',title:'Existing episode',createdAt:'2026-09-30T01:00:00Z'}});
 const item=service.store.read(record.id);
 assert.equal(item.titleEn,'Radio script draft');assert.equal(item.titleKo,'라디오 대본 초안');
 assert.equal(item.progress,null);assert.deepEqual(item.detail.facts,[]);assert.equal(item.route,'#director/radio');assert.deepEqual(item.controls,[]);
});

test('Prompt records keep their activity domain while emitting current Composer destinations', async t => {
  const { value: service } = await fixture(t, true);
  for (const kind of ['prompt-reference', 'prompt-ai']) service.capture({ kind, data: { id: kind, status: 'complete', kind: 'refine', createdAt: '2026-09-25T12:00:00Z' } });
  for (const action of ['saved', 'updated', 'removed']) service.capture({ kind: 'prompt-saved', data: { id: 'saved-entry', action, title: 'Saved prompt' } });
  const items = service.store.list({ view: 'history', domain: 'prompts' }).items;
  assert.equal(items.length, 5);
  assert.equal(items.filter(item => item.action === 'ai').length, 2);
  for (const item of items) assert.equal(item.route, item.action === 'ai' ? '#composer/prompt' : '#assets/prompts');
});

test('Video project sequence and exports stay in shared Tasks and durable activity history', async t => {
  const f = await fixture(t, true), service = f.value;
  const data = { id: 'sequence-one', projectId: 'project-one', environmentId: 'env-one', name: 'A short film', status: 'running', createdAt: '2026-09-25T12:00:00Z', completed: 1, total: 3 };
  service.capture({ kind: 'video-project-run', data });
  let item = service.store.list({ domain: 'comfy' }).items[0];
  assert.equal(item.route, '#composer/video'); assert.equal(item.progress.completed, 1);
  assert.equal(service.store.read(item.id).controls[0].url, '/api/comfy/environments/env-one/video/projects/project-one/stop');
  service.capture({ kind: 'video-project-run', data: { ...data, status: 'complete', completed: 3 } });
  assert.equal(service.store.read(item.id).controls.length, 0);
  service.capture({ kind: 'video-project-export', data: { ...data, id: 'export-one', status: 'exporting' } });
  item = service.store.list({ domain: 'comfy' }).items.find(row => row.action === 'video-export');
  assert.equal(item.status, 'running');
  service.capture({ kind: 'video-project-export', data: { ...data, id: 'export-one', status: 'failed', error: 'Disk is full' } });
  assert.match(JSON.stringify(service.store.read(item.id).detail), /Disk is full/);
  assert.equal(service.store.list({ view: 'history', domain: 'comfy' }).total, 2);
});

test('Model Hub downloads share Tasks and scoped history with working cancel and retry controls',async t=>{
  const f=await fixture(t,true),service=f.value;
  const job={id:'hub-one',environmentId:'env-one',environmentName:'My Comfy',bundleId:'qwen-image-21',bundleTitle:'Qwen Image 2.1',status:'running',createdAt:'2026-09-25T12:00:00Z',updatedAt:'2026-09-25T12:00:00Z',completedBytes:20,totalBytes:100,files:[{path:'C:/models/vae/qwen.safetensors'}]};
  service.capture({kind:'comfy-model-download',data:job});
  let list=service.store.list({scope:'comfy-model-downloads'});assert.equal(list.total,1);assert.equal(list.items[0].domain,'comfy');assert.equal(list.items[0].progress.completed,20);
  let detail=service.store.read(list.items[0].id);assert.equal(detail.controls[0].url,'/api/comfy/model-hub/jobs/hub-one/cancel');
  service.capture({kind:'comfy-model-download',data:{...job,status:'failed',error:'SHA256 mismatch'}});
  detail=service.store.read(list.items[0].id);assert.equal(detail.controls[0].url,'/api/comfy/model-hub/jobs/hub-one/retry');assert.match(JSON.stringify(detail.detail),/SHA256 mismatch/);
  service.capture({kind:'comfy-model-download',data:{...job,status:'complete',completedBytes:100}});
  f.advance(11*60000);assert.equal(service.store.list({scope:'comfy-model-downloads'}).total,0);assert.equal(service.store.list({scope:'comfy-model-downloads',view:'history'}).total,1);
});

test('Tasks expire completed work; dismissal survives observations and restart without deleting history', async t => {
  const f = await fixture(t); let store = f.value;
  store.record(record('one')); store.record(record('two', 'failed')); store.record(record('three', 'paused'));
  assert.equal(store.list().total, 3);
  assert.throws(() => store.dismiss('three'), { statusCode: 409 });
  store.dismiss('two'); store.record(record('two', 'failed'));
  assert.equal(store.list().total, 2);
  f.advance(11 * 60000);
  assert.deepEqual(store.list().items.map(i => i.id), ['three']);
  store = await f.reopen();
  assert.equal(store.list({ view: 'history' }).total, 3);
  assert.ok(store.read('two').dismissedAt);
  assert.equal(store.dismissCompleted().dismissed, 1);
  assert.equal(store.list({ view: 'history' }).total, 3);
});

test('stable cursor and immutable createdAt work with date/category/search filters', async t => {
  const { value: store } = await fixture(t);
  for (let i = 0; i < 5; i++) store.record(record('item-' + i, 'complete', { target: '100%_match', createdAt: `2026-09-2${i + 1}T12:00:00Z` }));
  const first = store.list({ view: 'history', limit: 2 });
  store.record(record(first.items[0].id, 'failed', { createdAt: '2030-01-01T00:00:00Z' }));
  const second = store.list({ view: 'history', limit: 2, before: first.nextCursor });
  assert.equal(new Set([...first.items, ...second.items].map(i => i.id)).size, 4);
  assert.equal(store.read(first.items[0].id).createdAt, first.items[0].createdAt);
  assert.equal(store.list({ view: 'history', from: '2026-09-22', to: '2026-09-23', q: '%_match', domain: 'assets' }).total, 2);
  assert.throws(() => store.list({ before: 'invalid' }), { statusCode: 400 });
});

test('deep-link scopes constrain indexed category/actions, counts, pagination and exact records', async t => {
  const { value: store } = await fixture(t);
  let index = 0;
  for (const [scope, config] of Object.entries(ACTIVITY_SCOPES)) {
    for (const action of config.actions) store.record(record((++index).toString(16).padStart(32, '0'), 'complete', { action, domain: config.domain, target: scope }));
  }
  store.record(record('f'.repeat(32), 'complete', { action: 'node-custom-unknown', domain: 'assets' }));
  for (const [scope, config] of Object.entries(ACTIVITY_SCOPES)) {
    const page = store.list({ view: 'history', scope, limit: 2 });
    assert.equal(page.total, config.actions.length, scope);
    assert.equal(page.counts.history, config.actions.length, scope);
    assert.ok(page.items.every(item => item.domain === config.domain && config.actions.includes(item.action)));
    if (page.nextCursor) {
      const second = store.list({ view: 'history', scope, limit: 2, before: page.nextCursor });
      assert.ok(second.items.every(item => !page.items.some(first => first.id === item.id)));
    }
    const selected = store.list({ view: 'history', scope, id: page.items[0].id });
    assert.equal(selected.total, 1);
    assert.equal(store.list({ view: 'history', scope, id: 'f'.repeat(32) }).total, 0);
  }
  assert.throws(() => store.list({ scope: 'anything' }), { statusCode: 400 });
  assert.throws(() => store.list({ scope: '__proto__' }), { statusCode: 400 });
  assert.throws(() => store.list({ scope: 'comfy-runtime', domain: 'assets' }), { statusCode: 400 });
  assert.throws(() => store.list({ id: 'invalid' }), { statusCode: 400 });
});

test('Activity API accepts scoped deep links and rejects unsupported or conflicting filters', async t => {
  const { value: service } = await fixture(t, true);
  service.store.record(record('1'.repeat(32), 'complete', { domain: 'comfy', action: 'node-remove' }));
  service.store.record(record('2'.repeat(32), 'complete', { domain: 'comfy', action: 'nodes-update' }));
  const result = await service.handle({ method: 'GET', path: '/api/activity', query: new URLSearchParams('view=history&scope=comfy-nodes') });
  assert.deepEqual(result.data.items.map(i => i.action), ['node-remove']);
  assert.equal(result.data.counts.history, 1);
  await assert.rejects(() => service.handle({ method: 'GET', path: '/api/activity', query: new URLSearchParams('scope=unknown') }), { statusCode: 400 });
  await assert.rejects(() => service.handle({ method: 'GET', path: '/api/activity', query: new URLSearchParams('scope=model-files&domain=comfy') }), { statusCode: 400 });
});

test('stored detail and summaries redact credentials; executable controls must be local POST', async t => {
  const { value: store } = await fixture(t);
  store.record(record('private', 'failed', { target: 'Bearer SECRET', controls: [{ method: 'POST', url: 'https://outside.test/api/run' }, { method: 'POST', url: '/api/real/cancel' }], detail: { apiKey: 'hidden', log: 'Bearer SECRET api_key=abc {"token":"xyz"} --password topsecret', facts: [], errors: [] } }));
  const item = store.read('private');
  assert.doesNotMatch(JSON.stringify(item), /SECRET|topsecret|"xyz"|api_key=abc|hidden/);
  assert.equal(item.controls.length, 1);
});

const source = { id: 'source-123', name: 'Pictures', path: 'X:/Pictures', sourceKind: 'gallery' };
const scan = (startedAt, status = 'running') => ({ kind: 'scan', sourceKind: 'gallery', data: { ...source, progress: { startedAt, updatedAt: '2026-09-25T12:00:00Z', status, phase: status === 'running' ? 'preparing' : 'complete', indexed: 10, total: 10, metadata: { total: 10, completed: 9, failed: status === 'error' ? 1 : 0 } } } });

test('scan attempts group by run, preserve partial failure details on polling, and disable removed folder actions', async t => {
  const { value: service } = await fixture(t, true);
  service.seedSources([source]);
  const event = scan('2026-09-25T11:59:00Z', 'error');
  service.capture({ ...event, issues: [{ status: 'failed', relativePath: 'big.png', error: 'Decoder failed' }] });
  service.capture(event);
  const first = service.store.list({ view: 'history' }).items[0];
  assert.equal(first.status, 'partial');
  assert.equal(service.store.read(first.id).detail.errors[0].target, 'big.png');
  service.capture(scan('2026-09-25T12:00:00Z'));
  assert.equal(service.store.list({ view: 'history' }).total, 2);
  service.capture({ kind: 'source', sourceKind: 'gallery', action: 'removed', data: source });
  const scans = service.store.list({ view: 'history' }).items.filter(i => i.action === 'scan');
  assert.equal(scans.length, 2);
  assert.ok(scans.every(i => i.controls.length === 0));
  assert.ok(scans.some(i => i.status === 'interrupted'));
  service.capture(scan('2026-09-25T12:00:00Z'));
  assert.ok(service.store.list({ view: 'history' }).items.filter(i => i.action === 'scan').every(i => i.controls.length === 0));
});

test('automatic Civitai sync treats no public match as completion and keeps distinct retry attempts', async t => {
  const { value: service } = await fixture(t, true);
  const data = { id: 'models-1', name: 'Models', path: 'X:/Models', civitaiSync: { enabled: true, status: 'running', total: 2, completed: 0, updatedAt: '2026-09-25T12:00:00Z' } };
  service.capture({ kind: 'source-sync', data });
  service.capture({ kind: 'source-sync', data: { ...data, civitaiSync: { ...data.civitaiSync, status: 'complete', completed: 2, matched: 1, noMatch: 1 } } });
  assert.equal(service.store.list().items[0].status, 'complete');
  assert.equal(service.store.list().total, 1);
  service.capture({ kind: 'source-sync', data });
  assert.equal(service.store.list().total, 2);
  service.capture({ kind: 'source-sync', data: { ...data, civitaiSync: { ...data.civitaiSync, enabled: false, status: 'disabled' } } });
  assert.ok(service.store.list().items.some(i => i.status === 'canceled'));
  service.capture({ kind: 'source-sync', data });
  service.capture({ kind: 'source-sync', data: { ...data, civitaiSync: { ...data.civitaiSync, total: 0, completed: 0, status: 'complete' } } });
  assert.equal(service.store.list().counts.active, 0);
});

test('cached Civitai checks during a local rescan do not create new sync attempts', async t => {
  const { value: service } = await fixture(t, true);
  const data = { id: 'cached-models', name: 'Models', civitaiSync: { enabled: true, status: 'complete', total: 10, completed: 10, pending: 0, failed: 0, matched: 8, noMatch: 2, cached: 10, updatedAt: '2026-09-24T12:00:00Z' } };
  service.capture({ kind: 'source-sync', imported: true, data });
  for (const status of ['waiting', 'queued', 'complete']) service.capture({ kind: 'source-sync', data: { ...data, civitaiSync: { ...data.civitaiSync, status } } });
  assert.equal(service.store.list({ view: 'history' }).total, 1);
  assert.equal(service.store.list().counts.active, 0);
  assert.equal(service.store.list().total, 0);
  service.capture({ kind: 'source-sync', data: { ...data, civitaiSync: { ...data.civitaiSync, status: 'queued', total: 11, pending: 1 } } });
  assert.equal(service.store.list({ view: 'history' }).total, 2);
  assert.equal(service.store.list().counts.active, 1);
});

test('successful folder sync retry retires only its superseded attention and preserves failure history across restart', async t => {
  const f = await fixture(t, true); let service = f.value;
  const emit = (id, values, issues = []) => service.capture({ kind: 'source-sync', issues, data: {
    id, name: id, civitaiSync: { enabled: true, total: 2, completed: 2, pending: 0, failed: 1, matched: 1, noMatch: 0, previewFailed: 0, error: 'Old hash lookup failed.', status: 'error', updatedAt: '2026-09-25T12:00:00Z', ...values },
  } });
  const first = emit('retried-folder', {}, [{ file: 'one.safetensors', error: 'Exact failure evidence.' }]);
  const other = emit('other-folder', {});
  service.store.record(record('unrelated-scan', 'failed', { detail: { sourceId: 'retried-folder', sourceKind: 'models', errors: [{ message: 'Local folder scan failed.' }] } }));
  const historical = service.store.read(first.id);
  const running = { status: 'running', completed: 1, pending: 1, failed: 0, error: '' };
  emit('retried-folder', running);
  assert.equal(service.store.read(first.id).dismissedAt, null, 'The earlier failure stays visible while retry is unresolved');
  assert.equal(service.store.read(first.id).controls[0].body.action, 'retry');
  const retryFailure = emit('retried-folder', { matched: 0, noMatch: 0, failed: 2 });
  assert.equal(retryFailure.status, 'failed');
  assert.equal(service.store.read(first.id).dismissedAt, null, 'Another failed attempt cannot clear prior attention');
  emit('retried-folder', running);
  service = await f.reopen();
  const completed = emit('retried-folder', { status: 'complete', failed: 0, matched: 1, noMatch: 1, error: '' });
  assert.equal(completed.status, 'complete', 'A no-public-match outcome is a successful synchronization');
  for (const id of [first.id, retryFailure.id]) {
    const saved = service.store.read(id);
    assert.ok(saved.dismissedAt);
    assert.deepEqual(saved.controls, []);
    assert.equal(saved.detail.resolvedByActivityId, completed.id);
    assert.match(saved.detail.messageEn, /completed without failures/);
  }
  const preserved = service.store.read(first.id);
  assert.equal(preserved.status, 'partial');
  assert.equal(preserved.createdAt, historical.createdAt);
  assert.equal(preserved.finishedAt, historical.finishedAt);
  assert.deepEqual(preserved.detail.errors, historical.detail.errors);
  assert.equal(service.store.read(other.id).dismissedAt, null);
  assert.equal(service.store.read(other.id).controls[0].body.action, 'retry');
  assert.equal(service.store.read('unrelated-scan').dismissedAt, null);
  assert.equal(service.store.list({ status: 'attention' }).total, 2);
  const historyCount = service.store.list({ view: 'history' }).total;
  service = await f.reopen(); emit('retried-folder', { status: 'complete', failed: 0, matched: 1, noMatch: 1, error: '' });
  assert.equal(service.store.list({ status: 'attention' }).total, 2);
  assert.equal(service.store.list({ view: 'history' }).total, historyCount);
  assert.deepEqual(service.store.read(first.id).detail.errors, historical.detail.errors);
});

test('canceling a retry or retaining preview failures does not retire earlier folder attention', async t => {
  const { value: service } = await fixture(t, true);
  const data = { id: 'still-unresolved', name: 'Models', civitaiSync: { enabled: true, total: 1, completed: 1, pending: 0, failed: 1, previewFailed: 0, status: 'error', error: 'Metadata failed.' } };
  const first = service.capture({ kind: 'source-sync', data });
  const emit = values => service.capture({ kind: 'source-sync', data: { ...data, civitaiSync: { ...data.civitaiSync, ...values } } });
  emit({ status: 'running', completed: 0, pending: 1, failed: 0, error: '' });
  emit({ status: 'disabled', enabled: false });
  assert.equal(service.store.read(first.id).dismissedAt, null);
  emit({ status: 'running', completed: 0, pending: 1, failed: 0, error: '' });
  emit({ status: 'complete', failed: 0, previewFailed: 1, error: '' });
  assert.equal(service.store.read(first.id).dismissedAt, null);
  assert.equal(service.store.read(first.id).controls[0].body.action, 'retry');
});

test('Gallery imports its last completed scan before startup overwrites progress, once per folder', async t => {
  const { createGalleryService } = await import('../backend/gallery.mjs');
  const f = await fixture(t, true), galleryData = join(f.dataDir, 'gallery-data'), folder = join(f.dataDir, 'originals');
  await mkdir(folder);
  let gallery = await createGalleryService({ dataDir: galleryData });
  const source = await gallery.addSource(folder, { watch: false });
  await gallery.waitForPreparation();
  const previous = gallery.listSources()[0].progress;
  assert.equal(previous.status, 'complete');
  await gallery.close();
  for (let i = 0; i < 2; i++) {
    gallery = await createGalleryService({ dataDir: galleryData, onActivity: event => f.value.capture(event) });
    await gallery.waitForPreparation();
    const records = f.value.store.list({ view: 'history' }).items;
    assert.equal(records.length, 1);
    assert.equal(records[0].startedAt, previous.startedAt);
    assert.equal(f.value.store.read(records[0].id).detail.sourceId, source.id);
    await gallery.close();
  }
});

test('Comfy details show the environment and updated package names from retained receipts', async t => {
  const { value: service } = await fixture(t, true);
  service.capture({ kind: 'comfy-job', data: { id: 'nodes', environmentId: 'technical-id', environmentName: 'My Comfy', kind: 'nodes-update', status: 'complete', sourceRecovery: [{ path: 'X:\\Comfy\\custom_nodes\\ExampleNode' }], startedAt: '2026-09-25T12:00:00Z' } });
  const detail = service.store.read(service.store.list().items[0].id).detail;
  assert.ok(detail.facts.some(f => f.labelEn === 'Environment' && f.value === 'My Comfy'));
  assert.ok(detail.facts.some(f => f.labelEn === 'Packages' && f.value === 'ExampleNode'));
  assert.equal(detail.environmentId, 'technical-id');
});

test('file rollback is a failed operation, scan totals count files once, and unchanged watcher scans remain quiet', async t => {
  const { value: service } = await fixture(t, true);
  service.capture({ kind: 'model-operation', data: { id: 'rollback', action: 'move', status: 'rolled_back', files: [{ from: 'X:/one', to: 'Y:/one' }], error: 'Move rolled back', createdAt: '2026-09-25T12:00:00Z' } });
  assert.equal(service.store.list().items[0].status, 'failed');
  const event = scan('2026-09-25T12:00:00Z');
  event.data.progress.thumbnails = { total: 10, completed: 5, failed: 0 };
  event.data.progress.search = { total: 10, completed: 4, failed: 0 };
  service.capture(event);
  assert.equal(service.store.list().items.find(i => i.action === 'scan').progress.total, 10);
  event.data.progress.startedAt = '2026-09-25T12:01:00Z'; event.data.progress.trigger = 'watch';
  for (const stage of ['metadata', 'thumbnails', 'search']) event.data.progress[stage].completed = 10;
  service.capture(event);
  event.data.progress.status = 'complete'; service.capture(event);
  assert.equal(service.store.list({ view: 'history' }).total, 2);
});

test('resuming a folder replaces its previous paused task and startup preparation remains visible until complete', async t => {
  const { value: service } = await fixture(t, true);
  service.capture(scan('2026-09-25T11:00:00Z', 'paused'));
  const event = scan('2026-09-25T12:00:00Z'); event.data.progress.trigger = 'startup';
  service.capture(event);
  assert.equal(service.store.list().items.filter(i => i.status === 'paused').length, 0);
  assert.equal(service.store.list().counts.active, 1);
  event.data.progress.metadata.completed = 10; event.data.progress.status = 'complete'; event.data.progress.phase = 'complete';
  service.capture(event);
  assert.equal(service.store.list().counts.active, 0);
});

test('initial old failures remain in Activity but do not flood Tasks; new failures and resumed work survive', async t => {
  const f = await fixture(t, true); const service = f.value;
  service.capture({ kind: 'prompt-ai', imported: true, data: { id: 'old', status: 'failed', createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-01T00:00:00Z', error: 'old failure' } });
  service.capture({ kind: 'prompt-ai', data: { id: 'new', status: 'failed', createdAt: '2026-09-25T12:00:00Z', error: 'new failure' } });
  service.capture(scan('2026-09-25T11:59:00Z'));
  assert.equal(service.store.list().total, 2);
  const reopened = await f.reopen();
  assert.equal(reopened.store.list({ view: 'history' }).total, 3);
  assert.ok(reopened.store.list().items.some(i => i.status === 'interrupted'));
  reopened.capture(scan('2026-09-25T11:59:00Z'));
  assert.ok(reopened.store.list().items.some(i => i.status === 'running'));
});

test('Saved and Studio activity retain no prompt text and do not offer unsafe generic submission retry', async t => {
  const { value: service } = await fixture(t, true);
  service.capture({ kind: 'prompt-saved', data: { id: 'saved', title: 'Title', updatedAt: 'same', action: 'saved', text: 'PRIVATE PROMPT' } });
  service.capture({ kind: 'prompt-saved', data: { id: 'saved', title: 'Title', updatedAt: 'same', action: 'updated', text: 'PRIVATE PROMPT' } });
  service.capture({ kind: 'studio', data: { id: 'draft', submissionId: 'try1', state: 'uncertain', title: 'Article', content: 'PRIVATE CONTENT', updatedAt: '2026-09-25T12:00:00Z' } });
  assert.equal(service.store.list({ view: 'history' }).total, 3);
  const studio = service.store.list().items.find(i => i.action === 'studio-submit');
  assert.equal(studio.status, 'interrupted');
  assert.equal(studio.controls.length, 0);
  assert.doesNotMatch(JSON.stringify(service.store.read(studio.id)), /PRIVATE/);
});
