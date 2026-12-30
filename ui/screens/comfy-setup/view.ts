// Everything the ComfyUI setup screen shows, worked out in one place: which part, which state, which buttons.
// No document, clock or server here.
import { managedFailureNextAction, managedUnknownFailure, managedDefaultNextAction, managedVcRuntimeStatuses, managedSageStatuses }
  from '../../../shared/comfy-managed-codes.js';
import type { Inspection, ManagedForm, ManagedInfo, ManagedJob, ManagedReview, Requirements, SystemInfo } from '../../data/comfy-types.ts';
import { acceleratorRunning, jobRunning } from '../../data/comfy-setup.ts';

export type SetupMode = 'choice' | 'existing' | 'guide' | 'managed';
export type SetupBusy = '' | 'browse' | 'inspect' | 'register' | 'system' | 'managed-load' | 'managed-review' | 'managed-start'
  | 'managed-cancel' | 'managed-job' | 'managed-accelerator-retry';
export type SetupButton = { id: string; label: string; value?: string; primary: boolean; disabled: boolean };
/** The form fields as typed (number fields give text; empty when the browser finds no number). */
export type ManagedFormText = { target: string; name: string; port: string; profile: string };

type SetupInput = {
  mode: SetupMode;
  /** How the screen was opened: E5 edits a registration, E6 shows the built-in installation, E3–E6 came from the launcher. */
  entry: { editing: boolean; builtinFromLauncher: boolean; fromLauncher: boolean };
  returnTo: string;
  busy: SetupBusy;
  error: string;
  existing: { ownership: string; path: string; name: string; python: string; port: string;
    inspection: Inspection | null; inspectedPath: string; inspectedPython: string };
  system: SystemInfo | null;
  managed: { info: ManagedInfo | null; infoError: string; form: ManagedFormText;
    review: ManagedReview | null; reviewForm: ManagedForm | null; job: ManagedJob | null; jobError: string };
  now: number;
};

/** F9: the one port check. Number fields hand over text; anything but a whole number in range is no port. */
function portNumber(value: string | number, lowest: number): number | null {
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return null;
  const port = Number(text);
  return port >= lowest && port <= 65535 ? port : null;
}

/** F4: the form starts from the server's defaults, the only place the default name is written. */
export const managedDefaults = (info: ManagedInfo): ManagedFormText => ({
  target: info.defaults.target || '', name: info.defaults.name || '', port: String(info.defaults.port || ''),
  profile: info.defaults.profile || info.profiles[0]?.id || '',
});
/** "Install in another folder": an empty folder, the server's default name, the rest kept. */
export const anotherFolderForm = (form: ManagedFormText, info: ManagedInfo): ManagedFormText => ({ ...form, target: '', name: managedDefaults(info).name });
/** "Resume": the failed job's own settings. */
export const resumeForm = (job: ManagedJob, info: ManagedInfo): ManagedFormText => ({
  target: job.target || '', name: job.name || managedDefaults(info).name, port: String(job.port || info.defaults.port || ''), profile: job.profile || '',
});
/** What is sent for a review, and kept to tell whether the review still matches the form. */
export const managedFormOf = (form: ManagedFormText): ManagedForm => ({ target: form.target.trim(), name: form.name.trim(), port: Number(form.port), profile: form.profile });

const retryable = (job: ManagedJob | null) => ['failed', 'canceled', 'interrupted'].includes(job?.status ?? '');
const recoveryBlocked = (job: ManagedJob) => job.failure?.retryable === false || ['installing', 'installation-running', 'installation-state-unknown'].includes(job.vcRuntime?.status ?? '');
const vcRecheck = (job: ManagedJob | null) => Boolean(job && !job.preparationOnly && retryable(job)
  && ['installation-running', 'installation-state-unknown'].includes(job.vcRuntime?.status ?? '')
  && ['managed-install-vc-runtime-running', 'managed-install-vc-runtime-unknown'].includes(job.failure?.code ?? ''));
const polling = (job: ManagedJob) => jobRunning(job) || acceleratorRunning(job);

/** Why a new installation, or resuming `jobId`, must wait: a job runs, or one needs its Windows installer checked first. */
export function waitBeforeInstall(jobs: readonly ManagedJob[], jobId: string) {
  if (jobs.some(job => recoveryBlocked(job) && !(job.id === jobId && vcRecheck(job)))) return 'managedFailure-check-vc-runtime-installation-state';
  return jobs.some(polling) ? 'managedAlreadyRunning' : null;
}

