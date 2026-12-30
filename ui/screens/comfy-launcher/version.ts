// What the launcher shows of ComfyUI's own version, worked out in one place: the version line, what a press on "Update"
// says before it does anything, the steps while it runs, and how it ended. No document, clock or server here.
import type { CoreCare, CoreStep, CoreVersion } from '../../data/comfy-types.ts';
import { isCoreCare } from '../../data/comfy-core.ts';
import type { Phrase } from '../../text/phrase.ts';
import type { Power } from './view.ts';

/** What was pressed and not yet confirmed. */
export type Plan = '' | 'update' | 'back';
export type CoreAct = { id: 'go' | 'later' | 'notes' | 'cancel' | 'back' | 'nodes' | 'keep'; label: Phrase; look: 'primary' | 'word' | 'quiet'; href?: string; disabled?: boolean };
type Step = { key: CoreStep; title: Phrase; side: Phrase | null; at: number | null; state: '' | 'live' | 'wait' | 'warn'; marks: number[]; line: string; words: boolean; packs: { name: string; state: '' | 'lit' | 'no' }[] };
type VersionInput = {
  core: CoreVersion | null; power: Power; plan: Plan; now: number;
  /** The version ComfyUI itself told, until the server's answer is here. */
  told: string;
  /** Packs the start-up output has named so far, and how long its lines are. */
  up: ReadonlySet<string>; startLines: number[];
};
type Line = { from: string; to: string; rolls: boolean; mark: { phrase: Phrase; bad: boolean } | null; go: Phrase | null; back: Phrase | null };

const UPDATE: CoreStep[] = ['fetch', 'stop', 'keep', 'parts', 'start', 'packs'], BACK: CoreStep[] = ['stop', 'swap', 'start', 'packs'];
const MOVING: Power[] = ['loading', 'starting', 'slow', 'stopping', 'startingElsewhere'];
/** What a failure of the server says in plain words; an unknown one is shown as it came. */
const REASONS: [RegExp, string][] = [
  [/tracked source changes/i, 'whyChanged'], [/official ComfyUI repository/i, 'whyNotOfficial'], [/already up to date/i, 'whyLatest'],
  [/virtual environment|environment is outside|unsupported version identifier/i, 'whyPython'], [/ENOSPC|no space left|not enough space/i, 'whyFull'],
  [/EBUSY|EPERM|EACCES|still in use|being used by another|Access is denied/i, 'whyHeld'], [/not started by AWIW/i, 'whyElsewhere'],
  [/Another change|another environment operation|management_busy|is running\. Wait/i, 'whyBusy'], [/changed unexpectedly/i, 'whyTorch'], [/changed (?:after review|outside)|session changed/i, 'whyMoved'],
  [/ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|resolve host|unable to access|timed? ?out|HTTP \d{3}|could not be (?:read|verified|compared)|fetch failed|connection|No matching distribution/i, 'whyNetwork'],
  [/spawn git|git.*not found/i, 'whyGit'],
];
export const reasonPhrase = (message: string): Phrase => { const known = REASONS.find(([pattern]) => pattern.test(message)); return known ? { key: known[1] } : { key: 'runError', values: { message } }; };

const steps = (keys: CoreStep[], on: boolean) => on ? keys : keys.filter(key => key !== 'stop');
function step(key: CoreStep, care: { from: string; to: string }, state: Step['state'], more: Partial<Step> = {}): Step {
  const side: Partial<Record<CoreStep, Phrase>> = { keep: { key: 'stepKeepSide', values: { from: care.from } }, parts: { key: 'stepPartsSide' }, swap: { key: 'stepSwapSide' }, restore: { key: 'stepSwapSide' } };
  return { key, title: { key: `step_${key}`, values: { from: care.from, to: care.to } }, side: side[key] ?? null, at: null, state, marks: [], line: '', words: false, packs: [], ...more };
}

