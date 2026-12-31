// The notice that is read once before MiniMax H3 makes anything here: whether it was, and the note that it was.
import { appRequest } from '../../shared/app-request.js';
import { path, valid } from '../../shared/video-notice.js';

export type H3Notice = { version: string; acknowledged: boolean; licenseUrl: string; requestUrl: string };
type Request = (path: string, body?: unknown) => Promise<unknown>;

/** True once it was read, now (`ask` shows it) or before. A reply that is no such notice throws `unreadable`. */
export async function h3NoticeRead(ask: (notice: H3Notice) => Promise<boolean>, request: Request = (at, body) => appRequest(at, { body }), unreadable = ''): Promise<boolean> {
  const notice = await request(path) as H3Notice;
  if (!valid(notice)) throw Error(unreadable);
  if (notice.acknowledged) return true;
  if (!await ask(notice)) return false;
  const kept = await request(path, { version: notice.version, acknowledged: true }) as H3Notice;
  return !!valid(kept) && kept.acknowledged && kept.version === notice.version;
}
