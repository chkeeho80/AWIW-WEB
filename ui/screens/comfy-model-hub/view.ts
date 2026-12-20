// The model hub's decisions, without document, clock or server: what a file's state means, which file kind and folder
// are chosen, which models show for a search, what the line of files and the one button say, which download jobs
// belong on this page, which colour a family wears, and whether a review answer can be trusted.
import type { HubBundle, HubComponent, HubDestination, HubJob, HubReview, HubVariant } from '../../data/comfy-types.ts';
import type { ModelHubTarget } from '../../../shared/model-hub-address.js';

const STATUSES = new Set(['verified', 'present', 'outside-paths', 'candidates', 'conflict', 'unknown', 'missing', 'partial']);
export const ACTIVE = new Set(['queued', 'running', 'canceling']);
/** The kinds of work, in the order of the tabs (a bundle with no role is a dependency). */
const ROLE_ORDER = ['generation', 'videoGeneration', 'motionTransfer', 'upscale', 'musicGeneration', 'soundGeneration', 'speechGeneration', 'speechRecognition', 'dependency'];
export const ALIGNMENT_MODEL = 'qwen3-forced-aligner-0.6b';

export const roleOf = (bundle: HubBundle) => bundle.role || 'dependency';
export const variantStatus = (variant: HubVariant | undefined) => variant?.status || 'unknown';
/** The words of a record in the shown language, else its own. */
export const translated = (record: { translations?: Record<string, Record<string, string | undefined> | undefined> } & Record<string, unknown>, field: string, locale: string) =>
  record.translations?.[locale]?.[field] ?? (typeof record[field] === 'string' ? record[field] : '') ?? '';

