import { mkdir, lstat, realpath, readdir, readFile, writeFile, copyFile, link, unlink, constants } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, resolve, relative, isAbsolute, sep, dirname, basename } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { comfyEnvironmentIdentity } from './comfy-environment-identity.mjs';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { strictlyInsidePath as inside, pathKey as canonical } from './file-paths.mjs';
import { troubleText } from './file-trouble.mjs';
import { fail } from './app-error.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const samePath = (left, right) => canonical(left) === canonical(right);
const nodeFiles = ['ModelStudio/model_presets.json', 'SamplerStudio/sampler_presets.json', 'ResolutionStudio/presets.json'];
const nodeBases = ['user/Anythingwhatiwant', 'user/default/Anythingwhatiwant'];
const workflowBases = ['user/default/workflows', 'user/workflows'];
const modelFiles = /\.(safetensors|gguf|ckpt|pt|pth|onnx|bin|json|yaml|txt)$/i;
const configKeys = ['memory', 'manager', 'attention', 'previewMethod', 'disableSmartMemory'];
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const relativeName = value => typeof value === 'string' && value.length > 0 && value.length <= 1024
  && !isAbsolute(value) && !value.includes(':') && !value.split(/[\\/]/).some(part => !part || part === '.' || part === '..');
const signature = info => [info.dev, info.ino, info.birthtimeMs].join(':');
const fileStamp = info => [signature(info), info.size, info.mtimeMs].join(':');
const statOrNull = async path => lstat(path).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
function workflowDocument(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (Array.isArray(value.nodes)) return Array.isArray(value.links) && value.nodes.length > 0
    && value.nodes.every(node => node && typeof node.type === 'string' && ['number', 'string'].includes(typeof node.id));
  const nodes = Object.values(value);
  return nodes.length > 0 && nodes.every(node => node && typeof node === 'object' && !Array.isArray(node)
    && typeof node.class_type === 'string' && node.inputs && typeof node.inputs === 'object' && !Array.isArray(node.inputs));
}

async function safe(root, path, { missing = false } = {}) {
  root = resolve(root); path = resolve(path);
  if (!samePath(path, root) && !inside(root, path)) throw fail(400, 'The selected migration path is outside its root.');
  let current = root;
  for (const part of ['', ...relative(root, path).split(sep).filter(Boolean)]) {
    if (part) current = join(current, part);
    const info = await statOrNull(current);
    if (!info) { if (missing) return; throw fail(409, 'A migration source is missing. Review again.'); }
    if (info.isSymbolicLink() || !samePath(await realpath(current), current))
      throw fail(409, 'Linked migration paths must be registered separately.');
  }
}
async function boundedFile(root, path, { json = true, limit = 4 * 1024 * 1024 } = {}) {
  await safe(root, path); const before = await lstat(path);
  if (!before.isFile() || before.size > limit) throw fail(413, 'Migration supports configuration files up to 4 MiB.');
  const data = await readFile(path);
  await safe(root, path);
  if (data.length > limit || fileStamp(before) !== fileStamp(await lstat(path))) throw fail(409, 'Source file changed. Review again.');
  if (json) JSON.parse(data.toString('utf8'));
  return data;
}
async function walk(root, folder, extension, limit = 1000) {
  const files = [];
  async function visit(dir, depth) {
    if (depth > 12) throw fail(413, 'Migration folder nesting exceeds the supported limit.');
    await safe(root, dir);
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink()) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await visit(path, depth + 1);
      else if (entry.isFile() && extension.test(entry.name)) {
        files.push(path); if (files.length > limit) throw fail(413, 'Select a smaller migration folder.');
      }
    }
  }
  await visit(folder, 0); return files;
}
async function manifest(root, folder) {
  const files = [];
  for (const path of await walk(root, folder, modelFiles, 20000)) {
    await safe(root, path); const info = await lstat(path);
    files.push({ name: relative(folder, path).replaceAll('\\', '/'), stamp: fileStamp(info), size: info.size });
  }
  return files;
}
async function fileHash(root, path) {
  await safe(root, path); const before = await lstat(path);
  if (!before.isFile()) throw fail(409, 'A migration file is no longer an ordinary file.');
  const digest = createHash('sha256');
  for await (const data of createReadStream(path)) digest.update(data);
  await safe(root, path);
  if (fileStamp(before) !== fileStamp(await lstat(path))) throw fail(409, 'Source file changed during verification. Review again.');
  return digest.digest('hex');
}
const partialOf = (output, item) => output + '.awiw-' + item.id + '.partial';
const notMissing = error => { if (error.code !== 'ENOENT') throw error; };
function destinationSummary(value) {
  if (typeof value === 'string') return value.slice(0, 2048);
  if (value && typeof value === 'object') return Object.fromEntries(['id', 'name', 'environmentId', 'status', 'path']
    .filter(key => typeof value[key] === 'string').map(key => [key, value[key].slice(0, 2048)]));
  return null;
}

