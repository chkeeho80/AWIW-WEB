// The Reminique page's entry: the app shell mounts it for #reminique/space.
import { StarHome } from './home.ts';

let screen: StarHome | undefined;
export function mount(root: HTMLElement) { unmount(); screen = new StarHome(); root.replaceChildren(screen); }
export function unmount() { screen?.remove(); screen = undefined; }
