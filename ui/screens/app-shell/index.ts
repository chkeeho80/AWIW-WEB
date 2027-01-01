// The app shell: which page is on show, how it changes, the side menu's sections, the search, the notices and what AI
// apps ask for. index.html holds the places; page.css draws them. ui/main.ts starts it.
import { mountStar } from '../../parts/star/corner.ts';
import { getLocale, koEn } from '../../../shared/i18n.js';
import { mountCivitaiVisitLinks } from '../../../shared/civitai-visit-links.js';
import { activeWork } from '../../data/active-work.ts';
import { aiRequests, recordsBroken, requestFrom, requestName } from '../../data/ai-requests.ts';
import { followServerLanguage } from '../../data/app-language.ts';
import { contentRatings } from '../../data/civitai-settings.ts';
import { closeRatings, promptRatingsOnce } from '../../parts/civitai/ratings.ts';
import { closeWindowsBeside } from '../../parts/press-beside.ts';
import type { AppSearch } from '../app-search/search.ts';
import '../app-search/index.ts';
import type { Notices } from '../notices/notices.ts';
import '../notices/index.ts';
import type { MenuItem, SideMenu } from '../side-menu/menu.ts';
import '../side-menu/index.ts';
import { Address, type Asked, type Way } from './address.ts';
import { changeKind, changePage } from './page-change.ts';
import { youtubeStatus } from '../../data/youtube.ts';
import { createPages } from './pages.ts';
import { startMotion } from './preferences.ts';
import { openAiRequests } from './requests-window.ts';
import { askH3Notice } from '../../parts/h3-notice.ts';
import { h3NoticeRead } from '../../data/h3-notice.ts';
import { tellSetAside } from './set-aside-window.ts';
import { onNoticeNeeded } from '../../../shared/app-request.js';
import { menuItems, nameOf, pageAt, places, remember, titleOf, type PageName } from './routes.ts';
import { Slot } from './slot.ts';

/** Sections whose pages are drawn again when only the query of their address changes. */
const READS_QUERY = ['composer', 'edit', 'director', 'activity', 'tasks'];
/** Going back to a used link can meet the same address: these pages look at it again. */
const TAKES_LINKS = ['composer', 'edit'];

