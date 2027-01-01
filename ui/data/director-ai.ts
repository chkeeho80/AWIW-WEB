// Which AI works on the canvas, with which model and how deeply it thinks. What the person chose themselves wins.
import { keepChoice } from '../../shared/app-choices.js';
import { appRequest } from '../../shared/app-request.js';
import type { Who } from './director-board.ts';

type Named = { id: string; name: string };
type AiModel = Named & { isDefault: boolean; defaultReasoningEffort: string; reasoningEfforts: Named[] };
type AiProvider = { id: string; models: AiModel[] };
type Choice = { provider?: string; models?: Record<string, string>; reasoning?: Record<string, string> };
const KEY = 'awiw.director.canvas.ai.v2';
const NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex', grok: 'Grok', gemini: 'Gemini' };
// Claude (Opus) wrote the best drama scripts when the four were tried on one scene, Gemini a close second and fastest, then
// Codex; Grok took over ten minutes for a long request.
const ORDER = ['claude', 'gemini', 'codex', 'grok'], RECOMMENDED: Record<string, string> = { claude: 'opus' };
export const aiName = (id = '') => NAMES[id] || id;

export class DirectorAi {
  providers: AiProvider[] | null = null;
  readonly #storage: Storage | null;
  readonly #fetcher?: typeof fetch;
  #defaults: Choice = {};
  #choice: Choice = {};
  #reading: Promise<void> | null = null;

  constructor(storage: Storage | null, fetcher?: typeof fetch) {
    this.#storage = storage; this.#fetcher = fetcher;
    try { const kept = JSON.parse(storage?.getItem(KEY) || '{}'); if (kept && typeof kept === 'object') this.#choice = kept; } catch { /* the recommended one */ }
  }
  /** Asked once; an AI signed in later is found when the page is opened again. */
  load() { return this.#reading ||= this.#read(); }
  async #read() {
    try {
      const data = await appRequest('/api/synavique/config', { fetcher: this.#fetcher });
      type Raw = { id: string; status?: string; models?: Partial<AiModel>[] };
      this.providers = (data.providers || []).filter((row: Raw | null) => row && ORDER.includes(row.id) && row.status === 'ready' && Array.isArray(row.models))
        .map((row: Raw) => ({ id: row.id, models: row.models!.filter(model => typeof model?.id === 'string').map(model => ({
          id: model.id!, name: model.name || model.id!, isDefault: model.isDefault === true, defaultReasoningEffort: model.defaultReasoningEffort || '',
          reasoningEfforts: (model.reasoningEfforts || []).filter(item => typeof item?.id === 'string').map(item => ({ id: item.id, name: item.name || item.id })),
        })) }))
        .filter((row: AiProvider) => row.models.length).sort((a: AiProvider, b: AiProvider) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
      this.#defaults = data.defaults || {};
    } catch { this.providers = []; }
  }
  get provider() { const find = (id?: string) => this.providers?.find(row => row.id === id); return find(this.#choice.provider) || find('claude') || this.providers?.[0] || null; }
  get model() {
    const on = this.provider, find = (id?: string) => on?.models.find(row => row.id === id);
    return on ? find(this.#choice.models?.[on.id]) || find(RECOMMENDED[on.id]) || find(this.#defaults.models?.[on.id]) || on.models.find(row => row.isDefault) || on.models[0] : null;
  }
  get depth() {
    const on = this.provider, model = this.model, find = (id?: string) => model?.reasoningEfforts.find(row => row.id === id);
    return on && model ? find(this.#choice.reasoning?.[on.id]) || find(this.#defaults.reasoning?.[on.id]) || find(model.defaultReasoningEffort) || find('medium') || model.reasoningEfforts[0] || null : null;
  }
  choose(what: 'provider' | 'model' | 'depth', value: string) {
    const on = this.provider;
    if (what === 'provider') this.#choice.provider = value;
    else if (on) (this.#choice[what === 'model' ? 'models' : 'reasoning'] ||= {})[on.id] = value;
    try { keepChoice(this.#storage, KEY, JSON.stringify(this.#choice)); } catch { /* for this visit */ }
  }
  /** The chosen AI as a request names it, or null when none is connected. */
  who(): Who | null { const on = this.provider; return on ? { provider: on.id, model: this.model?.id, reasoning: this.depth?.id } : null; }
}
