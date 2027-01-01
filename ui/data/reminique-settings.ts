// What Reminique may do, for Settings › Reminique: speak up, remember, dream of the works while nobody needs the computer, and what of
// it the AIs of the app and from outside may read. Read when the settings open, and again after every change.
import { memoryData } from './reminique.js';
import { createLive, failureOf, isAbort, unread, type Reading } from './live.ts';

type Reference = { revision: number; enabled: boolean; style: string; excluded: string[] };
export type ReminiqueSettings = {
  /** Its memory; `recording`: whether works are written down at all. */
  enabled: boolean; revision: number; recording: boolean; dreaming: boolean; pace: 'active' | 'manual'; quietUntil: number;
  reference: Reference; sharing: { enabled: boolean; revision: number };
  /** What was written down but could not be brought back after a fault: it uses nothing by itself until they say to go on without. */
  records: { started: string; missing: number; waits: boolean };
  reasons: { enabled: boolean; revision: number; questions: { enabled: boolean; revision: number }; items: Reason[] };
  /** Who writes the drafts of Home and the first picture. */
  writer: { writerMode: Writer; revision: number };
};
export type Writer = 'auto' | 'device' | 'ask' | 'app';
/** Why something was chosen, as they told it in Synavique. */
type Reason = { topic: string; value: string; action: string; cause: string; token: string; at: string };
type Records = { recording: boolean; started: string; recovery?: { missing?: number; acknowledged?: number } };
type Memory = Omit<ReminiqueSettings, 'reference' | 'sharing' | 'records' | 'reasons' | 'writer'>;

async function readAll(signal?: AbortSignal): Promise<ReminiqueSettings> {
  const [memory, { reference }, { enabled, revision }, { started, recovery }, reasons, writer] = await Promise.all([memoryData.continuity({ action: 'read' }, signal) as Promise<Memory>, memoryData.reference(null, signal), memoryData.sharing(null, signal),
    memoryData.recording(null, signal) as Promise<Records>, memoryData.reasons(null, signal) as Promise<ReminiqueSettings['reasons']>, memoryData.model({ action: 'read' }, { signal }) as Promise<ReminiqueSettings['writer']>]), missing = recovery?.missing ?? 0;
  return { ...memory, reference, sharing: { enabled, revision }, records: { started, missing, waits: missing > (recovery?.acknowledged ?? 0) }, reasons, writer };
}
export const reminiqueSettings = createLive<Reading<ReminiqueSettings>>({
  initial: unread(), delay: () => null,
  async read(current, signal) {
    try { return { data: await readAll(signal), error: null }; } catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error) }; }
  },
});

export type ReminiqueSwitch = 'enabled' | 'dreaming' | 'reference' | 'sharing' | 'recording' | 'reasons' | 'asking';
/** Saves one switch; what is shown afterwards is what the server has. */
export async function switchReminique(which: ReminiqueSwitch, on: boolean) {
  const { revision, reference, sharing, reasons } = reminiqueSettings.get().data!;
  try {
    if (which === 'enabled') await memoryData.continuity({ action: 'toggle', revision, enabled: on });
    else if (which === 'dreaming') await memoryData.continuity({ action: 'dreaming', on });
    else if (which === 'recording') await memoryData.recording({ recording: on });
    else if (which === 'reasons') await memoryData.reasons({ enabled: on, revision: reasons.revision });
    else if (which === 'asking') await memoryData.reasons({ asking: on, revision: reasons.questions.revision });
    else if (which === 'reference') await memoryData.reference({ revision: reference.revision, enabled: on, style: reference.style, excluded: reference.excluded });
    else await memoryData.sharing({ revision: sharing.revision, enabled: on });
  } finally { reminiqueSettings.nudge(); }
}
const saved = async (work: Promise<unknown>) => { try { await work; } finally { reminiqueSettings.nudge(); } };
export const chooseWriter = (mode: Writer) => saved(memoryData.model({ action: 'writer', mode, revision: reminiqueSettings.get().data!.writer.revision }));
export const forgetReason = (token: string) => saved(memoryData.reasons({ forget: token, revision: reminiqueSettings.get().data!.reasons.revision }));
/** Goes on with the records there are; the gap stays noted. */
export const goOnWithout = () => { const { started, missing } = reminiqueSettings.get().data!.records; return saved(memoryData.recording({ action: 'acknowledgeGap', started, missing })); };
/** It forgets what it was told, the talks, what it knew and dreamt, and its looks. The works and their records stay. */
export async function forgetAll() {
  try { await memoryData.continuity({ action: 'clear', revision: reminiqueSettings.get().data!.revision }); } finally { reminiqueSettings.nudge(); }
}
