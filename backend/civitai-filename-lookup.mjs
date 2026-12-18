import { MODEL_EXTENSION_PATTERN } from './metadata.mjs';
// Filename lookup is discovery evidence, never a hash match. Results and retry
// windows are shared across images; provider metadata stays in its own cache.
const role = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const family = value => ({checkpoint:'base',checkpoints:'base',diffusion:'base',diffusionmodel:'base',unet:'base',lora:'lora',locon:'lora',lycoris:'lora',loha:'lora',model:'model'})[role(value)] || '';
const keyText = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const leaf = value => String(value || '').split(/[\\/]/).at(-1).trim();
const validId = value => Number.isSafeInteger(value) && value > 0;
const compatible = (wanted, actual) => actual && actual !== 'model' && (wanted === 'model' || wanted === actual);
const interrupted = () => Object.assign(new Error('Filename lookup was cancelled.'), {statusCode:499});

function identity(reference) {
  if (!reference || typeof reference.name !== 'string' || !reference.name.trim() || reference.name.length > 512 || /[\p{C}]/u.test(reference.name))return null;
  if (['hash','air','url','versionId','modelId','fileId'].some(field => reference[field] != null && reference[field] !== '') || (Array.isArray(reference.hashes) ? reference.hashes.length : reference.hashes && Object.keys(reference.hashes).length))return null;
  const kind = family(reference.kind), name = leaf(reference.name), extension = name.match(MODEL_EXTENSION_PATTERN)?.[0] || '', stem = name.replace(MODEL_EXTENSION_PATTERN, '').trim();
  if (!kind || !stem || ['.','..'].includes(stem))return null;
  return {key:kind + ':' + keyText(name), kind, name, stem, extension, nameKey:keyText(name), stemKey:keyText(stem), reference:{kind:reference.kind, name:reference.name}};
}

