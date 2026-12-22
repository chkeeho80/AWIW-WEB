import { appRequest } from '../../shared/app-request.js';
import { createLive, readFrom, unread } from './live.ts';

export type Entry = {
  id: string; domain: string; action: string; titleKo?: string; titleEn?: string; target?: string;
  createdAt: string; startedAt?: string; updatedAt: string; finishedAt?: string;
  status: string; phase?: string; route?: string; observationStatus?: string;
  progress?: { completed: number; total: number };
};
export type Choice = { action: string; labelKo?: string; labelEn?: string; revision: string };
type Fact = { labelKo?: string; labelEn?: string; value: unknown };
export type Detail = Entry & {
  controls: Choice[];
  detail: { facts?: Fact[]; message?: string; messageKo?: string; messageEn?: string; errors?: (string | { message?: string })[] };
};
export type Film = { id: string; name: string; updatedAt: string; film?: { fileId: string } };
export type Page = { items: Entry[]; total: number; nextCursor: string | null };
export type Work = { primary: Entry | null; total: number; percent: number | null; stale: boolean; observedAt: number };
export type WorkSource = { subscribe(listener: (current: Work) => void): () => void; reload(): void };

const url = (params: URLSearchParams) => '/api/activity?' + params;
const path = (id: string) => '/api/activity/' + encodeURIComponent(id);
const timeout = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(15000)]);
function watch<T>(address: string) {
  return createLive({ initial: unread<T>(), read: readFrom<T>(address, 15000), delay: () => 6000, pauseWhenHidden: true });
}

export function recordQuery(params: URLSearchParams, tasks: boolean, text: string) {
  const query = new URLSearchParams();
  for (const key of ['scope','domain','status','from','since','to','until','sourceKind','sourceId','actorKind','clientId','taskPeriod','id','q']) {
    if (!params.has(key)) continue;
    const value = params.get(key)!;
    if (params.getAll(key).length !== 1 || (!value && key !== 'q') || (key === 'id' && !/^[a-f0-9]{32}$/.test(value))) return null;
    if (key !== 'id' && key !== 'q') query.set(key, value);
  }
  if (text.length > 120) return null;
  const scoped = query.size > 0;
  query.set('view', tasks && scoped ? 'tasks' : 'history');
  query.set('presentation','none');
  query.set('limit','500');
  if (text.trim()) query.set('q', text.trim());
  return { query, scoped };
}

// First and subsequent pages use one queue. A request made during a poll runs after that poll.
export function historyOf(query: URLSearchParams) {
  let cursor: string | null=null;
  const live=createLive({
    initial:{...unread<Page>(),before:cursor as string|null},
    read:async (_,signal)=>{
      const before=cursor;cursor=null;
      const params=new URLSearchParams(query);
      if(before)params.set('before',before);
      const response=await readFrom<Page>(url(params),15000)(unread(),signal);
      return {...response,before};
    },
    pauseWhenHidden:true, delay:()=>6000
  });
  return {subscribe:live.subscribe,nudge:live.nudge,more(before:string){cursor=before;live.nudge();}};
}
export const issues = () => watch<Page>('/api/activity?view=tasks&status=attention&limit=3&presentation=none');
export const paused = () => watch<Page>('/api/activity?view=tasks&status=paused&limit=1&presentation=none');
export const boards = () => watch<{ items: Film[] }>('/api/canvas/boards');
export function filmSource(board: Film, second: number) {
  return '/api/canvas/boards/' + encodeURIComponent(board.id) + '/files/' + encodeURIComponent(board.film!.fileId) + '#t=' + second;
}

export async function locate(query: URLSearchParams, id: string, signal: AbortSignal): Promise<Entry | undefined> {
  const params = new URLSearchParams(query);
  params.set('id',id);
  params.set('limit','1');
  const page: Page = await appRequest(url(params), { signal: timeout(signal) });
  return page.items[0];
}

// A new mount must wait for an already submitted command before enabling its controls.
const sending = new Map<string, Promise<unknown>>();
export async function readEntry(id: string, signal: AbortSignal): Promise<Detail> {
  const pending = sending.get(id);
  if (pending) await pending.catch(() => {});
  signal.throwIfAborted();
  return appRequest(path(id) + '?view=records', { signal: timeout(signal) });
}
export function dispatch(id: string, choice: Choice) {
  if (!choice.revision || sending.has(id)) return null;
  const request = appRequest(path(id) + '/control?view=summary', {
    body: { action: choice.action, expectedControl: choice.revision }, signal: AbortSignal.timeout(30000),
  }).finally(() => sending.delete(id));
  sending.set(id,request);
  return request;
}
