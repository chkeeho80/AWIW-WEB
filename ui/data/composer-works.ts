// What a saved work is known by in the list of works: its newest results still kept (backend/work-faces.mjs).
export type Face={id:string;media:'image'|'video'|'audio';url:string;thumb?:string;wave?:string;width?:number;height?:number};
export type Known={count:number;faces:Face[];/** A result is saved but not in the Library yet. */waiting?:boolean;/** Every try failed or was stopped: still only writing. */unmade?:boolean};

// The saved works of Create and Edit, one store per kind (image, video, music …).
import { appRequest } from '../../shared/app-request.js';

const path = (kind: string) => '/api/composer/works/' + encodeURIComponent(kind);
export const composerWorks = {
  load: (kind: string): Promise<unknown> => appRequest(path(kind)),
  faces: async (kind: string) => (await appRequest(path(kind) + '/faces') as { faces: Record<string, Known> }).faces,
  save: (kind: string, body: unknown, headers: Record<string, string>): Promise<unknown> => appRequest(path(kind), { method: 'PUT', body, headers }),
};

const waves = new Map<string, Promise<number[]>>();
/** How a sound looks: its loudness from start to end, 0–1. Asked once for each sound. */
export function soundShape(url: string) {
  let shape = waves.get(url);
  if (!shape) {
    shape = appRequest(url + '?bins=64').then((value: unknown) => {
      const peaks = (value as { peaks: number[] }).peaks, top = Math.max(.01, ...peaks);
      return peaks.map(peak => peak / top);
    });
    waves.set(url, shape);
    void shape.catch(() => waves.delete(url));
  }
  return shape;
}
