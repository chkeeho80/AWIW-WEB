// The numbers behind the globe, worked out once: no canvas, clock or document here.
// - the place of this PC, from the browser's time zone (nothing is asked of the network);
// - 26,000 samples of the sphere → every point on land and one in twelve at sea, the ones near this PC marked hot;
// - the far cities light can travel to from here; the 460 points of a moon;
// - each item's orbit and each moon's satellites, from a steady generator seeded by the name, so the same item keeps the
//   same path every time the page is opened.
// The samples are made on first use and kept for the life of the page (leaving settings and coming back reuses them).
import { LAND, ZONES } from './map.ts';

export type Vec = readonly [number, number, number];
type Home = { lat: number; lon: number; city: string };
type GlobePoint = { x: number; y: number; z: number; land: boolean; hot: boolean };
type Reach = { d: Vec; ang: number };
/** r: radius, tx/tz: tilts, sp: speed (sign = direction), a0: where it starts. */
export type Orbit = { r: number; tx: number; tz: number; sp: number; a0: number };
export type Satellite = Orbit & { size: number; seed: number };

const D = Math.PI / 180;
const xyz = (lat: number, lon: number): Vec => [Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D), Math.cos(lat * D) * Math.cos(lon * D)];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function inside(x: number, y: number, poly: readonly (readonly [number, number])[]) {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) on = !on;
  }
  return on;
}
const isLand = (lon: number, lat: number) => lat < -68 - 4 * Math.sin(lon * .05) || LAND.some(poly => inside(lon, lat, poly));

/** A small steady generator (FNV seed, mulberry steps): the same text gives the same numbers. */
function steady(text: string) {
  let seed = 2166136261;
  for (const ch of text) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** The city of a time zone, or (unknown zone) a place at 30°N on the clock's longitude. */
function homeOf(zone: string, offsetMinutes: number): Home {
  const known = ZONES[zone];
  if (known) return { lat: known[0], lon: known[1], city: zone.split('/').pop()!.replace(/_/g, ' ') };
  return { lat: 30, lon: -offsetMinutes / 4, city: '' };
}

const FAR: readonly (readonly [number, number])[] = [[40.7, -74], [34, -118.2], [43.7, -79.4], [19.4, -99.1], [61.2, -149.9], [21.3, -157.9], [-23.5, -46.6],
  [-34.6, -58.4], [4.7, -74.1], [-12, -77], [51.5, -.1], [48.9, 2.3], [52.5, 13.4], [40.4, -3.7], [41.9, 12.5], [59.3, 18.1], [55.8, 37.6], [41, 29], [30, 31.2],
  [6.5, 3.4], [-1.3, 36.8], [-26.2, 28], [25.2, 55.3], [28.6, 77.2], [19.1, 72.9], [13.8, 100.5], [1.3, 103.8], [-6.2, 106.8], [14.6, 121], [39.9, 116.4],
  [31.2, 121.5], [22.3, 114.2], [35.7, 139.7], [37.5, 127], [-33.9, 151.2], [-36.8, 174.8], [64.1, -21.9], [43.1, 131.9]];

/** The far cities light can go to: not too near this place, not straight through the earth. */
const reachFrom = (home: Vec): Reach[] => FAR.map(([lat, lon]) => { const d = xyz(lat, lon); return { d, ang: Math.acos(Math.max(-1, Math.min(1, dot(d, home)))) }; })
  .filter(to => to.ang > .16 && to.ang < 2.9);

const SAMPLES = 26000;
function samplesAround(home: Vec): GlobePoint[] {
  const points: GlobePoint[] = [];
  for (let n = 0; n < SAMPLES; n++) {
    const y = 1 - 2 * (n + .5) / SAMPLES, lat = Math.asin(y) / D, lon = ((n * 2.399963 / D) % 360 + 540) % 360 - 180, land = isLand(lon, lat);
    if (!land && n % 12) continue;
    const p = xyz(lat, lon), far = Math.acos(Math.min(1, dot(p, home))) / D;
    points.push({ x: p[0], y: p[1], z: p[2], land, hot: land && far < 5.5 });
  }
  return points;
}

const MOON_POINTS = 460;
const moonPoints = (): Vec[] => Array.from({ length: MOON_POINTS }, (_, n) => {
  const y = 1 - 2 * (n + .5) / MOON_POINTS, r = Math.sqrt(1 - y * y), a = n * 2.399963;
  return [r * Math.cos(a), y, r * Math.sin(a)];
});

type Globe = { home: Home; homeAt: Vec; points: GlobePoint[]; reach: Reach[]; moon: Vec[] };
let made: Globe | null = null;
export function globe(): Globe {
  if (made) return made;
  let zone = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* the clock offset decides */ }
  const home = homeOf(zone, new Date().getTimezoneOffset()), homeAt = xyz(home.lat, home.lon);
  return made = { home, homeAt, points: samplesAround(homeAt), reach: reachFrom(homeAt), moon: moonPoints() };
}

/** An item's path round the globe: near ones inside, far ones outside, a cut-off one alone on the far ring. */
export function orbitOf(id: string, near: boolean, cut: boolean): Orbit {
  const sr = steady(id), atom = sr() < .6, dir = sr() < .5 ? -1 : 1, r0 = near ? 275 : 455, r1 = near ? 95 : 130, a0 = sr() * Math.PI * 2;
  if (cut) return { r: 610, tx: .2, tz: .52, sp: .035, a0 };
  return atom ? { r: r0 + sr() * r1, tx: .3 + sr() * .12, tz: (sr() < .5 ? 1 : -1) * (.72 + (sr() - .5) * .14), sp: dir * (.05 + sr() * .04), a0 }
    : { r: r0 + sr() * r1, tx: (sr() < .5 ? -1 : 1) * (.34 + sr() * .2), tz: -.2 + sr() * .45, sp: dir * (.045 + sr() * .05), a0 };
}

/** Five or six nameless lights round an open item's moon, from its name. */
export function satellitesOf(id: string): Satellite[] {
  const sr = steady('moon:' + id), count = 5 + (sr() < .5 ? 0 : 1);
  return Array.from({ length: count }, (_, i) => ({ r: 132 + i * 21 + sr() * 14, tx: .35 + sr() * .5, tz: (i % 2 ? 1 : -1) * (.2 + sr() * .6),
    sp: (i % 2 ? -1 : 1) * (.2 + sr() * .16), a0: sr() * Math.PI * 2, size: 2.2 + sr() * 1.6, seed: i * 5.3 + sr() * 9 }));
}
