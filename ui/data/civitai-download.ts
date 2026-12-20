// Downloading one Civitai file: the version, the plan (where the server will save it) and the start, with the rules the old
// flow kept (src/model-download.js:18-87, 169-176). One flow object per window or screen holds the chosen destination, the
// reviewed plan, busy and the error; a newer generation (closing, another version) drops every late answer.
//   destination: a one-time folder (`folder`), a registered model folder (`sourceId`) or neither (automatic).
//   The plan must answer for the asked version and file with a path, or it is refused. A plan only starts while the
//   destination it was made for is still the chosen one ("Refresh the location"). With the location notice turned off in
//   Settings › Downloads a request starts at once without a review.
import { appRequest } from '../../shared/app-request.js';
import { isAbort } from './live.ts';
import type { CivitaiDownloadSettings, CivitaiVersion, DownloadPlan } from './civitai-types.ts';
import { readModelSources } from './download-settings.ts';
import type { ModelSource } from './settings-types.ts';
import type { ChooseFolder } from '../parts/folder-field/folder-field.ts';
import { tr } from '../parts/civitai/text.ts';

const json = { cache: 'no-store' as const };
/** The version as Civitai and the library know it (cached answer first), checked to be the one asked for. Civitai Search
 *  asks with `scope=civitai` (the version as Civitai lists it, as the old search's presence check did). */
export async function readVersion(id: number, signal?: AbortSignal, scope = ''): Promise<CivitaiVersion> {
  const answer = await appRequest(`/api/civitai/versions/${id}?cached=1${scope ? '&scope=' + scope : ''}`, { signal, ...json });
  const version: CivitaiVersion = answer?.version || answer;
  if (version?.id !== id) throw new Error(tr('versionUnverified'));
  return version;
}

