// The open draft and its saving on this PC (old src/civitai-studio.js:20-27,137-156,139-144,197). Every change is saved
// 0.8 s after the last one with the revision it was made on; a change made while a save is on its way goes in the next
// save. Until the server has it, a recovery copy waits in this browser (localStorage, the same key the old screen used),
// so a closed window or a failed save loses nothing. A draft changed elsewhere (409) stops saving until the person
// chooses: use the saved version, or keep theirs as a recovery file.
import { createDraft, saveDraft } from '../../data/civitai-studio.ts';
import type { Draft, DraftChange } from '../../data/civitai-studio-types.ts';
import { tr } from './text.ts';

const PREFIX = 'awiw.studio.recovery.v1.', DELAY = 800;
type Recovery = { writer: string; revision: number; updatedAt: number; draft: Draft; metadata?: Record<string, string> };

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const readStored = (key: string): Recovery | null => { try { return JSON.parse(globalThis.localStorage?.getItem(key) || 'null'); } catch { return null; } };
function writeStored(key: string, value: unknown) {
  try { if (!globalThis.localStorage) return false; globalThis.localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

/** What a save sends: the parts the person can change, with the revision they were made on (old T:137). */
const draftPatch = (d: Draft): DraftChange => ({ revision: d.revision, title: d.title, detail: d.detail, content: d.content, tags: d.tags, rating: d.rating,
  category: d.category, coverId: d.coverId, modelVersionId: d.modelVersionId, images: d.images, sendJpg: d.sendJpg, sendWorkflow: d.sendWorkflow });

/** A recovery copy says the same as the server's draft (tags and model lists compared the way the server keeps them). */
function sameSavedContent(server: Draft, record: Recovery) {
  try {
    const pending = clone(record.draft);
    for (const image of pending.images) { const raw = record.metadata?.[pending.id + ':' + image.galleryId]; if (raw !== undefined) image.meta = JSON.parse(raw); }
    const comparable = (d: Draft) => ({ ...draftPatch(d), revision: 0, sendJpg: d.sendJpg !== false, sendWorkflow: d.sendWorkflow === true, tags: [...new Set(d.tags.map(tag => tag.trim().toLowerCase()).filter(Boolean))],
      images: d.images.map(image => ({ galleryId: image.galleryId, positive: image.positive, negative: image.negative, hideMeta: image.hideMeta, meta: image.meta,
        resources: image.resources.map(r => ({ versionId: Number(r.versionId), type: r.type || '', weight: r.weight ?? null, included: r.included !== false, name: r.name || '', versionName: r.versionName || '' })) })) });
    const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable((value as Record<string, unknown>)[key])])) : value;
    return JSON.stringify(stable(comparable(server))) === JSON.stringify(stable(comparable(pending)));
  } catch { return false; }
}

type SaveState = 'saved' | 'pending' | 'saving' | 'error';

export class DraftWork {
  draft: Draft | null = null;
  dirty = false;
  saving = false;
  saveError = '';
  conflicted = false;
  /** Counts the drafts opened: a new article is the same one before and after the server has given it a name. */
  sheet = 0;
  /** A picture's generation data typed as JSON and not yet taken into the picture, by "draft:picture" (old metadataDrafts). */
  readonly metadata = new Map<string, string>();
  private edits = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private readonly writer = Math.random().toString(36).slice(2);
  private readonly changed: () => void;
  private readonly saved: (draft: Draft) => void;
  private readonly busy: () => boolean;
  /** changed(): something the screen shows moved; saved(draft): the server took a save (the desk's row follows); busy(): a change is on its way. */
  constructor(changed: () => void, saved: (draft: Draft) => void, busy: () => boolean) { this.changed = changed; this.saved = saved; this.busy = busy; }

  /** A draft the screen must not change now: a send on its way or stopped, or a post already on Civitai (old T:57). */
  locked() {
    const d = this.draft;
    return this.busy() || !!d && ['uploading', 'creating', 'partial', 'uncertain'].includes(d.state) || d?.kind === 'images' && !!(d.remote as { id?: unknown } | null)?.id;
  }
  get state(): SaveState { return this.saveError ? 'error' : this.saving ? 'saving' : this.dirty ? 'pending' : 'saved'; }

