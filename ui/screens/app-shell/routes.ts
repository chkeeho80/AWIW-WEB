// Every page of the app: its address (#section/leaf), its name, the icon and group its section has in the side menu, and
// where addresses of earlier versions lead now.
import { koEn } from '../../../shared/i18n.js';
import type { Place } from '../app-search/places.ts';

type Words = readonly [ko: string, en: string];
type Leaf = { id: string; name: Words; /** Reached by its address and the search only. */ quiet?: boolean; /** Other words the search finds it by. */ also?: string };
type Section = {
  id: string; name: Words; icon: string; leaves: readonly Leaf[];
  /** Starts a group of sections in the menu. */
  caption?: Words;
  /** The menu opens the first leaf, not the one last used; an unknown leaf leads there too. */
  first?: boolean;
  /** Under the menu's line, with the tools. */
  tool?: boolean;
  /** In the menu and the search only while YouTube is connected. */
  youtube?: boolean;
};

const leaf = (id: string, ko: string, en: string, quiet = false): Leaf => ({ id, name: [ko, en], quiet });
const records: Words = ['기록', 'Records'];

/** In the menu's order. */
const sections: readonly Section[] = [
  { id: 'home', name: ['홈', 'Home'], icon: 'grid-2x2', leaves: [leaf('overview', '홈', 'Home')] },
  { id: 'assets', name: ['라이브러리', 'Library'], icon: 'library-big', caption: ['보관', 'Keep'], leaves: [
    leaf('models', '모델', 'Models'), leaf('components', '보조 모델', 'Components', true), leaf('images', '이미지', 'Images'), leaf('videos', '영상', 'Videos'),
    leaf('music', '음악·음성', 'Music & voice'), leaf('characters', '캐릭터', 'Characters'), leaf('film', '필름', 'Film')] },
  { id: 'composer', name: ['만들기', 'Create'], icon: 'wand-sparkles', caption: ['제작', 'Make'], leaves: [
    leaf('image', '이미지', 'Image'), leaf('video', '영상', 'Video'), leaf('motion', '동작 따라하기', 'Motion'), leaf('music', '음악', 'Music'),
    leaf('voice', '음성', 'Voice'), leaf('character-studio', '캐릭터', 'Character')] },
  { id: 'edit', name: ['편집', 'Edit'], icon: 'sliders-horizontal', leaves: [leaf('image', '이미지', 'Image'), leaf('video', '영상', 'Video')] },
  { id: 'director', name: ['디렉터', 'Director'], icon: 'director-board', first: true, leaves: [
    leaf('canvas', '캔버스', 'Canvas')] },
  { id: 'civitai', name: ['Civitai', 'Civitai'], icon: 'compass', caption: ['연결', 'Connect'], leaves: [
    leaf('curate', '큐레이션', 'Curate'), leaf('remix', '리믹스', 'Remix'), leaf('search', '검색', 'Search'), leaf('studio', '스튜디오', 'Studio'), leaf('updates', '업데이트', 'Updates')] },
  { id: 'comfy', name: ['ComfyUI', 'ComfyUI'], icon: 'network', leaves: [
    { ...leaf('launcher', '실행 환경', 'Launcher'), also: '업데이트 버전 update version' }, leaf('workspace', '작업 공간', 'Workspace'), leaf('model-hub', '모델 허브', 'Model Hub'),
    leaf('custom-nodes', '커스텀 노드', 'Custom Nodes'), leaf('console', '콘솔', 'Console')] },
  { id: 'synavique', name: ['시나비크', 'SYNAVIQUE'], icon: 'command', leaves: [leaf('chat', 'SYNAVIQUE', 'SYNAVIQUE')] },
  { id: 'reminique', name: ['레미니크', 'Reminique'], icon: 'reminique', leaves: [leaf('space', '별의 집', 'The star’s home')] },
  { id: 'channel', name: ['내 채널', 'My channel'], icon: 'channel', tool: true, youtube: true, leaves: [{ ...leaf('films', '내 채널', 'My channel'), also: '유튜브 youtube 올리기 upload' }] },
  // Tasks and Activity are the two halves of the one records page.
  { id: 'activity', name: records, icon: 'history', tool: true, leaves: [leaf('all', '활동 기록', 'Activity')] },
  { id: 'tasks', name: records, icon: 'history', tool: true, leaves: [leaf('all', '작업', 'Tasks')] },
  { id: 'settings', name: ['설정', 'Settings'], icon: 'settings', tool: true, first: true, leaves: [
    leaf('general', '일반', 'General'), leaf('ai-connections', '외부 AI 연결', 'AI connections'), leaf('civitai', 'Civitai', 'Civitai'),
    leaf('youtube', 'YouTube', 'YouTube'), leaf('downloads', '다운로드', 'Downloads'), leaf('updates', '업데이트', 'Updates')] },
];