export function startApp() {
  startMotion();
  onNoticeNeeded(() => h3NoticeRead(askH3Notice));
  closeWindowsBeside();
  const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const menu = find<SideMenu>('#sidebar'), search = find<AppSearch>('#app-search'), notices = find<Notices>('#notices');
  const main = find('#main'), heading = find('#page-heading'), menuButton = find<HTMLButtonElement>('.menu-button'), skip = find<HTMLAnchorElement>('.skip-link');
  const slot = new Slot(find('#workspace-content'));
  let shown: PageName | null = null, query = '', afresh = '';
  /** Create, Edit and Director come back with the work left open while this window lives; a new window starts clean. */
  const visited = new Set<string>();
  const address = new Address((asked, way) => {
    const next = pageAt(asked.base);
    changePage(asked.item || way.again || !shown ? '' : changeKind(shown.route, next.route), () => apply(next, asked, way));
  });
  const pages = createPages({ slot, address, toast: notices.show });

  function apply(page: PageName, { item, params }: Asked, way: Way) {
    if (page.route === 'assets/components') { pages.doors['assets/models']!.aux = true; location.replace('#assets/models'); return; }
    const same = shown?.route === page.route, again = Boolean(way.again) || afresh === location.hash, asks = params.toString();
    const moved = asks !== query && (READS_QUERY.includes(page.section.id) || page.section.id === 'settings');
    afresh = '';
    if (shown && !same) notices.leave();
    if (!same || again || moved) {
      const visit = { leaf: page.leaf.id, params, restore: Boolean(way.keep) || visited.has(page.route) };
      const wanted = pages.of(page.route);
      if (again || !slot.turn(wanted, visit)) {
        pages.leave(); menu.open = false;
        slot.show(wanted, visit);
        scrollTo(0, 0);
      }
      visited.add(page.route);
      if (page.section.id === 'civitai') { void contentRatings.refresh(); promptRatingsOnce(page.leaf.id !== 'studio'); } else { promptRatingsOnce(false); closeRatings(); }
      shown = page; query = asks;
      remember(page); name(page);
    }
    const door = pages.doors[page.route];
    if (!door) return;
    if (!item) { door.want = ''; door.close?.(); } else if (door.open) door.open(item.id); else door.want = item.id;
  }

  function name(page: PageName) {
    document.documentElement.lang = getLocale();
    document.body.dataset.workspace = page.section.id;
    document.title = titleOf(page);
    heading.textContent = nameOf(page.leaf);
    skip.textContent = koEn('작업 공간으로 건너뛰기', 'Skip to workspace');
    menuButton.ariaLabel = koEn('메뉴 열기', 'Open navigation');
    menu.sections = menuItems(false, page);
    menu.tools = [...waiting(), ...menuItems(true, page, onYoutube)];
  }

  // My channel has its place in the menu while YouTube is connected.
  let onYoutube = false;
  youtubeStatus.subscribe(({ data }) => { if (data && data.connected !== onYoutube) { onYoutube = data.connected; if (shown) name(shown); } });

  // ---------- what AI apps ask for ----------
  let told = new Set<string>();
  /** There only while something waits (or the records of what ran are broken), with the menu's dot. */
  function waiting(): MenuItem[] {
    const count = aiRequests.get().data?.items.length ?? 0;
    if (!count && !recordsBroken()) return [];
    const words = count ? koEn(`AI 요청 ${count}건`, `AI requests · ${count}`) : koEn('AI 실행 기록 복구 필요', 'AI execution records need recovery');
    return [{ id: 'ai-requests', name: words, icon: 'circle-alert', current: false, pages: [], waiting: true, press: () => void openAiRequests() }];
  }
  aiRequests.subscribe(({ data }) => {
    const items = data?.items ?? [], fresh = items.filter(item => !told.has(item.id));
    told = new Set(items.map(item => item.id));
    if (fresh[0]) notices.show(koEn(`${requestFrom(fresh[0])}에서 승인을 기다려요: ${requestName(fresh[0])}`, `${requestFrom(fresh[0])} is waiting for your approval: ${requestName(fresh[0])}`), { kind: 'info' });
    if (shown) name(shown);
  });

  // ---------- one AI took over from another ----------
  const opened = Date.now();
  let handed = 0;
  activeWork.subscribe(work => {
    const row = work?.handover;
    if (!row || row.id === handed || Date.parse(row.at) < opened) return;
    handed = row.id;
    const { from, to } = row, why = {
      quiet: koEn(`${from}가 답이 없어`, `${from} stopped answering`), limit: koEn(`${from} 사용 한도가 차서`, `${from} reached its limit`),
      login: koEn(`${from} 로그인이 풀려서`, `${from} is signed out`), failed: koEn(`${from}가 답하지 못해`, `${from} could not answer`),
    }[row.reason];
    notices.show(koEn(`${why} ${to}가 이어서 해요.`, `${why}, so ${to} is taking over.`), { kind: 'info' });
  });

  // ---------- the menu, the search and the page around them ----------
  menu.shell = {
    search: () => search.show(),
    // Director and Edit open afresh from the menu, also when their page is the one on show.
    go(event, href) {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !/^#(?:director|edit)\//.test(href)) return;
      afresh = href;
      if (location.hash === href) { event.preventDefault(); address.follow({ again: true }); }
    },
    drawer(open) { find('#shell-main').inert = open; menuButton.ariaExpanded = String(open); },
    toPage: () => main.focus(), toButton: () => menuButton.focus(),
  };
  menuButton.onclick = () => { menu.open = !menu.open; };
  skip.onclick = event => { event.preventDefault(); main.focus(); };
  search.shell = { go: route => address.go(route), openMedia: pages.showMedia, places: () => places(onYoutube) };
  // A Create page's composer floats above the window's bottom edge: notices stand clear of it, while it is on show.
  notices.floor = () => document.querySelector('#screen-content')?.firstElementChild?.shadowRoot?.querySelector('.dock:not([data-away])');

  addEventListener('awiw:languagechange', () => {
    notices.clear();
    if (shown && slot.view?.reword?.()) name(shown); else address.follow({ again: true, keep: true });
  });
  // (While pages change with motion, the page being left is still on show: the new address is not its own.)
  const asked = () => pageAt(location.hash.slice(1).split('?')[0]!), tell = () => { if (asked().route === shown?.route) slot.view?.moved?.(); };
  addEventListener('hashchange', () => { address.follow(); tell(); });
  addEventListener('popstate', () => {
    const { route, section } = asked();
    address.follow({ again: route === shown?.route && TAKES_LINKS.includes(section.id) });
    tell();
  });
  addEventListener('pagehide', () => notices.clear());

  if (!location.hash) history.replaceState(history.state, '', '#home/overview');
  address.follow({ again: true });
  mountCivitaiVisitLinks();
  followServerLanguage();
  void tellSetAside();
  mountStar();
}
