import fs from 'node:fs/promises';
import path from 'node:path';
import { VOICE_MODEL_DEFINITIONS, voiceModelFiles, voiceModelFileRole, classifyVoiceModelFile } from './voice-model-catalog.mjs';

const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const inside = (root, filename) => { const relative = path.relative(key(root), key(filename)); return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)); };
const absolute = value => typeof value === 'string' && path.isAbsolute(value) && !value.includes('\0');

// Package cards are a read-only projection. Individual model rows remain the
// identities used for hashes, provenance and existing file operations.
export function createVoiceModelAssets({ library, getInventory = async () => ({}) } = {}) {
  async function list() {
    let inventory = {}, inspectionError = '';
    try { inventory = await getInventory() || {}; } catch (error) { inspectionError = error.message || 'Voice model inspection is unavailable.'; }
    for (const definition of VOICE_MODEL_DEFINITIONS) {
      const state = inventory.ttsModels?.find(item => item.modelId === definition.modelId) || inventory[definition.kind] || (definition.kind === 'asr' ? inventory.stt : null);
      if (state?.modelId !== definition.modelId || state.modelReady !== true) continue;
      if (absolute(state.modelPath)) library.classifyVoicePackage?.({ modelId: definition.modelId, packagePath: state.modelPath });
      for (const location of state.locations || []) if (location.compatible === true && absolute(location.modelPath)) library.classifyVoicePackage?.({ modelId: definition.modelId, packagePath: location.modelPath });
    }
    const indexed = [];
    let offset = 0;
    while (true) {
      const page = library.listModels({ domain: 'voice', scope: 'all', offset, limit: 500, view: 'summary' });
      indexed.push(...page.items); offset += page.items.length;
      if (!page.items.length || offset >= page.total) break;
    }
    const sources = library.listSources();
    const items = [];
    for (const definition of VOICE_MODEL_DEFINITIONS) {
      const observed = inventory.ttsModels?.find(item => item.modelId === definition.modelId) || inventory[definition.kind] || (definition.kind === 'asr' ? inventory.stt : null);
      const state = observed?.modelId === definition.modelId ? observed : null;
      const candidates = new Map();
      const add = (filename, retained = false) => {
        if (!absolute(filename)) return;
        const resolved = path.resolve(filename), previous = candidates.get(key(resolved));
        candidates.set(key(resolved), { path: resolved, retained: retained || previous?.retained || false });
      };
      for (const item of indexed) if (item.voicePackage?.modelId === definition.modelId) add(item.voicePackage.path, true);
      if (state?.modelReady && absolute(state.modelPath)) add(state.modelPath, true);
      for (const location of state?.locations || []) if (absolute(location.modelPath)) add(location.modelPath, true);
      // A Hub publication may so far contain only config/tokenizer files, which
      // are not generic model-file rows. Check exact known paths under registered
      // roots, without scanning arbitrary directories or opening model weights.
      for (const source of sources) {
        const classified = classifyVoiceModelFile(path.join(source.path, 'config.json'));
        if (classified?.modelId === definition.modelId) add(classified.packagePath);
        add(path.join(source.path, definition.directory));
        add(path.join(source.path, definition.role, definition.directory));
      }
      const locations = [];
      for (const candidate of candidates.values()) {
        const files = [];
        let directoryPresent = false;
        try { const info = await fs.lstat(candidate.path); directoryPresent = info.isDirectory() && !info.isSymbolicLink() && key(await fs.realpath(candidate.path)) === key(candidate.path); } catch {}
        for (const relativePath of voiceModelFiles(definition.kind)) {
          const filename = path.join(candidate.path, ...relativePath.split('/'));
          let present = false, sizeBytes = 0;
          if (directoryPresent) try {
            const info = await fs.lstat(filename);
            present = info.isFile() && !info.isSymbolicLink() && info.size > 0 && inside(candidate.path, await fs.realpath(filename));
            if (present) sizeBytes = info.size;
          } catch {}
          const record = indexed.find(item => key(item.path) === key(filename));
          files.push({ path: relativePath, role: voiceModelFileRole(relativePath), present, sizeBytes, ...(record ? {assetId: record.id, availability: record.availability} : {}) });
        }
        const presentCount = files.filter(file => file.present).length;
        if (!candidate.retained && !presentCount) continue;
        const compatible = state?.modelReady === true && ((absolute(state.modelPath) && key(state.modelPath) === key(candidate.path)) || (state.locations || []).some(location => absolute(location.modelPath) && key(location.modelPath) === key(candidate.path) && location.compatible === true));
        const runtimeReady = state?.runtimeReady === true, modelReady = compatible && presentCount === files.length;
        const reason = inspectionError || (!presentCount ? 'The local model files are missing.' : !modelReady ? 'Download the complete model in Model Hub.' : !runtimeReady ? state?.reason || 'Set up the local Voice runtime.' : '');
        locations.push({ path: candidate.path, ready: modelReady && runtimeReady && state?.ready === true, modelReady, runtimeReady, requiredCount: files.length, presentCount, sizeBytes: files.reduce((total, file) => total + file.sizeBytes, 0), reason, files });
      }
      if (!locations.length) continue;
      locations.sort((a, b) => Number(b.ready) - Number(a.ready) || Number(b.modelReady) - Number(a.modelReady) || b.presentCount - a.presentCount || a.path.localeCompare(b.path));
      const selected = locations.find(location => absolute(state?.modelPath) && key(location.path) === key(state.modelPath)) || locations[0];
      items.push({ id: definition.modelId, modelId: definition.modelId, bundleId: definition.bundleId, label: definition.label, role: definition.role, path: selected.path, ready: selected.ready, modelReady: selected.modelReady, runtimeReady: selected.runtimeReady, requiredCount: selected.requiredCount, presentCount: selected.presentCount, sizeBytes: selected.sizeBytes, reason: selected.reason, files: selected.files, locations });
    }
    return { items, total: items.length };
  }
  return { list };
}
