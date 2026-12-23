// The saved works of Create and Edit, one store per kind (image, video, music …).
import { appRequest } from '../../shared/app-request.js';

const path = (kind: string) => '/api/composer/works/' + encodeURIComponent(kind);
export const composerWorks = {
  load: (kind: string): Promise<unknown> => appRequest(path(kind)),
  save: (kind: string, body: unknown, headers: Record<string, string>): Promise<unknown> => appRequest(path(kind), { method: 'PUT', body, headers }),
};
