// What Reminique may do, for Settings › Reminique: speak up, remember, dream of the works while nobody needs the computer, and what of
// it the AIs of the app and from outside may read. Read when the settings open, and again after every change.
import { memoryData } from './reminique.js';
import { createLive, failureOf, isAbort, unread, type Reading } from './live.ts';

type Reference = { revision: number; enabled: boolean; style: string; excluded: string[] };
export type ReminiqueSettings = {
  /** Its memory; `recording`: whether works are written down at all (Memory map). */
  enabled: boolean; revision: number; recording: boolean; dreaming: boolean; pace: 'active' | 'manual'; quietUntil: number;
  reference: Reference; sharing: { enabled: boolean; revision: number };
};
type Memory = Omit<ReminiqueSettings, 'reference' | 'sharing'>;

async function readAll(signal?: AbortSignal): Promise<ReminiqueSettings> {
  const [memory, { reference }, { enabled, revision }] = await Promise.all([memoryData.continuity({ action: 'read' }, signal) as Promise<Memory>, memoryData.reference(null, signal), memoryData.sharing(null, signal)]);
  return { ...memory, reference, sharing: { enabled, revision } };
}
export const reminiqueSettings = createLive<Reading<ReminiqueSettings>>({
  initial: unread(), delay: () => null,
  async read(current, signal) {
    try { return { data: await readAll(signal), error: null }; } catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error) }; }
  },
});

export type ReminiqueSwitch = 'enabled' | 'dreaming' | 'reference' | 'sharing';
/** Saves one switch; what is shown afterwards is what the server has. */
export async function switchReminique(which: ReminiqueSwitch, on: boolean) {
  const { revision, reference, sharing } = reminiqueSettings.get().data!;
  try {
    if (which === 'enabled') await memoryData.continuity({ action: 'toggle', revision, enabled: on });
    else if (which === 'dreaming') await memoryData.continuity({ action: 'dreaming', on });
    else if (which === 'reference') await memoryData.reference({ revision: reference.revision, enabled: on, style: reference.style, excluded: reference.excluded });
    else await memoryData.sharing({ revision: sharing.revision, enabled: on });
  } finally { reminiqueSettings.nudge(); }
}
/** It forgets what it was told, the talks, what it knew and dreamt, and its looks. The works and their records stay. */
export async function forgetAll() {
  try { await memoryData.continuity({ action: 'clear', revision: reminiqueSettings.get().data!.revision }); } finally { reminiqueSettings.nudge(); }
}
