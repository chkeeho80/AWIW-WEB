import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceProgress, isSourceRunning, civitaiSourceProgress, isCivitaiSourceRunning, renderSourceProgress, renderAssetProgress, createCivitaiProgressDismissal, finishedCivitaiProgressKey, createLocalProgressDismissal, finishedLocalProgressKey } from '../src/asset-progress.js';
import { setLocale } from '../src/i18n.js';

test('discovery never invents a total or reports visited non-assets as indexed files', () => {
  setLocale('en');
  const source = { id: 'source', name: '<Pictures>', status: 'scanning', scan: { visited: 40000, count: 8200 } };
  const progress = sourceProgress(source), html = renderSourceProgress(source);
  assert.equal(progress.total, null); assert.equal(progress.discovered, 8200); assert.equal(progress.indexed, 0);
  assert.equal(isSourceRunning(source), true);
  assert.match(html, /8,200 found/); assert.match(html, /Total is still being discovered/);
  assert.match(html, /<progress  aria-label="Discovering files"/); assert.doesNotMatch(html, /40000|40,000|max="8200"/);
  assert.match(html, /&lt;Pictures&gt;/); assert.doesNotMatch(html, /<Pictures>/);
});

test('metadata and thumbnail preparation progress are separate from a completed file index', () => {
  setLocale('en');
  const source = { id: 'source', status: 'ready', name: 'Library', progress: { status: 'running', phase: 'preparing', discovered: 40000, total: 40000, indexed: 40000, unchanged: 12000, added: 28000, metadata: { completed: 12500, total: 40000, failed: 3 }, thumbnails: { completed: 18000, total: 40000, failed: 1 }, current: '<current.png>' } };
  const html = renderSourceProgress(source);
  assert.equal(isSourceRunning(source), true, 'Preparation keeps polling after index status becomes ready');
  for (const text of ['File index', '40,000 / 40,000', 'Metadata', '12,503 / 40,000', '3 failed', 'Thumbnails', '18,001 / 40,000', '12,000 unchanged', '28,000 added']) assert.ok(html.includes(text), text);
  assert.match(html, /max="40000" value="12503"/); assert.match(html, /&lt;current.png&gt;/);
  const paused = { ...source, progress: { ...source.progress, status: 'paused' } };
  assert.equal(isSourceRunning(paused), false); assert.match(renderAssetProgress([paused]), /Library update paused/);
  assert.match(renderAssetProgress([paused]), /1 folder<\/span>/); assert.doesNotMatch(renderAssetProgress([paused]), /1 folders/);
  assert.equal(renderAssetProgress([{ ...source, progress: { ...source.progress, status: 'complete', phase: 'complete', metadata: { completed: 40000, total: 40000 }, thumbnails: { completed: 40000, total: 40000 } } }]), '');
});

test('aggregate progress keeps an unknown total until every running source has finished discovery', () => {
  setLocale('en');
  const sources = [
    { id: 'one', progress: { status: 'running', phase: 'preparing', discovered: 5, indexed: 5, total: 5, metadata: { completed: 4, total: 5, failed: 0 } } },
    { id: 'two', progress: { status: 'running', phase: 'discovering', discovered: 8, indexed: 3, total: null, metadata: { completed: 1, total: null, failed: 0 } } },
  ];
  const html = renderAssetProgress(sources, { actions: '<button>Details</button>' });
  assert.match(html, /13 found/); assert.match(html, /2 folders/); assert.match(html, /5 prepared · total unknown/); assert.doesNotMatch(html, /max="5"/);
  assert.match(html, /<button>Details<\/button>/);
  setLocale('ko'); const translated = renderAssetProgress(sources); assert.match(translated, /라이브러리 갱신 중/); assert.match(translated, /13개 발견/); assert.doesNotMatch(translated, /assetProgress\./); setLocale('en');
});

