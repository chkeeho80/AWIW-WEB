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