export function filenameSearchQueries(name) {
  const stem = leaf(name).replace(MODEL_EXTENSION_PATTERN, '');
  const full = stem.replace(/[_\-.()[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim();
  const terms = stem.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.()[\]{}]+/g, ' ').split(/\s+/).filter(Boolean);
  const stripped = [...terms];
  while (stripped.length && (/^(?:v\d[\w.]*|fp(?:16|32|8)|bf16|pruned|emaonly)$/i.test(stripped.at(-1)) || /^\d+$/.test(stripped.at(-1)) && /^(v|ver|version)$/i.test(stripped.at(-2) || ''))) {
    const wasNumber = /^\d+$/.test(stripped.pop());
    if (wasNumber)stripped.pop();
  }
  const meaningful = [...stripped].filter(term => term.length >= 3 && !/^\d+$/.test(term) && !/^(model|lora|checkpoint|safetensors|diffusion)$/i.test(term)).sort((a,b) => b.length - a.length);
  return [...new Map([full, stripped.join(' '), meaningful[0]].filter(Boolean).map(query => [keyText(query), query])).values()].slice(0,3);
}

function safeError(error) {
  if (error?.statusCode === 429)return 'Civitai is rate limiting requests. Filename lookup will be available again later.';
  if ([401,403].includes(error?.statusCode))return 'Civitai refused the lookup. Check the API key and model access.';
  return 'Civitai filename lookup could not be completed. Retry later or search manually.';
}

export function createCivitaiFilenameLookup({db, client, getVersions, storeVersion, onChange = () => {}, isBusy = () => false, clock = Date.now,
  negativeTtlMs = 24 * 60 * 60 * 1000, errorTtlMs = 60 * 1000, rateLimitMs = 60 * 1000, busyPollMs = 500, maxPages = 2, maxQueries = 3} = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS civitai_filename_lookups(
    lookup_key TEXT PRIMARY KEY,kind TEXT NOT NULL,name TEXT NOT NULL,status TEXT NOT NULL,
    model_id INTEGER,version_id INTEGER,file_id INTEGER,checked_at INTEGER,retry_at INTEGER,error TEXT);
    CREATE TABLE IF NOT EXISTS civitai_filename_lookup_state(state_key TEXT PRIMARY KEY,value INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS civitai_filename_choices(lookup_key TEXT PRIMARY KEY,choice TEXT NOT NULL,version_id INTEGER NOT NULL,file_id INTEGER NOT NULL,chosen_at INTEGER NOT NULL);
    UPDATE civitai_filename_lookups SET status='idle',retry_at=NULL WHERE status IN ('queued','searching');`);
  const readChoice = db.prepare('SELECT * FROM civitai_filename_choices WHERE lookup_key=?');
  // The same rule for a file of the same name in the user's own library: a name is
  // not the file's identity, so the user's answer is what makes it the model.
  db.exec('CREATE TABLE IF NOT EXISTS local_filename_choices(lookup_key TEXT PRIMARY KEY,model_id TEXT NOT NULL,choice TEXT NOT NULL,chosen_at INTEGER NOT NULL)');
  // An answer says "this file name is (or is not) that model of my library", whatever kind word or folder the picture wrote.
  let localChoices = null;
  const localKey = (reference, modelId) => {const stem = reference && typeof reference.name === 'string' && reference.name.length <= 512 ? keyText(leaf(reference.name).replace(MODEL_EXTENSION_PATTERN,'')) : '';return stem && typeof modelId === 'string' && modelId ? stem + '|' + modelId : '';};
  const localMap = () => localChoices || (localChoices = new Map(db.prepare('SELECT * FROM local_filename_choices').all().map(row => [row.lookup_key,{modelId:row.model_id,choice:row.choice,chosenAt:row.chosen_at}])));
  function localAnswer(reference, modelId) {const key = localKey(reference,modelId);return key ? localMap().get(key) || null : null;}
  const localAnswers = () => [...localMap().values()];
  function localAnswersFor(reference) {const stem = localKey(reference,'-').slice(0,-1);return stem ? [...localMap()].filter(([key]) => key.startsWith(stem)).map(([,value]) => value) : [];}
  function chooseLocal(reference, modelId, choice) {
    const key = localKey(reference,modelId);
    if (!key)throw Object.assign(new Error('There is no file-name match to answer for this model.'), {statusCode:409});
    if (choice === 'clear')db.prepare('DELETE FROM local_filename_choices WHERE lookup_key=?').run(key);
    else if (['confirmed','refused'].includes(choice))db.prepare('INSERT INTO local_filename_choices VALUES(?,?,?,?) ON CONFLICT(lookup_key) DO UPDATE SET model_id=excluded.model_id,choice=excluded.choice,chosen_at=excluded.chosen_at').run(key,modelId,choice,clock());
    else throw Object.assign(new Error('Answer with confirmed, refused or clear.'), {statusCode:400});
    localChoices = null;
    try {onChange(reference,{status:'local-choice'});}catch { /* A listener cannot break the answer. */ }
    return localAnswer(reference,modelId);
  }
  const read = db.prepare('SELECT * FROM civitai_filename_lookups WHERE lookup_key=?');
  const put = db.prepare(`INSERT INTO civitai_filename_lookups VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(lookup_key) DO UPDATE SET kind=excluded.kind,name=excluded.name,status=excluded.status,model_id=excluded.model_id,version_id=excluded.version_id,file_id=excluded.file_id,checked_at=excluded.checked_at,retry_at=excluded.retry_at,error=excluded.error`);
  const queue = new Map(), waiters = new Set();
  let catalog = null, closed = false, timer = null, running = null, controller = null;
  let pauseUntil = Number(db.prepare("SELECT value FROM civitai_filename_lookup_state WHERE state_key='rate_limit_until'").get()?.value) || 0;
  const invalidateCatalog = () => {catalog = null;};
  const dto = row => ({key:row.lookup_key,basis:'filename',status:row.status,...(row.status === 'matched' ? {modelId:row.model_id,versionId:row.version_id,fileId:row.file_id} : {}),...(row.checked_at != null ? {checkedAt:row.checked_at} : {}),...(row.retry_at != null ? {retryAt:row.retry_at} : {}),...(row.error ? {error:row.error} : {})});
  function persist(ref, result) {
    if (closed)return result;
    put.run(ref.key,ref.kind,ref.name,result.status,result.modelId || null,result.versionId || null,result.fileId || null,result.checkedAt ?? null,result.retryAt ?? null,result.error || null);
    return {key:ref.key,basis:'filename',...result};
  }
  function fileMatches(ref, version, file) {
    return validId(version.id) && validId(version.modelId) && validId(file.id) && compatible(ref.kind,family(version.type)) && (!file.type || role(file.type) === 'model') &&
      MODEL_EXTENSION_PATTERN.test(leaf(file.name)) && (ref.extension ? keyText(leaf(file.name)) === ref.nameKey : keyText(leaf(file.name).replace(MODEL_EXTENSION_PATTERN,'')) === ref.stemKey);
  }
  function candidate(version, file) {return {modelId:version.modelId,versionId:version.id,fileId:file.id};}
  function cached(ref) {
    if (!catalog) {
      const versions = getVersions?.() || [];
      const index = new Map();
      for (const version of versions instanceof Map ? versions.values() : versions) {
        const kind = family(version.type);
        if (!kind || kind === 'model')continue;
        for (const file of version.files || []) {
          const name = leaf(file.name);
          if (!validId(version.id) || !validId(version.modelId) || !validId(file.id) || !MODEL_EXTENSION_PATTERN.test(name) || file.type && role(file.type) !== 'model')continue;
          for (const familyKey of [kind,'model'])for (const nameKey of [keyText(name),keyText(name.replace(MODEL_EXTENSION_PATTERN,''))]) {
            const indexKey = familyKey + ':' + nameKey;
            if (!index.has(indexKey))index.set(indexKey,new Map());
            index.get(indexKey).set(`${version.modelId}:${version.id}:${file.id}`,candidate(version,file));
          }
        }
      }
      catalog = index;
    }
    return [...(catalog.get(ref.kind + ':' + ref.nameKey)?.values() || [])];
  }
  // A file of the same name is a guess about what made the picture, not proof.
  // It counts as the model only after the user says it is; a refusal is kept too.
  function inspect(reference) {
    const state = found(reference);
    if (state.status !== 'matched')return state;
    const choice = readChoice.get(state.key), same = choice && choice.version_id === state.versionId && choice.file_id === state.fileId;
    if (same && choice.choice === 'refused')return {key:state.key,status:'refused',basis:'filename',modelId:state.modelId,versionId:state.versionId,fileId:state.fileId};
    return {...state,confirmed:!!(same && choice.choice === 'confirmed')};
  }
  function choose(reference, choice) {
    const ref = identity(reference), state = ref ? found(reference) : null;
    if (!ref || state.status !== 'matched')throw Object.assign(new Error('There is no file-name match to answer for this model.'), {statusCode:409});
    if (choice === 'clear')db.prepare('DELETE FROM civitai_filename_choices WHERE lookup_key=?').run(ref.key);
    else if (['confirmed','refused'].includes(choice))db.prepare('INSERT INTO civitai_filename_choices VALUES(?,?,?,?,?) ON CONFLICT(lookup_key) DO UPDATE SET choice=excluded.choice,version_id=excluded.version_id,file_id=excluded.file_id,chosen_at=excluded.chosen_at').run(ref.key,choice,state.versionId,state.fileId,clock());
    else throw Object.assign(new Error('Answer with confirmed, refused or clear.'), {statusCode:400});
    const result = inspect(reference);
    try {onChange(reference,result);}catch { /* A listener cannot break the answer. */ }
    return result;
  }
  function found(reference) {
    const ref = identity(reference);
    if (!ref)return {status:'unsupported',basis:'filename'};
    if (closed)return {key:ref.key,status:'idle',basis:'filename'};
    const matches = cached(ref), row = read.get(ref.key), fresh = row && row.retry_at > clock();
    if (matches.length > 1)return {key:ref.key,status:'ambiguous',basis:'filename'};
    // An incomplete or ambiguous provider search must not become a match just
    // because only one of its candidates happened to enter the local cache.
    if (row && ['ambiguous','incomplete'].includes(row.status))return fresh ? dto(row) : {key:ref.key,status:'idle',basis:'filename',checkedAt:row.checked_at};
    if (matches.length === 1)return {key:ref.key,status:'matched',basis:'filename',...matches[0]};
    if (row && (['queued','searching'].includes(row.status) || fresh))return dto(row);
    return {key:ref.key,status:'idle',basis:'filename',...(row?.checked_at != null ? {checkedAt:row.checked_at} : {})};
  }
  function settle() {
    if (running || queue.size || timer)return;
    for (const resolve of waiters)resolve();
    waiters.clear();
  }
  function schedule(delay = 0) {
    if (closed || running || timer || !queue.size) {settle();return;}
    timer = setTimeout(() => {timer = null; void pump();},Math.max(0,delay));
    if (!waiters.size)timer.unref?.();
  }
  // The client is normally abortable. Racing its promise also prevents a
  // misbehaving transport from holding shutdown or writing after DB close.
  async function call(fn, signal) {
    if (signal.aborted)throw interrupted();
    let stop;
    const aborted = new Promise((_,reject) => {stop = () => reject(interrupted());signal.addEventListener('abort',stop,{once:true});});
    try {return await Promise.race([Promise.resolve().then(fn),aborted]);}
    finally {signal.removeEventListener('abort',stop);}
  }
  async function search(ref, signal) {
    const queries = filenameSearchQueries(ref.name).slice(0,Math.min(3,Math.max(1,maxQueries)));
    // Base models and LoRA-family resources have provider type aliases. An
    // exact filename/kind check is safer than filtering out Diffusion/LoCon.
    const type = undefined;
    const candidates = new Map();
    async function collect(query) {
      let cursor = null;
      const seen = new Set();
      for (let page = 0;page < Math.min(2,Math.max(1,maxPages));page++) {
        const result = await call(() => client.search({q:query,type,limit:20,...(cursor ? {cursor} : {})},{signal}),signal);
        if (closed || signal.aborted)throw interrupted();
        const versions = result.versions || (result.items || []).flatMap(item => item.versions || []);
        for (const version of versions)for (const file of version.files || [])if (fileMatches(ref,version,file))candidates.set(`${version.modelId}:${version.id}:${file.id}`,{...candidate(version,file),name:file.name});
        const next = result.nextCursor;
        if (!next)return true;
        if (seen.has(String(next)) || String(next) === String(cursor))return false;
        seen.add(String(next));cursor = next;
      }
      return false;
    }
    let complete = await collect(queries[0]);
    // Broaden only a completed primary miss. Every broader result is still
    // checked against the original exact filename, not the search query.
    if (complete && candidates.size === 0)for (const query of queries.slice(1)) {
      if (!await collect(query))complete = false;
    }
    const checkedAt = clock(), retryAt = checkedAt + negativeTtlMs;
    if (!complete)return {status:'incomplete',checkedAt,retryAt};
    if (candidates.size > 1)return {status:'ambiguous',checkedAt,retryAt};
    if (!candidates.size)return {status:'not-found',checkedAt,retryAt};
    const found = [...candidates.values()][0];
    const version = await call(() => client.version(found.versionId,{signal}),signal);
    if (closed || signal.aborted)throw interrupted();
    const file = (version.files || []).find(file => file.id === found.fileId);
    if (version.id !== found.versionId || version.modelId !== found.modelId || !file || !fileMatches(ref,version,file))return {status:'not-found',checkedAt:clock(),retryAt:clock() + negativeTtlMs};
    await storeVersion(version);
    if (closed || signal.aborted)throw interrupted();
    invalidateCatalog();
    return {status:'matched',...candidate(version,file),checkedAt:clock()};
  }
  async function pump() {
    if (closed || running)return;
    if (isBusy() || pauseUntil > clock()) {schedule(Math.max(busyPollMs,pauseUntil - clock()));return;}
    const entry = queue.entries().next().value;
    if (!entry) {settle();return;}
    const [key, ref] = entry;queue.delete(key);
    controller = new AbortController();
    persist(ref,{status:'searching'});
    running = (async () => {
      let result;
      try {result = await search(ref,controller.signal);}
      catch (error) {
        if (closed || controller.signal.aborted)return;
        const checkedAt = clock();
        if (error?.statusCode === 404)result = {status:'not-found',checkedAt,retryAt:checkedAt + negativeTtlMs};
        else {
          const delay = error?.statusCode === 429 ? Math.max(rateLimitMs,Math.min(24 * 60 * 60 * 1000,Number(error.retryAfterMs) || 0)) : errorTtlMs;
          if (error?.statusCode === 429) {
            pauseUntil = checkedAt + delay;
            db.prepare("INSERT INTO civitai_filename_lookup_state VALUES('rate_limit_until',?) ON CONFLICT(state_key) DO UPDATE SET value=excluded.value").run(pauseUntil);
          }
          result = {status:'error',checkedAt,retryAt:checkedAt + delay,error:safeError(error)};
        }
      }
      if (!closed && result) {
        const saved = persist(ref,result);
        try {onChange(ref.reference,saved);}catch { /* A listener cannot break the shared queue. */ }
      }
    })();
    try {await running;}finally {running = null;controller = null;schedule();settle();}
  }
  function request(reference,{force = false} = {}) {
    const ref = identity(reference), state = inspect(reference);
    if (!ref || closed || ['matched','refused'].includes(state.status) || ['queued','searching'].includes(state.status) || !force && state.status !== 'idle')return state;
    queue.set(ref.key,ref);
    const result = persist(ref,{status:'queued'});
    schedule();
    return result;
  }
  async function close() {
    closed = true;
    if (timer) {clearTimeout(timer);timer = null;}
    queue.clear();controller?.abort();
    if (running)await running;
    settle();
  }
  async function waitForIdle() {
    if (!running && !queue.size && !timer)return;
    // A caller explicitly waiting (tests/shutdown) keeps the scheduled worker
    // alive; ordinary background timers never keep a local server alive alone.
    timer?.ref?.();
    await new Promise(resolve => waiters.add(resolve));
  }
  return {inspect,request,choose,localAnswer,localAnswers,localAnswersFor,chooseLocal,invalidateCatalog,waitForIdle,close};
}
