// The models a thing can be made with (backend/model-choices.mjs), and those the person keeps with their values.
import { appRequest } from '../../shared/app-request.js';
import { composerHint } from '../../shared/composer-hints.js';

export type ChoiceKind = 'image' | 'edit' | 'video' | 'music';
export type ModelChoice = {
  id: string; name: string; file: string; version?: string; family?: string; picture?: string; bytes?: number; standard?: boolean;
  /** How it is made: a picture's or a song's recipe, a video's one or two ways, or an edit engine. */
  recipe?: string; recipes?: string[]; engine?: string; checkpoint?: boolean;
  steps?: number; cfg?: number; fixedSteps?: boolean; range?: [number, number]; sampler?: string; loras?: { name: string; strengthModel?: number }[];
  /** Kept by the person under a name: its id there. */
  preset?: string;
  /** Why it cannot be used; with `open` it can still be chosen, to be made ready there. */
  why?: string; reason?: string; ways?: string[]; open?: boolean;
};
export type ModelList = { kind: ChoiceKind; items: ModelChoice[]; mine: ModelChoice[]; recipes?: { id: string; name: string }[] };
export type ModelValues = { steps?: number; cfg?: number };

export class ModelChoices {
  readonly #fetcher?: typeof fetch;
  constructor(fetcher?: typeof fetch) { this.#fetcher = fetcher; }
  #ask(url: string, method?: string, body?: unknown) { return appRequest(url, { fetcher: this.#fetcher, method, body, describe: reply => composerHint(reply?.error, 'message') }); }
  list(environmentId: string, kind: ChoiceKind, create = false): Promise<ModelList> { return this.#ask(`/api/model-choices/${encodeURIComponent(environmentId)}/${kind}${create ? '?create=1' : ''}`); }
  /** Keeps a model with these values under a name; gives its id. */
  async keep(kind: ChoiceKind, choice: ModelChoice, values: ModelValues, loras: string[], name: string): Promise<string> {
    const steps = values.steps ?? choice.steps, added = [...(choice.loras || []), ...loras.map(file => ({ name: file, strengthModel: 1 }))];
    const body = kind === 'music' ? { kind, name, recipeId: choice.recipe, steps }
      : kind === 'video' ? { kind, name, primary: choice.file, recipes: choice.recipes, sampler: choice.sampler || '', steps: choice.fixedSteps ? null : steps, loras: added }
        : { kind, name, primary: choice.file, recipeId: choice.recipe, steps, cfg: values.cfg ?? choice.cfg, loras: added };
    return (await this.#ask('/api/model-presets', 'POST', body)).id;
  }
  async rename(preset: string, name: string) { await this.#ask('/api/model-presets/' + preset, 'PUT', { name }); }
  async forget(preset: string) { await this.#ask('/api/model-presets/' + preset, 'DELETE'); }
}
const kinPath = (file: string) => file.replaceAll('\\', '/').toLowerCase();
/** The models here that are made the same way, so that they can be mixed, without those taken already. */
export class KinChoices extends ModelChoices {
  readonly #recipe: string; readonly #taken: string[];
  constructor(recipe: string, taken: string[], fetcher?: typeof fetch) { super(fetcher); this.#recipe = recipe; this.#taken = taken.map(kinPath); }
  async list(...asked: Parameters<ModelChoices['list']>) { return this.of(await super.list(...asked)); }
  of(list: ModelList): ModelList { return { ...list, mine: [], items: list.items.filter(row => row.file && !row.why && row.recipe === this.#recipe && !this.#taken.includes(kinPath(row.file))) }; }
}
/** What moves a picture as a video does, or puts a person into one: chosen like a model on a card made by hand. */
const FOLLOWERS: ModelChoice[] = [['scail-2', 'SCAIL-2'], ['h3-swap', 'H3 Character Swap']].map(([id, name]) => ({ id: 'maker:' + id, name, file: '', recipes: [id], standard: true }));
/** The same without "chosen for you": what makes a card made by hand always has its name. */
export class NamedChoices extends ModelChoices {
  async list(...asked: Parameters<ModelChoices['list']>) { const list = await super.list(...asked); return { ...list, items: [...list.items.filter(row => row.engine !== ''), ...(asked[1] === 'video' ? FOLLOWERS : [])] }; }
}
