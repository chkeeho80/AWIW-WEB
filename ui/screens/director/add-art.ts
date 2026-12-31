// What each thing that can be put down looks like in small: a little of what it will hold, which moves while it is pointed at.
import { css, html, svg } from 'lit';
import type { TemplateResult } from 'lit';
import type { Look } from './add-places.ts';
import { LOOKS } from './add-places.ts';

type Stop = [at: number, colour: string, seen?: number];
const stops = (rows: Stop[]) => rows.map(([at, colour, seen = 1]) => svg`<stop offset=${at} stop-color="var(--add-${colour})" stop-opacity=${seen}/>`);
const down = (id: string, ...rows: Stop[]) => svg`<linearGradient id=${id} x1="0" y1="0" x2="0" y2="1">${stops(rows)}</linearGradient>`;
const round = (id: string, y: number, r: number, ...rows: Stop[]) => svg`<radialGradient id=${id} cx=".5" cy=${y} r=${r}>${stops(rows)}</radialGradient>`;
const bars = (x: number, step: number, middle: number, wide: number, fill: string, heights: number[]) => heights.map((h, i) => svg`<rect class="wave" style="animation-delay:${-i * .17}s" x=${x + i * step} y=${middle - h} width=${wide} height=${h * 2} rx=${wide / 2} fill="url(#${fill})"/>`);
const song = [7, 14, 9, 20, 13, 24, 16, 22, 11, 17, 8, 12], said = [4, 9, 15, 8, 18, 11, 5, 12, 6, 3];

const ART: Record<Look, unknown> = {
  person: svg`<defs>${round('back', .36, .62, [0, 'glow'], [.45, 'clay'], [1, 'umber'])}${down('body', [0, 'brown'], [1, 'night'])}</defs><rect width="92" height="108" fill="url(#back)"/>
    <g class="head"><path d="M46 21c10 0 16 7 16 18 0 8-3 14-8 18v7c3 6 25 6 30 30v20H8V94c5-24 27-24 30-30v-7c-5-4-8-10-8-18 0-11 6-18 16-18z" fill="url(#body)"/><path class="rim" d="M46 21c10 0 16 7 16 18 0 8-3 14-8 18v7c3 6 25 6 30 30"/></g>`,
  image: svg`<defs>${down('sky', [0, 'blue'], [.55, 'day'], [.75, 'glow'], [1, 'peach'])}${down('hills', [0, 'steel'], [1, 'deep'])}${down('near', [0, 'deep'], [1, 'night'])}</defs><rect width="140" height="94" fill="url(#sky)"/><circle class="sun" cx="98" cy="50" r="10"/>
    <path d="M0 66l26-20 20 15 26-27 30 30 16-10 22 14v30H0z" fill="url(#hills)"/><path d="M0 82c26-14 52-12 78-3s44 5 62-4v19H0z" fill="url(#near)"/>`,
  video: svg`<defs>${down('dusk', [0, 'deep'], [.6, 'steel'], [1, 'day'])}${down('land', [0, 'deep'], [1, 'night'])}</defs><rect width="168" height="94" fill="url(#dusk)"/>
    <g class="pass"><path class="far" d="M0 70l20-22 16 14 26-30 26 28 18-14 26 20 20-22 16 14 26-30v66H0z"/><path d="M0 84c14-10 28-10 42 0s28 10 42 0 28-10 42 0 28 10 42 0 28-10 42 0v10H0z" fill="url(#land)"/></g>
    <rect class="track" x="12" y="82" width="144" height="2.4" rx="1.2"/><rect class="played" x="12" y="82" width="144" height="2.4" rx="1.2"/>`,
  join: svg`<defs>${down('one', [0, 'clay'], [1, 'peach'])}${down('two', [0, 'blue'], [1, 'day'])}${down('three', [0, 'plum'], [1, 'lilac'])}</defs><rect class="left" x="7" y="11" width="40" height="44" rx="6" fill="url(#one)"/><rect x="54" y="11" width="40" height="44" rx="6" fill="url(#two)"/><rect class="right" x="101" y="11" width="40" height="44" rx="6" fill="url(#three)"/>`,
  song: svg`<defs>${down('sung', [0, 'mist'], [1, 'violet'])}</defs>${bars(17, 9.2, 36, 4.4, 'sung', song)}<rect class="words" x="17" y="68" width="62" height="3.4" rx="1.7"/><rect class="words late" x="84" y="68" width="34" height="3.4" rx="1.7"/>`,
  voice: svg`<defs>${down('spoken', [0, 'foam'], [1, 'mint'])}</defs>${[0, 14].map(x => svg`<path d="M23 20c-6 3-9 7-9 13 0 4 2 7 6 7 3 0 5-2 5-5s-2-5-5-5c0-3 2-5 5-7z" fill="url(#spoken)" transform="translate(${x} 0)"/>`)}${bars(48, 8, 42, 3.6, 'spoken', said)}`,
  audio: svg`<defs>${down('heard', [0, 'mist'], [1, 'violet'])}</defs>${bars(17, 9.2, 42, 4.4, 'heard', song)}`,
  sound: svg`<defs>${round('drop', .5, .5, [0, 'ice', .95], [.18, 'water', .75], [1, 'water', 0])}</defs><circle cx="70" cy="42" r="30" fill="url(#drop)"/>${[17, 29, 42].map((r, i) => svg`<circle class="ring" cx="70" cy="42" r=${r} opacity=${[.8, .45, .2][i]}/>`)}`,
  text: svg`${[[20, 100], [34, 82], [48, 92], [62, 46]].map(([y, w], i) => svg`<rect class="words written" style="transition-delay:${i * .07}s" x="20" y=${y} width=${w} height="4" rx="2"/>`)}`,
  upload: svg`<path class="line-art" d="M32 41V19M23 28l9-9 9 9M18 46h28"/>`,
  library: svg`<path class="line-art" d="M20 17v28M29 17v28M37 19l9 26"/>`,
};
export const artOf = (look: Look): TemplateResult => html`<svg viewBox="0 0 ${LOOKS[look].join(' ')}" aria-hidden="true">${ART[look]}</svg>`;

