// The built-in installation part of the setup screen (mode "managed"): what it prepares, the drive and hardware,
// the form and its review, and one installation job with its progress, Windows runtime, SageAttention, failure and log.
import { html, nothing, type TemplateResult } from 'lit';
import type { ManagedInfo } from '../../data/comfy-types.ts';
import { facts } from '../../parts/facts.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import '../../parts/progress/progress.ts';
import '../../parts/status-mark/status-mark.ts';
import { bytes, statusLabel, stepLabel, tr } from './text.ts';
import type { ManagedFormText, SetupButton, SetupView } from './view.ts';

type Managed = NonNullable<SetupView['managed']>;
type Job = NonNullable<Managed['job']>;
type Release = Job['release'];
export type ManagedHandlers = {
  button(button: SetupButton): TemplateResult;
  fold(key: string, title: string, content: unknown): TemplateResult;
  choose: ChooseFolder;
  form: ManagedFormText;
  profiles: ManagedInfo['profiles'];
  busy: boolean;
  type(key: keyof ManagedFormText, value: string): void;
  act(id: string, value: string): void;
};

const GITHUB = 'https://github.com/Comfy-Org/ComfyUI';
const GUIDES = { review: 'https://docs.comfy.org/installation/system_requirements', dependencies: 'https://docs.comfy.org/installation/manual_install#install-gpu-and-comfyui-dependencies' };
const out = (url: string, label: string) => html`<a class="out" href=${url} target="_blank" rel="noopener noreferrer">${tr(label)}</a>`;
/** "Name: value" lines in the fixed-width face; an unknown value reads "not detected". */
export const factList = (rows: { label: string; value: string }[]) => html`<div class="facts-at">${facts(rows, tr('unknown'), 'mono')}</div>`;
const buttonsOf = (buttons: readonly SetupButton[], ...ids: string[]) => buttons.filter(button => ids.includes(button.id));

const scope = () => html`<section aria-label=${tr('managedScopeTitle')}><h3>${tr('managedScopeTitle')}</h3><ul class="dots">
  <li><a href=${GITHUB} target="_blank" rel="noopener noreferrer">${tr('managedSource')}</a></li>
  ${['managedRuntime', 'managedVcScope', 'managedNodes', 'managedAcceleratorScope', 'managedNoModels', 'managedAssetPaths'].map(key => html`<li>${tr(key)}</li>`)}</ul></section>`;

const release = (value: Release) => value ? html`<div class="notice" role="status"><strong>${tr(value.label)}</strong> · ${value.tag}
  ${value.reason ? html`<p><small>${value.reason}</small></p>` : nothing}<p><small>${tr(value.schema)}</small></p></div>` : nothing;

const steps = (list: Job['steps']) => list.length ? html`<ol class="steps">${list.map(step => html`<li data-status=${step.status || 'pending'}>
  <span aria-hidden="true">${({ complete: '✓', running: '…', failed: '!' } as Record<string, string>)[step.status ?? ''] ?? '·'}</span>
  <span>${stepLabel(step.id, step.label)}</span><small>${statusLabel(step.status || 'pending')}</small></li>`)}</ol>` : nothing;

function storage(view: Managed) {
  const value = view.requirements!;
  return html`<section ?hidden=${view.storageStale} aria-label=${tr('managedStorageTitle')}><h3>${tr('managedStorageTitle')}</h3>
    ${factList([{ label: tr('managedTarget'), value: value.target }, { label: tr('managedMinimumFree'), value: bytes(value.minimum) },
      { label: tr('managedMeasuredFree'), value: value.free === null ? '' : bytes(value.free) },
      ...(value.free === null ? [] : [{ label: tr('managedMeasuredPath'), value: value.checkedPath }, { label: tr('managedMeasuredAt'), value: new Date(value.checkedAt).toLocaleString(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' }) }])])}
    <small>${tr('managedStorageScope')}</small>${value.free === null ? html`<p role="status">${tr('managedStorageUnknown')}</p>` : nothing}</section>
    ${view.storageStale ? html`<p class="notice">${tr('managedStorageUnknown')}</p>` : nothing}`;
}

const hardware = (view: Managed) => html`<section aria-label=${tr('managedHardwareTitle')}><h3>${tr('managedHardwareTitle')}</h3>
  ${view.gpus!.length ? view.gpus!.map(gpu => factList([{ label: tr('gpus'), value: gpu.name ?? '' }, { label: tr('driver'), value: gpu.driverVersion ?? '' },
    { label: tr('vram'), value: bytes(gpu.vramBytes) }])) : html`<small>${tr('managedHardwareUnknown')}</small>`}
  <small>${tr('managedHardwareScope')}</small>
  <div class="toolbar">${out(GUIDES.review, 'managedGpuGuide')}${out(GUIDES.dependencies, 'managedDependencyGuide')}</div></section>`;

