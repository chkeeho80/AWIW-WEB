// What was found in a made card, in words: how it stands, each thing checked, and what is wrong said as a person would say it.
// The card shows the short of it; the box it is made in shows the rest.
import type { Card, Result } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';
import { clock } from './rules.ts';
import { tr } from './words.ts';

type Tone = 'ok' | 'off' | 'soft';
type Mark = { tone: Tone; text: string };
type Standing = { tone: 'ok' | 'warn' | 'bad' | 'soft'; text: string };
type Findings = { standing: Standing | null; checks: Mark[]; engine: Mark | null; wrong: string[]; gist: string };

const ENGINES: Record<string, string> = { 'fasth3-omni': 'FastH3 Omni', 'minimax-h3': 'MiniMax H3' };
const plain = (text = '') => text.replace(/^[\s✓⚠!·]+/, '').trim();
const reasons = (list: (string | string[])[] = []) => [...new Set(list.flat())].map(why => tr('why_' + why)).join(', ');
const capital = (text: string) => text && text[0].toUpperCase() + text.slice(1);
/** (A joined video keeps its sound beds under `sound` too: only a check of what was heard is a check.) */
const heard = (own?: Result) => typeof own?.sound?.ok === 'boolean' ? own.sound : null;

export function againLine(own?: Result) {
  if (own?.status !== 'done') return '';
  if (own.passedOver) return tr('markPassedOver', { why: reasons(own.passedOver) || tr('why_none') });
  return own.retook?.length ? tr('cardRetook', { why: reasons(own.retook) || tr('why_none') }) : '';
}
/** What the picture was made with: how many pictures were handed over, whose, and what did not fit. */
export function sentLine(own?: Result) {
  const sent = own?.status === 'done' ? own.sent : undefined, people = sent?.people || [];
  if (!sent || !people.length) return '';
  const { pictures = 0, things = 0, left = [] } = sent, count = pictures + things + people.reduce((sum, row) => sum + (row.views?.length || 0) + (row.clothes ? 1 : 0), 0);
  const list = [pictures ? tr('sentPlace', { n: pictures }) : '', things ? tr('sentThing', { n: things }) : '',
    ...people.map(row => row.name + ' ' + [...(row.views || []).map(view => tr('sentView_' + view)), row.clothes ? tr('sentClothes_' + row.clothes) : ''].filter(Boolean).join('+'))].filter(Boolean).join(' · ');
  const over = left.map(row => row.pictures ? tr('sentLeftPictures', { n: row.pictures }) : tr(row.what === 'clothes' ? 'sentLeftClothes' : 'sentLeftAll', { who: row.name })).join(', ');
  return tr('cardSent', { n: count, list }) + (over ? ' · ' + tr('sentLeft', { list: over }) : '');
}
function engineOf(card: Card, own?: Result): Mark | null {
  const run = card.kind === 'video' ? own?.engine : undefined;
  if (!run?.model) return null;
  const model = (ENGINES[run.model] || run.model) + (run.preset ? ' · ' + run.preset : '');
  return { tone: run.slow ? 'off' : 'soft', text: tr(run.slow ? 'markEngineSlow' : 'markEngine', { model, steps: run.steps, sec: run.perStepSec }) + (run.slowRetried ? ' · ' + tr('markEngineRetried') : '') + (run.dynamicVram ? ' · ' + tr('markEngineDynamic') : '') };
}

export function findingsOf(desk: Desk, card: Card): Findings {
  const view = desk.view, own = view.result(card), done = own?.status === 'done', checks: Mark[] = [], add = (tone: Tone, text: string) => checks.push({ tone, text: plain(text) });
  const sound = heard(own), moved = Boolean(card.sing && own?.sungAt !== undefined && card.at !== undefined && Math.abs(own.sungAt - card.at) > .08);
  if (card.kind === 'video' && Number.isFinite(card.at)) add('soft', tr(card.sing ? 'markSongSing' : 'markSong', { at: clock(card.at!) }));
  if (done) {
    if (own.earlier) add('soft', tr('markEarlier'));
    if (own.check) add(own.check.ok ? 'ok' : 'off', own.check.ok ? tr('markFine') : tr('markOff', { note: own.check.note || '' }).replace(/[:\s]+$/, ''));
    if (sound) add(sound.ok ? 'ok' : 'off', sound.ok ? sound.expected ? tr('markHeard', { heard: sound.heard }) : tr('markQuiet') : tr(sound.issue === 'unexpected-speech' ? 'markSpeech' : sound.issue === 'silent' ? 'markSilent' : 'markWords', { heard: sound.heard }));
    if (own.startOff! > .06) add('off', tr('markStartOff'));
    if (own.flicker! > 1.3) add('off', tr('markFlicker'));
    if (own.takes! > 1) add('soft', tr('markTakes', { count: own.takes }) + (own.retook?.flat().length ? ' — ' + reasons(own.retook) : ''));
    if (own.passedOver) add('soft', againLine(own));
    if (own.againLost) add('off', tr('markAgainLost'));
    if (moved) add('off', tr('markMoved'));
    if (own.toSong) add('soft', tr('markToSong'));
  }
  const engine = done ? engineOf(card, own) : null, cast = view.inheritedCast(card);
  if (cast.length) add('soft', tr('castTaken', { name: cast.map(row => view.titleOf(row)).join(', ') }));
  const video = card.kind === 'video' && card.mode === 'motion' && !own ? view.inputs(card).filter(row => row.kind === 'video') : [], shown = video.length === 1 ? desk.media(video[0]) : null;
  if (shown?.kind === 'video' && desk.boards.severalMove(video[0], shown.key)) add('off', tr('motionSeveral'));

  const off = checks.filter(row => row.tone === 'off');
  const wrong = [
    sound && !sound.ok ? tr(sound.issue === 'unexpected-speech' ? 'issueSpeech' : sound.issue === 'silent' ? 'issueSilent' : 'issueWords') : '',
    own?.check && !own.check.ok ? capital(plain(own.check.note)) : '', own?.startOff! > .06 ? tr('issueStart') : '', own?.flicker! > 1.3 ? tr('issueFlicker') : '',
    own?.againLost ? tr('issueAgainLost') : '', moved ? tr('issueMoved') : '', engine?.tone === 'off' ? tr('issueSlow') : '',
  ].filter(Boolean);
  const standing: Standing | null = view.working(card) || !own ? null : !done ? { tone: 'bad', text: tr('stFailed') }
    : own.earlier ? { tone: 'soft', text: tr('markEarlier') } : off.length ? { tone: 'warn', text: tr('stIssues', { n: off.length }) }
    : view.behindOf(card) ? { tone: 'warn', text: tr('stBehind') } : own.check?.ok || own.sound?.ok ? { tone: 'ok', text: tr(view.pendingIn(card) ? 'stCheckedPending' : 'stChecked') } : { tone: 'soft', text: tr('stDone') };
  const gist = (off.length ? wrong : [sound?.ok ? tr(sound.expected ? 'stHeard' : 'stQuiet') : '', engine?.text || '']).filter(Boolean).join(' · ');
  return { standing, checks, engine, wrong: done && off.length ? wrong.length ? wrong : off.map(row => row.text) : [], gist };
}