/** The known jobs: the live one first, then the server's list. */
const jobsOf = ({ info, job }: SetupInput['managed']) => [...(job ? [job] : []), ...(info?.jobs ?? []).filter(item => item.id !== job?.id)].slice(0, 30);

/** Which job to show on opening (A66): the asked one, this environment's, the built-in one (E6), a running one, the first not replaced. */
export function jobToShow(info: ManagedInfo, wanted: { jobId: string; environmentId: string; builtin: boolean }) {
  const jobs = info.jobs;
  return (jobs.find(job => job.id === wanted.jobId) ?? jobs.find(job => wanted.environmentId && job.environmentId === wanted.environmentId)
    ?? (wanted.builtin ? jobs.find(job => job.id === info.builtin.jobId) : undefined) ?? jobs.find(polling) ?? jobs.find(job => !job.supersededBy))?.id ?? '';
}

/**
 * F2: the installation to open when a job finishes — once per job. The job is read in one place (data/comfy-setup.ts),
 * and this says whether the change from `previous` to `next` is the moment to open it.
 */
export function finishedInstall(previous: ManagedJob | null, next: ManagedJob | null, opened: ReadonlySet<string>) {
  if (!next || next.status !== 'complete' || !next.environmentId || opened.has(next.id)) return null;
  return previous && jobRunning(previous) && previous.id === next.id ? { jobId: next.id, environmentId: next.environmentId } : null;
}

const GUIDES: Record<string, string> = { portable: 'https://docs.comfy.org/installation/comfyui_portable_windows',
  manual: 'https://docs.comfy.org/installation/manual_install', review: 'https://docs.comfy.org/installation/system_requirements' };
/** Only an https page of docs.comfy.org is opened; anything else falls back to the fixed guide. */
function safeGuide(value: string | undefined, method: string) {
  try { const url = new URL(value ?? ''); if (url.protocol === 'https:' && url.hostname === 'docs.comfy.org' && !url.username && !url.password) return url.href; } catch { /* not an address */ }
  return GUIDES[method] ?? GUIDES.review;
}
const REASONS: Record<string, string> = { 'windows-gpu': 'reasonWindowsGpu', 'apple-silicon': 'reasonAppleSilicon', linux: 'reasonLinux',
  'unknown-gpu': 'reasonUnknownGpu', 'unsupported-platform': 'reasonUnsupported' };

function existingView(input: SetupInput, button: (id: string, label: string, options?: Partial<SetupButton>) => SetupButton) {
  const { existing, busy, entry } = input, info = existing.inspection;
  const fresh = Boolean(info && existing.inspectedPath === existing.path.trim() && existing.inspectedPython === existing.python.trim());
  const canRegister = fresh && info?.python.exists === true && Boolean(existing.python.trim() && existing.name.trim()) && portNumber(existing.port, 1) !== null;
  const state = busy === 'browse' ? 'browsing' : busy === 'inspect' ? 'inspecting' : busy === 'register' ? 'saving'
    : !info ? 'empty' : !fresh ? 'stale' : !info.python.exists ? 'pythonMissing' : 'inspected';
  return {
    state, title: entry.editing ? 'editTitle' : 'existingTitle', externalWarning: existing.ownership !== 'internal',
    staleWarning: Boolean(info) && !fresh, pythonMissing: Boolean(info) && !info?.python.exists, portWrong: portNumber(existing.port, 1) === null,
    installationType: info ? (['portable', 'venv', 'manual'].includes(info.installationType) ? info.installationType : 'unknown') : '',
    buttons: [
      button('browse', 'browse', { value: 'path' }),
      button('inspect', busy === 'inspect' ? 'analyzing' : 'analyze', { primary: !info }),
      ...(info ? [button('register', busy === 'register' ? 'registering' : entry.editing ? 'save' : 'register', { primary: true, disabled: !canRegister })] : []),
    ],
  };
}