function reviewed(view: Managed, form: NonNullable<Managed['form']>, on: ManagedHandlers) {
  const review = view.review!;
  return html`<section class="review" aria-label=${tr('managedReviewTitle')}><h3>${tr('managedReviewTitle')}</h3>
    ${factList([{ label: tr('managedTarget'), value: review.target }, { label: tr('root'), value: review.root }, { label: tr('python'), value: review.python },
      ...(review.output ? [{ label: tr('output'), value: review.output }] : []), { label: tr('version'), value: review.version }, { label: tr('managedProfile'), value: review.profile }])}
    ${release(review.release)}
    ${review.steps.length ? on.fold('managed-plan', tr('managedPlan'), html`<ol class="numbered">${review.steps.map(step => html`<li>${stepLabel(step.id, step.label)}</li>`)}</ol>`) : nothing}
    ${form.reviewWarning ? html`<p class="notice">${tr('managedReviewStale')}</p>` : nothing}
    <small>${tr(form.consent)}</small>
    <div class="toolbar">${buttonsOf(form.buttons, 'managed-start', 'managed-resume').map(button => on.button(button))}</div></section>`;
}

function formPart(view: Managed, form: NonNullable<Managed['form']>, on: ManagedHandlers) {
  if (view.resume) return reviewed(view, form, on);
  const text = (key: 'name' | 'port', label: string, port = false) => html`<label class="field"><span>${tr(label)}</span>
    <input .value=${on.form[key]} type=${port ? 'number' : 'text'} min=${port ? 1024 : nothing} max=${port ? 65535 : nothing} step=${port ? 1 : nothing}
      maxlength=${port ? nothing : 160} autocomplete="off" ?disabled=${on.busy} @input=${(event: Event) => on.type(key, (event.target as HTMLInputElement).value)}></label>`;
  return html`<section class="form" aria-label=${tr('managedReviewTitle')}>
    <awiw-folder-field .value=${on.form.target} label=${tr('managedTarget')} placeholder=${tr('pathPlaceholder')} browse-label=${tr('browse')} pick-title=${tr('managedParent')}
      ?disabled=${on.busy} .choose=${on.choose} @awiw-input=${(event: CustomEvent<{ value: string }>) => on.type('target', event.detail.value)}></awiw-folder-field>
    <small class="help">${tr('managedTargetHelp')}</small>
    <div class="options">${text('name', 'name')}
      <div class="words" role="group" aria-label=${tr('managedProfile')}><span>${tr('managedProfile')}</span><div>${on.profiles.map(profile => html`
        <button type="button" class="word" aria-pressed=${profile.id === on.form.profile ? 'true' : 'false'} ?disabled=${on.busy}
          @click=${() => on.type('profile', profile.id)}>${profile.label}</button>`)}</div></div>
      ${text('port', 'port', true)}</div>
    ${form.portWrong ? html`<p class="notice">${tr('portWrong', { from: 1024 })}</p>` : nothing}
    <small>${tr(form.cpu ? 'managedCpuHelp' : 'managedGpuHelp')}</small>
    <div class="toolbar">${buttonsOf(form.buttons, 'managed-review').map(button => on.button(button))}</div>
    ${view.review ? reviewed(view, form, on) : nothing}</section>`;
}

const history = (view: Managed, on: ManagedHandlers) => view.history!.length ? on.fold('managed-history', tr('managedHistory'), html`<div class="history">${view.history!.map(item => html`
  <button type="button" class="row" ?disabled=${on.busy} @click=${() => on.act('managed-job', item.id)}><span><strong>${item.name}</strong><small>${item.where}</small></span><small>${statusLabel(item.status)}</small></button>`)}</div>`) : nothing;

