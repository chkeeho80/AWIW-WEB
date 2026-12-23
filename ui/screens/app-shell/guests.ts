// What the shell gets from code that still lives in src/ (src/app.js hands it over): Reminique, which has its own owner,
// and Director › Stories, which waits for a decision. Everything else of the app is in ui/.
import type { WorkControls } from '../../data/creation-context.ts';
import type { HomeContext } from '../home/context.ts';

/** What a page's mount() asks of the shell. */
export type ContextOf<Module> = Module extends { mount(host: HTMLElement, context: infer Context, ...rest: never[]): unknown } ? Context : never;
type ImageContext = ContextOf<typeof import('../create-image/index.ts')>;
type LibraryContext = ContextOf<typeof import('../library-images/index.ts')>;
type TalkContext = Parameters<typeof import('../synavique/index.ts').createSynaviqueWorkspace>[0];
type DirectorContext = Parameters<typeof import('../director/index.ts').createDirectorCanvas>[0];

/** Reminique beside the work: fetched with the first page that shows it. */
type Memory = {
  /** `surface` names the kind of work to Reminique. */
  workControls(surface: string): WorkControls<never>;
  picture: Pick<ImageContext, 'chooseOnePicture' | 'takeOnePicture' | 'recordReview' | 'review'>;
  home: Omit<HomeContext, 'openMedia' | 'chooseFolder'>;
  library: Pick<LibraryContext, 'memoryIcon' | 'openReminique'>;
  talk: Pick<TalkContext, 'mountAssistantPairs'>;
  director: Pick<DirectorContext, 'recallFor'>;
};

/** A page of src/: draws itself into the host and answers how to take it away. */
type OldPage = (host: HTMLElement) => () => void;
type OldTools = { toast(text: string, options?: { kind?: string }): void; navigate(section: string, leaf?: string): void };

export type Guests = {
  memory(): Promise<Memory>;
  /** Reminique › Memory map. */
  space(): Promise<OldPage>;
  stories(tools: OldTools): Promise<OldPage>;
  /** Reminique opens a recommended pair in Create › Image through this. */
  onRecommendedPair(open: (value: unknown) => Promise<unknown>): void;
  /** The light that floats over every page. */
  companion(): void;
};