function guideView(input: SetupInput, button: (id: string, label: string, options?: Partial<SetupButton>) => SetupButton) {
  const system = input.system, recommendation = system?.recommendation;
  const method = ['portable', 'manual', 'review'].includes(recommendation?.method ?? '') ? recommendation!.method : 'review';
  return {
    state: input.busy === 'system' ? 'checking' : system ? 'checked' : 'unchecked',
    method, reason: REASONS[recommendation?.reason ?? ''] ?? 'reasonUnknownGpu',
    guideUrl: safeGuide(recommendation?.guideUrl, method),
    steps: !system ? [] : method === 'portable' ? ['portableStep1', 'portableStep2', 'portableStep3'] : method === 'manual' ? ['manualStep1', 'manualStep2', 'manualStep3'] : ['reviewStep1', 'reviewStep2'],
    links: { portable: GUIDES.portable, manual: GUIDES.manual },
    /** The manual method's two more steps. */
    manualLinks: method === 'manual' && system ? { python: `${GUIDES.manual}#create-a-virtual-environment`, gpu: `${GUIDES.manual}#install-gpu-and-comfyui-dependencies` } : null,
    buttons: [
      button('browse', 'browse', { value: 'diskPath' }),
      button('system', input.busy === 'system' ? 'systemChecking' : 'systemCheck', { primary: !system }),
      button('installed', 'selectInstalled', { primary: true }),
    ],
  };
}

const VC_LABELS: Record<string, string> = { checking: 'managedVcChecking', downloading: 'managedVcDownloading', 'verifying-installer': 'managedVcVerifying',
  installing: 'managedVcInstalling', 'installation-running': 'managedVcPending', 'installation-state-unknown': 'managedVcUnknown', 'restart-required': 'managedVcRestart' };

function jobView(input: SetupInput, job: ManagedJob, button: (id: string, label: string, options?: Partial<SetupButton>) => SetupButton) {
  const info = input.managed.info!, builtin = info.builtin;
  const isBuiltin = job.id === builtin.jobId || Boolean(job.environmentId && job.environmentId === builtin.environmentId);
  const registrationMissing = isBuiltin && builtin.status === 'registration-missing', active = jobRunning(job);
  const steps = job.steps ?? [], done = steps.filter(step => step.status === 'complete').length;
  const accelerators = job.accelerators ?? (isBuiltin ? builtin.accelerators : null);
  const sageShown = accelerators && managedSageStatuses.includes(accelerators.status) && !['not-prepared', 'unverified'].includes(accelerators.status);
  const vc = job.vcRuntime && managedVcRuntimeStatuses.includes(job.vcRuntime.status) ? job.vcRuntime : null;
  const failureCode = job.failure?.code && Object.hasOwn(managedFailureNextAction, job.failure.code) ? job.failure.code : managedUnknownFailure;
  const nextAction = (Object.values(managedFailureNextAction) as string[]).includes(job.failure?.nextAction ?? '') ? job.failure!.nextAction! : managedDefaultNextAction;
  const recheck = vcRecheck(job), finalizing = active && ['register', 'start'].includes(job.stage ?? '');
  const state = registrationMissing ? 'registrationMissing' : job.supersededBy ? 'superseded' : active ? (job.vcRuntime?.status === 'installing' ? 'vcInstalling' : finalizing ? 'finalizing' : 'running')
    : job.status === 'complete' ? 'complete' : recheck ? 'vcRecheck' : retryable(job) && job.preparationOnly ? 'preparationFailed' : retryable(job) ? job.status : 'unknown';
  const main = active ? [button('managed-cancel', 'managedCancel', { disabled: finalizing || job.vcRuntime?.status === 'installing' })]
    : job.supersededBy ? [button('managed-job', 'managedPreparationSuperseded', { value: job.supersededBy })]
    : retryable(job) ? [job.preparationOnly
      ? button('managed-default', 'managedPreparationRetry', { primary: true, disabled: job.failure?.retryable === false })
      : button('managed-resume', recheck ? 'managedVcRecheck' : 'managedRetry', { value: job.id, primary: true, disabled: job.failure?.retryable === false && !recheck })]
    : job.environmentId && !registrationMissing ? [button('managed-open', 'managedOpen', { value: job.id, primary: true })] : [];
  return {
    id: job.id, name: job.name ?? '', log: typeof job.output === 'string' ? job.output : null, state, status: registrationMissing ? 'registration-missing' : job.status,
    help: registrationMissing ? 'managedRegistrationMissingHelp' : job.status === 'complete' ? 'managedCompleteHelp' : active ? 'managedBackground'
      : recheck ? 'managedVcRecheckHelp' : retryable(job) ? 'managedRetryHelp' : '',
    progress: active ? { stage: job.stage ?? '', done, total: steps.length } : null,
    finalizing, steps,
    vc: vc ? { status: vc.status, version: /^\d+\.\d+\.\d+\.\d+$/.test(vc.after?.installedVersion || vc.before?.installedVersion || '') ? (vc.after?.installedVersion || vc.before?.installedVersion)! : '', label: vc.status === 'ready' ? (vc.installed ? 'managedVcInstalled' : 'managedVcReady') : VC_LABELS[vc.status] ?? 'managedVcNeedsAttention' } : null,
    sage: sageShown ? { status: accelerators!.status, version: accelerators!.version ?? '', error: typeof accelerators!.error === 'string' ? accelerators!.error : accelerators!.error?.message ?? '',
      retry: isBuiltin && job.status === 'complete' && ['failed', 'interrupted'].includes(accelerators!.status) } : null,
    error: typeof job.error === 'string' ? job.error : job.error?.message ?? '',
    failure: job.error ? { code: failureCode, nextAction } : null,
    pollFailed: input.managed.jobError,
    preparationOnly: Boolean(job.preparationOnly),
    release: releaseOf(job),
    summary: { root: job.root || job.target || '', python: job.python ?? '', output: job.outputDirectory ?? '',
      version: job.software?.comfyTag || job.comfyVersion || job.release?.tag || '',
      profile: info.profiles.find(item => item.id === job.profile)?.label || job.profile || '', port: job.port ? String(job.port) : '' },
    buttons: [...main, button('managed-refresh', 'managedRefresh'),
      ...(!active && info.supported ? [button('managed-new', 'managedNew', { disabled: acceleratorRunning({ ...job, accelerators }) || job.failure?.retryable === false })] : [])],
  };
}