function job(view: Job, on: ManagedHandlers, list: unknown) {
  const progress = view.progress;
  return html`<section class="job" data-job=${view.id}>
    <header><div><h2>${view.name || tr('managedTitle')}</h2>${view.help ? html`<p>${tr(view.help)}</p>` : nothing}</div>
      <awiw-status-mark strong tone=${view.status === 'complete' ? 'on' : 'off'} label=${statusLabel(view.status)}></awiw-status-mark></header>
    ${progress ? html`<awiw-progress heading=${stepLabel(progress.stage, tr('managedInstalling'))} count=${progress.total ? tr('managedStepCount', { done: progress.done, total: progress.total }) : ''}
      .value=${progress.done} .max=${progress.total} bar-label=${tr('managedProgress')}></awiw-progress>` : nothing}
    ${factList([{ label: tr('root'), value: view.summary.root }, { label: tr('python'), value: view.summary.python },
      ...(view.summary.output ? [{ label: tr('output'), value: view.summary.output }] : []), { label: tr('version'), value: view.summary.version },
      { label: tr('managedProfile'), value: view.summary.profile }, { label: tr('port'), value: view.summary.port }])}
    ${view.vc ? html`<section class="notice" data-vc=${view.vc.status} aria-label=${tr('managedVcTitle')}><strong>${tr('managedVcTitle')}</strong>
      <p role="status">${tr(view.vc.label)}</p>${view.vc.version ? html`<p><small>${tr('version')}: ${view.vc.version}</small></p>` : nothing}
      <p><small>${tr('managedVcScope')}</small></p></section>` : nothing}
    ${view.sage ? html`<section class="sage" data-sage=${view.sage.status} aria-label=${tr('managedAcceleratorTitle')}>
      <div class="headline"><strong>${tr('managedAcceleratorTitle')}${view.sage.version ? html` <small>${view.sage.version}</small>` : nothing}</strong>
        <awiw-status-mark strong role="status" tone=${view.sage.status === 'ready' ? 'on' : 'off'} label=${tr(`managedAcceleratorStatus-${view.sage.status}`)}></awiw-status-mark></div>
      <small>${tr(`managedAcceleratorHelp-${view.sage.status}`)}</small>
      ${view.sage.error ? on.fold('managed-accelerator-error', tr('managedAcceleratorDetails'), html`<pre>${view.sage.error}</pre>`) : nothing}
      ${view.sage.retry ? html`<div class="toolbar">${on.button({ id: 'managed-accelerator-retry', label: 'managedAcceleratorRetry', primary: false, disabled: on.busy })}</div>` : nothing}</section>` : nothing}
    ${view.error ? html`<p class="error" role="alert">${view.error}</p>` : nothing}
    ${view.failure ? html`<section class="notice" data-failure aria-label=${tr('managedFailureTitle')}><strong>${tr('managedFailureTitle')}</strong>
      <p>${tr(`managedFailure-${view.failure.nextAction}`)}</p>${on.fold('managed-failure-code', tr('details'), html`<code>${view.failure.code}</code>`)}</section>` : nothing}
    ${view.preparationOnly ? html`<small>${tr('managedPreparationHelp')}</small>` : nothing}
    ${view.pollFailed ? html`<p class="notice" role="status">${tr('managedPollFailed')} ${view.pollFailed}</p>` : nothing}
    <div class="toolbar">${view.buttons.map(button => on.button(button))}</div>
    ${view.finalizing ? html`<small>${tr('managedFinalizing')}</small>` : nothing}
    <div class="folds">${view.release || view.steps.length ? on.fold('managed-details', tr('details'), html`${release(view.release)}${steps(view.steps)}`) : nothing}
      ${on.fold('managed-log', tr('managedLogs'), html`<pre class="log">${view.log ?? tr('managedNoLogs')}</pre>`)}${list}</div></section>`;
}

/** The whole "managed" mode, in the old page's order. */
export function managedPage(view: Managed, on: ManagedHandlers) {
  const header = html`<header><h2>${tr('managedTitle')}</h2><p>${tr('managedIntro')}</p></header>`;
  if (view.state === 'loading' || view.state === 'loadFailed') return html`${header}${scope()}
    <p role="status">${tr(view.state === 'loadFailed' ? 'managedLoadRetry' : 'managedLoading')}</p>
    ${view.buttons?.length ? html`<div class="toolbar">${view.buttons.map(button => on.button(button))}</div>` : nothing}`;
  if (view.state === 'unsupported') return html`${header}<p class="notice">${view.reason || tr('managedUnavailable')}</p>
    <div class="toolbar">${(view.buttons ?? []).map(button => on.button(button))}</div>`;
  const jobs = history(view, on);
  return html`${header}
    ${view.prepareBuiltin ? html`<div class="toolbar">${on.button(view.prepareBuiltin)}</div>` : nothing}
    ${view.job ? job(view.job, on, jobs) : nothing}
    ${scope()}${storage(view)}${hardware(view)}
    ${view.form ? formPart(view, view.form, on) : nothing}
    ${view.job ? nothing : jobs}`;
}