/** File size as the old hub wrote it; '' when unknown (the screen says "not checked"). */
export function bytes(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '';
  return value >= 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(1)} GiB` : value >= 1024 ** 2 ? `${(value / 1024 ** 2).toFixed(1)} MiB` : `${Math.round(value / 1024)} KiB`;
}
/** Only plain https links without credentials leave the app. */
export function safeUrl(value: unknown) {
  try { const url = new URL(String(value)); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}

/** Finding an alternative does not replace a choice the person made deliberately (old comfy-model-hub-status.js). */
function defaultVariant(component: HubComponent, selectedId?: string) {
  const variants = component.variants || [], selected = variants.find(item => item.id === selectedId);
  if (selected) return selected;
  const original = variants.find(item => item.id === component.defaultVariantId) || variants[0];
  if (original?.status === 'verified') return original;
  const preferred = variants.find(item => item.id === component.preferredVariantId);
  if (preferred?.status === 'verified' && preferred.presetCompatible !== false) return preferred;
  return variants.find(item => item.status === 'verified' && item.presetCompatible !== false) || original;
}

type FileSummary = { status: string; label: string; count: number | null; complete: boolean; counts: Record<string, number> };
/** Counts required components, not alternative file kinds or runtime support. A partly installed bundle can still have
 *  genuinely missing files; it must not look like one whose files merely await identity checks. */
export function bundleFileSummary(bundle: HubBundle): FileSummary {
  const status = STATUSES.has(bundle.availabilityStatus ?? '') ? bundle.availabilityStatus as string : 'unknown';
  const required = (bundle.components || []).filter(component => component.required !== false);
  const counts = { required: required.length, verified: 0, missing: 0, unverified: 0, unknown: 0, outside: 0, conflict: 0 };
  const complete = required.length > 0 && required.every(component => STATUSES.has(component.availabilityStatus ?? '') && component.availabilityStatus !== 'partial');
  for (const { availabilityStatus: state } of required) {
    if (state === 'verified') counts.verified++;
    else if (state === 'missing') counts.missing++;
    else if (state === 'present' || state === 'candidates') counts.unverified++;
    else if (state === 'outside-paths') counts.outside++;
    else if (state === 'conflict') counts.conflict++;
    else counts.unknown++;
  }
  if (!complete) return { status: 'unknown', label: 'fileStatusMetadataIncomplete', count: null, counts, complete: false };
  let label = 'fileStatusUnchecked', count = counts.unknown;
  if (status === 'verified') { label = 'fileStatusVerified'; count = counts.verified; }
  else if (status === 'outside-paths') { label = 'fileStatusOutside'; count = counts.outside; }
  else if (status === 'conflict') { label = 'fileStatusConflict'; count = counts.conflict; }
  else if (status === 'missing' || status === 'partial' && counts.missing) { label = 'fileStatusMissing'; count = counts.missing; }
  else if (status === 'present' || status === 'candidates' || status === 'partial' && counts.unverified) { label = 'fileStatusUnverified'; count = counts.unverified; }
  else if (status === 'partial' && !counts.unknown) { label = 'fileStatusIncomplete'; count = 0; }
  return { status, label, count, counts, complete: true };
}

/** ready: lit mark; need: files to get; check: something to look at. */
export function bundleTone(bundle: HubBundle): 'ready' | 'need' | 'check' {
  const runtime = bundle.runtimeAvailability;
  if (runtime) return runtime.ready ? 'ready' : runtime.modelReady ? 'check' : 'need';
  const summary = bundleFileSummary(bundle);
  return summary.status === 'verified' ? 'ready' : summary.status === 'missing' || summary.status === 'partial' && summary.counts.missing ? 'need' : 'check';
}
export const fileTone = (variant: HubVariant | undefined) => variant?.status === 'verified' ? 'ok' : variant?.status === 'missing' ? 'no' : 'un';
/** The colour group of a file's role on the line (old: five colours per role). */
export const roleColour = (role = '') =>
  /diffusion|checkpoint|unet|tts|asr/.test(role) ? 'model' : /text_enc|^clip$/.test(role) ? 'text' : /vae/.test(role) ? 'vae' : /lora/.test(role) ? 'lora' : 'other';

/** The old hub's hue of a family: a hash of its name, 0–359. */
function familyHue(name = '') {
  let hue = 0;
  for (const letter of name) hue = (hue * 31 + letter.charCodeAt(0)) % 360;
  return hue;
}
/** The hues of --color-family-1…8 (ui/design-values.css): the middles of the eight groups the families in the catalogue
 *  fell into on the old continuous wheel (2026-12-19, decision 14-2). A family wears the nearest. */
const FAMILY_HUES = [6, 48.5, 120.5, 145.5, 187, 222, 273, 320];
export function familyColour(name = '') {
  const hue = familyHue(name);
  let best = 0, distance = 360;
  FAMILY_HUES.forEach((center, index) => {
    const away = Math.min(Math.abs(hue - center), 360 - Math.abs(hue - center));
    if (away < distance) { distance = away; best = index; }
  });
  return best + 1;
}

/* ---------- which models show ---------- */

export function visibleBundles(bundles: readonly HubBundle[], query: string, onlyNeeded: boolean, locale: string) {
  const text = query.trim().toLowerCase();
  const words = (bundle: HubBundle) => [bundle.name, bundle.family, translated(bundle, 'summary', locale),
    ...(bundle.components || []).flatMap(item => [translated(item, 'label', locale), ...(item.variants || []).flatMap(variant => [translated(variant, 'label', locale), variant.filename])])].join(' ').toLowerCase();
  const list = bundles.filter(bundle => (!onlyNeeded || bundleTone(bundle) === 'need') && (!text || words(bundle).includes(text)));
  const roles = [...new Set([...ROLE_ORDER, ...list.map(roleOf)])];
  return roles.flatMap(role => list.filter(bundle => roleOf(bundle) === role));
}
/** Moving to `next`: +1 when it stands right of the current model, −1 left (the hero slides that way). */
export const directionTo = (list: readonly HubBundle[], current: string, next: string) =>
  Math.sign(list.findIndex(item => item.id === next) - list.findIndex(item => item.id === current)) || 1;
/** After a filter changed, the model stays if still listed, else the first listed. */
export const keepListed = (list: readonly HubBundle[], selected: string) => list.length && !list.some(item => item.id === selected) ? list[0].id : selected;

/* ---------- the arrival address (?bundle&components&returnTo) ---------- */

export const targetedSubset = (target: ModelHubTarget, selected: string) => Array.isArray(target.componentIds) && (!target.bundleId || selected === target.bundleId);
export function invalidSubset(target: ModelHubTarget, bundle: HubBundle | undefined) {
  if (!targetedSubset(target, bundle?.id ?? '')) return false;
  const ids = target.componentIds ?? [];
  return !target.bundleId || !ids.length || ids.some(id => !bundle?.components.some(component => component.id === id));
}

/* ---------- the chosen file kind and folder of each file ---------- */

export type Stored = { variantId?: string; destinationId?: string; destinationPath?: string; included?: boolean; automatic?: boolean };
type Choice = { variant: HubVariant | undefined; destination: HubDestination | undefined; destinationPath: string; included: boolean; remember: Stored | null };
/** What a file uses: the person's choice, else a verified file already on this PC, else the default kind. `remember` is
 *  what the screen keeps when a verified file was picked by itself, so a later check does not take it back. */
export function choiceOf(component: HubComponent, stored: Stored | undefined, subset: readonly string[] | null): Choice {
  const previous = component.variants?.find(item => item.id === stored?.variantId);
  const keepPrevious = !stored?.automatic || previous?.status === 'verified';
  const next = defaultVariant(component, keepPrevious ? stored?.variantId : undefined);
  const variant = stored?.automatic && previous && next?.status !== 'verified' ? previous : next;
  let remember: Stored | null = null, kept = stored;
  if (variant?.status === 'verified' && (!stored?.variantId || stored.automatic)) {
    remember = { ...(stored?.variantId === variant.id ? stored : { included: stored?.included }), variantId: variant.id, automatic: true };
    if (remember.variantId !== stored?.variantId || !stored?.automatic) kept = remember; else remember = null;
  }
  const destination = variant?.destinations?.find(item => item.id === kept?.destinationId) || variant?.destinations?.find(item => item.id === variant.destinationId) || variant?.destinations?.[0];
  const destinationPath = kept?.variantId === variant?.id && typeof kept?.destinationPath === 'string' ? kept.destinationPath : '';
  return { variant, destination, destinationPath, included: kept?.included ?? (subset ? subset.includes(component.id) : component.required !== false), remember };
}

/** How many other models use the same file (same SHA256). */
export function sharedCount(bundles: readonly HubBundle[], selected: string, variant: HubVariant | undefined) {
  if (!variant?.sha256) return 0;
  return bundles.filter(bundle => bundle.id !== selected && (bundle.components || []).some(component => (component.variants || []).some(item => item.sha256 === variant.sha256))).length;
}
/** Seven files or more: the ones under 100 MiB fold into "N small files". */
export const smallFiles = (components: readonly HubComponent[], sizeOf: (component: HubComponent) => number) =>
  components.length > 6 ? components.filter(component => sizeOf(component) < 100 * 1024 ** 2) : [];

/* ---------- jobs ---------- */

/** Jobs of this environment worth a line: running, retryable after a failure, or done with something to do next. */
export const pageJobs = (jobs: readonly HubJob[], environmentId: string) => jobs.filter(job => job.environmentId === environmentId && (ACTIVE.has(job.status)
  || ['failed', 'interrupted', 'canceled'].includes(job.status) && job.retryable
  || job.status === 'complete' && (job.warning || job.hasWarning || job.loaderConnection?.restartRequired === true || ['restart-required', 'needs-connection'].includes(job.loaderConnection?.status ?? ''))));
export const activeJob = (jobs: readonly HubJob[], environmentId: string, bundleId: string) =>
  jobs.find(job => job.environmentId === environmentId && job.bundleId === bundleId && ACTIVE.has(job.status));
/** A job's next step after it is done. */
export function jobNextStep(job: HubJob) {
  const connection = job.loaderConnection, restart = connection?.restartRequired === true || connection?.status === 'restart-required', connect = connection?.status === 'needs-connection';
  return { restart, connect, step: restart ? 'restartRequired' : connect ? 'connectionRequired' : connection?.status === 'connected' ? 'loaderConnected' : '' };
}
export const jobProgress = (job: HubJob) => typeof job.totalBytes === 'number' && job.totalBytes > 0 ? Math.min(100, Math.max(0, (job.bytes || 0) / job.totalBytes * 100)) : null;
/** The ids of running jobs that have ended since the last read (the bundle list is read again). */
export const endedJobs = (before: readonly HubJob[], after: readonly HubJob[]) =>
  before.filter(job => ACTIVE.has(job.status)).map(job => job.id).filter(id => after.some(job => job.id === id && !ACTIVE.has(job.status)));

/* ---------- the line of files, the head line and the one button ---------- */

export type Row = Choice & { component: HubComponent };
/** Each file's stretch: as long as it is heavy; a running download fills its stretches in file order. */
export function beamParts(rows: readonly Row[], job: HubJob | undefined) {
  let left = Number(job?.bytes) || 0;
  const got = new Map<string, number>();
  for (const file of job?.files || []) {
    const size = Number(file.sizeBytes) || 0, done = file.status === 'existing' ? size : Math.min(size, left);
    if (file.status !== 'existing') left -= done;
    got.set(file.componentId, size ? done / size : 0);
  }
  return rows.filter(row => row.variant).map(row => {
    const tone = fileTone(row.variant), flowing = Boolean(job) && got.has(row.component.id) && tone !== 'ok';
    return { id: row.component.id, tone, included: row.included, flowing, colour: roleColour(row.component.role),
      part: flowing ? Math.round((got.get(row.component.id) ?? 0) * 1000) / 10 : tone === 'no' ? 0 : 100,
      grow: Math.max((Number(row.variant?.sizeBytes) || 0) / 1024 ** 3, .35).toFixed(3) };
  });
}
/** The sub-line under the title. */
export function heroFacts(bundle: HubBundle, rows: readonly Row[], job: HubJob | undefined) {
  const used = rows.filter(row => row.included && row.variant), total = used.reduce((sum, row) => sum + (Number(row.variant?.sizeBytes) || 0), 0);
  const pending = used.filter(row => row.variant?.status === 'missing'), need = pending.reduce((sum, row) => sum + (Number(row.variant?.sizeBytes) || 0), 0);
  const required = rows.filter(row => row.component.required !== false);
  return { rest: String(bundle.name).split(' · ').slice(1).join(' · '), total, files: used.length, need, pending: pending.length,
    left: job ? Math.max(0, (job.totalBytes || 0) - (job.bytes || 0)) : null, ready: required.filter(row => row.variant?.status === 'verified').length, required: required.length };
}
/** What the one button and the folders beside it say. */
export function footFacts(rows: readonly Row[], invalid: boolean) {
  const included = rows.filter(row => row.included && row.variant);
  const pending = included.filter(row => !['verified', 'outside-paths'].includes(row.variant?.status ?? ''));
  const connecting = included.filter(row => row.variant?.status === 'outside-paths');
  const known = pending.every(row => Number.isSafeInteger(row.variant?.sizeBytes) && (row.variant?.sizeBytes ?? -1) >= 0);
  const size = pending.reduce((sum, row) => sum + (Number.isSafeInteger(row.variant?.sizeBytes) ? row.variant?.sizeBytes ?? 0 : 0), 0);
  const destinations = included.filter(row => !['present', 'verified'].includes(row.variant?.status ?? '') && (row.variant?.status !== 'outside-paths' || row.variant.connectionAvailable === true));
  const outside = included.some(row => row.variant?.status === 'outside-paths' && row.variant.connectionAvailable !== true);
  const canReview = !invalid && included.length > 0 && !outside && included.every(row => Boolean(row.destinationPath || row.destination));
  return { included, pending, connecting, known, size, destinations, outside, canReview, verified: included.filter(row => row.variant?.status === 'verified').length };
}
/** The files sent for review (all chosen files, or one outside file to connect). */
export const reviewFiles = (rows: readonly Row[]) => rows.filter(row => row.variant).map(row => ({
  componentId: row.component.id, variantId: row.variant?.id,
  ...(row.destinationPath ? { destinationPath: row.destinationPath } : row.destination ? { destinationId: row.destination.id } : {}),
}));

/** A review answer is used only when it matches what was asked, has not expired and every file is complete. */
export function reviewValid(reply: HubReview | null, asked: { environmentId: string; bundleId: string; files: readonly { componentId: string; variantId?: string }[] }, now: number) {
  if (!reply?.reviewId || reply.environmentId !== asked.environmentId || reply.bundleId !== asked.bundleId) return false;
  const expires = Date.parse(reply.expiresAt);
  if (!Number.isFinite(expires) || expires <= now || !Array.isArray(reply.files) || reply.files.length !== asked.files.length) return false;
  if (new Set(reply.files.map(file => file.componentId)).size !== asked.files.length) return false;
  return reply.files.every(file => asked.files.some(item => item.componentId === file.componentId && item.variantId === file.variantId)
    && ['download', 'existing'].includes(file.status) && typeof file.destination === 'string' && Boolean(file.destination)
    && /^[a-f0-9]{64}$/i.test(file.sha256) && /^[a-f0-9]{40}$/i.test(file.revision) && Number.isSafeInteger(file.sizeBytes) && file.sizeBytes > 0);
}
/** The wheel turns to the next model when there is nothing to scroll; small or too quick turns do nothing (old 420 ms). */
export function wheelStep(deltaX: number, deltaY: number, canScroll: (down: boolean) => boolean, sinceLast: number) {
  const sideways = Math.abs(deltaX) > Math.abs(deltaY), amount = sideways ? deltaX : deltaY;
  if (Math.abs(amount) < 8) return { step: 0, scrolled: false };
  if (!sideways && canScroll(amount > 0)) return { step: 0, scrolled: true };
  if (sinceLast < 420) return { step: 0, scrolled: false };
  return { step: amount > 0 ? 1 : -1, scrolled: false };
}
