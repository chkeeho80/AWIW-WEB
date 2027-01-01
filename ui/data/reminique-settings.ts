// What Reminique may do, for Settings › Reminique: speak up, remember, dream of the works while nobody needs the computer, and whether
// AIs from outside may read of it. Read when the settings open, and again after every change.
import { memoryData } from './reminique.js';
import { createLive, failureOf, isAbort, unread, type Reading } from './live.ts';

export type ReminiqueSettings = {
  /** Its memory; `recording`: whether works are written down at all. */
  enabled: boolean; revision: number; recording: boolean; dreaming: boolean; pace: 'active' | 'manual'; quietUntil: number;
  sharing: { enabled: boolean; revision: number };
  /** What was written down but could not be brought back after a fault: it uses nothing by itself until they say to go on without. */
  records: { started: string; missing: number; waits: boolean };
};
type Records = { recording: boolean; started: string; recovery?: { missing?: number; acknowledged?: number } };
type Memory = Omit<ReminiqueSettings, 'sharing' | 'records'>;

async function readAll(signal?: AbortSignal): Promise<ReminiqueSettings> {
  const [memory, { enabled, revision }, { started, recovery }] = await Promise.all([memoryData.continuity({ action: 'read' }, signal) as Promise<Memory>,
    memoryData.sharing(null, signal) as Promise<ReminiqueSettings['sharing']>, memoryData.recording(null, signal) as Promise<Records>]), missing = recovery?.missing ?? 0;
  return { ...memory, sharing: { enabled, revision }, records: { started, missing, waits: missing > (recovery?.acknowledged ?? 0) } };
}
export const reminiqueSettings = createLive<Reading<ReminiqueSettings>>({
  initial: unread(), delay: () => null,
  async read(current, signal) {
    try { return { data: await readAll(signal), error: null }; } catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error) }; }
  },
});

export type ReminiqueSwitch = 'enabled' | 'dreaming' | 'sharing' | 'recording';
/** Saves one switch; what is shown afterwards is what the server has. */
export async function switchReminique(which: ReminiqueSwitch, on: boolean) {
  const { revision, sharing } = reminiqueSettings.get().data!;
  try {
    if (which === 'enabled') await memoryData.continuity({ action: 'toggle', revision, enabled: on });
    else if (which === 'dreaming') await memoryData.continuity({ action: 'dreaming', on });
    else if (which === 'recording') await memoryData.recording({ recording: on });
    else await memoryData.sharing({ revision: sharing.revision, enabled: on });
  } finally { reminiqueSettings.nudge(); }
}
const saved = async (work: Promise<unknown>) => { try { await work; } finally { reminiqueSettings.nudge(); } };
/** Goes on with the records there are; the gap stays noted. */
export const goOnWithout = () => { const { started, missing } = reminiqueSettings.get().data!.records; return saved(memoryData.recording({ action: 'acknowledgeGap', started, missing })); };
/** It forgets what it was told, the talks, what it knew and dreamt, and its looks. The works and their records stay. */
export async function forgetAll() {
  try { await memoryData.continuity({ action: 'clear', revision: reminiqueSettings.get().data!.revision }); } finally { reminiqueSettings.nudge(); }
}
