// AWIW's own files that could not be read when it started: kept aside under another name and begun anew. Told once.
import { appRequest } from '../../shared/app-request.js';

export type SetAside = { file: string; aside: string; at: string; nameEn: string; nameKo: string; folder: string };

export const readSetAside = async (): Promise<SetAside[]> => ((await appRequest('/api/app/set-aside', { cache: 'no-store' })) as { items: SetAside[] }).items;
export const setAsideSeen = (): Promise<unknown> => appRequest('/api/app/set-aside/seen', { body: {} });
