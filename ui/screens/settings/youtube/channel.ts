// My channel's tools on the YouTube page (moved from src/youtube-management-ui.js): Analytics (a report over a period,
// figures, the daily chart and the returned table, up to 20 videos to compare), Videos (uploaded videos page by page,
// one video's details to edit and its scheduled release, uploading a registered AWIW video chosen in the app's asset
// window), Playlists (page by page, a playlist's entries, adding and removing, creating one) and Comments (page by page,
// replies, answering). Reads go straight to YouTube through AWIW; every write is first asked for as an operation,
// shown in a review window with exactly what will be sent, and runs only when the owner approves it there. The one
// request in flight is followed (receipt, then its job) until it settles; nothing is ever repeated by itself.
// A controller of the YouTube page: its drafts live as long as the page, so moving between tabs keeps them.
import { css, html, nothing, type ReactiveController } from 'lit';
import '../../../parts/dialog/dialog.ts';
import { answerOperation, operationOf, readYoutube, requestYoutubeWrite, type Receipt, type YoutubeJob } from '../../../data/youtube.ts';
import { failureOf, isAbort } from '../../../data/live.ts';
import type { YoutubeFeature, YoutubeStatus } from '../../../data/settings-types.ts';
import type { SettingsContext } from '../index.ts';
import { locale } from '../text.ts';
import { tyt } from './text.ts';
import { channelView, kstInput, toolError, type ChannelTab } from './view.ts';

type Host = { requestUpdate(): void; addController(controller: ReactiveController): void; context: SettingsContext; isConnected: boolean };
type UploadRow = { videoId: string; title: string; videoPublishedAt?: string; publishedAt?: string; privacyStatus?: string };
type Video = { id: string; snippet?: { title?: string; description?: string; tags?: string[] }; schedule?: { state?: string };
  status?: { privacyStatus?: string; publishAt?: string | null; selfDeclaredMadeForKids?: boolean; containsSyntheticMedia?: boolean } };
type Playlist = { id: string; title: string; privacyStatus?: string; itemCount?: number };
type Entry = { id: string; title: string };
type Comment = { id: string; topLevelCommentId?: string; authorDisplayName?: string; publishedAt?: string; text?: string; totalReplyCount?: number; canReply?: boolean };
type Reply = { authorDisplayName?: string; text?: string };
type Analysis = { status?: string; report?: string; startDate?: string; endDate?: string; columns?: { name: string }[]; rows?: unknown[][] };
type Paged<T> = { items: T[]; next: string; current: string; previous: string[] };
type Submitted = { id: string; tool: string; input: Record<string, unknown>; title: string };

const REPORTS = ['summary', 'daily', 'videos', 'retention', 'traffic'];
const READS = new Set(['videos', 'analytics', 'video', 'playlists', 'items', 'comments', 'replies']);
const CATEGORIES = ['22', '1', '10', '23', '24', '27'];
const DONE = ['complete', 'completed', 'succeeded'];
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
const day = (value = '') => value.slice(0, 10);
const kstLabel = (value: string) => kstInput(value).replace('T', ' ') + ' KST';
const tags = (value: string) => [...new Set(value.split(',').map(tag => tag.trim()).filter(Boolean))];
const empty = (): Paged<never> => ({ items: [], next: '', current: '', previous: [] });
/** The drafts of the forms: the last 28 days up to yesterday for a report, a private upload made with AI. */
function newFields() {
  const now = new Date(), end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1)), start = new Date(end.getTime() - 27 * 86400000);
  return { report: 'summary', startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10),
    uploadTitle: '', uploadDescription: '', uploadTags: '', uploadPrivacy: 'private', uploadTime: '', uploadCategory: '22', uploadKids: '', uploadSynthetic: 'yes',
    editTitle: '', editDescription: '', editTags: '', editPrivacy: 'private', editTime: '', editKids: '', editSynthetic: '',
    playlistTitle: '', playlistDescription: '', playlistPrivacy: 'private', playlistVideoId: '', commentVideoId: '' };
}
type FieldKey = keyof ReturnType<typeof newFields>;
type Target = { channel?: { title?: string }; before?: { status?: { publishAt?: string }; snippet?: { title?: string } }; title?: string;
  item?: { title?: string }; video?: { title?: string }; authorDisplayName?: string; text?: string };