/** The steps of a change that runs or ended. */
function stepsOf(care: CoreCare, names: { from: string; to: string }, input: VersionInput): Step[] {
  const running = !care.finishedAt, entered = care.steps, last = entered.at(-1)?.key, before = !entered.length || last === 'fetch';
  const order = steps(care.way === 'back' ? BACK : UPDATE, before ? input.power !== 'off' && input.power !== 'failed' && input.power !== 'interrupted' : entered.some(item => item.key === 'stop'));
  const failed = care.outcome === 'failed' || entered.some(item => item.key === 'restore');
  const rest = running && !care.canceled ? failed ? (['start', 'packs'] as CoreStep[]).filter(key => entered.some(item => item.key === 'stop') && !entered.some(item => item.key === key)) : order.slice(order.findIndex(key => key === last) + 1) : [];
  const no = new Set(care.lacking.map(pack => pack.key)), packs = (care.packs ?? input.core?.packs ?? []);
  // A ComfyUI that did not come up says nothing about its packs.
  const list = entered.filter(item => item.key !== 'packs' || running || care.started !== false).map((item, index) => {
    const live = running && index === entered.length - 1, bad = item.key === care.failedAt || item.key === 'start' && care.started === false && !running || item.key === 'packs' && !running && no.size > 0;
    const marks = item.key === 'start' ? input.startLines : item.lines;
    const more: Partial<Step> = { at: item.at, marks, line: live && ['keep', 'parts', 'swap', 'restore'].includes(item.key) ? care.line : '' };
    if (item.key === care.failedAt && care.outcome === 'failed') Object.assign(more, { words: true });
    if (item.key === 'packs') more.title = running ? { key: 'packsChecking', values: { count: packs.length } }
      : no.size ? { key: 'packsNot', values: { count: packs.length, no: no.size } } : { key: 'packsAll', values: { count: packs.length } };
    return step(item.key, names, live ? 'live' : bad ? 'warn' : '', more);
  });
  const all = [...list, ...rest.map(key => step(key, names, 'wait'))], end = all.at(-1);
  if (end?.key === 'packs') end.packs = packs.map(name => ({ name, state: no.has(name) ? 'no' : !running || input.up.has(name) ? 'lit' : '' }));
  return all;
}