test('Gallery search preparation is an optional fourth stage with honest totals and failures', () => {
  setLocale('en');
  const gallery={id:'gallery',progress:{status:'running',phase:'preparing',indexed:100,total:100,metadata:{completed:90,total:100},thumbnails:{completed:100,total:100},search:{completed:76,total:100,failed:2}}};
  const html=renderSourceProgress(gallery);
  assert.equal((html.match(/<progress /g)||[]).length,4);assert.match(html,/Search preparation/);assert.match(html,/78 \/ 100/);assert.match(html,/2 failed/);
  assert.match(html,/max="100" value="78" aria-label="Search preparation"/);
  const discovery={id:'new',progress:{status:'running',phase:'discovering',indexed:0,total:null,search:{completed:0,total:null,failed:0}}};
  const aggregate=renderAssetProgress([gallery,discovery]);
  assert.match(aggregate,/<progress  aria-label="Search preparation"/);assert.doesNotMatch(aggregate,/aria-label="Search preparation" aria-valuetext="76 \/ 100"/);
  const model={id:'model',progress:{status:'running',phase:'preparing',indexed:2,total:2,metadata:{completed:2,total:2},thumbnails:{completed:1,total:2}}};
  assert.doesNotMatch(renderSourceProgress(model),/Search preparation/);
  const failed={...gallery,progress:{...gallery.progress,status:'error',phase:'complete'}};
  assert.match(renderAssetProgress([failed]),/Library update needs attention/);assert.match(renderSourceProgress(failed),/2 failed/);
  const complete={...gallery,progress:{...gallery.progress,status:'complete',phase:'complete',search:{completed:100,total:100,failed:0}}};
  assert.match(renderSourceProgress(complete),/100 \/ 100/);assert.equal(renderAssetProgress([complete]),'');
  setLocale('ko');assert.match(renderSourceProgress(gallery),/검색 준비/);assert.doesNotMatch(renderSourceProgress(gallery),/assetProgress\./);setLocale('en');
});

test('related asset preparation continues after scans complete and prevents premature dismissal',()=>{
 setLocale('en');const gallery={id:'gallery',progress:{status:'complete',phase:'complete',total:100,indexed:100,relations:{total:100,completed:60,failed:2,pending:38}}};
 assert.equal(isSourceRunning(gallery),true);assert.equal(sourceProgress(gallery).phase,'preparing');assert.equal(finishedLocalProgressKey([gallery]),null);
 const html=renderAssetProgress([gallery]);assert.match(html,/Updating your library/);assert.match(html,/Related assets/);assert.match(html,/max="100" value="62" aria-label="Related assets"/);assert.match(html,/2 failed/);
 const paused={...gallery,progress:{...gallery.progress,status:'paused'}};assert.equal(isSourceRunning(paused),false);assert.match(renderSourceProgress(paused),/Paused/);
 Object.assign(gallery.progress.relations,{completed:98,pending:0});assert.equal(isSourceRunning(gallery),false);assert.ok(finishedLocalProgressKey([gallery]));assert.match(renderAssetProgress([gallery]),/Library update complete/);
 const key=finishedLocalProgressKey([gallery]);Object.assign(gallery.progress.relations,{completed:99,failed:1});assert.notEqual(finishedLocalProgressKey([gallery]),key);
 setLocale('ko');assert.match(renderSourceProgress(gallery),/관련 자산 연결/);assert.doesNotMatch(renderSourceProgress(gallery),/assetProgress\./);setLocale('en');
});

