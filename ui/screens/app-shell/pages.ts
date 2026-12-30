// Every page's code and what it is handed: the ways from one page to another, the app's windows, and Reminique beside it.
import * as character from '../../../shared/character-edit-session.js';
import { createCharacterStudioApi } from '../../../shared/character-studio-api.js';
import { engineState, engineStateOfEnvironment, engineStateOfRow, reportEngine, reportRuntime, watchEngine } from '../../../shared/comfy-engine.js';
import { builtinPreparationHint, readBuiltinPreparation } from '../../../shared/comfy-preparation.js';
import { imageGenerationSettings } from '../../../shared/image-generation-settings.js';
import { modelHubTarget } from '../../../shared/model-hub-address.js';
import { watchEnvironments } from '../../data/comfy-environments.ts';
import { fetcher } from '../../data/creation-context.ts';
import { composerWorks } from '../../data/composer-works.ts';
import { sourceProgress } from '../../data/folder-progress.js';
import { mediaKind } from '../../data/library-media.ts';
import { iconPath } from '../../parts/library/icon.ts';
import type { StudioPayload } from '../civitai-studio/studio.ts';
import type { Address, Item } from './address.ts';
import { assetWindow } from './asset-window.ts';
import type { ContextOf, Guests } from './guests.ts';
import { screenPreferences } from './preferences.ts';
import { fetchProblem, Page, type Slot, type View } from './slot.ts';

type Toast = (text: string, options?: { kind?: string }) => void;
/** Holds the item asked for from another page until its library is there. */
type Door = { want?: string; aux?: boolean; open?: ((id: string) => void) | null; close?: (() => void) | null; closed?: () => void };
type Shell = { slot: Slot; address: Address; toast: Toast; guests: Guests };

/** Which models an image editing engine asks the Model Hub for. */
/** Only pictures this AWIW serves itself. */
const previewUrl = (url: unknown) => typeof url === 'string' && /^\/api\/(?:civitai\/media\/|models\/|gallery\/images\/)/.test(url) ? url : '';

type Taken<Method> = Method extends (value: infer Value, ...rest: never[]) => unknown ? Value : never;