export const nameOf = (item: { name: Words }) => koEn(...item.name) as string;

/** An address of an earlier version as it is now; the query stays. */
const moved: readonly [RegExp, string][] = [
  // Works, Set studio, Radio drama, AI influencer and Music video are gone: Director is its canvases.
  [/^(?:composer|director)\/(?:music-video|radio|works|set-studio|blender|ai-influencer)(?=\?|$).*/, 'director/canvas'],
  // The film view and Stories are gone: a film is thought up, made and watched on its canvas.
  [/^director\/(?:film|stories)(?=\?|$)/, 'director/canvas'],
  // ComfyUI itself is updated where it is started.
  [/^comfy\/updates(?=\?|$)/, 'comfy/launcher'],
  [/^assets\/canvas(?=\?|$)/, 'assets/film'],
  [/^director\/character-studio(?=\?|$)/, 'composer/character-studio'],
  [/^settings\/stock(?=\?|$)/, 'composer/motion'],
  // Prompts are written where pictures are made, and a picture or video keeps its own.
  [/^composer\/prompt(?=\?|$)/, 'composer/image'],
  [/^assets\/prompts(?=\?|$)/, 'assets/images'],
  [/^synavique(?=\?|$)/, 'synavique/chat'],
];
export const currentAddress = (address: string) => moved.reduce((path, [old, now]) => path.replace(old, now), address.replace(/^#/, ''));

const lastLeaf: Record<string, string> = {};
const fallback = (section: Section) => !section.first && section.leaves.find(item => item.id === lastLeaf[section.id]) || section.leaves[0]!;

export type PageName = { section: Section; leaf: Leaf; route: string };
/** The page an address (section/leaf, without its query) leads to; an unknown one leads to the nearest there is. */
export function pageAt(base: string): PageName {
  const [sectionId, leafId] = base.split('/');
  const section = sections.find(item => item.id === sectionId) ?? sections[1]!;
  const found = section.leaves.find(item => item.id === leafId) ?? fallback(section);
  return { section, leaf: found, route: section.id + '/' + found.id };
}
export const remember = ({ section, leaf: { id } }: PageName) => { lastLeaf[section.id] = id; };

export function titleOf({ section, leaf: found }: PageName) {
  return [...new Set([...(section.name === records ? [] : [nameOf(found)]), nameOf(section), 'AWIW'])].join(' · ');
}

/** The menu's sections, the ones above its line or the tools under it. */
export function menuItems(tools: boolean, page: PageName, youtube = false) {
  return sections.filter(section => !!section.tool === tools && section.id !== 'tasks' && (!section.youtube || youtube || section === page.section)).map(section => {
    const current = section === page.section || section.name === page.section.name;
    const pages = section.first && tools || section.leaves.length < 2 ? [] : section.leaves.filter(item => !item.quiet);
    return {
      id: section.id === 'activity' ? 'records' : section.id, name: nameOf(section), icon: section.icon, current,
      href: `#${section.id}/${fallback(section).id}`, caption: section.caption && koEn(...section.caption) as string,
      pages: pages.map(item => ({ name: nameOf(item), href: `#${section.id}/${item.id}`, current: current && item === page.leaf })),
    };
  });
}

/** Every page, for the search window. */
export const places = (youtube = false): Place[] => sections.filter(section => !section.youtube || youtube).flatMap(section => section.leaves.map(item => ({ route: `${section.id}/${item.id}`, title: nameOf(item), section: nameOf(section), also: item.also })));
