// The parts of this build the page loads later, and the parts of the server a page needs ready.
import { appRequest } from '../../shared/app-request.js';

/** After AWIW is rebuilt, a page opened earlier still asks for its own build's files, whose names are gone. Trying again
 *  cannot help, only a fresh page can: the failed import names its file, and the server answers that one with 404. */
export async function isOutdatedBuild(error: unknown) {
  const address = /(https?:\/\/[^\s'"]+\.js)\b/.exec(String((error as Error | null)?.message || ''))?.[1];
  if (!address) return false;
  try { return (await fetch(address, { method: 'HEAD', cache: 'no-store' })).status === 404; } catch { return false; }
}

type Service = 'canvas' | 'voice' | 'composer-works' | 'synavique';
const services = new Map<Service, Promise<void>>();
/** The server starts these parts on first use. Asked once for all pages; asked again after a failure. */
export function serviceReady(id: Service) {
  let ready = services.get(id);
  if (!ready) {
    ready = appRequest(`/api/workspaces/${id}/ready`).then(() => {});
    services.set(id, ready);
    ready.catch(() => services.delete(id));
  }
  return ready;
}
