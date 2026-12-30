// The place a page stands in: one page at a time. A page's code is fetched on its first visit, behind the breathing mark;
// later visits draw at once. Leaving while it is being fetched draws nothing.
import { koEn } from '../../../shared/i18n.js';
import { isOutdatedBuild, serviceReady } from '../../data/app-build.ts';
import { loading } from '../../parts/loading/loading.ts';

type Visit = { leaf: string; params: URLSearchParams; /** Open with the work that was left open. */ restore: boolean };
/** A page on show. `turn` changes its leaf in place; false when it cannot. */
export type View = {
  ready?: Promise<unknown>; close(): void; turn?(visit: Visit): boolean;
  /** The language changed: true when the page says itself anew, so that what is going on in it is not started again. */
  reword?(): boolean;
  /** The address bar moved while the page stays. */
  moved?(): void;
};
type Open<V extends View> = (host: HTMLElement, visit: Visit) => V;

export class Page<V extends View = View> {
  /** There once the page's code is here. */
  open: Open<V> | null = null;
  #load: () => Promise<Open<V>>;
  #service?: Parameters<typeof serviceReady>[0];
  constructor(load: () => Promise<Open<V>>, service?: Parameters<typeof serviceReady>[0]) { this.#load = load; this.#service = service; }
  async fetch() { return this.open ??= (await Promise.all([this.#load(), this.#service && serviceReady(this.#service)]))[0]; }
}

const outdatedWords = () => koEn('이 페이지를 연 뒤 AWIW가 새로 바뀌었어요. 새로고침하면 열려요.', 'AWIW was updated after this page opened. Refresh to open it.') as string;
/** What to say when a part of the app could not be fetched. */
export async function fetchProblem(error: unknown) { return await isOutdatedBuild(error) ? outdatedWords() : (error as Error).message; }

/** One frame, so that the mark is drawn before the page's own code runs. Frames do not run in a hidden window. */
const painted = () => new Promise<void>(resolve => { if (document.hidden) setTimeout(resolve); else requestAnimationFrame(() => setTimeout(resolve)); });

function problem(message: string, action: string, act: () => void) {
  const box = document.createElement('div'), words = document.createElement('p'), button = document.createElement('button');
  box.className = 'page-problem'; box.role = 'alert'; words.textContent = message;
  button.type = 'button'; button.textContent = action; button.onclick = act;
  box.append(words, button);
  return box;
}

export class Slot {
  view: View | null = null;
  #place: HTMLElement;
  #page: Page | null = null;
  #visit = 0;
  #expected: { page: Page; arrive(view: View | null): void } | null = null;
  constructor(place: HTMLElement) { this.#place = place; }

  show<V extends View>(page: Page<V>, visit: Visit) {
    this.close();
    if (this.#expected?.page !== page as unknown as Page) this.#arrived(null);
    this.#page = page as unknown as Page;
    const host = document.createElement('div');
    host.id = 'screen-content';
    this.#place.replaceChildren(host);
    this.#draw(page, host, visit);
  }
  /** Changes the leaf inside the page on show; false when another page has to be drawn. */
  turn(page: Page, visit: Visit) { return this.#page === page && Boolean(this.view?.turn?.(visit)); }
  close() {
    this.#visit++; this.#page = null;
    const { view } = this; this.view = null;
    view?.close();
  }
  /** The page's view, now or once it has arrived; null when the person went elsewhere first. */
  async meet<V extends View>(page: Page<V>, go: () => void): Promise<V | null> {
    const wanted = page as unknown as Page;
    if (this.#page === wanted && this.view) return this.view as V;
    this.#arrived(null);
    const arrival = new Promise<View | null>(arrive => { this.#expected = { page: wanted, arrive }; });
    if (this.#page !== wanted) go();
    return await arrival as V | null;
  }

  #arrived(view: View | null) { const expected = this.#expected; this.#expected = null; expected?.arrive(view); }
  async #fetch<V extends View>(page: Page<V>, host: HTMLElement, visit: Visit) {
    const mine = this.#visit;
    host.ariaBusy = 'true';
    host.replaceChildren(loading(koEn('작업 공간을 불러오는 중…', 'Loading workspace…')));
    try {
      await painted();
      if (mine !== this.#visit) return;
      await page.fetch();
      if (mine === this.#visit) this.#draw(page, host, visit);
    } catch (error) {
      const outdated = await isOutdatedBuild(error);
      if (mine !== this.#visit) return;
      console.error(error);
      this.#failed(host, outdated ? problem(outdatedWords(), koEn('새로고침', 'Refresh'), () => location.reload()) : this.#again(page, host, visit));
    }
  }
  #draw<V extends View>(page: Page<V>, host: HTMLElement, visit: Visit) {
    if (!page.open) { void this.#fetch(page, host, visit); return; }
    const mine = this.#visit;
    const failed = (error: unknown) => {
      if (mine !== this.#visit) return;
      console.error(error);
      this.view?.close(); this.view = null;
      this.#failed(host, this.#again(page, host, visit));
    };
    try {
      host.replaceChildren();
      host.ariaBusy = 'true';
      this.view = page.open(host, visit);
      this.#arrived(this.view);
      Promise.resolve(this.view.ready).then(() => { host.ariaBusy = null; }, failed);
    } catch (error) { failed(error); }
  }
  #again<V extends View>(page: Page<V>, host: HTMLElement, visit: Visit) {
    return problem(koEn('작업 공간을 불러오지 못했어요. 다시 시도해 주세요.', 'The workspace could not be loaded. Please try again.'), koEn('다시 시도', 'Retry'),
      () => this.#draw(page, host, visit));
  }
  #failed(host: HTMLElement, box: HTMLElement) { host.ariaBusy = null; host.replaceChildren(box); this.#arrived(null); }
}
