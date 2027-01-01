// A picture, film or song that Remi is not to know. Offered only while she is here.
import { memoryData } from '../../data/reminique.js';
import { starIsHere } from '../../data/star-presence.ts';
import { isAbort } from '../../data/live.ts';
import { koEn } from '../../../shared/i18n.js';

type Say = (message: string, failed?: boolean) => void;
export class Unseen {
  #known = new Map<string, boolean>(); #asked = new Set<string>(); #update: () => void; #say: Say; #signal: AbortSignal;
  constructor(update: () => void, say: Say, signal: AbortSignal) { this.#update = update; this.#say = say; this.#signal = signal; }
  /** The word for the button, or nothing while it is not known or she is not here. */
  word(id: string) {
    if (!starIsHere()) return '';
    if (!this.#asked.has(id)) { this.#asked.add(id); void memoryData.hidden(id, undefined, this.#signal).then(({ excluded }: { excluded: boolean }) => { this.#known.set(id, excluded); this.#update(); }, () => this.#asked.delete(id)); }
    const hidden = this.#known.get(id); return hidden === undefined ? '' : hidden ? koEn('레미에게 다시 보이기', 'Let Remi know it again') : koEn('레미는 모르게 하기', 'Keep it from Remi');
  }
  async turn(id: string) {
    try {
      const { excluded } = await memoryData.hidden(id, !this.#known.get(id), this.#signal); this.#known.set(id, excluded); this.#update();
      this.#say(excluded ? koEn('레미는 이제 이걸 몰라요', 'Remi does not know it now') : koEn('레미도 다시 알아요', 'Remi knows it again'));
    } catch (error) { if (!isAbort(error)) this.#say((error as Error).message, true); }
  }
}