export const channelStyles = css`
  .tools { display: grid; gap: 30px; }
  .tools h3 { margin: 0; font-size: var(--font-size-credit-note); font-weight: var(--weight-regular); letter-spacing: .08em; color: var(--color-ink-subtle); }
  .tools .heading .dim { font-size: var(--font-size-credit-note); }
  .form { display: grid; gap: 14px; margin-top: 6px; }
  .form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; }
  .controls { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1fr) auto; align-items: end; gap: 12px; margin-top: 6px; }
  .controls.two { grid-template-columns: minmax(0, 1fr) auto; }
  .presets { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 20px; margin-top: 12px; }
  .presets .word { font-size: var(--font-size-credit-act); font-weight: var(--weight-medium); }
  .presets .dim, .gate, .footnote { font-size: var(--font-size-credit-note); color: var(--color-ink-faint); }
  .gate { margin: 6px 0 0; }
  details.compare { margin-top: 14px; }
  details.compare > summary { display: flex; gap: 10px; font-size: var(--font-size-credit-act); color: var(--color-ink-muted); cursor: pointer; list-style: none; }
  details.compare > summary span { margin-left: auto; color: var(--color-ink-faint); }
  .checks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 16px; margin: 10px 0; font-size: var(--font-size-credit-note); }
  .checks label { display: flex; gap: 8px; min-width: 0; } .checks input { accent-color: var(--color-accent); }
  .checks span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px 28px; margin: 20px 0 8px; }
  .metrics b { display: block; font-size: var(--font-size-credit-choice); font-weight: var(--weight-bold); color: var(--color-ink); font-variant-numeric: tabular-nums; }
  .metrics span { font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); }
  figure { margin: 14px 0; } figcaption, caption { margin-bottom: 10px; font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); text-align: left; }
  figure svg { display: block; width: 100%; height: 140px; overflow: visible; }
  figure polyline { fill: none; stroke: var(--color-accent); stroke-width: 2; vector-effect: non-scaling-stroke; }
  figure path { stroke: var(--color-line); stroke-width: 1; }
  .table { overflow: auto; max-height: 420px; }
  table { width: 100%; border-collapse: collapse; font-size: var(--font-size-credit-note); }
  th, td { padding: 6px 8px; text-align: left; font-weight: var(--weight-regular); border-bottom: 1px solid var(--color-line); }
  .rows { display: grid; margin: 0 -12px; }
  .rows > button { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 9px 12px; border: 0; border-radius: var(--radius-8);
    background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .rows > button:hover:not(:disabled), .rows > button[aria-pressed=true] { background: var(--color-line); }
  .rows > button[aria-pressed=true] strong { color: var(--color-ink); }
  .rows strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-credit-act); font-weight: var(--weight-medium); color: var(--color-ink); }
  .rows small { font-size: var(--font-size-credit-note); color: var(--color-ink-faint); }
  .paging { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; font-size: var(--font-size-credit-note); color: var(--color-ink-faint); }
  .paging > span:last-child { display: flex; gap: 8px; }
  .asset { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .asset strong { display: block; font-size: var(--font-size-credit-act); color: var(--color-ink); } .asset small { font-size: var(--font-size-credit-note); color: var(--color-ink-faint); }
  ol.entries { display: grid; margin: 10px 0 0; padding: 0 0 0 20px; font-size: var(--font-size-credit-note); }
  ol.entries li > div { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 0; }
  .comment { padding: 12px 0; border-bottom: 1px solid var(--color-line); }
  .comment header { display: flex; gap: 12px; margin-bottom: 8px; font-size: var(--font-size-credit-note); } .comment time { margin-left: auto; color: var(--color-ink-faint); }
  .comment p { margin: 0 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--font-size-credit-note); line-height: 1.6; color: var(--color-ink-muted); }
  .replies { margin: 6px 0 10px 18px; } .replies strong { display: block; font-size: var(--font-size-credit-note); }
  .task { padding: 14px 0 6px; border-top: 1px solid var(--color-line); border-bottom: 1px solid var(--color-line); }
  .task > div:first-child { display: flex; justify-content: space-between; gap: 12px; } .task p { margin: 8px 0; font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); }
  .task.done strong + span { color: var(--color-success); }
  .review .lead { margin: -12px 0 18px; font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); }
  .review dl { display: grid; gap: 0; margin: 0 0 18px; font-size: var(--font-size-credit-note); }
  .review dl > div { display: grid; grid-template-columns: 38% 1fr; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--color-line); }
  .review dt { color: var(--color-ink-subtle); } .review dd { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .review pre { max-height: 240px; overflow: auto; font: var(--font-size-credit-note) var(--font-family-mono); color: var(--color-ink-subtle); }
  .review footer { display: flex; justify-content: flex-end; gap: 12px; margin-top: 18px; }
`;

export class ChannelTools implements ReactiveController {
  #host: Host;
  /** What the page shows: the tab, the channel chosen there, the connection, the first page of uploads it read. */
  tab: ChannelTab = 'overview';
  #channelId = '';
  #status: YoutubeStatus | null = null;
  #busy = '';
  #error = '';
  #notice = '';
  #reads = new AbortController();
  #fields = newFields();
  #compared = new Set<string>();
  #analysis: Analysis | null = null;
  #videos: Paged<UploadRow> | null = null;
  #video: Video | null = null;
  #asset: { id: string; name: string } | null = null;
  #playlists: Paged<Playlist> | null = null;
  #playlist = '';
  #entries: Paged<Entry> | null = null;
  #comments: Paged<Comment> | null = null;
  #replies = new Map<string, { items: Reply[]; next: string }>();
  #drafts = new Map<string, string>();
  #submitted: Submitted | null = null;
  #submitting = false;
  #operation: { receipt: Receipt; job: YoutubeJob | null } | null = null;
  #unwatch: (() => void) | null = null;
  #reviewOpen = false;
  #reviewBusy = false;

