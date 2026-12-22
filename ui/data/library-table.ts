import { appRequest } from '../../shared/app-request.js';

// Parallel arrays are the compact wire format. Never request every image detail to draw the wall.
export interface ImageTable {
  key: string;
  ids: string[];
  files: string[];
  t: number[];
  w: number[];
  h: number[];
  model: number[];
  models: string[];
  folder: number[];
  folders: string[];
  favorite: number[];
  sheetCells: number;
  sheets: number;
  tiles: { version: number | string; ready: number; waiting: number; building: boolean };
  stale?: boolean;
}

export const readTable = (signal: AbortSignal): Promise<ImageTable> =>
  appRequest('/api/gallery/table?mediaType=image', { signal });

export const sheetURL = (key: string, page: number, version: ImageTable['tiles']['version']) =>
  `/api/gallery/table/sheets/${page}?mediaType=image&v=${encodeURIComponent(key + '-' + version)}`;

export const readStatus=(signal:AbortSignal):Promise<Pick<ImageTable,'key'|'tiles'|'stale'>>=>
  appRequest('/api/gallery/table/status?mediaType=image',{signal});
