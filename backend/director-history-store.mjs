import { createHash } from 'node:crypto';

const REF = '$directorProductionHistory';
const CURRENT_REF = '$directorCurrentData';
const CURRENT_FIELDS = ['materials', 'execution', 'production', 'ai'];
const CURRENT_CHUNK_BYTES = 16 * 1024;
const CURRENT_RECORD_FIELDS = new Set(['qualityReview', 'inspection', 'receipt', 'request', 'input', 'rawOutput',
  'inputArchive', 'authorityArchive', 'originalInspection', 'intentReview', 'nativePromptProjection', 'directorVerification']);
const digest = payload => createHash('sha256').update(payload).digest('hex');
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const invalid = () => Object.assign(new Error('The saved Director production history archive is missing or invalid.'),
  { statusCode: 500, code: 'director_history_archive_invalid' });
const invalidCurrent = () => Object.assign(new Error('The saved Director current-data archive is missing or invalid.'),
  { statusCode: 500, code: 'director_current_archive_invalid' });
function currentRecord(payload, hash) {
  if (typeof payload !== 'string' || digest(payload) !== hash) throw invalidCurrent();
  try { return JSON.parse(payload); } catch { throw invalidCurrent(); }
}
function reference(value, key, projectId, error) {
  const ref = value[key];
  if (Object.keys(value).length !== 1 || !plain(ref) || Object.keys(ref).length !== 3
    || ref.version !== 1 || ref.projectId !== projectId || !/^[a-f0-9]{64}$/u.test(ref.digest || '')) throw error();
  return ref;
}