test('Civitai progress is independent of completed local scans and reports processed failures only once', () => {
  setLocale('en');
  const source = { id: 'models', name: 'Models', status: 'ready', progress: { status: 'complete', phase: 'complete', total: 10, indexed: 10 }, civitaiSync: { enabled: true, status: 'running', phase: 'metadata', current: '<model.safetensors>', total: 10, completed: 7, failed: 2, pending: 3, matched: 3, noMatch: 2, cached: 1 } };
  assert.equal(isSourceRunning(source), false); assert.equal(isCivitaiSourceRunning(source), true);
  const html = renderSourceProgress(source);
  assert.match(html, /Civitai sync/); assert.match(html, /Looking up metadata/); assert.match(html, /7 \/ 10/); assert.match(html, /max="10" value="7" aria-label="Models processed"/);
  assert.doesNotMatch(html, /value="9" aria-label="Models processed"/);
  for (const text of ['3 matched', '2 with no public match', '1 reused from cache', '3 pending', '2 failed', '&lt;model.safetensors&gt;']) assert.ok(html.includes(text), text);
  const aggregate = renderAssetProgress([source]); assert.match(aggregate, /Syncing with Civitai/); assert.doesNotMatch(aggregate, /Updating your library/);
});

test('Civitai hash bytes, waiting retry, pauses, and preview failures retain distinct states', () => {
  setLocale('en');
  const source = { id: 'models', civitaiSync: { enabled: true, status: 'running', phase: 'hashing', total: 2, completed: 0, pending: 2, bytesDone: 1048576, bytesTotal: 2097152 } };
  assert.match(renderSourceProgress(source), /1 MB \/ 2 MB/); assert.match(renderSourceProgress(source), /max="2097152" value="1048576"/);
  source.civitaiSync = { ...source.civitaiSync, status: 'waiting', phase: 'waiting', retryAt: '2026-09-23T12:00:00Z', error: 'Rate limited' };
  assert.match(renderAssetProgress([source]), /Civitai sync waiting/); assert.match(renderSourceProgress(source), /Next retry:/); assert.match(renderSourceProgress(source), /Rate limited/);
  assert.doesNotMatch(renderSourceProgress(source), /1 MB \/ 2 MB/);
  source.civitaiSync.status = 'paused'; assert.equal(isCivitaiSourceRunning(source), false); assert.match(renderAssetProgress([source]), /Civitai sync paused/);
  Object.assign(source.civitaiSync, { status: 'error', phase: 'thumbnail', completed: 2, matched: 2, failed: 1, previewFailed: 1, pending: 0 });
  assert.match(renderSourceProgress(source), /Civitai sync needs attention/); assert.match(renderSourceProgress(source), /2 matched/); assert.match(renderSourceProgress(source), /1 previews failed/);
});

test('Tasks progress envelopes include remote state while disabled and completed sync do not keep the active banner open', () => {
  setLocale('en');
  const remote = { enabled: true, status: 'running', phase: 'thumbnail', total: 2, completed: 1, pending: 1 };
  const source = { id: 'models', progress: { status: 'complete', phase: 'complete', total: 2, indexed: 2, civitaiSync: remote } };
  assert.equal(civitaiSourceProgress(source).status, 'running'); assert.match(renderSourceProgress(source), /Saving preview/);
  remote.status = 'complete'; remote.completed = 2; remote.pending = 0; assert.match(renderSourceProgress(source), /Civitai sync complete/); assert.equal(renderAssetProgress([source]), '');
  remote.status = 'disabled'; remote.enabled = false; assert.doesNotMatch(renderSourceProgress(source), /data-civitai/); assert.equal(renderAssetProgress([source]), '');
  remote.status = 'running'; remote.enabled = true; setLocale('ko'); const translated = renderSourceProgress(source); assert.match(translated, /Civitai 동기화 중/); assert.match(translated, /미리보기 저장 중/); assert.doesNotMatch(translated, /assetProgress\./); setLocale('en');
});