export function createPages({ slot, address, toast, guests }: Shell) {
  const go = (section: string, leaf?: string) => address.go(section, leaf);
  const failed = async (error: unknown) => toast(await fetchProblem(error), { kind: 'error' });
  const window = assetWindow(message => toast(message, { kind: 'error' }));
  const tools = { toast, navigate: go };

  // ---------- the app's windows ----------
  const folder = async (request: Parameters<typeof import('../../parts/folder-window/folder-window.ts').chooseFolder>[0]) => {
    try { return await (await import('../../parts/folder-window/folder-window.ts')).chooseFolder(request); } catch (error) { await failed(error); return null; }
  };
  const chooseAsset = async (request: Parameters<typeof window.choose>[0]) => {
    try { return await window.choose(request); } catch (error) { await failed(error); return null; }
  };

  // ---------- opening an item in its library ----------
  let asking = 0;
  async function showMedia(id: string, { mediaType }: { mediaType?: string } = {}) {
    const mine = ++asking, from = location.hash, here = () => mine === asking && location.hash === from;
    try {
      const type = mediaType && ['image', 'video', 'audio'].includes(mediaType) ? mediaType : await mediaKind(id);
      if (here()) address.show({ type, id } as Item);
    } catch (error) { if (here()) toast((error as Error).message, { kind: 'error' }); }
  }
  const showModel = (id: string) => address.show({ type: 'model', id });

  // ---------- Create and Edit ----------
  type Made = { ready?: Promise<unknown>; unmount(): void };
  type WorkModule<Context, M extends Made> = { mount(host: HTMLElement, context: Context, options?: { restoreCurrent?: boolean }): M };
  /** `surface` names the work to Reminique; `extra` is what this kind of work needs besides what all of them share. */
  function work<Context, M extends Made>(surface: string, load: () => Promise<WorkModule<Context, M>>, extra: (memory: Awaited<ReturnType<Guests['memory']>>) => object = () => ({}), service?: 'composer-works' | 'voice', composer = true) {
    return new Page<View & { made: M }>(async () => {
      const [module, memory, light] = await Promise.all([load(), guests.memory(), import('../../parts/create/stage.ts')]);
      const context = {
        ...tools, ...workDoors, chooseAsset, fetcher, storage: localStorage, sessionStorage, iconPath, watch: watchEnvironments, workStore: composerWorks,
        preparation: (value: unknown) => builtinPreparationHint(readBuiltinPreparation(value)),
        chooseFolder: (initialPath: string) => folder({ initialPath }), launcher: () => go('comfy', 'launcher'), ...extra(memory),
      } as Context;
      return (host, { restore }) => {
        const workControls = memory.workControls(surface);
        const made = module.mount(host, { ...context, workControls }, { restoreCurrent: restore }), screen = host.firstElementChild;
        // From one Create page to the next, the light of the room carries over.
        if (composer) light.carryLight(screen as Parameters<typeof light.carryLight>[0]);
        const ready = Promise.resolve(made.ready).then(() => workControls.ready());
        return { made, ready, close() { light.leaveLight(screen); made.unmount(); } };
      };
    }, service);
  }
  /** Opens a work page first when it is not the one on show, then hands it something; false when the person went elsewhere. */
  const hand = <M extends Made, Method extends keyof M>(page: () => Page<View & { made: M }>, route: string, method: Method) =>
    async (value: Taken<M[Method]>): Promise<unknown> => {
      const view = await slot.meet(page(), () => go(route));
      return view ? (view.made[method] as (value: unknown) => unknown)(value) : false;
    };

  const createImage = work('image', () => import('../create-image/index.ts'), ({ picture }) => ({ ...picture, character, workflow: comfyDoors.openWorkflow, gallery: () => go('assets', 'images'),
    hub: (environmentId: string) => go('comfy', modelHubTarget({ environmentId, bundleId: 'ideogram-4.6', returnTo: 'composer/image' })) }), 'composer-works');
  const createVideo = work('video', () => import('../create-video/index.ts'));
  const createMusic = work('music', () => import('../create-music/index.ts'), undefined, 'composer-works');
  const createVoice = work('voice', () => import('../create-voice/index.ts'), undefined, 'voice');
  const createMotion = work('motion', () => import('../create-motion/index.ts'));
  const createCharacter = work('character', () => import('../create-character/index.ts'), () => ({
    openImageEdit(data: unknown, say = false) {
      const characterEdit = character.createCharacterEditSession(data), { sourceAssetId: assetId, environmentId, characterName: name } = characterEdit.context;
      return say ? workDoors.openFix({ assetId, name, characterEdit }) : workDoors.openImage({ assetId, environmentId, name, characterEdit });
    },
  }));
  const editImage = work('image', () => import('../edit-image/index.ts'), () => ({
    character, gallery: (id?: string) => id ? showMedia(id, { mediaType: 'image' }) : go('assets', 'images'),
  }), 'composer-works', false);
  const editVideo = work('edit', () => import('../edit-video/index.ts'), undefined, undefined, false);

  const toImage = <Method extends keyof ReturnType<typeof import('../create-image/index.ts').mount>>(method: Method) => hand(() => createImage, 'composer/image', method);
  const workDoors = {
    openImage: hand(() => editImage, 'edit/image', 'openImage'),
    openFix: toImage('openFix'),
    openVideo: hand(() => createVideo, 'composer/video', 'openImage'),
    sendVideo: hand(() => createVideo, 'composer/video', 'receiveVideo'),
    receiveEditedAsset: hand(() => createCharacter, 'composer/character-studio', 'receiveEditedAsset'),
    openWorkflow: (data: unknown) => comfyDoors.openWorkflow(data),
  };
  /** Words found elsewhere (a model's trigger words, a Civitai picture) go straight to where pictures are made. */
  const openPrompt = ({ positive, negative = '' }: { positive: string; negative?: string }) => {
    const text = String(positive || '').trim();
    if (text) void toImage('openPrompt')({ text, negativePrompt: String(negative || '') });
  };
  // (The page a pairing was chosen on ends as this one opens: its signal says whether to go, and stays behind.)
  guests.onRecommendedPair(async ({ signal, ...value }) => signal?.aborted ? false : toImage('openRecommendedPair')(value as never));

  // ---------- ComfyUI ----------
  const comfyModule = () => import('../comfy/index.ts');
  /** A workflow, LoRA or picture record waits in the workspace, which then opens; a refused one says why and stays here. */
  const toComfy = (name: 'handLora' | 'handWorkflow' | 'handDraft') => async (data: unknown) => {
    try { const leaf = (await comfyModule())[name](data as never, toast as never); if (leaf) go('comfy', leaf); } catch (error) { await failed(error); }
  };
  const comfyDoors = { openWorkflow: toComfy('handWorkflow'), openMetadataWorkflow: toComfy('handDraft'), openLora: toComfy('handLora') };
  const comfy = new Page(async () => {
    const module = await comfyModule();
    const context = { ...tools, chooseFolder: folder, chooseAsset,
      engine: { state: engineState, ofEnvironment: engineStateOfEnvironment, ofRow: engineStateOfRow, report: reportEngine, reportRuntime, watch: watchEngine },
      placeCanvas: (stage: HTMLElement) => document.querySelector('#workspace-content')!.after(stage) } as ContextOf<typeof module>;
    return (host, { leaf, params }) => { module.mount(host, context, leaf as Parameters<typeof module.mount>[2], params); return { close: module.unmount }; };
  });

  // ---------- Civitai ----------
  const searchModule = () => import('../civitai-search/index.ts'), studioModule = () => import('../civitai-studio/index.ts');
  const openSearch = async (words: string) => { try { (await searchModule()).openSearch(words); go('civitai', 'search'); } catch (error) { await failed(error); } };
  const openStudio = async (payload: StudioPayload) => { try { (await studioModule()).openStudio(payload); go('civitai', 'studio'); } catch (error) { await failed(error); } };

  // ---------- the pages that are drawn once and only send ----------
  /** The first-run welcome has the window for itself: no menu, no star. */
  const alone = (on: boolean) => { document.documentElement.toggleAttribute('data-alone', on); document.querySelector<HTMLElement>('#sidebar')!.inert = on; };
  type Plain<Context> = { mount(host: HTMLElement, context: Context): void; unmount(): void; reword?(): boolean };
  const plain = <Context>(load: () => Promise<Plain<Context>>, contextOf: () => Context | Promise<Context>) => new Page(async () => {
    const [module, context] = await Promise.all([load(), contextOf()]);
    return host => { module.mount(host, context); return { close: module.unmount, reword: module.reword }; };
  });
  const doors: Record<string, Door> = {
    'assets/images': { closed() { if (new URLSearchParams(location.hash.split('?')[1]).has('asset')) address.changed(null, { replace: true }); } },
    'assets/models': {}, 'assets/videos': {}, 'assets/music': {},
  };
  const library = <Context>(route: string, load: () => Promise<Plain<Context>>, extra: object = {}) => plain(load, async () => ({
    ...tools, ...comfyDoors, door: doors[route], chooseFolder: folder, iconPath, sourceProgress, previewUrl, imageGenerationSettings,
    onDetailChange: address.changed, openCreate: () => go('composer', 'image'), openSearch, openPrompt, openModel: showModel, openStudio,
    openMotion: hand(() => createMotion, 'composer/motion', 'openAsset'),
    lifecycle: (value: unknown) => createCharacterStudioApi({ fetcher }).lifecycle(value), ...(await guests.memory()).library, ...extra,
  } as Context));

  // ---------- Director ----------
  const director = new Page(async () => {
    const [{ createDirectorCanvas }, memory] = await Promise.all([import('../director/index.ts'), guests.memory()]);
    const canvas = createDirectorCanvas({ toast, iconPath, growPerson: hand(() => createCharacter, 'composer/character-studio', 'startFrom'), ...memory.director });
    return host => { canvas.mount(host); return { close: canvas.unmount }; };
  }, 'canvas');
  const old = (load: () => Promise<(host: HTMLElement) => () => void>) => new Page(async () => {
    const mount = await load();
    return host => ({ close: mount(host) });
  });

  const settings = new Page(async () => {
    const module = await import('../settings/index.ts');
    const context = { ...tools, chooseAsset, chooseFolder: folder, screen: screenPreferences, origin: () => location.origin, goTo: (to: string) => location.assign(to) } as ContextOf<typeof module>;
    // Made once: another leaf only opens beside the names.
    return (host, { leaf, params }) => { module.mount(host, context, leaf, params); return { close: module.unmount, turn: next => module.show(next.leaf, next.params) }; };
  });
  const records = (view: 'tasks' | 'history') => new Page(async () => {
    const page = (await import('../records/index.ts')).createRecordsWorkspace();
    return (host, { params }) => { page.mount(host, view, params); return { close: page.unmount }; };
  });
  const synavique = new Page(async () => {
    const [{ createSynaviqueWorkspace }, { createImageEditSourcePicker }, { talk }] = await Promise.all([import('../synavique/index.ts'), import('../../parts/asset-picker/index.ts'), guests.memory()]);
    const page = createSynaviqueWorkspace({ toast, iconPath, createPicker: createImageEditSourcePicker, ...talk });
    // It stays while the person moves between its talks and reads the address itself.
    return host => { page.mount(host); return { close: page.unmount, moved: page.route }; };
  }, 'synavique');

  const pages: Record<string, Page> = {
    'home/overview': plain(() => import('../home/index.ts'), async () => ({ openMedia: showMedia, chooseFolder: folder, alone, ...(await guests.memory()).home })),
    'composer/image': createImage, 'composer/video': createVideo, 'composer/music': createMusic, 'composer/voice': createVoice, 'composer/motion': createMotion,
    'composer/character-studio': createCharacter, 'edit/image': editImage, 'edit/video': editVideo,
    'assets/images': library('assets/images', () => import('../library-images/index.ts'), {
      openImage: workDoors.openImage, openFix: workDoors.openFix, openVideo: workDoors.openVideo, openRemix: toImage('openRemix'),
      openImageSettings: toImage('openSettings') }),
    'assets/models': library('assets/models', () => import('../library-models/index.ts'), { openImage: (id: string) => showMedia(id) }),
    'assets/videos': library('assets/videos', () => import('../library-videos/index.ts'), {
      openEdit: hand(() => editVideo, 'edit/video', 'openAsset'), sendVideo: workDoors.sendVideo,
      openSettings: hand(() => createVideo, 'composer/video', 'openSettings') }),
    'assets/music': library('assets/music', () => import('../library-music/index.ts'), {
      openMusic: hand(() => createMusic, 'composer/music', 'openAsset'),
      openVoice: hand(() => createVoice, 'composer/voice', 'openAsset') }),
    'assets/characters': library('assets/characters', () => import('../library-characters/index.ts')),
    'assets/film': library('assets/film', () => import('../library-film/index.ts')),
    'director/canvas': director,
    'civitai/search': plain(searchModule, () => ({ ...tools, openPrompt, openModel: showModel, chooseFolder: folder })),
    'civitai/curate': plain(() => import('../civitai-curate/index.ts'), () => ({ ...tools, openPrompt, openModel: showModel, openSearch })),
    'civitai/remix': plain(() => import('../civitai-remix/index.ts'), () => ({ openPicture: (id: string) => { void showMedia(id, { mediaType: 'image' }); } })),
    'civitai/studio': plain(studioModule, () => ({ toast, chooseAsset, openGallery: (id: string, mediaType: string) => { void showMedia(id, { mediaType }); }, makePictures: () => go('composer', 'image') })),
    'civitai/updates': plain(() => import('../civitai-updates/index.ts'), () => ({})),
    'reminique/review': plain(() => import('../reminique/review-settings.ts'), () => ({})),
    'reminique/space': old(() => guests.space()), 'synavique/chat': synavique,
    'activity/all': records('history'), 'tasks/all': records('tasks'),
  };
  return {
    of: (route: string) => pages[route] ?? (route.startsWith('comfy/') ? comfy : settings),
    doors, showMedia,
    /** Windows opened for the page on show go with it. */
    leave: window.leave,
  };
}