/** The release line of a review or a job (latest stable or AWIW's pinned fallback), when the server said which. */
function releaseOf(value: ManagedJob | ManagedReview) {
  const release = value.release;
  if (!release) return null;
  return { label: release.selection === 'latest-stable' ? 'managedLatestStable' : 'managedPinnedFallback', tag: value.software?.comfyTag || release.tag || '',
    reason: release.reason ?? '', schema: value.compatibility?.status === 'ready' ? 'managedSchemaReady' : 'managedSchemaPending' };
}

/** Free space for the folder in question: the review's or job's own measurement, else the default folder's when it is the same folder. */
function requirementsOf(info: ManagedInfo, basis: { target?: string; profile?: string | null; preparationOnly?: boolean; requirements?: Requirements }, formProfile: string) {
  const target = basis.target || info.defaults.target || '';
  const profile = basis.preparationOnly && basis.profile === null ? null : basis.profile || formProfile;
  const source = info.requirements.target === basis.target ? info.requirements : basis.requirements ?? (info.requirements.target === target ? info.requirements : null);
  const minimum = info.profiles.find(item => item.id === profile)?.minimumFreeBytes ?? (source?.profile === profile ? source?.minimumFreeBytes ?? null : null);
  const measured = Boolean(source && source.target === target && source.status === 'measured' && Number.isFinite(source.freeBytes));
  return { target, minimum: minimum ?? null, free: measured ? source!.freeBytes : null, checkedPath: measured ? source!.checkedPath ?? '' : '', checkedAt: measured ? source!.checkedAt ?? '' : '' };
}