test('aggregate Civitai progress explains a retry wait without changing completed or pending counts', () => {
  setLocale('en');
  const retryAt = '2026-09-22T12:36:00.404Z', error = 'Civitai could not be reached. The request will retry.';
  const sources = Array.from({ length: 6 }, (_, id) => ({ id: String(id), civitaiSync: { enabled: true, status: 'waiting', total: 97, completed: 0, pending: 97, failed: 0, retryAt, error } }));
  const html = renderAssetProgress(sources);
  assert.match(html, /0 \/ 582/); assert.match(html, /582 pending/); assert.match(html, /Civitai sync waiting to retry/); assert.match(html, /6 folders waiting to retry/);
  assert.match(html, /Waiting for an automatic retry/); assert.match(html, /Next retry:/); assert.ok(html.includes(new Date(retryAt).toLocaleString('en-US')));
  assert.equal(html.split(error).length - 1, 1, 'Repeated folder connection errors should have one readable summary');
  assert.doesNotMatch(html, /6 failed|582 failed|Syncing with Civitai/);
  sources[0].civitaiSync.retryAt = '2026-09-22T12:35:00Z'; assert.ok(renderAssetProgress(sources).includes(new Date('2026-09-22T12:35:00Z').toLocaleString('en-US')));
  setLocale('ko'); assert.match(renderAssetProgress(sources), /폴더 6개 재시도 대기/); setLocale('en');
});

test('aggregate Civitai progress retains completed folders and the one active file hash', () => {
  setLocale('en');
  const sources = [
    { id: 'done', civitaiSync: { enabled: true, status: 'complete', total: 1, completed: 1, pending: 0, matched: 1 } },
    { id: 'active', civitaiSync: { enabled: true, status: 'running', phase: 'hashing', current: '<large-model.safetensors>', bytesDone: 1073741824, bytesTotal: 8589934592, total: 581, completed: 0, pending: 581 } },
    { id: 'disabled', civitaiSync: { enabled: false, status: 'disabled', total: 999, completed: 999 } },
  ];
  let html = renderAssetProgress(sources);
  assert.match(html, /1 \/ 582/); assert.match(html, /581 pending/); assert.match(html, /1 matched/); assert.match(html, /1 folder<\/span>/);
  assert.match(html, /Computing SHA-256/); assert.match(html, /1 GB \/ 8 GB/); assert.match(html, /&lt;large-model.safetensors&gt;/); assert.doesNotMatch(html, /999/);
  sources[0].civitaiSync = { enabled: true, status: 'running', phase: 'hashing', current: 'second.safetensors', bytesDone: 1, bytesTotal: 2, total: 1, completed: 0, pending: 1 };
  html = renderAssetProgress(sources); assert.match(html, /0 \/ 582/); assert.doesNotMatch(html, /large-model|second.safetensors|1 GB \/ 8 GB/);
});

const finishedSync = () => [
  { id: 'done', civitaiSync: { enabled: true, status: 'complete', total: 500, completed: 500, matched: 490, noMatch: 10, pending: 0 } },
  { id: 'failed', civitaiSync: { enabled: true, status: 'error', total: 82, completed: 82, matched: 73, noMatch: 8, failed: 1, pending: 0, error: 'One model could not be synced' } },
];

test('finished sync errors offer dismissal while folder details and local work remain available', () => {
  setLocale('en');
  const sources = finishedSync(), options = { actions: '<button>Folder status</button>', dismissRemoteAction: '<button>Close summary</button>' };
  const html = renderAssetProgress(sources, options);
  assert.match(html, /582 \/ 582/); assert.match(html, /Close summary/); assert.match(html, /Sync has finished/);
  assert.equal(renderAssetProgress(sources, { ...options, remoteDismissed: true }), '');
  assert.match(renderSourceProgress(sources[1]), /1 failed/); assert.match(renderSourceProgress(sources[1]), /One model could not be synced/);
  sources[0].progress = { status: 'running', phase: 'discovering', total: null, discovered: 1 };
  const hidden = renderAssetProgress(sources, { ...options, remoteDismissed: true });
  assert.match(hidden, /Updating your library/); assert.doesNotMatch(hidden, /asset-progress-remote-banner/);
  setLocale('ko'); assert.match(renderAssetProgress(sources, options), /이 요약을 닫아도 폴더 상태/); setLocale('en');
});

