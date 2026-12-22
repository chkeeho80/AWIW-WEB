// The songs that videos are cut to: one sound for each, only one playing at a time, heard from the card or the bar at the bottom.
import type { Card } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';

export class SongDeck {
  readonly #desk: Desk;
  readonly #sounds = new Map<string, { url: string; audio: HTMLAudioElement }>();
  readonly #heard = new Set<() => void>();
  #active = '';
  #frame = 0;
  constructor(desk: Desk) { this.#desk = desk; }

  /** Hears every move of the needle; the returned function stops it. */
  follow(heard: () => void) { this.#heard.add(heard); return () => void this.#heard.delete(heard); }
  #tell = () => {
    cancelAnimationFrame(this.#frame);
    for (const heard of this.#heard) heard();
    if ([...this.#sounds.values()].some(({ audio }) => !audio.paused)) this.#frame = requestAnimationFrame(this.#tell);
  };
  #sound(card: Card) {
    const url = this.#desk.media(card)?.url;
    if (!url) return null;
    const kept = this.#sounds.get(card.id);
    if (kept?.url === url) return kept.audio;
    kept?.audio.pause();
    const audio = new Audio(url);
    audio.preload = 'metadata'; audio.addEventListener('ended', this.#tell);
    this.#sounds.set(card.id, { url, audio });
    return audio;
  }
  time(id: string) { return this.#sounds.get(id)?.audio.currentTime || 0; }
  playing(id: string) { const audio = this.#sounds.get(id)?.audio; return Boolean(audio && !audio.paused && !audio.ended); }
  /** The song the bar at the bottom plays: the one touched last, one that is playing, or the first. */
  get active() {
    const songs = this.#desk.board?.nodes.filter(card => this.#desk.songOf(card)) || [];
    return songs.find(card => card.id === this.#active) || songs.find(card => this.playing(card.id)) || songs[0] || null;
  }
  async play(card: Card, from?: number) {
    const audio = this.#sound(card);
    if (!audio) return;
    this.#active = card.id;
    for (const [id, row] of this.#sounds) if (id !== card.id) row.audio.pause();
    if (from !== undefined) audio.currentTime = from; else if (audio.ended) audio.currentTime = 0;
    await audio.play().catch(() => {});
    this.#tell();
  }
  toggle(card: Card) { if (!this.playing(card.id)) return this.play(card); this.#active = card.id; this.#sound(card)?.pause(); this.#tell(); }
  seek(card: Card, to: number) { const audio = this.#sound(card); if (!audio) return; this.#active = card.id; audio.currentTime = Math.max(0, to); this.#tell(); }
  /** Songs whose cards are gone fall silent. */
  keep(ids: Set<string>) { for (const [id, { audio }] of this.#sounds) if (!ids.has(id)) { audio.pause(); this.#sounds.delete(id); } }
  /** Leaving the page. */
  stop() { cancelAnimationFrame(this.#frame); for (const { audio } of this.#sounds.values()) audio.pause(); this.#sounds.clear(); }
}
