// The Reminique page's entry: the app shell mounts it for #reminique/space. Without a connected AI nobody is at home.
import { starIsHere, watchStarPresence } from '../../data/star-presence.ts';
import { StarHome } from './home.ts';
import { StarWaiting } from './waiting.ts';
let life: AbortController | undefined;
export function mount(root: HTMLElement) {
  unmount(); life = new AbortController(); const { signal } = life;
  const draw = () => { const screen = starIsHere() ? new StarHome() : new StarWaiting(); root.replaceChildren(screen); }; draw(); watchStarPresence(draw, signal);
  signal.addEventListener('abort', () => root.replaceChildren());
}
export function unmount() { life?.abort(); life = undefined; }