test('incomplete, paused, queued and retrying syncs cannot be dismissed even alongside finished errors', () => {
  const sources = finishedSync(), options = { remoteDismissed: true, dismissRemoteAction: '<button>Close summary</button>' };
  for (const state of [
    { status: 'running' }, { status: 'queued' }, { status: 'waiting', retryAt: '2026-09-23T12:00:00Z' }, { status: 'paused' },
    { status: 'error', pending: 1 }, { status: 'error', completed: 499 }, { status: 'error', total: null },
  ]) {
    sources[0].civitaiSync = { enabled: true, status: 'complete', total: 500, completed: 500, pending: 0, ...state };
    assert.equal(finishedCivitaiProgressKey(sources), null);
    const html = renderAssetProgress(sources, options);
    assert.match(html, /asset-progress-remote-banner/); assert.doesNotMatch(html, /Close summary/);
  }
});

test('dismissal survives source order, polls and reloads but reopens on changed results or new work', () => {
  const saved = new Map(), getStorage = () => ({ getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) });
  const sources = finishedSync();
  const first = createCivitaiProgressDismissal({ getStorage });
  assert.equal(first.dismiss(sources), true); first.observe(sources.toReversed()); assert.equal(first.isDismissed(sources), true);
  const reloaded = createCivitaiProgressDismissal({ getStorage });
  assert.equal(reloaded.isDismissed([]), false, 'An empty initial render must not erase storage');
  reloaded.observe([]); reloaded.observe([{ id: 'done' }, { id: 'failed' }]);
  reloaded.observe(sources); assert.equal(reloaded.isDismissed(sources), true);
  sources[0].civitaiSync.cached = 490; sources[1].civitaiSync.updatedAt = '2026-09-27T08:00:00Z';
  reloaded.observe(sources); assert.equal(reloaded.isDismissed(sources), true, 'Cache bookkeeping and observation times are not new results');
  sources[1].civitaiSync.error = 'A different failure'; reloaded.observe(sources); assert.equal(reloaded.isDismissed(sources), false); assert.equal(saved.size, 0);
  assert.equal(reloaded.dismiss(sources), true);
  sources[0].civitaiSync.status = 'running'; reloaded.observe(sources); assert.equal(saved.size, 0);
  sources[0].civitaiSync.status = 'complete'; assert.equal(reloaded.isDismissed(sources), false, 'The same result after a new run needs acknowledgment again');
  reloaded.dismiss(sources); sources[1].civitaiSync.failureRevision = '2026-09-22T12:00:00.001Z'; reloaded.observe(sources);
  assert.equal(reloaded.isDismissed(sources), false, 'A fast failure between polls must resurface even if the summary counts and error text are unchanged');
  reloaded.dismiss(sources); sources[0].progress = { status: 'running' }; reloaded.observe(sources);
  assert.equal(reloaded.isDismissed(sources), true, 'An unrelated local folder check must not reopen an unchanged remote result');
});

test('dismissal still works in memory when browser storage is unavailable', () => {
  const sources = finishedSync(), unavailable = () => { throw new Error('Storage unavailable'); }, dismissed = createCivitaiProgressDismissal({ getStorage: unavailable, getSessionStorage: unavailable });
  assert.equal(dismissed.dismiss(sources), true); dismissed.observe(sources); assert.equal(dismissed.isDismissed(sources), true);
  dismissed.clear(); assert.equal(dismissed.isDismissed(sources), false);
});

test('an existing session acknowledgment migrates to durable storage without reopening for cache reuse', () => {
  const key = 'awiw.models.dismissed-civitai-summary.v1', local = new Map(), session = new Map();
  const storage = values => ({ getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) });
  const sources = finishedSync();
  const legacy = JSON.parse(finishedCivitaiProgressKey(sources)).map(entry => [...entry.slice(0, 7), 0, ...entry.slice(7)]);
  session.set(key, JSON.stringify(legacy));
  const options = { getStorage: () => storage(local), getSessionStorage: () => storage(session) };
  const migrated = createCivitaiProgressDismissal(options);
  assert.equal(migrated.isDismissed(sources), true);
  assert.equal(local.get(key), finishedCivitaiProgressKey(sources));
  session.clear();
  sources[0].civitaiSync.cached = 490;
  const newBrowserSession = createCivitaiProgressDismissal(options);
  newBrowserSession.observe(sources);
  assert.equal(newBrowserSession.isDismissed(sources), true);
  sources[1].civitaiSync.failureRevision = 'new-failure';
  newBrowserSession.observe(sources);
  assert.equal(newBrowserSession.isDismissed(sources), false);
  assert.equal(local.size, 0); assert.equal(session.size, 0);
});