export class DownloadFlow {
  version: CivitaiVersion | null = null;
  sources: ModelSource[] = [];
  sourceId = '';
  folder = '';
  settings: CivitaiDownloadSettings | null = null;
  plan: DownloadPlan | null = null;
  hideNotice = false;
  busy = false;
  /** Set while the start request is on its way: nothing may close or cancel then. */
  committing = false;
  error = '';
  #generation = 0;
  #watchers = new Set<() => void>();
  /** Calls back on every change of busy, error or plan; returns the way to stop. */
  watch(watcher: () => void) { this.#watchers.add(watcher); return () => { this.#watchers.delete(watcher); }; }
  changed() { for (const watcher of this.#watchers) watcher(); }
  #abort = new AbortController();

  get generation() { return this.#generation; }
  get signal() { return this.#abort.signal; }
  /** Forgets everything late (closing, another version). */
  invalidate() { this.#generation++; this.#abort.abort(); this.#abort = new AbortController(); this.busy = false; this.committing = false; this.plan = null; this.hideNotice = false; }
  reset(version: CivitaiVersion | null) { this.invalidate(); Object.assign(this, { version, sources: [], sourceId: '', folder: '', settings: null, error: '' }); }

  /** Runs one action at a time; its error stays to be shown unless it was dropped. */
  async run(action: () => Promise<unknown>) {
    if (this.busy) return;
    const current = this.#generation;
    this.busy = true; this.error = ''; this.changed();
    try { await action(); } catch (error) { if (current === this.#generation && !isAbort(error)) this.error = (error as Error).message; }
    finally { if (current === this.#generation) { this.busy = false; this.committing = false; this.changed(); } }
  }

  /** The folder field's value: a registered folder's path picks that folder, an empty one is automatic. */
  choose(value: string) {
    const source = this.sources.find(item => item.path === value);
    this.sourceId = source?.id ?? ''; this.folder = source ? '' : value.trim();
  }
  /** What the field shows for the chosen destination. */
  get destinationText() { return this.folder || this.sources.find(item => item.id === this.sourceId)?.path || ''; }

  async loadVersion() {
    const current = this.#generation, id = this.version?.id;
    if (!id) return;
    const [sources, version] = await Promise.all([readModelSources(this.signal), readVersion(id, this.signal)]);
    if (current !== this.#generation) return;
    this.sources = sources; this.version = version;
  }

  async planFor(fileId: number): Promise<DownloadPlan | undefined> {
    const versionId = this.version?.id, current = this.#generation, sourceId = this.sourceId, folder = this.folder;
    if (!versionId || !this.version?.files?.some(file => file.id === fileId)) return;
    const plan = await appRequest('/api/civitai/download/plan', { signal: this.signal, body: { versionId, fileId, ...(folder ? { destinationPath: folder } : sourceId ? { sourceId } : {}) } });
    if (current !== this.#generation || this.version?.id !== versionId || this.sourceId !== sourceId || this.folder !== folder) return;
    if (plan?.versionId !== versionId || plan?.fileId !== fileId || typeof plan?.path !== 'string' || !plan.path) throw new Error(tr('locationUnverified'));
    return { ...plan, requestedSourceId: folder ? '' : sourceId, requestedDestinationPath: folder };
  }

  /** "Download this file": the plan and the settings together; without the notice it starts at once. True when started. */
  async request(fileId: number) {
    const current = this.#generation;
    const [plan, settings] = await Promise.all([this.planFor(fileId), appRequest('/api/civitai/settings', { signal: this.signal, ...json })]);
    if (current !== this.#generation || !plan) return false;
    this.settings = settings; this.hideNotice = false;
    if (settings?.showDownloadLocationNotice === false) return this.start(plan);
    this.plan = plan;
    return false;
  }

  async refresh() { if (!this.plan) return; const plan = await this.planFor(this.plan.fileId); if (plan) this.plan = plan; }

  /** A one-time folder for the reviewed file; a failed plan puts the earlier destination and plan back. */
  async replaceFolder(folder: string) {
    const current = this.#generation, versionId = this.version?.id, before = { sourceId: this.sourceId, folder: this.folder, plan: this.plan };
    this.sourceId = ''; this.folder = folder;
    if (!before.plan) return;
    try { const plan = await this.planFor(before.plan.fileId); if (plan) this.plan = plan; }
    catch (error) {
      if (current === this.#generation && this.version?.id === versionId) Object.assign(this, before);
      throw error;
    }
  }

  async browse(chooseFolder: ChooseFolder) {
    const current = this.#generation, versionId = this.version?.id, sourceId = this.sourceId, folder = this.folder;
    const initialPath = folder || this.sources.find(source => source.id === sourceId)?.path || this.plan?.directory || this.settings?.downloadDefaultPath || '';
    const chosen = await chooseFolder({ initialPath, title: tr('chooseFolder'), signal: this.signal, shortcuts: this.sources.map(({ name, path }) => ({ name, path })) });
    if (!chosen || current !== this.#generation || this.version?.id !== versionId || this.sourceId !== sourceId || this.folder !== folder) return;
    await this.replaceFolder(chosen);
  }

  /** Starts the reviewed plan (saving "don't show again" first when ticked). True when the server took it. */
  async start(plan: DownloadPlan, hideNotice = false) {
    const current = this.#generation;
    if (plan.requestedDestinationPath !== this.folder || (!plan.requestedDestinationPath && plan.requestedSourceId !== this.sourceId)) throw new Error(tr('folderChanged'));
    if (hideNotice) {
      const settings = await appRequest('/api/civitai/settings', { signal: this.signal, body: { showDownloadLocationNotice: false } });
      if (current !== this.#generation) return false;
      this.settings = settings;
    }
    this.committing = true; this.changed();
    await appRequest('/api/civitai/download', { signal: this.signal, body: { versionId: plan.versionId, fileId: plan.fileId,
      ...(plan.requestedDestinationPath ? { destinationPath: plan.requestedDestinationPath } : plan.requestedSourceId ? { sourceId: plan.requestedSourceId } : {}), expectedDestination: plan.path } });
    if (current !== this.#generation) return false;
    this.plan = null; this.hideNotice = false; this.folder = '';
    return true;
  }
}