  constructor(host: Host) { this.#host = host; host.addController(this); }
  hostConnected() { this.#reads = new AbortController(); }
  hostDisconnected() { this.#reads.abort(); this.#unwatch?.(); this.#unwatch = null; this.#reviewOpen = false; }

  /** The page's channel and connection; a different channel or a lost connection forgets what was read. */
  attach(status: YoutubeStatus | null, channelId: string, uploads: readonly UploadRow[] | null) {
    if (channelId !== this.#channelId || Boolean(status?.connected) !== Boolean(this.#status?.connected)) {
      this.#reads.abort(); this.#reads = new AbortController(); this.#busy = '';
      this.#analysis = null; this.#videos = null; this.#video = null; this.#compared.clear(); this.#playlists = null; this.#playlist = ''; this.#entries = null;
      this.#comments = null; this.#replies.clear(); this.#fields.commentVideoId = '';
    }
    this.#status = status; this.#channelId = channelId;
    if (!this.#videos && uploads?.length) this.#videos = { ...empty(), items: [...uploads] };
  }

  #can = (feature: YoutubeFeature) => this.#status?.connected === true && this.#status.capabilities?.[feature] === true;
  #connected = () => this.#status?.connected === true;
  #update = () => this.#host.requestUpdate();
  /** A write that is not finished: asking, waiting for approval, or its job still running (a refused schedule frees it). */
  get writeBusy() {
    if (this.#submitting) return true;
    if (!this.#submitted || this.#scheduleRefused()) return false;
    const { receipt, job } = this.#operation ?? { receipt: null, job: null };
    return job ? !['complete', 'completed', 'succeeded', 'canceled', 'cancelled'].includes(job.status) : !receipt || !['denied', 'expired'].includes(receipt.status);
  }
  #scheduleRefused() {
    const op = this.#operation;
    return Boolean(this.#submitted && Object.hasOwn(this.#submitted.input, 'publishAt')
      && (op?.job ? op.job.status === 'failed' && op.job.errorCode?.startsWith('youtube_schedule_') : op?.receipt.status === 'failed'));
  }

  async #run(name: string, work: (signal: AbortSignal) => Promise<void>) {
    if (this.#busy) return;
    const signal = this.#reads.signal, read = READS.has(name);
    this.#busy = name; this.#error = ''; this.#notice = ''; this.#update();
    try { await work(signal); }
    catch (error) {
      if (!signal.aborted && !isAbort(error)) { this.#error = tyt(toolError(failureOf(error).code, read)); if (!read) this.#host.context.toast(this.#error, { kind: 'error' }); }
    }
    if (!signal.aborted) { this.#busy = ''; this.#update(); }
  }
  #say(error: string) { this.#error = error; this.#notice = ''; this.#update(); }

  /* ---------- reads ---------- */

  async #page<T>(name: string, path: string, query: Record<string, string | number>, now: Paged<T> | null, direction: 'first' | 'next' | 'previous', keep: (page: Paged<T>) => void) {
    const target = direction === 'next' ? now?.next ?? '' : direction === 'previous' ? now?.previous.at(-1) ?? '' : '';
    if (direction === 'next' && !target || direction === 'previous' && !now?.previous.length) return;
    await this.#run(name, async signal => {
      const data = await readYoutube<{ items?: T[]; nextPageToken?: string }>(path, { ...query, pageToken: target }, signal);
      const previous = direction === 'next' ? [...now!.previous, now!.current] : direction === 'previous' ? now!.previous.slice(0, -1) : [];
      keep({ items: Array.isArray(data.items) ? data.items : [], next: typeof data.nextPageToken === 'string' ? data.nextPageToken : '', current: target, previous });
    });
  }
  #readVideos(direction: 'first' | 'next' | 'previous' = 'first') {
    if (!this.#connected() || !this.#channelId) return;
    void this.#page('videos', 'uploads', { channelId: this.#channelId, maxResults: 12 }, this.#videos, direction, page => { this.#videos = page; });
  }
  #readAnalytics() {
    const f = this.#fields;
    if (!this.#can('analytics') || !this.#channelId) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(f.endDate) || f.startDate > f.endDate) return this.#say(tyt('badDates'));
    if (f.report === 'retention' && this.#compared.size !== 1) return this.#say(tyt('retentionOne'));
    void this.#run('analytics', async signal => {
      this.#analysis = await readYoutube<Analysis>('analytics', { report: f.report, startDate: f.startDate, endDate: f.endDate, channelId: this.#channelId, videoIds: [...this.#compared].join(',') }, signal);
    });
  }
  #period(days: number) {
    const at = Date.parse(this.#fields.endDate + 'T00:00:00Z');
    if (!Number.isFinite(at)) return this.#say(tyt('endFirst'));
    this.#fields.startDate = new Date(at - (days - 1) * 86400000).toISOString().slice(0, 10); this.#analysis = null; this.#update();
  }
  #readVideo(id: string) {
    if (!this.#connected() || !this.#videos?.items.some(row => row.videoId === id)) return;
    void this.#run('video', async signal => {
      const { item } = await readYoutube<{ item: Video }>(`videos/${encodeURIComponent(id)}`, {}, signal);
      this.#showVideo(item);
    });
  }
  #showVideo(video: Video) {
    const f = this.#fields, status = video.status;
    this.#video = video; f.editTime = kstInput(status?.publishAt ?? ''); f.editTitle = video.snippet?.title ?? ''; f.editDescription = video.snippet?.description ?? '';
    f.editTags = (video.snippet?.tags ?? []).join(', '); f.editPrivacy = status?.privacyStatus ?? 'private';
    f.editKids = typeof status?.selfDeclaredMadeForKids === 'boolean' ? status.selfDeclaredMadeForKids ? 'yes' : 'no' : '';
    f.editSynthetic = typeof status?.containsSyntheticMedia === 'boolean' ? status.containsSyntheticMedia ? 'yes' : 'no' : '';
  }
  #readPlaylists(direction: 'first' | 'next' | 'previous' = 'first') {
    if (!this.#connected() || !this.#channelId) return;
    void this.#page('playlists', 'playlists', { channelId: this.#channelId, maxResults: 20 }, this.#playlists, direction, page => {
      this.#playlists = page;
      if (!page.items.some(row => row.id === this.#playlist)) { this.#playlist = ''; this.#entries = null; }
    });
  }
  #readEntries(id: string, direction: 'first' | 'next' | 'previous' = 'first') {
    if (!this.#connected() || !this.#playlists?.items.some(row => row.id === id)) return;
    void this.#page('items', 'playlist-items', { playlistId: id, maxResults: 25 }, direction === 'first' ? null : this.#entries, direction, page => { this.#playlist = id; this.#entries = page; });
  }
  #readComments(direction: 'first' | 'next' | 'previous' = 'first') {
    if (!this.#connected() || !this.#fields.commentVideoId) return;
    void this.#page('comments', 'comments', { videoId: this.#fields.commentVideoId, maxResults: 20 }, this.#comments, direction, page => { this.#comments = page; });
  }
  #readReplies(id: string, more = false) {
    if (!this.#connected() || !this.#comments?.items.some(row => (row.topLevelCommentId || row.id) === id)) return;
    const before = this.#replies.get(id), pageToken = more ? before?.next ?? '' : '';
    if (more && !pageToken) return;
    void this.#run('replies', async signal => {
      const data = await readYoutube<{ items?: Reply[]; nextPageToken?: string }>('comment-replies', { parentId: id, maxResults: 50, pageToken }, signal);
      this.#replies.set(id, { items: [...(more ? before!.items : []), ...(data.items ?? [])], next: data.nextPageToken ?? '' });
    });
  }
  async #chooseAsset() {
    if (!this.#can('upload')) return;
    const words: Record<string, string> = Object.fromEntries(['assetsTitle', 'assetsDescription', 'close', 'search', 'loading', 'choosing', 'empty', 'noMatches',
      'pageEmpty', 'loadFailed', 'retry', 'previous', 'next', 'choose', 'openFailed'].map(key => [key, tyt(`picker-${key}`)]));
    const chosen = await this.#host.context.chooseAsset({ mediaType: 'video', words: (key, values) => key === 'range' ? tyt('picker-range', values) : words[key] });
    if (!chosen || !this.#host.isConnected || !this.#can('upload')) return;
    const asset = chosen.asset as { title?: string; filename?: string; file?: string; name?: string } | undefined;
    const name = String(asset?.name || asset?.filename || asset?.file || asset?.title || chosen.name || chosen.assetId);
    this.#asset = { id: chosen.assetId, name };
    if (!this.#fields.uploadTitle) this.#fields.uploadTitle = String(asset?.title || asset?.filename || asset?.file || chosen.name || '').replace(/\.[^.]+$/, '').slice(0, 100);
    this.#error = ''; this.#update();
  }

  /* ---------- writes ---------- */

  async #prepare(tool: string, input: Record<string, unknown>, title: string) {
    if (this.writeBusy || !this.#connected()) return;
    const id = crypto.randomUUID();
    this.#submitted = { id, tool, input: structuredClone(input), title }; this.#operation = null; this.#submitting = true;
    this.#follow(id);
    await this.#run('prepare', async () => {
      try { await requestYoutubeWrite(id, tool, input); }
      catch (error) {
        // A refused schedule asked nothing: forget the request so another can be made at once.
        if (failureOf(error).code?.startsWith('youtube_schedule_')) { this.#unwatch?.(); this.#unwatch = null; this.#submitted = null; }
        throw error;
      }
      operationOf(id).nudge();
      this.#reviewOpen = true;
    });
    this.#submitting = false; this.#update();
  }
  /** Follows the request: its receipt and, once approved, its job; a finished schedule change reads the video again. */
  #follow(id: string) {
    this.#unwatch?.();
    const live = operationOf(id);
    this.#unwatch = live.subscribe(({ data }) => {
      if (!data || this.#submitted?.id !== id) return;
      const before = this.#operation?.job?.status, input = this.#submitted.input;
      this.#operation = data;
      if (data.receipt.status !== 'pending') this.#reviewOpen = false;
      if (before !== 'complete' && data.job?.status === 'complete' && Object.hasOwn(input, 'publishAt') && this.#video?.id === input.videoId)
        void readYoutube<{ item: Video }>(`videos/${encodeURIComponent(String(input.videoId))}`, {}, this.#reads.signal).then(({ item }) => {
          if (this.#video?.id === item.id) { this.#video = item; this.#fields.editTime = kstInput(item.status?.publishAt ?? ''); this.#update(); }
        }).catch(() => { /* the card says the job finished; the video reads again on the next look */ });
      this.#update();
    });
  }
  async #decide(decision: 'approve' | 'deny') {
    const receipt = this.#operation?.receipt, id = this.#submitted?.id;
    if (this.#reviewBusy || !id || receipt?.status !== 'pending' || !receipt.digest || !receipt.arguments || !receipt.review) return;
    this.#reviewBusy = true; this.#update();
    try { await answerOperation(id, decision, receipt.digest); this.#reviewOpen = false; }
    catch (error) { this.#reviewOpen = false; this.#operation = { receipt: { ...receipt, status: 'unknown' }, job: null }; this.#error = tyt(toolError(failureOf(error).code, false)); }
    this.#reviewBusy = false; this.#update();
  }
  #clear() { this.#unwatch?.(); this.#unwatch = null; this.#submitted = null; this.#operation = null; this.#update(); }
  #publication(key: 'uploadTime' | 'editTime') {
    const value = this.#fields[key] && this.#fields[key] + '+09:00';
    if (value && Date.parse(value) > Date.now()) return value;
    this.#say(tyt('futureTime'));
    return null;
  }
  #reviewUpload() {
    const f = this.#fields;
    if (!this.#can('upload') || !this.#asset || !this.#channelId) return;
    if (!f.uploadTitle.trim()) return this.#say(tyt('needTitle'));
    const scheduled = f.uploadPrivacy === 'scheduled', publishAt = scheduled ? this.#publication('uploadTime') : undefined;
    if (scheduled && !publishAt) return;
    void this.#prepare('awiw_youtube_video_upload', { assetId: this.#asset.id, channelId: this.#channelId, title: f.uploadTitle.trim(), description: f.uploadDescription,
      tags: tags(f.uploadTags), categoryId: f.uploadCategory, privacyStatus: scheduled ? 'private' : f.uploadPrivacy, ...(scheduled ? { publishAt } : {}),
      ...(f.uploadKids === '' ? {} : { madeForKids: f.uploadKids === 'yes' }), ...(f.uploadSynthetic === '' ? {} : { syntheticMedia: f.uploadSynthetic === 'yes' }) }, tyt('op-upload'));
  }
  #reviewVideo() {
    const f = this.#fields, video = this.#video;
    if (!this.#can('manage') || !video) return;
    const input: Record<string, unknown> = { videoId: video.id };
    if (f.editTitle !== video.snippet?.title) input.title = f.editTitle;
    if (f.editDescription !== (video.snippet?.description ?? '')) input.description = f.editDescription;
    if (JSON.stringify(tags(f.editTags)) !== JSON.stringify(video.snippet?.tags ?? [])) input.tags = tags(f.editTags);
    if (f.editPrivacy !== video.status?.privacyStatus) input.privacyStatus = f.editPrivacy;
    if (f.editKids !== '' && (f.editKids === 'yes') !== video.status?.selfDeclaredMadeForKids) input.madeForKids = f.editKids === 'yes';
    if (f.editSynthetic !== '' && (f.editSynthetic === 'yes') !== (video.status?.containsSyntheticMedia === true)) input.syntheticMedia = f.editSynthetic === 'yes';
    if (Object.keys(input).length === 1) { this.#notice = tyt('noChanges'); this.#error = ''; this.#update(); return; }
    if (input.title !== undefined && !String(input.title).trim()) return this.#say(tyt('titleEmpty'));
    void this.#prepare('awiw_youtube_video_update', input, tyt('op-update'));
  }
  #reviewSchedule(cancel: boolean) {
    const video = this.#video;
    if (!this.#can('manage') || video?.status?.privacyStatus !== 'private') return;
    const publishAt = cancel ? null : this.#publication('editTime');
    if (cancel ? !video.status.publishAt : !publishAt) return;
    void this.#prepare('awiw_youtube_video_update', { videoId: video.id, publishAt }, tyt(cancel ? 'op-unschedule' : 'op-schedule'));
  }
  #reviewPlaylist() {
    const f = this.#fields;
    if (!this.#can('manage') || !this.#channelId) return;
    if (!f.playlistTitle.trim()) return this.#say(tyt('needPlaylistTitle'));
    void this.#prepare('awiw_youtube_playlist_create', { channelId: this.#channelId, title: f.playlistTitle.trim(), description: f.playlistDescription, privacyStatus: f.playlistPrivacy }, tyt('op-playlist'));
  }
  #reviewReply(id: string) {
    if (!this.#can('manage')) return;
    const row = this.#comments?.items.find(item => (item.topLevelCommentId || item.id) === id);
    if (!row || row.canReply === false) return;
    const value = (this.#drafts.get(id) ?? '').trim();
    if (!value) return this.#say(tyt('needReply'));
    void this.#prepare('awiw_youtube_comment_reply', { parentId: id, text: value }, tyt('op-reply'));
  }

  /* ---------- drawing ---------- */

  #button(action: string, label: string, onClick: () => void, { main = false, off = false } = {}) {
    return html`<button type="button" class=${main ? 'act main' : 'act'} data-tool=${action} ?disabled=${Boolean(this.#busy) || off} @click=${onClick}>${label}</button>`;
  }
  #input(key: FieldKey, label: string, type = 'text', extra: { max?: number; step?: string } = {}) {
    return html`<label class="field box compact"><span>${label}</span><input type=${type} data-field=${key} .value=${this.#fields[key]} maxlength=${extra.max ?? nothing} step=${extra.step ?? nothing}
      @input=${(event: Event) => { this.#fields[key] = (event.target as HTMLInputElement).value; }}
      @change=${(event: Event) => { this.#fields[key] = (event.target as HTMLInputElement).value; if (['startDate', 'endDate'].includes(key)) { this.#analysis = null; this.#update(); } }}></label>`;
  }
  #area(key: FieldKey, label: string, rows = 3, max = 5000) {
    return html`<label class="field plain"><span>${label}</span><textarea data-field=${key} rows=${rows} maxlength=${max} .value=${this.#fields[key]}
      @input=${(event: Event) => { this.#fields[key] = (event.target as HTMLTextAreaElement).value; }}></textarea></label>`;
  }
  #select(key: FieldKey, label: string, options: [string, string][]) {
    return html`<label class="field box compact"><span>${label}</span><select data-field=${key} @change=${(event: Event) => this.#chose(key, (event.target as HTMLSelectElement).value)}>
      ${options.map(([value, text]) => html`<option value=${value} ?selected=${value === this.#fields[key]}>${text}</option>`)}</select></label>`;
  }
  #chose(key: FieldKey, value: string) {
    this.#fields[key] = value;
    if (key === 'report') this.#analysis = null;
    if (key === 'commentVideoId') { this.#comments = null; this.#replies.clear(); }
    this.#update();
  }
  #privacy(key: 'uploadPrivacy' | 'editPrivacy' | 'playlistPrivacy') {
    return this.#select(key, tyt('visibility'), [['private', tyt('private')], ['unlisted', tyt('unlisted')], ['public', tyt('public')], ...(key === 'uploadPrivacy' ? [['scheduled', tyt('scheduled')] as [string, string]] : [])]);
  }
  #kids(key: 'uploadKids' | 'editKids') { return this.#select(key, tyt('audience'), [['', tyt('unspecified')], ['yes', tyt('forKids')], ['no', tyt('notForKids')]]); }
  #synthetic(key: 'uploadSynthetic' | 'editSynthetic') { return this.#select(key, tyt('synthetic'), [['', tyt('unspecified')], ['yes', tyt('syntheticYes')], ['no', tyt('no')]]); }
  #gate(feature: YoutubeFeature) { return this.#can(feature) ? nothing : html`<p class="gate" data-gate=${feature}>🔒 ${tyt(`gate-${feature}`)}</p>`; }
  #paging(name: string, page: Paged<unknown>, move: (direction: 'next' | 'previous') => void) {
    return html`<div class="paging"><span>${tyt('page')} ${page.previous.length + 1}</span><span>${this.#button(`${name}-previous`, tyt('previous'), () => move('previous'), { off: !page.previous.length })}
      ${this.#button(`${name}-next`, tyt('next'), () => move('next'), { off: !page.next })}</span></div>`;
  }
  #empty(text: string) { return html`<p class="plain" data-empty>${text}</p>`; }
  #videoChoice(key: 'playlistVideoId' | 'commentVideoId', label: string) {
    return this.#select(key, label, [['', tyt('chooseVideo')], ...(this.#videos?.items ?? []).map(row => [row.videoId, row.title] as [string, string])]);
  }

  /** The request card (every tab) and, for a tab with tools, its tools; the review window while one waits. */
  render() {
    return html`${this.#error ? html`<p class="warn" role="alert" data-tool-error>${this.#error}</p>` : ''}${this.#notice ? html`<p class="note tell" role="status">${this.#notice}</p>` : ''}
      ${this.#task()}
      ${this.tab === 'analytics' ? this.#analyticsTab() : this.tab === 'videos' ? this.#videosTab() : this.tab === 'playlists' ? this.#playlistsTab() : this.tab === 'comments' ? this.#commentsTab() : ''}
      ${this.#review()}`;
  }

  #task() {
    const submitted = this.#submitted;
    if (!submitted) return '';
    const { receipt, job } = this.#operation ?? { receipt: null, job: null };
    const view = channelView({ tab: this.tab, pages: {}, operation: { receipt: receipt ? { status: receipt.status === 'completed' && !job ? 'queued' : receipt.status } : { status: 'unknown' }, job }, can: {} }).operation!;
    const state = view.status || 'unknown', final = view.clearable || ['failed', 'uncertain', 'canceled', 'cancelled'].includes(state);
    return html`<section class="task ${DONE.includes(state) ? 'done' : ''}" role="status" data-task=${state}>
      <div><strong>${tyt('request')}</strong><span>${tyt(`job-${['completed', 'succeeded'].includes(state) ? 'complete' : ['pending', 'queued', 'running', 'complete', 'failed', 'uncertain', 'unknown', 'denied', 'expired', 'canceled'].includes(state) ? state : 'other'}`)}</span></div>
      <p>${submitted.title || receipt?.title || ''}</p>
      ${job?.result?.videoId ? html`<a href=${watchUrl(job.result.videoId)} target="_blank" rel="noopener noreferrer">${tyt('openOnYoutube')}</a>` : ''}
      ${job?.errorCode?.startsWith('youtube_schedule_') ? html`<p>${tyt(toolError(job.errorCode, false))}</p>` : ['uncertain', 'failed', 'unknown'].includes(state) ? html`<p>${tyt('notRepeated')}</p>` : ''}
      <div class="line">${this.#button('operation-check', tyt('checkStatus'), () => operationOf(submitted.id).nudge())}
        ${receipt?.status === 'pending' ? this.#button('operation-review', tyt('reviewRequest'), () => { this.#reviewOpen = true; this.#update(); }) : ''}
        ${final && (view.clearable || this.#scheduleRefused()) ? this.#button('operation-clear', tyt('dismiss'), () => this.#clear()) : ''}</div></section>`;
  }

  #analyticsTab() {
    const f = this.#fields, videos = this.#videos?.items ?? [], analysis = this.#analysis;
    return html`<section class="tools" data-tab-tools="analytics"><div class="heading"><h3>${tyt('analyticsTitle')}</h3><span class="dim">YouTube Analytics API</span></div>
      ${this.#gate('analytics')}
      <div class="controls">${this.#select('report', tyt('report'), REPORTS.map(id => [id, tyt(`report-${id}`)]))}
        ${this.#input('startDate', tyt('from'), 'date')}${this.#input('endDate', tyt('to'), 'date')}
        ${this.#button('analytics', tyt('readReport'), () => this.#readAnalytics(), { main: true, off: !this.#can('analytics') || !this.#channelId })}</div>
      <div class="presets">${[7, 28, 90].map(days => html`<button type="button" class="word" data-period=${days} ?disabled=${Boolean(this.#busy)} @click=${() => this.#period(days)}>${tyt('days', { days })}</button>`)}<span class="dim">${tyt('recentNote')}</span></div>
      <details class="compare" ?open=${f.report === 'retention' || f.report === 'videos'}><summary>${tyt('compare')} <span>${this.#compared.size}/20</span></summary>
        <div class="line end">${this.#button('videos', tyt('readUploaded'), () => this.#readVideos(), { off: !this.#connected() || !this.#channelId })}</div>
        ${videos.length ? html`<div class="checks">${videos.map(row => html`<label><input type="checkbox" data-compare=${row.videoId} .checked=${this.#compared.has(row.videoId)} @change=${(event: Event) => {
          const box = event.target as HTMLInputElement;
          if (box.checked && this.#compared.size >= 20) { box.checked = false; this.#say(tyt('max20')); return; }
          if (box.checked) this.#compared.add(row.videoId); else this.#compared.delete(row.videoId);
          this.#analysis = null; this.#update(); }}><span>${row.title}</span></label>`)}</div>` : html`<p class="footnote">${tyt('compareRead')}</p>`}
        <p class="footnote">${tyt('compareNote')}</p></details>
      ${analysis ? this.#report(analysis, videos) : this.#empty(tyt('choosePeriod'))}</section>`;
  }
  #report(analysis: Analysis, videos: readonly UploadRow[]) {
    if (analysis.status === 'no_data' || !analysis.rows?.length) return html`<div class="empty" data-no-data><h3>${tyt('noData')}</h3><p>${tyt('noDataNote')}</p></div>`;
    const columns = analysis.columns ?? [], rows = analysis.rows.slice(0, 500), number = new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 });
    const title = (name: string) => { const key = `col-${name}`, text = tyt(key); return text === `settingsYoutube.${key}` ? name : text; };
    const show = (value: unknown, column?: { name: string }) => value === null || value === undefined ? '—' : column?.name === 'video' ? videos.find(row => row.videoId === value)?.title ?? String(value)
      : typeof value === 'number' ? number.format(value) : String(value);
    const at = (name: string) => columns.findIndex(column => column.name === name);
    const gain = rows[0]?.[at('subscribersGained')], loss = rows[0]?.[at('subscribersLost')];
    const x = at('day'), y = at('views');
    const chart = analysis.report === 'daily' && x >= 0 && y >= 0 && rows.length > 1 && rows.every(row => typeof row[y] === 'number' && Number.isFinite(row[y]));
    const max = chart ? Math.max(...rows.map(row => row[y] as number), 1) : 1;
    return html`${analysis.report === 'summary' ? html`<div class="metrics" data-metrics>${columns.map((column, index) => html`<div><b>${show(rows[0]?.[index], column)}</b><span>${title(column.name)}</span></div>`)}
        ${typeof gain === 'number' && typeof loss === 'number' ? html`<div><b>${show(gain - loss)}</b><span>${tyt('netSubscribers')}</span></div>` : ''}</div>` : ''}
      ${chart ? html`<figure data-chart><figcaption>${tyt('chartCaption')}</figcaption><svg viewBox="0 0 900 140" role="img" aria-label=${tyt('chartLabel')} preserveAspectRatio="none">
        <path d="M0 130H900"></path><polyline points=${rows.map((row, index) => `${(index / (rows.length - 1) * 900).toFixed(2)},${(130 - (row[y] as number) / max * 120).toFixed(2)}`).join(' ')}></polyline></svg></figure>` : ''}
      ${analysis.rows.length > rows.length ? html`<p class="footnote">${tyt('rowsShown', { shown: rows.length, total: analysis.rows.length })}</p>` : ''}
      <div class="table"><table data-report><caption>${tyt('reportData')} · ${analysis.startDate ?? ''} — ${analysis.endDate ?? ''}</caption>
        <thead><tr>${columns.map(column => html`<th scope="col">${title(column.name)}</th>`)}</tr></thead>
        <tbody>${rows.map(row => html`<tr>${columns.map((column, index) => html`<td>${show(row[index], column)}</td>`)}</tr>`)}</tbody></table></div>`;
  }

  #videosTab() {
    const videos = this.#videos, f = this.#fields, busy = this.writeBusy;
    return html`<section class="tools" data-tab-tools="videos"><div>
        <div class="heading"><h3>${tyt('uploadedVideos')}</h3>${this.#button('videos', tyt('readVideos'), () => this.#readVideos(), { off: !this.#connected() || !this.#channelId })}</div>
        ${videos ? videos.items.length ? html`<div class="rows" data-videos>${videos.items.map(row => html`<button type="button" data-video=${row.videoId} aria-pressed=${String(this.#video?.id === row.videoId)}
            ?disabled=${Boolean(this.#busy)} @click=${() => this.#readVideo(row.videoId)}><span><strong>${row.title}</strong><small>${row.privacyStatus ?? ''} · ${day(row.videoPublishedAt || row.publishedAt)}</small></span><span aria-hidden="true">›</span></button>`)}</div>
          ${this.#paging('videos', videos, direction => this.#readVideos(direction))}` : this.#empty(tyt('noVideos')) : this.#empty(tyt('readVideosFirst'))}
        ${this.#video ? this.#editor(this.#video) : ''}</div>
      <div><div class="heading"><h3>${tyt('uploadTitle')}</h3><span class="dim">${tyt('privateDefault')}</span></div>
        ${this.#gate('upload')}
        <div class="asset" data-asset>${this.#asset ? html`<span><strong>${this.#asset.name}</strong><small>${tyt('registeredVideo')}</small></span>` : html`<span class="footnote">${tyt('chooseRegistered')}</span>`}
          ${this.#button('asset', tyt(this.#asset ? 'changeVideo' : 'chooseVideo'), () => void this.#chooseAsset(), { off: !this.#can('upload') })}</div>
        <div class="form">${this.#input('uploadTitle', tyt('title'), 'text', { max: 100 })}${this.#area('uploadDescription', tyt('description'), 4)}${this.#input('uploadTags', tyt('tags'), 'text', { max: 500 })}
          <div class="form-row">${this.#privacy('uploadPrivacy')}${this.#kids('uploadKids')}${this.#synthetic('uploadSynthetic')}</div>
          ${f.uploadPrivacy === 'scheduled' ? this.#input('uploadTime', tyt('releaseTime'), 'datetime-local', { step: 'any' }) : ''}
          ${this.#select('uploadCategory', tyt('category'), CATEGORIES.map(id => [id, tyt(`category-${id}`)]))}
          <div class="line"><span class="footnote">${tyt('uploadNote')}</span>${this.#button('upload-review', tyt('reviewUpload'), () => this.#reviewUpload(), { main: true, off: !this.#can('upload') || !this.#channelId || !this.#asset || busy })}</div></div></div></section>`;
  }
  #editor(video: Video) {
    const at = video.status?.publishAt, private_ = video.status?.privacyStatus === 'private', busy = this.writeBusy;
    const current = at ? kstLabel(at) : video.schedule?.state === 'unknown' ? tyt('scheduleUnknown') : tyt('noSchedule');
    return html`<div class="form" data-editor><div class="heading"><h3>${tyt('videoDetails')}</h3><a href=${watchUrl(video.id)} target="_blank" rel="noopener noreferrer">${tyt('open')} ↗</a></div>
      ${this.#gate('manage')}
      ${this.#input('editTitle', tyt('title'), 'text', { max: 100 })}${this.#area('editDescription', tyt('description'), 4)}${this.#input('editTags', tyt('tags'), 'text', { max: 500 })}
      <div class="form-row">${this.#privacy('editPrivacy')}${this.#kids('editKids')}${this.#synthetic('editSynthetic')}</div>
      <div class="line">${this.#button('video-review', tyt('reviewChanges'), () => this.#reviewVideo(), { main: true, off: !this.#can('manage') || busy })}</div>
      <div class="heading"><h3>${tyt('scheduledPublishing')}</h3><span class="dim" data-schedule>${current}</span></div>
      ${private_ && this.#can('manage') ? html`${this.#input('editTime', tyt('releaseTime'), 'datetime-local', { step: 'any' })}<div class="line">
        ${this.#button('schedule-review', tyt(at ? 'reviewNewTime' : 'reviewSchedule'), () => this.#reviewSchedule(false), { off: busy })}
        ${at ? this.#button('schedule-cancel', tyt('cancelSchedule'), () => this.#reviewSchedule(true), { off: busy }) : ''}</div>` : ''}</div>`;
  }

  #playlistsTab() {
    const playlists = this.#playlists, chosen = playlists?.items.find(row => row.id === this.#playlist), entries = this.#entries, busy = this.writeBusy;
    return html`<section class="tools" data-tab-tools="playlists"><div>
        <div class="heading"><h3>${tyt('myPlaylists')}</h3>${this.#button('playlists', tyt('readPlaylists'), () => this.#readPlaylists(), { off: !this.#connected() || !this.#channelId })}</div>
        ${playlists ? playlists.items.length ? html`<div class="rows" data-playlists>${playlists.items.map(row => html`<button type="button" data-playlist=${row.id} aria-pressed=${String(row.id === this.#playlist)}
            ?disabled=${Boolean(this.#busy)} @click=${() => this.#readEntries(row.id)}><span><strong>${row.title}</strong><small>${row.privacyStatus ?? ''} · ${tyt('videoCount', { count: row.itemCount ?? '—' })}</small></span><span aria-hidden="true">›</span></button>`)}</div>
          ${this.#paging('playlists', playlists, direction => this.#readPlaylists(direction))}` : this.#empty(tyt('noPlaylists')) : this.#empty(tyt('readPlaylistsFirst'))}
        ${chosen ? html`<div class="form" data-entries><div class="heading"><h3>${chosen.title}</h3></div>
          <div class="controls two">${this.#videoChoice('playlistVideoId', tyt('addVideo'))}${this.#button('playlist-add-review', tyt('reviewAdd'),
            () => { if (this.#can('manage') && this.#fields.playlistVideoId) void this.#prepare('awiw_youtube_playlist_video_add', { playlistId: this.#playlist, videoId: this.#fields.playlistVideoId }, tyt('op-add')); },
            { off: !this.#can('manage') || !this.#fields.playlistVideoId || busy })}</div>
          ${entries ? entries.items.length ? html`<ol class="entries">${entries.items.map(row => html`<li><div><span>${row.title}</span>${this.#button('playlist-remove-review', tyt('remove'),
              () => { if (this.#can('manage')) void this.#prepare('awiw_youtube_playlist_video_remove', { playlistId: this.#playlist, playlistItemId: row.id }, tyt('op-remove')); },
              { off: !this.#can('manage') || busy })}</div></li>`)}</ol>${this.#paging('items', entries, direction => this.#readEntries(this.#playlist, direction))}` : this.#empty(tyt('emptyPlaylist')) : ''}</div>` : ''}</div>
      <div><div class="heading"><h3>${tyt('createPlaylist')}</h3></div>${this.#gate('manage')}
        <div class="form">${this.#input('playlistTitle', tyt('title'), 'text', { max: 150 })}${this.#area('playlistDescription', tyt('description'))}${this.#privacy('playlistPrivacy')}
          <div class="line">${this.#button('playlist-create-review', tyt('reviewPlaylist'), () => this.#reviewPlaylist(), { main: true, off: !this.#can('manage') || !this.#channelId || busy })}</div></div></div></section>`;
  }

  #commentsTab() {
    const comments = this.#comments, videos = this.#videos?.items ?? [], busy = this.writeBusy;
    return html`<section class="tools" data-tab-tools="comments"><div class="heading"><h3>${tyt('commentsTitle')}</h3></div>
      <div class="controls two">${this.#videoChoice('commentVideoId', tyt('video'))}<span class="line">${this.#button('comments', tyt('readComments'), () => this.#readComments(), { main: true, off: !this.#connected() || !this.#fields.commentVideoId })}
        ${!videos.length ? this.#button('videos', tyt('readVideosFirstShort'), () => this.#readVideos(), { off: !this.#connected() || !this.#channelId }) : ''}</span></div>
      ${this.#gate('manage')}
      ${comments ? comments.items.length ? html`<div data-comments>${comments.items.map(row => {
          const id = row.topLevelCommentId || row.id, replies = this.#replies.get(id);
          return html`<article class="comment" data-comment=${id}><header><strong>${row.authorDisplayName ?? ''}</strong><time>${day(row.publishedAt)}</time></header><p>${row.text ?? ''}</p>
            <div class="line">${this.#button('replies', tyt('readReplies', { count: row.totalReplyCount || 0 }), () => this.#readReplies(id))}</div>
            ${replies ? html`<div class="replies">${replies.items.length ? replies.items.map(reply => html`<p><strong>${reply.authorDisplayName ?? ''}</strong>${reply.text ?? ''}</p>`) : html`<p class="footnote">${tyt('noReplies')}</p>`}
              ${replies.next ? this.#button('replies-next', tyt('moreReplies'), () => this.#readReplies(id, true)) : ''}</div>` : ''}
            ${row.canReply !== false ? html`<label class="field plain"><span>${tyt('yourReply')}</span><textarea rows="2" maxlength="10000" data-reply=${id} .value=${this.#drafts.get(id) ?? ''} ?disabled=${!this.#can('manage')}
                @input=${(event: Event) => this.#drafts.set(id, (event.target as HTMLTextAreaElement).value)}></textarea></label>
              <div class="line end">${this.#button('reply-review', tyt('reviewReply'), () => this.#reviewReply(id), { off: !this.#can('manage') || busy })}</div>` : ''}</article>`;
        })}</div>${this.#paging('comments', comments, direction => this.#readComments(direction))}` : this.#empty(tyt('noComments')) : this.#empty(tyt('chooseComments'))}</section>`;
  }

  /** The review window: exactly what will be sent, what AWIW verified about the target, approve or deny. */
  #review() {
    const receipt = this.#operation?.receipt;
    if (!this.#reviewOpen || receipt?.status !== 'pending') return '';
    const input = receipt.arguments ?? {}, ready = Boolean(receipt.digest && receipt.arguments && receipt.review) && !this.#reviewBusy;
    const value = (key: string, item: unknown) => key === 'publishAt' ? item ? kstLabel(String(item)) : tyt('cancelKeepPrivate')
      : Array.isArray(item) ? item.join(', ') : typeof item === 'boolean' ? tyt(item ? 'yes' : 'no') : String(item ?? '');
    const label = (key: string) => { const text = tyt(`arg-${key}`); return text === `settingsYoutube.arg-${key}` ? key : text; };
    return html`<awiw-dialog open size="small" heading=${tyt('reviewTitle')} close-label=${tyt('closeUnapproved')} ?busy=${this.#reviewBusy} @awiw-close=${() => { this.#reviewOpen = false; this.#update(); }}>
      <div class="review" data-review><p class="lead">${this.#submitted?.title || receipt.title || ''}</p>
        <p>${tyt(input.publishAt ? 'reviewPublic' : input.publishAt === null ? 'reviewUnschedule' : 'reviewExact')}</p>
        ${this.#verified(receipt.review)}
        <dl data-arguments>${Object.entries(input).map(([key, item]) => html`<div><dt>${label(key)}</dt><dd>${value(key, item)}</dd></div>`)}</dl>
        ${receipt.review ? html`<details><summary>${tyt('verifiedRaw')}</summary><pre>${JSON.stringify(receipt.review, null, 2)}</pre></details>` : ''}
        <footer><button type="button" class="act" data-review-action="deny" ?disabled=${!ready} @click=${() => void this.#decide('deny')}>${tyt('deny')}</button>
          <button type="button" class="act approve" data-review-action="approve" ?disabled=${!ready} @click=${() => void this.#decide('approve')}>${tyt('approve')}</button></footer></div>
    </awiw-dialog>`;
  }
  #verified(review: unknown) {
    const value = review as { target?: Target; asset?: { filename?: string; bytes?: number } } | undefined;
    if (!value) return '';
    const target = value.target ?? {}, entries: [string, string][] = [];
    if (target.channel?.title) entries.push([tyt('arg-channelId'), target.channel.title]);
    if (value.asset?.filename) entries.push([tyt('videoFile'), `${value.asset.filename} · ${new Intl.NumberFormat().format(value.asset.bytes ?? 0)} B`]);
    if (target.before?.status?.publishAt) entries.push([tyt('currentRelease'), kstLabel(target.before.status.publishAt)]);
    if (target.before?.snippet?.title) entries.push([tyt('currentVideo'), target.before.snippet.title]);
    if (target.title) entries.push([tyt('arg-playlistId'), target.title]);
    const video = target.item?.title || target.video?.title;
    if (video) entries.push([tyt('video'), video]);
    if (target.authorDisplayName) entries.push([tyt('replyTo'), target.authorDisplayName]);
    if (target.text) entries.push([tyt('originalComment'), target.text]);
    return entries.length ? html`<h3>${tyt('verifiedTarget')}</h3><dl data-verified>${entries.map(([key, item]) => html`<div><dt>${key}</dt><dd>${item}</dd></div>`)}</dl>` : '';
  }
}