export const artStyles = css`
  .face svg { position: absolute; inset: 0; width: 100%; height: 100%; stroke: none; }
  .rim { fill: none; stroke: var(--add-glow); stroke-opacity: .75; stroke-width: 1.3; }
  .sun, .played { fill: var(--add-sun); }
  .track { fill: var(--add-sun); opacity: .25; }
  .far { fill: var(--add-blue); opacity: .85; }
  .words { fill: currentColor; opacity: .7; }
  .late { opacity: .28; }
  .ring { fill: none; stroke: currentColor; stroke-width: 1.3; }
  .line-art { fill: none; stroke: var(--canvas-ink); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .wave, .ring, .played, .written { transform-box: fill-box; transform-origin: center; }
  .played, .written { transform-origin: left; }
  @container style(--motion:full) { .wave { animation: wave 1.1s ease-in-out infinite alternate; } }
  @container style(--motion:full) { .pass { animation: pass 3.4s linear infinite; } }
  .wave, .pass { animation-play-state: paused; }
  .on .wave, .on .pass { animation-play-state: running; }
  .sun { transition: transform .9s var(--ease-out); }
  .on .sun { transform: translateY(-7px); }
  .head, .left, .right, .written { transition: transform .5s var(--ease-out); }
  .on .head { transform: translateY(-3px); }
  .on .left { transform: translateX(7px); }
  .on .right { transform: translateX(-7px); }
  .written { transform: scaleX(.86); }
  .on .written { transform: none; }
  .played { transform: scaleX(.3); transition: transform 2.6s linear; }
  .on .played { transform: none; }
  @container style(--motion:full) { .on .ring { animation: ring 1.5s ease-out infinite; } }
  .on .ring + .ring { animation-delay: .4s; }
  @keyframes wave { to { transform: scaleY(.35); } }
  @keyframes pass { to { transform: translateX(-42px); } }
  @keyframes ring { from { opacity: 1; transform: scale(.4); } to { opacity: 0; transform: scale(1.5); } }
`;