const finishedLocal = () => [
  { id: 'done', progress: { status: 'complete', phase: 'complete', startedAt: '2026-09-23T06:00:00Z', total: 10, indexed: 10, metadata: { completed: 10, total: 10 }, thumbnails: { completed: 10, total: 10 }, search: { completed: 10, total: 10 } } },
  { id: 'issues', name: 'Pictures', progress: { status: 'error', phase: 'complete', startedAt: '2026-09-23T06:00:00Z', total: 90, indexed: 90, metadata: { completed: 89, total: 90, failed: 1 }, thumbnails: { completed: 88, total: 90, skipped: 2 }, search: { completed: 90, total: 90 }, error: 'One image could not be read' } },
];

test('local completed issues have truthful totals, neutral completion and dismissal without erasing folder details', () => {
  setLocale('en');
  const sources = finishedLocal(), options = { actions: '<button>Manage folders</button>', dismissLocalAction: '<button>Close summary</button>' };
  const html = renderAssetProgress(sources, options);
  assert.match(html, /Library update complete/); assert.doesNotMatch(html, /Library update needs attention/);
  assert.equal((html.match(/<span>100 \/ 100/g) || []).length, 4, 'Terminal failures and skips count as processed, not successful');
  assert.match(html, /1 failed/); assert.match(html, /2 skipped/); assert.match(html, /value="100" aria-label="Thumbnails"/);
  assert.match(html, /aria-valuetext="100 \/ 100 · 2 skipped"/);
  assert.match(html, /Close summary/); assert.match(html, /Review skipped or failed items in Manage folders/);
  assert.equal(renderAssetProgress(sources, { ...options, localDismissed: true }), '');
  const details = renderSourceProgress(sources[1]);
  for (const text of ['Complete', '1 failed', '2 skipped', 'One image could not be read']) assert.ok(details.includes(text), text);
  setLocale('ko');
  const korean = renderAssetProgress(sources, options);
  assert.match(korean, /라이브러리 갱신 완료/); assert.match(korean, /2개 건너뜀/); assert.match(korean, /기록은 유지됩니다/);
  assert.doesNotMatch(korean, /assetProgress\./); setLocale('en');
});

test('skipped-only preparation is complete, while clean local completion hides automatically', () => {
  const sources = finishedLocal();
  Object.assign(sources[1].progress, { status: 'complete', error: '', metadata: { completed: 90, total: 90 } });
  const skipped = renderAssetProgress(sources, { dismissLocalAction: '<button>Close summary</button>' });
  assert.match(skipped, /Library update complete/); assert.match(skipped, /2 skipped/); assert.doesNotMatch(skipped, /\d failed/);
  assert.match(skipped, /Close summary/);
  sources[1].progress.thumbnails = { completed: 90, total: 90 };
  assert.equal(renderAssetProgress(sources), '');
});

test('unfinished local work cannot be dismissed alongside completed issues', () => {
  const options = { localDismissed: true, dismissLocalAction: '<button>Close summary</button>' };
  for (const state of [
    { status: 'running' }, { status: 'paused' }, { phase: 'preparing' }, { phase: 'discovering' },
    { status: 'error', indexed: 9 }, { status: 'error', total: null },
    { metadata: { completed: 9, total: 10 } }, { thumbnails: { completed: 0, total: null } },
    { search: { completed: 8, failed: 1, total: 10 } },
  ]) {
    const sources = finishedLocal(); Object.assign(sources[0].progress, state);
    assert.equal(finishedLocalProgressKey(sources), null, JSON.stringify(state));
    const html = renderAssetProgress(sources, options);
    assert.match(html, /asset-progress-local-banner/); assert.doesNotMatch(html, /Close summary/);
    const dismissal = createLocalProgressDismissal({ getStorage: () => null });
    assert.equal(dismissal.dismiss(sources), false);
  }
});