// Reviews select data, never Python environments or arbitrary custom-node code.
// A durable per-review journal precedes every side effect. Copies are exclusive
// and verified; an ambiguous native import is reconciled, never blindly repeated.
export async function createComfyEnvironmentMigration({ dataDir, getEnvironment, library,
  readPresets = async () => [], savePreset = async () => {}, saveWorkflow = async () => {},
  configureModelPaths = null,
  reconcileImport, isBusy = () => false, acquireEnvironments,
  withEnvironmentAdmission = (_lease, operation) => operation(), receiptFs }) {
  const root = resolve(dataDir), dir = join(root, 'migration'), receiptsDir = join(dir, 'receipts');
  const inflight = new Set(), canceled = new Set(), environmentLocks = new Set(), stores = new Map(); let closing = false;
  function assertRunning(reviewId) {
    if (canceled.has(reviewId)) throw Object.assign(fail(409, 'Migration canceled. Verified copies and original files were preserved.'), { code: 'migration_canceled' });
  }
  await mkdir(receiptsDir, { recursive: true }); await safe(root, receiptsDir);
  // A model copy that AWIW or the PC went off in: its unfinished file is as large as the model and of no use to anyone.
  for (const receipt of await listReceipts().catch(() => [])) if (receipt.status === 'interrupted') await dropUnfinished(receipt).catch(() => {});
  async function dropUnfinished(receipt) {
    const plan = await readPlan(receipt.reviewId);
    for (const record of receipt.items) {
      const item = record.phase === 'copying' && record.mode === 'copy' && plan.items.find(row => row.id === record.id);
      if (!item || !relativeName(item.name)) continue;
      for (const file of item.files.filter(row => relativeName(row.name))) {
        const partial = partialOf(join(root, 'model-library', 'imports', plan.id, item.name, file.name), item);
        await safe(root, partial, { missing: true }); await unlink(partial).catch(notMissing);
      }
    }
  }
  async function savePlan(plan) {
    const text = JSON.stringify(plan, null, 2);
    if (Buffer.byteLength(text) > 4 * 1024 * 1024) throw fail(413, 'Select a smaller migration folder.');
    await safe(root, dir); await writeFile(join(dir, plan.id + '.json'), text, { flag: 'wx', mode: 0o600 });
  }
  async function readPlan(id) {
    if (!uuid(id)) throw fail(400, 'Choose a migration review.');
    const plan = JSON.parse((await boundedFile(root, join(dir, id + '.json'))).toString());
    if (plan.id !== id || plan.type !== 'review' || !Array.isArray(plan.items) || plan.items.length > 1100
      || !plan.items.every(item => uuid(item.id)) || new Set(plan.items.map(item => item.id)).size !== plan.items.length)
      throw fail(409, 'The migration review is invalid. Review again.');
    return plan;
  }
  async function readReceipt(reviewId) {
    const path = join(receiptsDir, reviewId + '.json');
    if (!await statOrNull(path)) return null;
    const receipt = JSON.parse((await boundedFile(root, path)).toString());
    if (receipt.type !== 'receipt' || receipt.reviewId !== reviewId || !uuid(receipt.id) || !Array.isArray(receipt.items))
      throw fail(409, 'The migration journal is invalid. Resolve it before importing again.');
    return receipt;
  }
  async function persist(receipt) {
    const path = join(receiptsDir, receipt.reviewId + '.json');
    await safe(root, path, { missing: true }); await safe(root, path + '.tmp', { missing: true });
    if (!stores.has(receipt.reviewId)) stores.set(receipt.reviewId, createAtomicStateStore({ path, initialState: {}, ...(receiptFs ? { fs: receiptFs } : {}) }));
    receipt.updatedAt = new Date().toISOString(); await stores.get(receipt.reviewId).save(receipt);
  }
  function environments(plan) {
    const source = getEnvironment(plan.sourceEnvironmentId), target = getEnvironment(plan.targetEnvironmentId);
    if (!source?.root || !target?.root || comfyEnvironmentIdentity(source) !== plan.sourceIdentity || comfyEnvironmentIdentity(target) !== plan.targetIdentity)
      throw fail(409, 'An environment changed. Review migration again.');
    if (samePath(source.root, target.root) || inside(source.root, target.root) || inside(target.root, source.root)
      || samePath(root, source.root) || inside(source.root, root)) throw fail(409, 'Choose separate installation and AWIW data folders.');
    return { source, target };
  }
  async function readReview(reviewId) {
    const plan = await readPlan(reviewId), { source, target } = environments(plan);
    return { reviewId: plan.id, reviewDigest: hash(JSON.stringify(plan)), createdAt: plan.createdAt,
      intent: { source: { environmentId: source.id, name: source.name, root: source.root }, target: { environmentId: target.id, name: target.name, root: target.root },
        originalsPreserved: true, thirdPartyNodeCodeCopied: false,
        items: plan.items.map(item => ({ id: item.id, kind: item.kind, name: item.name, path: item.path, defaultMode: item.defaultMode,
          fileCount: Array.isArray(item.files) ? item.files.length : null,
          copyDestination: item.kind === 'models' ? join(root, 'model-library', 'imports', plan.id, item.name) : null })), warnings: [...plan.warnings] } };
  }
  function validateItem(source, item) {
    if (!['models', 'workflow', 'node-data', 'launch-preset'].includes(item.kind)) throw fail(409, 'Unknown migration item. Review again.');
    if (item.kind === 'launch-preset') {
      if (!item.config || typeof item.config !== 'object' || Object.keys(item.config).some(key => !configKeys.includes(key)
        || !['string', 'boolean', 'number'].includes(typeof item.config[key]))) throw fail(409, 'Invalid launch preset. Review again.');
      return;
    }
    if (typeof item.path !== 'string' || !inside(source.root, resolve(item.path))) throw fail(409, 'Invalid migration source. Review again.');
    if (item.kind === 'models') {
      if (!relativeName(item.name) || item.name.includes('/') || item.name.includes('\\')
        || !samePath(item.path, join(source.root, 'models', item.name)) || !Array.isArray(item.files)
        || item.files.length > 20000 || item.files.some(file => !relativeName(file.name) || !modelFiles.test(file.name))) throw fail(409, 'Invalid model folder review.');
    } else if (item.kind === 'workflow') {
      if (!relativeName(item.name) || !workflowBases.some(base => samePath(item.path, join(source.root, base, item.name)))) throw fail(409, 'Invalid workflow review.');
    } else if (!nodeFiles.includes(item.suffix) || !nodeBases.some(base => samePath(item.path, join(source.root, base, item.suffix)))) throw fail(409, 'Invalid node data review.');
  }
  async function review({ sourceEnvironmentId, targetEnvironmentId } = {}) {
    if (closing) throw fail(503, 'Migration is closing.');
    if (sourceEnvironmentId === targetEnvironmentId) throw fail(400, 'Choose two different environments.');
    const source = getEnvironment(sourceEnvironmentId), target = getEnvironment(targetEnvironmentId);
    if (!source?.root || !target?.root) throw fail(400, 'Register two local Comfy installations first.');
    const plan = { type: 'review', schemaVersion: 1, id: randomUUID(), createdAt: new Date().toISOString(),
      sourceEnvironmentId, targetEnvironmentId, sourceIdentity: comfyEnvironmentIdentity(source), targetIdentity: comfyEnvironmentIdentity(target),
      items: [], warnings: ['Original files are preserved. Linked model folders still depend on the original disk path. Python environments and third-party nodes are not copied.',
        configureModelPaths ? 'Imported model folders are connected to the selected target launch preset. A running target may need a restart.'
          : 'Model imports register assets in AWIW. The target Comfy installation needs model path configuration before using them.'] };
    environments(plan); await safe(source.root, source.root); await safe(target.root, target.root);
    const add = (kind, path, extra = {}) => {
      if (plan.items.length >= 1100) throw fail(413, 'Select a smaller migration folder.');
      plan.items.push({ id: randomUUID(), kind, path, ...extra });
    };
    const models = join(source.root, 'models');
    if ((await statOrNull(models))?.isDirectory()) {
      await safe(source.root, models);
      for (const entry of (await readdir(models, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) if (entry.isDirectory() && !entry.isSymbolicLink()) {
        const path = join(models, entry.name); await safe(source.root, path);
        add('models', path, { name: entry.name, signature: signature(await lstat(path)), files: await manifest(source.root, path), defaultMode: 'link' });
      }
    }
    for (const base of workflowBases) {
      const path = join(source.root, base); if (!(await statOrNull(path))?.isDirectory()) continue;
      for (const file of await walk(source.root, path, /\.json$/i)) {
        try {
          if (relative(path, file).split(/[\\/]/).some(part => part.startsWith('.')) || /^(?:index|workflow[_-]?index)\.json$/i.test(basename(file)))
            throw fail(409, 'Hidden or index metadata is preserved and is not a workflow.');
          const data = await boundedFile(source.root, file);
          if (!workflowDocument(JSON.parse(data.toString('utf8')))) throw fail(409, 'This JSON is not a Comfy workflow. It was preserved.');
          add('workflow', file, { name: relative(path, file), sha256: hash(data) });
        }
        catch (error) { plan.warnings.push(relative(source.root, file) + ': ' + (error instanceof SyntaxError ? 'This file could not be read as a workflow, so it is left out.' : troubleText(error))); }
      }
    }
    for (const base of nodeBases) for (const suffix of nodeFiles) {
      const path = join(source.root, base, suffix); if (!(await statOrNull(path))?.isFile()) continue;
      const data = await boundedFile(source.root, path); add('node-data', path, { name: suffix, sha256: hash(data), suffix });
    }
    for (const preset of await readPresets(sourceEnvironmentId)) if (!preset.builtin) {
      const config = Object.fromEntries(configKeys.filter(key => Object.hasOwn(preset.config || {}, key)).map(key => [key, preset.config[key]]));
      add('launch-preset', '', { name: preset.name, presetId: preset.id ?? null, config, sha256: hash(JSON.stringify(config)) });
    }
    await savePlan(plan); return structuredClone(plan);
  }
  async function copyModels(source, plan, item, record, receipt) {
    const destination = join(root, 'model-library', 'imports', plan.id, item.name);
    await safe(root, destination, { missing: true }); await mkdir(destination, { recursive: true }); await safe(root, destination);
    record.files ??= [];
    for (const file of item.files) {
      assertRunning(plan.id);
      const path = join(item.path, file.name), output = join(destination, file.name), partial = partialOf(output, item);
      await safe(source.root, path);
      if (fileStamp(await lstat(path)) !== file.stamp) throw fail(409, 'Model file changed. Review again.');
      const digest = await fileHash(source.root, path);
      await safe(root, dirname(output), { missing: true }); await mkdir(dirname(output), { recursive: true }); await safe(root, dirname(output));
      await safe(root, output, { missing: true }); await safe(root, partial, { missing: true });
      if (await statOrNull(output)) {
        if (await fileHash(root, output) !== digest) throw fail(409, 'A copied model conflicts with the source. Both files were preserved.');
      } else {
        // What an earlier, cut-off copy of this very item left is unfinished: it is copied anew.
        await unlink(partial).catch(notMissing);
        try { await copyFile(path, partial, constants.COPYFILE_EXCL); }
        catch (error) { await unlink(partial).catch(notMissing); throw error; }
        if (await fileHash(root, partial) !== digest || fileStamp(await lstat(path)) !== file.stamp)
          throw fail(409, 'A model copy failed verification. The source and partial copy were preserved.');
        await safe(root, dirname(output));
        // link is an atomic, exclusive publication. Restricted/non-NTFS hosts
        // can use an exclusive copy instead; neither can overwrite a conflict.
        try { await link(partial, output); } catch (error) {
          if (['EPERM', 'EACCES', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV'].includes(error.code)) {
            try { await copyFile(partial, output, constants.COPYFILE_EXCL); } catch (copyError) {
              if (copyError.code !== 'EEXIST' || await fileHash(root, output) !== digest) throw copyError;
            }
          } else if (error.code !== 'EEXIST' || await fileHash(root, output) !== digest) throw error;
        }
        if (await fileHash(root, output) !== digest) throw fail(409, 'A model copy failed verification. The source and partial copy were preserved.');
        await safe(root, partial); await unlink(partial);
      }
      if (await fileHash(source.root, path) !== digest || await fileHash(root, output) !== digest) throw fail(409, 'Model verification changed. Both versions were preserved.');
      const previous = record.files.find(row => row.name === file.name);
      if (!previous) record.files.push({ name: file.name, size: file.size, sha256: digest });
      else if (previous.sha256 !== digest) throw fail(409, 'A prior migration copy differs from this review.');
      await persist(receipt);
      assertRunning(plan.id);
    }
    return destination;
  }
  async function apply({ reviewId, items = [], expectedReviewDigest } = {}) {
    if (closing) throw fail(503, 'Migration is closing.');
    if (!uuid(reviewId)) throw fail(400, 'Choose a migration review.');
    if (inflight.has(reviewId)) throw fail(409, 'This migration is already running.');
    inflight.add(reviewId); let locked = [], admission, receipt;
    try {
      const plan = await readPlan(reviewId);
      if (expectedReviewDigest !== undefined && expectedReviewDigest !== hash(JSON.stringify(plan))) throw fail(409, 'The material import review changed. Review and approve its current targets again.');
      if (!Array.isArray(items) || !items.length || items.length > 1100 || items.some(selection => !selection
        || !plan.items.some(item => item.id === selection.id) || !['link', 'copy', undefined].includes(selection.mode))
        || new Set(items.map(item => item.id)).size !== items.length) throw fail(400, 'Choose unique items from this migration review.');
      const { source, target } = environments(plan);
      locked = [source.id, target.id].sort();
      if (locked.some(id => environmentLocks.has(id))) { locked = []; throw fail(409, 'Another migration is using this environment.'); }
      for (const id of locked) environmentLocks.add(id);
      if (await isBusy(source.id) || await isBusy(target.id)) throw fail(409, 'Finish active environment work before migrating.');
      admission = await acquireEnvironments?.({ sourceEnvironmentId: source.id, targetEnvironmentId: target.id, reviewId });
      for (const lease of admission?.leases || []) await lease.attachOwner?.({ kind: 'migration', id: reviewId });
      receipt = await readReceipt(reviewId) || { type: 'receipt', schemaVersion: 1, id: randomUUID(), reviewId,
        sourceEnvironmentId: source.id, targetEnvironmentId: target.id, startedAt: new Date().toISOString(), items: [], status: 'running' };
      for (const selection of items) {
        const item = plan.items.find(row => row.id === selection.id); validateItem(source, item);
        const mode = item.kind === 'models' ? selection.mode || 'link' : 'import';
        const previous = receipt.items.find(row => row.id === item.id);
        if (previous && previous.mode !== mode) throw fail(409, 'A previously imported item cannot change migration mode. Create a new review.');
      }
      receipt.status = 'running'; delete receipt.finishedAt; await persist(receipt);
      return await withEnvironmentAdmission(admission, async () => {
        for (const selection of items) {
          const item = plan.items.find(row => row.id === selection.id);
          let record = receipt.items.find(row => row.id === item.id);
          if (record?.status === 'complete') continue;
          if (!record) { record = { id: item.id, name: item.name, kind: item.kind, mode: item.kind === 'models' ? selection.mode || 'link' : 'import', status: 'running', phase: 'prepared' }; receipt.items.push(record); }
          if (['owner-started', 'reconciliation-required'].includes(record.phase)) {
            const reconciled = await reconcileImport?.({ plan: structuredClone(plan), item: structuredClone(item), receipt: structuredClone(record) });
            if (reconciled?.exists === true) { Object.assign(record, { status: 'complete', phase: 'complete', destination: destinationSummary(reconciled.destination) }); await persist(receipt); continue; }
            if (reconciled?.exists !== false || reconciled?.confirmed !== true) {
              Object.assign(record, { status: 'reconciliation-required', phase: 'reconciliation-required', error: 'The previous native import was not confirmed. Reconcile it before retrying.' }); await persist(receipt); continue;
            }
          }
          record.status = 'running'; record.phase = 'prepared'; delete record.error; await persist(receipt);
          try {
            assertRunning(plan.id); environments(plan); let destination;
            if (item.kind === 'models') {
              await safe(source.root, item.path);
              if (signature(await lstat(item.path)) !== item.signature || JSON.stringify(await manifest(source.root, item.path)) !== JSON.stringify(item.files)) throw fail(409, 'Model folder changed. Review again.');
              record.phase = 'copying'; await persist(receipt);
              destination = record.mode === 'copy' ? await copyModels(source, plan, item, record, receipt) : item.path;
              assertRunning(plan.id);
              const existing = library.listSources().find(row => samePath(row.path, destination));
              const registered = existing || await library.addSource(destination, { autoSync: false });
              await library.scanSource(registered.id); destination = registered.path;
              record.registeredSourceId = registered.id;
              record.setupNeeded = 'Configure the target Comfy model paths before generation.';
            } else if (item.kind === 'launch-preset') {
              const current = (await readPresets(source.id)).find(preset => item.presetId ? preset.id === item.presetId : preset.name === item.name);
              const config = Object.fromEntries(configKeys.filter(key => Object.hasOwn(current?.config || {}, key)).map(key => [key, current.config[key]]));
              if (!current || hash(JSON.stringify(config)) !== item.sha256) throw fail(409, 'Launch preset changed. Review again.');
              record.phase = 'owner-started'; await persist(receipt);
              destination = await savePreset(target.id, { name: item.name + ' (imported)', config: item.config, migration: { reviewId, itemId: item.id } });
            } else {
              const data = await boundedFile(source.root, item.path);
              if (hash(data) !== item.sha256) throw fail(409, 'Source file changed. Review again.');
              if (item.kind === 'workflow') {
                if (!workflowDocument(JSON.parse(data.toString('utf8')))) throw fail(409, 'The reviewed file is not a Comfy workflow.');
                record.phase = 'owner-started'; await persist(receipt);
                destination = await saveWorkflow({ name: item.name + ' (imported)', environmentId: target.id,
                  workflow: JSON.parse(data.toString('utf8')), migration: { reviewId, itemId: item.id } });
              } else {
                destination = join(root, 'node-data', item.suffix);
                await safe(root, dirname(destination), { missing: true }); await mkdir(dirname(destination), { recursive: true }); await safe(root, dirname(destination));
                await safe(root, destination, { missing: true });
                try { await writeFile(destination, data, { flag: 'wx', mode: 0o600 }); } catch (error) {
                  if (error.code !== 'EEXIST') throw error;
                  if (hash(await boundedFile(root, destination)) !== item.sha256)
                    throw fail(409, 'AWIW already has a different file. Both versions were preserved; resolve the conflict before importing.');
                }
                if (hash(await boundedFile(root, destination)) !== item.sha256) throw fail(409, 'Imported data failed verification.');
              }
            }
            Object.assign(record, { status: 'complete', phase: 'complete', destination: destinationSummary(destination) });
          } catch (error) {
            const ambiguous = record.phase === 'owner-started';
            const status = error.code === 'migration_canceled' ? 'canceled' : ambiguous ? 'reconciliation-required' : 'failed';
            Object.assign(record, { status, phase: status, error: error.message });
          }
          await persist(receipt);
          if (canceled.has(plan.id)) break;
        }
        if (configureModelPaths && !canceled.has(plan.id)) {
          const modelItems = receipt.items.filter(row => row.kind === 'models' && row.status === 'complete');
          if (modelItems.length) {
            const sources = modelItems.map(record => {
              const item = plan.items.find(row => row.id === record.id);
              if (!item || typeof record.destination !== 'string') throw fail(409, 'A migrated model folder has no verified destination.');
              validateItem(source, item);
              return { id: record.registeredSourceId || '', path: record.destination, category: item.name };
            });
            const sourceDigest = hash(JSON.stringify(sources));
            if (receipt.modelPaths?.status !== 'complete' || receipt.modelPaths.sourceDigest !== sourceDigest) {
              receipt.modelPaths = { status: 'configuring', sourceDigest, targetEnvironmentId: target.id };
              await persist(receipt);
              try {
                assertRunning(plan.id); environments(plan);
                const configured = await configureModelPaths({ targetEnvironmentId: target.id, reviewId: plan.id, sources: structuredClone(sources) });
                if (!configured || typeof configured.configPath !== 'string' || typeof configured.restartRequired !== 'boolean')
                  throw fail(502, 'The target model path connection could not be confirmed. Retry the import connection.');
                environments(plan);
                receipt.modelPaths = { status: 'complete', sourceDigest, targetEnvironmentId: target.id,
                  configPath: configured.configPath, presetId: configured.presetId || '', restartRequired: configured.restartRequired,
                  automaticRestart: false, skipped: Array.isArray(configured.skipped) ? configured.skipped : [] };
                for (const record of modelItems) delete record.setupNeeded;
              } catch (error) {
                receipt.modelPaths.status = error.code === 'migration_canceled' ? 'canceled' : 'failed'; receipt.modelPaths.error = error.message;
              }
              await persist(receipt);
            }
          }
        }
        receipt.status = canceled.has(plan.id) ? 'canceled' : receipt.items.some(row => row.status === 'reconciliation-required') ? 'reconciliation-required'
          : receipt.items.some(row => row.status !== 'complete') || receipt.modelPaths && receipt.modelPaths.status !== 'complete' ? 'partial' : 'complete';
        receipt.finishedAt = new Date().toISOString(); await persist(receipt); return structuredClone(receipt);
      });
    } finally {
      try { await admission?.release?.({ status: receipt?.status === 'complete' ? 'complete' : receipt?.status === 'canceled' ? 'canceled' : 'failed' }); }
      finally { for (const id of locked) environmentLocks.delete(id); inflight.delete(reviewId); canceled.delete(reviewId); }
    }
  }
  async function listReceipts() {
    const entries = [];
    for (const file of await readdir(receiptsDir)) if (file.endsWith('.json') && uuid(basename(file, '.json'))) {
      const receipt = await readReceipt(basename(file, '.json'));
      if (receipt.status === 'running' && !inflight.has(receipt.reviewId)) receipt.status = 'interrupted';
      entries.push(receipt);
    }
    return entries.sort((a, b) => String(b.updatedAt || b.startedAt).localeCompare(String(a.updatedAt || a.startedAt))).slice(0, 200);
  }
  async function handle({ method, path, body }) {
    const base = '/api/comfy/migration';
    const reviewed = /^\/api\/comfy\/migration\/reviews\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.exec(path);
    if (reviewed) { if (method !== 'GET') throw fail(405, 'Use GET to read the exact material import review.'); return { data: await readReview(reviewed[1]) }; }
    if (path === base + '/review' && method === 'POST') return { data: await review(body) };
    if (path === base + '/apply' && method === 'POST') return { data: await apply(body) };
    if (path === base + '/receipts' && method === 'GET') return { data: { items: await listReceipts() } };
    return null;
  }
  function reconcileExecutionOperation(operation) {
    if (operation?.consumer !== 'comfy-migration' || operation.kind !== 'environment-mutation' || !operation.groupId) return null;
    if (operation.owner && (operation.owner.kind !== 'migration' || !uuid(operation.owner.id))) return null;
    if (operation.owner ? inflight.has(operation.owner.id) : inflight.size > 0) return { status: 'running' };
    // Migration performs only owned Node/file operations. It cannot leave a
    // Python/GPU child running after this service stops or the app restarts.
    // This proof applies exclusively to our group, never prompt submissions.
    return { exists: false, confirmed: true };
  }
  function cancelExecutionOperation(operation) {
    if (reconcileExecutionOperation(operation) === null || !operation.owner) return null;
    if (!inflight.has(operation.owner.id)) return { exists: false, confirmed: true };
    canceled.add(operation.owner.id);
    // Cancellation stops between file/import boundaries. It cannot revoke an
    // in-flight owner callback; admission stays held until apply has settled.
    return { status: 'running' };
  }
  return { review, apply, listReceipts, reconcileExecutionOperation, cancelExecutionOperation, handle, close: async () => {
    closing = true; while (inflight.size) await new Promise(resolve => setTimeout(resolve, 20));
    for (const store of stores.values()) await store.flush();
  } };
}