export function versionView(input: VersionInput) {
  const { core, power, plan, now } = input, care = isCoreCare(core?.care) ? core.care : null, running = Boolean(care && !care.finishedAt);
  const installed = core?.installed || input.told, latest = core?.latest || '', previous = core?.previous ?? null, on = !['off', 'failed', 'interrupted'].includes(power);
  const names = { from: care?.from || installed || '?', to: care?.to || latest || '?' };
  const nodesMove = Boolean(core?.care && !isCoreCare(core.care) && !core.care.finishedAt), bad = Boolean(care?.finishedAt && care.outcome === 'done' && (care.lacking.length || care.started === false));
  const line: Line = { from: installed, to: '', rolls: false, mark: null, go: null, back: null };
  let headline: Phrase | null = null, sub: Phrase | null = null, sentence: Phrase | null = null, acts: CoreAct[] | null = null, note: Phrase | null = null, list: Step[] | null = null;
  const making: Phrase | null = core?.making ? { key: 'coreMaking' } : null;

  if (care && running) {
    const at = care.step, seconds = Math.max(0, Math.round((now - Date.parse(care.startedAt)) / 1000));
    line.from = names.from; line.to = names.to;
    const waits = at === 'waiting' || at === 'checking', undoing = care.way === 'back' || at === 'restore';
    headline = care.canceled && !['start', 'packs'].includes(at) ? { key: 'coreStopping', values: { seconds } } : waits ? { key: 'coreWaiting' }
      : { key: at === 'start' || at === 'packs' ? 'coreStarting' : undoing ? 'coreBacking' : 'coreUpdating', values: { seconds } };
    sub = { key: at === 'waiting' ? 'coreWaitingSub' : 'coreRunningSub' };
    sentence = { key: care.way === 'back' ? 'coreBackingSay' : 'coreRunningSay', values: names };
    acts = care.cancelable && !care.canceled ? [{ id: 'cancel', label: { key: waits || at === 'fetch' ? 'coreCancel' : 'coreCancelBack' }, look: 'word' }] : [];
    list = stepsOf(care, names, input);
  } else if (plan) {
    const to = plan === 'back' ? previous?.version ?? '' : latest, since = plan === 'back' ? previous?.since ?? [] : [];
    line.to = to;
    sentence = { key: plan === 'back' ? on ? 'planBack' : 'planBackOff' : on ? 'planUpdate' : 'planUpdateOff', values: { from: installed, to, span: core?.typicalSeconds ?? 150 } };
    acts = [{ id: 'go', label: { key: plan === 'back' ? on ? 'goBackOn' : 'goBack' : on ? 'goUpdateOn' : 'coreUpdate', values: { to } }, look: 'primary' }, { id: 'later', label: { key: 'later' }, look: 'word' },
      ...(plan === 'update' && core?.url ? [{ id: 'notes' as const, label: { key: 'whatChanged' }, look: 'quiet' as const, href: core.url }] : [])];
    note = making ?? (since.length ? { key: 'planSince', values: { names: since.join(', ') } } : null);
    list = steps(plan === 'back' ? BACK : UPDATE, on).map(key => step(key, { from: installed, to }, 'wait', key === 'packs' ? { packs: (core?.packs ?? []).map(name => ({ name, state: '' })) } : key === 'start' && !on ? { title: { key: 'step_startOff' } } : {}));
  } else if (care) {
    list = stepsOf(care, names, input);
    if (care.outcome === 'done') {
      line.from = names.from; line.to = names.to; line.rolls = true;
      line.mark = bad ? { bad: true, phrase: care.started === false ? { key: 'coreNoStart' } : { key: 'coreLacking', values: { count: care.lacking.length } } } : { bad: false, phrase: { key: care.way === 'back' ? 'coreBacked' : 'coreUpdated' } };
      if (previous && !bad) line.back = { key: care.way === 'back' ? 'coreAgain' : 'coreBack', values: { to: previous.version } };
      if (bad) {
        const flows = new Set(care.lacking.flatMap(pack => pack.flows)).size, shown = care.lacking.slice(0, 3).map(pack => pack.name).join(', '), more = care.lacking.length - 3;
        sentence = care.started === false ? { key: previous ? 'badStart' : 'badStartOnly', values: { ...names } }
          : care.compared === false ? { key: 'badPacksUnsure', values: { names: more > 0 ? `${shown} +${more}` : shown } }
          : { key: `${flows ? 'badPacksUsed' : 'badPacks'}${previous && care.way === 'update' ? '' : 'Only'}`, values: { ...names, names: more > 0 ? `${shown} +${more}` : shown, flows } };
        acts = [...(previous ? [{ id: 'back' as const, label: { key: 'coreBack', values: { to: previous.version } }, look: 'primary' as const }] : []),
          ...(care.started === false ? [] : [{ id: 'nodes' as const, label: { key: 'fixNodes' }, look: 'word' as const, href: '#comfy/custom-nodes' }]), { id: 'keep', label: { key: 'keepSo' }, look: 'quiet' }];
      }
    } else {
      line.mark = { bad: care.outcome === 'failed', phrase: { key: care.outcome === 'canceled' ? 'coreCanceled' : care.way === 'back' ? 'coreNotBacked' : 'coreFailed', values: names } };
      line.go = { key: 'coreRetry' };
    }
  } else if (core) {
    if (core.halfway && previous && !MOVING.includes(power)) {
      line.mark = { bad: true, phrase: { key: 'coreHalfway' } };
      sentence = { key: 'coreHalfwaySay', values: { from: previous.version, to: installed } }; acts = [{ id: 'back', label: { key: 'coreBack', values: { to: previous.version } }, look: 'primary' }];
    } else if (nodesMove) line.mark = { bad: false, phrase: { key: 'nodesMove' } };
    else if (core.available) {
      line.to = latest;
      if (power === 'elsewhere') line.mark = { bad: false, phrase: { key: 'updateElsewhere' } };
      else if (!MOVING.includes(power)) { line.go = { key: 'coreUpdate' }; note = making; }
    } else if (latest) line.mark = { bad: false, phrase: { key: 'coreLatest' } };
    else if (core.unread && installed) line.mark = { bad: false, phrase: { key: 'coreUnread' } };
  }
  /** Nothing may be begun: something moves already. */
  const held = running || nodesMove || MOVING.includes(power) || power === 'elsewhere';
  return {
    line: line.from ? line : null, headline, sub, sentence, acts, note, steps: list, running, bad, ended: Boolean(care?.finishedAt), hasOutput: Boolean(care?.outputJobId) && !plan,
    reason: care?.outcome === 'failed' ? reasonPhrase(care.reason ?? '') : null, lit: care && !plan ? Math.max(0, care.steps.length - 1) : -1,
    past: { installed, at: core?.past.find(row => row.version === installed)?.at ?? null, previous: previous && { ...previous, at: core?.past.find(row => row.version === previous.version)?.at ?? null, held },
      older: (core?.past ?? []).filter((row, index, all) => row.version !== installed && row.version !== previous?.version && all.findIndex(item => item.version === row.version) === index).slice(0, 3),
      copies: { count: core?.copies.length ?? 0, bytes: (core?.copies ?? []).reduce((sum, copy) => sum + (copy.bytes ?? 0), 0) }, held, unread: core?.unread ? reasonPhrase(core.unread) : null },
  };
}
export type VersionView = ReturnType<typeof versionView>;