  /** Takes a draft from the server; a recovery copy for it that differs comes back as unsaved edits (old T:139-143). */
  adopt(next: Draft) {
    clearTimeout(this.timer);
    this.clearMetadata(this.draft?.id);
    if (!this.draft || this.draft.id !== next.id) this.sheet++;
    this.draft = next; this.dirty = false; this.saveError = ''; this.conflicted = false;
    const recovery = readStored(PREFIX + next.id);
    if (recovery?.draft?.id === next.id && Array.isArray(recovery.draft.images) && Number.isInteger(recovery.revision)) {
      if (sameSavedContent(next, recovery)) { this.clearBackup(next.id, recovery.writer); return; }
      const pending = clone(recovery.draft); pending.revision = recovery.revision;
      this.draft = { ...next, ...draftPatch(pending), id: next.id, kind: next.kind } as Draft; this.dirty = true;
      for (const [key, value] of Object.entries(recovery.metadata || {})) if (key.startsWith(next.id + ':') && typeof value === 'string') this.metadata.set(key, value);
      if (next.revision !== recovery.revision) { this.conflicted = true; this.saveError = tr('conflict'); }
      this.edits++; this.backup(); this.schedule();
    }
  }
  /** A change through the server (a cover, a file) needs a draft the server has. */
  async made() { if (this.draft && !this.draft.id) this.markDirty(); await this.save(); }
  /** The person changed the open draft (already written into `draft`). */
  markDirty() {
    this.dirty = true; this.edits++;
    if (!this.conflicted) this.saveError = '';
    this.backup(); this.changed(); this.schedule();
  }
  close() { clearTimeout(this.timer); this.clearMetadata(this.draft?.id); this.draft = null; this.dirty = false; this.saveError = ''; this.conflicted = false; }
  /** Saves what is waiting before the screen moves to another draft; a failed save still keeps the recovery copy (old T:144). */
  async flush() { if (!this.dirty && !this.running) return; try { await this.save(); } catch (error) { if (!this.backup()) throw error; } }
  /** Stops the waiting save and lets one already on its way finish (before the draft is removed). */
  async settle() { clearTimeout(this.timer); this.timer = undefined; await this.running?.catch(() => {}); }
  /** The recovery copy is no longer needed (the draft was removed, or the saved version was taken). */
  forget(id: string) { this.clearBackup(id); }

  /** A change that was on its way (opening a draft) has finished: what is waiting, a recovery copy taken back included, is saved now (old T:141). */
  resume() { if (this.dirty && !this.timer && !this.running) this.schedule(); }
  private schedule() {
    clearTimeout(this.timer);
    if (!this.dirty || this.locked() || this.conflicted) return;
    // A new article is made at its first letter, so an empty one never stays in the list.
    this.timer = setTimeout(() => { this.timer = undefined; this.save().catch(() => {}); }, this.draft?.id ? DELAY : 0);
  }
  backup() {
    const d = this.draft;
    if (!d || !this.dirty) return true;
    if (!d.id) return false;
    return writeStored(PREFIX + d.id, { writer: this.writer, revision: d.revision, updatedAt: Date.now(), draft: d,
      metadata: Object.fromEntries([...this.metadata].filter(([key]) => key.startsWith(d.id + ':'))) });
  }
  clearMetadata(id?: string) { for (const key of [...this.metadata.keys()]) if (id && key.startsWith(id + ':')) this.metadata.delete(key); }
  /** Takes the typed JSON into the pictures; a picture whose JSON is not an object stops the save (old T:146). */
  captureMeta() {
    const d = this.draft, updates: [Draft['images'][number], Record<string, unknown>][] = [];
    for (const image of d?.images || []) {
      const raw = this.metadata.get(d!.id + ':' + image.galleryId);
      if (raw === undefined) continue;
      try { const value = JSON.parse(raw); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); updates.push([image, value]); }
      catch { throw new Error(tr('metaJson') + ' ' + image.name); }
    }
    for (const [image, value] of updates) image.meta = value;
  }
  private clearBackup(id: string, owner = this.writer) {
    if (readStored(PREFIX + id)?.writer === owner) try { globalThis.localStorage.removeItem(PREFIX + id); } catch { /* the copy stays; the next open compares it */ }
  }

  save(): Promise<void> {
    clearTimeout(this.timer); this.timer = undefined;
    if (this.running) return this.running;
    if (!this.draft || !this.dirty) return Promise.resolve();
    const run = async () => {
      while (this.draft && this.dirty) {
        if (this.conflicted) throw new Error(this.saveError);
        if (this.locked()) throw new Error(tr('resolveFirst'));
        this.captureMeta();
        if (!this.draft.id) {
          this.saving = true; this.saveError = ''; this.changed();
          const fresh = this.draft, made = await createDraft({ kind: fresh.kind });
          if (this.draft !== fresh) return;
          Object.assign(fresh, { id: made.id, revision: made.revision, createdAt: made.createdAt });
        }
        const d = this.draft, id = d.id, edit = this.edits, payload = clone(draftPatch(d));
        this.saving = true; this.saveError = ''; this.changed();
        const answer = await saveDraft(id, payload);
        if (this.draft?.id !== id) return;
        const unchanged = edit === this.edits;
        this.draft = unchanged ? answer : { ...this.draft, revision: answer.revision, updatedAt: answer.updatedAt, state: answer.state, error: answer.error };
        this.dirty = !unchanged;
        this.saved(this.draft);
        if (unchanged) { this.clearMetadata(id); this.clearBackup(id); } else this.backup();
      }
    };
    this.running = Promise.resolve().then(run).catch((error: { message?: string; status?: number }) => {
      this.saveError = error?.message || tr('requestFailed'); this.conflicted = error?.status === 409 || this.conflicted; this.backup(); throw error;
    }).finally(() => { this.saving = false; this.running = null; this.changed(); });
    return this.running;
  }
}