// No DDL or writes. Legacy rows need no current-data table. Encoded blobs are
// opaque original JSON, including literal reserved keys in human/native data.
export function createDirectorProductionHistoryArchiveReader(db) {
  let getHistory, getCurrent;
  function hydrate(project, { includeHistory = true, currentDataFormat = 0 } = {}) {
    if (![0, 1].includes(currentDataFormat)) throw invalidCurrent();
    if (typeof project?.id !== 'string' || !project.id) throw invalid();
    const projectId = project.id, result = { ...project };
    if (currentDataFormat === 1) {
      const values = new Map();
      const decode = value => {
        if (plain(value) && Object.hasOwn(value, CURRENT_REF)) {
          const ref = reference(value, CURRENT_REF, projectId, invalidCurrent);
          if (!values.has(ref.digest)) {
            try { getCurrent ||= db.prepare('SELECT payload FROM director_current_data WHERE project_id=? AND digest=?'); }
            catch { throw invalidCurrent(); }
            values.set(ref.digest, currentRecord(getCurrent.get(projectId, ref.digest)?.payload, ref.digest));
          }
          // JSON occurrences stay independent, even when their content shares
          // one cached SELECT/hash/parse. Opaque chunks are not decoded again.
          return structuredClone(values.get(ref.digest));
        }
        if (Array.isArray(value)) return value.map(decode);
        if (plain(value)) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, decode(child)]));
        return value;
      };
      for (const key of CURRENT_FIELDS) if (Object.hasOwn(result, key)) result[key] = decode(result[key]);
    }
    if (includeHistory && Array.isArray(project.productionHistory)) result.productionHistory = project.productionHistory.map(item => {
      if (!plain(item) || !Object.hasOwn(item, REF)) return item;
      const ref = reference(item, REF, projectId, invalid);
      try { getHistory ||= db.prepare('SELECT payload FROM director_production_history WHERE project_id=? AND digest=?'); }
      catch { throw invalid(); }
      const payload = getHistory.get(projectId, ref.digest)?.payload;
      if (typeof payload !== 'string' || digest(payload) !== ref.digest) throw invalid();
      let value; try { value = JSON.parse(payload); } catch { throw invalid(); }
      if (!plain(value) || Object.hasOwn(value, REF)) throw invalid();
      return value;
    });
    return result;
  }
  function select(project, selection, { currentDataFormat = 0 } = {}) {
    if (![0, 1].includes(currentDataFormat)) throw invalidCurrent();
    if (typeof project?.id !== 'string' || !project.id) throw invalid();
    const validate = shape => {
      if (shape === true) return;
      if (Array.isArray(shape) && shape.length === 1) return validate(shape[0]);
      if (plain(shape)) { for (const child of Object.values(shape)) validate(child); return; }
      throw new TypeError('Provide a Director archive selection of keys, true subtrees or single-item array shapes.');
    };
    if (!plain(selection)) throw new TypeError('Provide a Director project selection of keys.');
    validate(selection);
    // Values are cached only during this read. Another call must re-observe and
    // verify the stored payload; it must not trust an earlier successful read.
    const projectId = project.id, currentValues = new Map(), historyValues = new Map();
    const current = value => {
      const ref = reference(value, CURRENT_REF, projectId, invalidCurrent);
      if (!currentValues.has(ref.digest)) {
        try { getCurrent ||= db.prepare('SELECT payload FROM director_current_data WHERE project_id=? AND digest=?'); }
        catch { throw invalidCurrent(); }
        currentValues.set(ref.digest, currentRecord(getCurrent.get(projectId, ref.digest)?.payload, ref.digest));
      }
      return currentValues.get(ref.digest);
    };
    const history = value => {
      const ref = reference(value, REF, projectId, invalid);
      if (!historyValues.has(ref.digest)) {
        try { getHistory ||= db.prepare('SELECT payload FROM director_production_history WHERE project_id=? AND digest=?'); }
        catch { throw invalid(); }
        const payload = getHistory.get(projectId, ref.digest)?.payload;
        if (typeof payload !== 'string' || digest(payload) !== ref.digest) throw invalid();
        let record; try { record = JSON.parse(payload); } catch { throw invalid(); }
        if (!plain(record) || Object.hasOwn(record, REF)) throw invalid();
        historyValues.set(ref.digest, record);
      }
      return historyValues.get(ref.digest);
    };
    const pick = (value, shape, encodedCurrent = false, encodedHistory = false) => {
      if (encodedCurrent && plain(value) && Object.hasOwn(value, CURRENT_REF)) {
        // An archive chunk is opaque original JSON. Its literal reserved keys
        // must not be decoded a second time, even for a deeper selection.
        value = current(value); encodedCurrent = false;
      } else if (encodedHistory && plain(value) && Object.hasOwn(value, REF)) {
        value = history(value); encodedHistory = false;
      }
      if (shape === true) {
        if (Array.isArray(value)) return value.map(child => pick(child, true, encodedCurrent, encodedHistory));
        if (plain(value)) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, pick(child, true, encodedCurrent)]));
        return structuredClone(value);
      }
      if (Array.isArray(shape)) return Array.isArray(value)
        ? value.map(child => pick(child, shape[0], encodedCurrent, encodedHistory)) : structuredClone(value);
      if (!plain(value)) return structuredClone(value);
      return Object.fromEntries(Object.entries(shape).filter(([key]) => Object.hasOwn(value, key))
        .map(([key, child]) => [key, pick(value[key], child, encodedCurrent)]));
    };
    return Object.fromEntries(Object.entries(selection).filter(([key]) => Object.hasOwn(project, key))
      .map(([key, shape]) => [key, pick(project[key], shape,
        currentDataFormat === 1 && CURRENT_FIELDS.includes(key), key === 'productionHistory' && Array.isArray(project[key]))]));
  }
  return { hydrate, select };
}