test('local acknowledgment survives order, polls and reloads but a new scan or changed outcome resurfaces', () => {
  const saved = new Map(), getStorage = () => ({ getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) });
  const sources = finishedLocal(), first = createLocalProgressDismissal({ getStorage });
  assert.equal(first.dismiss(sources), true);
  sources[1].progress.updatedAt = '2026-09-23T07:00:00Z'; sources[1].progress.current = 'Last file.png';
  first.observe(sources.toReversed()); assert.equal(first.isDismissed(sources), true, 'Poll timestamps and source order are not new outcomes');
  const reloaded = createLocalProgressDismissal({ getStorage });
  assert.equal(reloaded.isDismissed([]), false); reloaded.observe(sources); assert.equal(reloaded.isDismissed(sources), true);
  sources[1].progress.startedAt = '2026-09-23T08:00:00Z'; reloaded.observe(sources); assert.equal(reloaded.isDismissed(sources), false, 'A scan that finishes between polls is a new result');
  reloaded.dismiss(sources); sources[1].progress.error = 'A changed reason'; reloaded.observe(sources); assert.equal(reloaded.isDismissed(sources), false);
  reloaded.dismiss(sources); sources[1].progress.thumbnails = { completed: 89, total: 90, skipped: 1 }; reloaded.observe(sources); assert.equal(reloaded.isDismissed(sources), false);
  reloaded.dismiss(sources); sources[0].progress.status = 'running'; reloaded.observe(sources); assert.equal(saved.size, 0);
  sources[0].progress.status = 'complete'; assert.equal(reloaded.isDismissed(sources), false);
});

test('local and remote completion acknowledgment are independent and storage can be unavailable', () => {
  setLocale('en');
  const sources = finishedLocal(); sources[0].civitaiSync = finishedSync()[1].civitaiSync;
  const options = { dismissLocalAction: '<button>Close local</button>', dismissRemoteAction: '<button>Close remote</button>' };
  const localHidden = renderAssetProgress(sources, { ...options, localDismissed: true });
  assert.doesNotMatch(localHidden, /asset-progress-local-banner|Close local/); assert.match(localHidden, /asset-progress-remote-banner|Close remote/);
  const remoteHidden = renderAssetProgress(sources, { ...options, remoteDismissed: true });
  assert.match(remoteHidden, /asset-progress-local-banner|Close local/); assert.doesNotMatch(remoteHidden, /asset-progress-remote-banner|Close remote/);
  const dismissal = createLocalProgressDismissal({ getStorage() { throw new Error('Storage blocked'); } });
  assert.equal(dismissal.dismiss(sources), true); dismissal.observe(sources); assert.equal(dismissal.isDismissed(sources), true);
  sources[0].civitaiSync.status = 'running'; dismissal.observe(sources); assert.equal(dismissal.isDismissed(sources), true);
  dismissal.clear(); assert.equal(dismissal.isDismissed(sources), false);
});

test('separate libraries use separate local acknowledgment storage keys', () => {
  const saved = new Map(), getStorage = () => ({ getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) });
  const sources = finishedLocal(), gallery = createLocalProgressDismissal({ getStorage }), models = createLocalProgressDismissal({ storageKey: 'awiw.models.dismissed-local-summary.v1', getStorage });
  gallery.dismiss(sources); assert.equal(models.isDismissed(sources), false); models.dismiss(sources);
  assert.equal(saved.size, 2); gallery.clear(); assert.equal(models.isDismissed(sources), true);
});