function managedView(input: SetupInput, button: (id: string, label: string, options?: Partial<SetupButton>) => SetupButton) {
  const { info, infoError, form, review, reviewForm, job } = input.managed, busy = input.busy;
  if (!info) return { state: infoError ? 'loadFailed' : 'loading', buttons: infoError ? [button('managed-load', 'managedRefresh')] : [] };
  if (!info.supported && !job) return { state: 'unsupported', reason: info.reason ?? '', buttons: [button('mode', 'guide', { value: 'guide' }), button('mode', 'existing', { value: 'existing' })] };
  const jobs = jobsOf(input.managed);
  const blocked = jobs.some(item => polling(item) || recoveryBlocked(item));
  const canReview = info.supported && !blocked && Boolean(form.target.trim() && form.name.trim()) && portNumber(form.port, 1024) !== null
    && info.profiles.some(profile => profile.id === form.profile);
  const expires = typeof review?.expiresAt === 'number' ? review.expiresAt : Date.parse(review?.expiresAt ?? '');
  const reviewFresh = Boolean(review?.reviewId && Number.isFinite(expires) && input.now < expires
    && (JSON.stringify(reviewForm) === JSON.stringify(managedFormOf(form))));
  const resumeRecheck = vcRecheck(jobs.find(item => item.id === review?.resumeJobId) ?? null);
  const showJob = job && !review;
  const basis = review ?? (showJob ? job : { target: form.target });
  const formState = busy === 'managed-review' ? 'reviewing' : busy === 'managed-start' ? 'starting' : !review ? 'form' : reviewFresh ? 'reviewed' : 'reviewStale';
  return {
    state: showJob ? 'job' : formState,
    prepareBuiltin: info.builtin.status === 'not-prepared' ? button('managed-default', 'prepareBuiltin', { primary: true }) : null,
    job: showJob ? jobView(input, job, button) : null,
    requirements: requirementsOf(info, basis, form.profile),
    /** The free space measured is for another folder than the one typed: shown as not known. */
    storageStale: !review && !showJob && form.target.trim() !== info.requirements.target,
    gpus: info.system?.gpus ?? [],
    review: review ? { target: review.target ?? '', root: review.root ?? '', python: review.python ?? '', output: review.outputDirectory ?? '', version: review.comfyVersion ?? '',
      profile: info.profiles.find(item => item.id === review.profile)?.label || review.profile || '', release: releaseOf(review), steps: review.steps ?? [] } : null,
    /** A resumed installation is reviewed alone, without the form. */
    resume: Boolean(review?.resumeJobId),
    form: showJob ? null : {
      cpu: form.profile === 'cpu', portWrong: portNumber(form.port, 1024) === null,
      reviewWarning: Boolean(review) && !reviewFresh,
      consent: resumeRecheck ? 'managedVcRecheckHelp' : 'managedConsent',
      buttons: [
        button('browse', 'browse', { value: 'managedTarget' }),
        ...(review?.resumeJobId ? [] : [button('managed-review', busy === 'managed-review' ? 'managedReviewing' : 'managedReview', { primary: !review, disabled: !canReview })]),
        ...(review ? [button('managed-start', busy === 'managed-start' ? 'managedStarting' : resumeRecheck ? 'managedVcRecheck' : review.resumeJobId ? 'managedResumeInstall' : 'managedInstall',
          { primary: true, disabled: !reviewFresh })] : []),
        ...(review?.resumeJobId ? [button('managed-resume', 'managedReview', { value: review.resumeJobId })] : []),
      ],
    },
    history: jobs.map(item => ({ id: item.id, name: item.name || item.target || item.id, where: item.target || item.root || '', status: item.status })),
  };
}

export function setupView(input: SetupInput) {
  const { mode, entry, busy } = input;
  const button = (id: string, label: string, options: Partial<SetupButton> = {}): SetupButton =>
    ({ id, label, primary: false, ...options, disabled: Boolean(busy) || Boolean(options.disabled) });
  return {
    mode, busy: Boolean(busy), error: input.error,
    back: {
      /** Top "back to the environment" (opened from the launcher). */
      toEnvironment: entry.fromLauncher,
      /** Top "back to my work" (`?returnTo=`). */
      toWork: input.returnTo || null,
      /** In-screen "← choose another way" (not when editing a registration or showing the built-in installation). */
      chooseAgain: mode !== 'choice' && !(mode === 'managed' && entry.builtinFromLauncher) && !(mode === 'existing' && entry.editing),
    },
    choice: mode === 'choice' ? { buttons: [button('mode', 'managedChoice', { value: 'managed' }), button('mode', 'existing', { value: 'existing' }), button('mode', 'managedManualGuide', { value: 'guide' })] } : null,
    existing: mode === 'existing' ? existingView(input, button) : null,
    guide: mode === 'guide' ? guideView(input, button) : null,
    managed: mode === 'managed' ? managedView(input, button) : null,
  };
}
export type SetupView = ReturnType<typeof setupView>;