// Only immutable past production records are externalized. Consumers receive
// their original JSON before any ownership, fingerprint or approval checks.
export function createDirectorProductionHistoryArchive(db) {
  db.exec('CREATE TABLE IF NOT EXISTS director_production_history (project_id TEXT NOT NULL, digest TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(project_id,digest));');
  db.exec('CREATE TABLE IF NOT EXISTS director_current_data (project_id TEXT NOT NULL, digest TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(project_id,digest));');
  if (!db.prepare('PRAGMA table_info(director_projects)').all().some(column => column.name === 'current_data_format'))
    db.exec('ALTER TABLE director_projects ADD COLUMN current_data_format INTEGER NOT NULL DEFAULT 0');
  const reader = createDirectorProductionHistoryArchiveReader(db);
  const get = db.prepare('SELECT payload FROM director_production_history WHERE project_id=? AND digest=?');
  const insert = db.prepare('INSERT INTO director_production_history(project_id,digest,payload) VALUES(?,?,?)');
  const getCurrent = db.prepare('SELECT payload FROM director_current_data WHERE project_id=? AND digest=?');
  const insertCurrent = db.prepare('INSERT INTO director_current_data(project_id,digest,payload) VALUES(?,?,?)');
  const owner = project => {
    if (typeof project?.id !== 'string' || !project.id) throw invalid();
    return project.id;
  };
  function record(payload, hash) {
    if (typeof payload !== 'string' || digest(payload) !== hash) throw invalid();
    let value;
    try { value = JSON.parse(payload); } catch { throw invalid(); }
    if (!plain(value) || Object.hasOwn(value, REF)) throw invalid();
    return value;
  }
  function prepare(project) {
    const projectId = owner(project), receipts = new Map(), currentReceipts = new Map(), archived = { ...project };
    if (Array.isArray(project.productionHistory)) archived.productionHistory = project.productionHistory.map(item => {
      if (!plain(item) || Object.hasOwn(item, REF)) throw invalid();
      const payload = JSON.stringify(item), hash = digest(payload);
      record(payload, hash);
      receipts.set(hash, { projectId, digest: hash, payload });
      return { [REF]: { version: 1, projectId, digest: hash } };
    });
    const chunk = value => {
      const payload = JSON.stringify(value), hash = digest(payload);
      currentRecord(payload, hash);
      currentReceipts.set(hash, { projectId, digest: hash, payload });
      return { value: { [CURRENT_REF]: { version: 1, projectId, digest: hash } }, encoded: true };
    };
    const encode = (value, key) => {
      // Even a tiny literal marker is opaque. This escape is one hop, and does
      // not reject or interpret source-owned unknown/native JSON properties.
      if (plain(value) && Object.hasOwn(value, CURRENT_REF)) return chunk(value);
      // Stable evidence/receipt records are atomic JSON, before their smaller
      // children. Splitting one child first must not strand the rest of a large
      // repeated request or QA inline. Mutable domain roots are not records.
      if (CURRENT_RECORD_FIELDS.has(key) && Buffer.byteLength(JSON.stringify(value)) >= CURRENT_CHUNK_BYTES) return chunk(value);
      let encoded = false, next = value;
      if (Array.isArray(value)) next = value.map(child => { const packed = encode(child); encoded ||= packed.encoded; return packed.value; });
      else if (plain(value)) next = Object.fromEntries(Object.entries(value).map(([key, child]) => {
        const packed = encode(child, key); encoded ||= packed.encoded; return [key, packed.value];
      }));
      // Parents containing encoded children remain inline, so blob payloads
      // never contain app-created references or form a recursive archive DAG.
      if (!encoded && Buffer.byteLength(JSON.stringify(value)) >= CURRENT_CHUNK_BYTES) return chunk(value);
      return { value: next, encoded };
    };
    for (const key of CURRENT_FIELDS) if (Object.hasOwn(project, key) && project[key] !== undefined)
      archived[key] = encode(JSON.parse(JSON.stringify(project[key]))).value;
    return { projectId, payload: JSON.stringify(archived), receipts: [...receipts.values()],
      currentReceipts: [...currentReceipts.values()], currentDataFormat: currentReceipts.size ? 1 : 0 };
  }
  function commit(prepared, writeProject) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const receipt of prepared.receipts) {
        record(receipt.payload, receipt.digest);
        const previous = get.get(receipt.projectId, receipt.digest);
        if (previous) {
          record(previous.payload, receipt.digest);
          if (previous.payload !== receipt.payload) throw invalid();
        } else insert.run(receipt.projectId, receipt.digest, receipt.payload);
      }
      for (const receipt of prepared.currentReceipts) {
        if (receipt.projectId !== prepared.projectId) throw invalidCurrent();
        currentRecord(receipt.payload, receipt.digest);
        const previous = getCurrent.get(receipt.projectId, receipt.digest);
        if (previous) {
          currentRecord(previous.payload, receipt.digest);
          if (previous.payload !== receipt.payload) throw invalidCurrent();
        } else insertCurrent.run(receipt.projectId, receipt.digest, receipt.payload);
      }
      const result = writeProject(prepared.payload);
      if (result && typeof result.then === 'function') throw new TypeError('Director history and project commits must be synchronous.');
      if (![0, 1].includes(prepared.currentDataFormat)) throw invalidCurrent();
      const updated = db.prepare('UPDATE director_projects SET current_data_format=? WHERE id=? AND payload=?')
        .run(prepared.currentDataFormat, prepared.projectId, prepared.payload);
      if (updated.changes !== 1) throw invalidCurrent();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return { hydrate: reader.hydrate, select: reader.select, prepare, commit };
}
