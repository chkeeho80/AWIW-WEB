import { appRequest } from '../../shared/app-request.js';

export type PcFolder = { name: string; path: string };
/** One folder of this PC: what is in it, and the places to start from (the home folder and the drives). */
export type PcFolderList = { path: string; parent?: string | null; items?: PcFolder[]; roots?: PcFolder[] };
export const readPcFolder = (path: string, signal: AbortSignal): Promise<PcFolderList> => appRequest('/api/directories?path=' + encodeURIComponent(path), { signal });
