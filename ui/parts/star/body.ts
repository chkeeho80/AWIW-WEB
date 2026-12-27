// The body of the star, wherever it is drawn: the ball of threads it began with (shared/star-nebula.js), or one it has written itself
// (shared/star-form.js), drawn by the graphics card. One turns into the other by being wound up into a single light and spun out of it anew.
import { nebula } from '../../../shared/star-nebula.js';
import { chance, readForm } from '../../../shared/star-form.js';
import type { Look } from '../../data/star-voice.ts';

/** On its way from one look to another, `at` 0 to 1; null is the one it began with. `held`: how much of the one before is looked at again. */
export type Shown = { from: Look | null; to: Look | null; at: number; held?: number };
type Layer = { card: WebGLProgram; places: WebGLBuffer; count: number; dim: number };
type Body = { look: Look; form: ReturnType<typeof readForm>; threads: Layer[][]; dust: Layer[]; bright: Map<number, number> };
type Place = { x: number; y: number; k: number; w: number; h: number; t: number };

const WIDE = 360, HIGH = 220, EVENT = 'awiw:star-look', KEPT = 'awiw.reminique.look', EVEN = .115;
/** What it looks like now; the last one is kept here, so that it does not first come as another when the app is opened. */
let now: Shown = { from: null, to: null, at: 1 };
try { const last = JSON.parse(localStorage.getItem(KEPT) || 'null') as Look | null; readForm(last!); now = { from: last, to: last, at: 1 }; } catch { /* The one it began with. */ }
export const worn = () => now.to;
export function wear(look: Look | null) { if (JSON.stringify(look) === JSON.stringify(now.to)) return; now = { from: look, to: look, at: 1 }; try { if (look) localStorage.setItem(KEPT, JSON.stringify(look)); else localStorage.removeItem(KEPT); } catch { /* It comes from the server the next time. */ } window.dispatchEvent(new CustomEvent(EVENT)); }
export const onWear = (run: () => void, options?: AddEventListenerOptions) => window.addEventListener(EVENT, run, options);

const parts = (colour: string) => [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16) / 255);
/** The brightest of its colours, for the light it speaks with. */
export function glowing({ colours }: Look) { const most = colours.map(parts).sort((a, b) => b[0] + b[1] + b[2] - a[0] - a[1] - a[2])[0]; return `rgb(${most.map(value => Math.round((value * .7 + .3) * 255)).join()})`; }

const SHARED = `precision highp float;uniform float T,E,F,M;uniform vec2 S,D;uniform vec3 P,C1,C2,C3;varying vec4 C;
float dv(float a,float b){return a/(abs(b)<1e-4?(b<0.?-1e-4:1e-4):b);}float sq(float x){return sqrt(max(0.,x));}float pw(float x,float y){return pow(max(0.,x),y);}float md(float x,float y){return x-y*floor(dv(x,y));}
float ss(float a,float b,float x){float q=clamp(dv(x-a,b-a),0.,1.);return q*q*(3.-2.*q);}float hs(float i,float j){return fract(sin(i*12.9898+j*78.233)*437.585);}
float nz(float x,float y){float i=floor(x),j=floor(y),f=x-i,g=y-j;f=f*f*(3.-2.*f);g=g*g*(3.-2.*g);return mix(mix(hs(i,j),hs(i+1.,j),f),mix(hs(i,j+1.),hs(i+1.,j+1.),f),g);}
vec3 tint(float h){h=clamp(h,0.,1.);return h<.5?mix(C1,C2,h*2.):mix(C2,C3,h*2.-1.);}
float spun(float r){float q=clamp(M*1.5-r*.5,0.,1.);return q*q*(3.-2.*q);}
vec4 stand(float x,float y,float z,float q){vec2 p=(vec2(x,y)-D)*F*q;float a=(1.-q)*4.;p=mat2(cos(a),sin(a),-sin(a),cos(a))*p;float k=clamp(265./(265.-clamp(z*F,-200.,150.)),.4,2.2);vec2 at=P.xy+p*k*P.z;return vec4(at/S*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);}
void light(vec3 c){c=max(c,0.);C=vec4(c,max(c.r,max(c.g,c.b)));}
`;
const FLAT = 'precision mediump float;varying vec4 C;void main(){gl_FragColor=C;}';
const ROUND = 'precision mediump float;varying vec4 C;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=C*(smoothstep(.5,.15,d)+pow(max(0.,1.-d),2.)*.35);}';
const SHADE = 'attribute vec3 A;varying vec2 q;uniform vec2 S;void main(){q=(A.xy*vec2(1.,-1.)+1.)*.5*S;gl_Position=vec4(A.xy,0.,1.);}';
const LIGHTS = `precision highp float;varying vec2 q;uniform vec2 D;uniform vec3 P;uniform float F,E,M;uniform vec4 G[3];uniform vec3 K[3];void main(){vec2 p=(q-P.xy)/P.z;vec3 c=vec3(0.);
for(int i=0;i<3;i++){float d=length(p-(G[i].xy-D)*F*M),r=G[i].z,m=max(0.,1.-d/r);c+=K[i]*G[i].w*(m*m*.55+pow(max(0.,1.-d/(r*.22)),2.)*.9)+vec3(1.)*G[i].w*pow(max(0.,1.-d/(r*.07)),2.);}
float l=length(p);c*=E*M*smoothstep(110.,70.,l);gl_FragColor=vec4(c,max(max(c.r,max(c.g,c.b)),.3*M*smoothstep(98.,20.,l)));}`;

/** One for the whole app, however many stars are drawn: a page may hold only a few of them. */
class Stage {
  readonly canvas = document.createElement('canvas'); readonly #gl: WebGLRenderingContext; readonly #lights: WebGLProgram; readonly #square: WebGLBuffer;
  readonly #bodies = new Map<string, Body | null>(); readonly #ids = new WeakMap<Look, string>(); readonly #places = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  lost = false;
  constructor() {
    const gl = this.canvas.getContext('webgl', { antialias: true }); if (!gl) throw Error('No graphics card to draw with.');
    this.#gl = gl; this.canvas.addEventListener('webglcontextlost', () => { this.lost = true; }); gl.enable(gl.BLEND); gl.enable(gl.SCISSOR_TEST);
    this.#lights = this.#card(SHADE, LIGHTS); this.#square = this.#hold([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
  }
  #card(places: string, colours: string) {
    const gl = this.#gl, card = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, places], [gl.FRAGMENT_SHADER, colours]] as const) { const shader = gl.createShader(type)!; gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(card, shader); }
    gl.bindAttribLocation(card, 0, 'A'); gl.linkProgram(card); if (!gl.getProgramParameter(card, gl.LINK_STATUS)) throw Error('A look of the star cannot be drawn.'); return card;
  }
  #hold(numbers: number[]) { const gl = this.#gl, places = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, places); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(numbers), gl.STATIC_DRAW); return places; }
  /** Ready to be drawn; null when it cannot be. Two sets of threads: `fine`, and fewer steps for a small star. */
  body(look: Look) {
    let id = this.#ids.get(look); if (!id) this.#ids.set(look, id = JSON.stringify(look)); let body = this.#bodies.get(id); if (body !== undefined) return body;
    try {
      const form = readForm(look), threads = [220, 90].map(steps => form.threads.map(({ count, card }) => {
        const numbers: number[] = []; for (let n = 0; n < count; n += 1) for (let at = 0; at < steps; at += 1) for (const end of [at, at + 1]) numbers.push(end / steps, count > 1 ? n / (count - 1) : .5, chance(n + 1));
        return { count: numbers.length / 3, dim: Math.min(1, .28 * (60 / count) ** .6), places: this.#hold(numbers), card: this.#card(SHARED + `attribute vec3 A;uniform float N;void main(){float v_a=A.x,v_b=A.y,v_r=A.z,v_t=T;${card}float q=spun(A.z);gl_Position=stand(o_x,o_y,o_z,q);light(tint(o_hue)*clamp(o_light,0.,2.)*(.78+.3*clamp(o_z*F/60.,-1.,1.))*E*N*smoothstep(q*1.1-.1,q*1.1-.2,A.x*.9)*q);}`, FLAT) };
      }));
      const dust = form.dust.map(({ count, card }, layer) => ({ count, dim: 1, places: this.#hold(Array.from({ length: count }, (_, at) => [1, 2.3, 4.7].map(add => chance(at * 3 + add + layer * 7))).flat()), card: this.#card(SHARED + `attribute vec3 A;void main(){float v_a=A.x,v_b=A.y,v_c=A.z,v_t=T;${card}float q=spun(A.z);gl_Position=stand(o_x,o_y,o_z,q);light(mix(tint(o_hue),vec3(1.),.2)*clamp(o_light,0.,2.)*E*q);gl_PointSize=clamp((1.6+1.8*pow(A.z,5.))*sqrt(P.z)*1.5,1.5,14.);}`, ROUND) }));
      body = { look, form, threads, dust, bright: new Map() };
    } catch { body = null; }
    this.#bodies.set(id, body); return body;
  }
  #set(card: WebGLProgram, name: string, ...value: number[]) {
    const gl = this.#gl; let places = this.#places.get(card); if (!places) this.#places.set(card, places = new Map()); let place = places.get(name); if (place === undefined) places.set(name, place = gl.getUniformLocation(card, name)); if (!place) return;
    if (value.length === 1) gl.uniform1f(place, value[0]); else if (value.length === 2) gl.uniform2f(place, value[0], value[1]); else if (value.length === 3) gl.uniform3f(place, value[0], value[1], value[2]); else gl.uniform4f(place, value[0], value[1], value[2], value[3]);
  }
  #paint(body: Body, { x, y, k, w, h, t }: Place, light: number, made: number) {
    const gl = this.#gl, { look, form } = body, time = t * look.speed, use = (card: WebGLProgram, places: WebGLBuffer) => {
      gl.useProgram(card); gl.bindBuffer(gl.ARRAY_BUFFER, places); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      const set = (name: string, ...value: number[]) => this.#set(card, name, ...value); set('T', time); set('E', light); set('F', form.fit); set('M', made); set('S', w, h); set('D', form.middle[0], form.middle[1]); set('P', x, y, k); look.colours.forEach((colour, at) => set('C' + (at + 1), ...parts(colour))); return set;
    };
    const reach = 170 * k; gl.viewport(0, this.canvas.height - h, w, h); gl.scissor(Math.max(0, x - reach), Math.max(0, this.canvas.height - y - reach), 2 * reach, 2 * reach); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const set = use(this.#lights, this.#square); for (let at = 0; at < 3; at += 1) { const row = look.lights[at], [gx, gy, shine] = form.lights[at]?.map(one => one.at([time])) || [0, 0, 0]; set(`G[${at}]`, gx, gy, row ? Math.min(120, Math.max(4, row.size * form.fit)) : 1, Math.min(1.5, Math.max(0, shine))); set(`K[${at}]`, ...row ? parts(row.colour) : [0, 0, 0]); }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.blendFunc(gl.ONE, gl.ONE);
    for (const layer of body.threads[k < 1.2 ? 1 : 0]) { use(layer.card, layer.places)('N', layer.dim); gl.drawArrays(gl.LINES, 0, layer.count); }
    for (const layer of body.dust) { use(layer.card, layer.places); gl.drawArrays(gl.POINTS, 0, k < 1.2 ? Math.ceil(layer.count * .4) : layer.count); }
  }
  #room(w: number, h: number) { if (this.canvas.width < w || this.canvas.height < h) { this.canvas.width = Math.max(w, this.canvas.width); this.canvas.height = Math.max(h, this.canvas.height); } }
  #wipe(w: number, h: number) { const gl = this.#gl; gl.scissor(0, this.canvas.height - h, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  /** Whatever it wrote, it is as bright as any star of its size: seen once at that size, and no part of it burnt out. */
  #even(body: Body, k: number) {
    const size = Math.round(2 * Math.log2(k)), kept = body.bright.get(size); if (kept) return kept;
    const gl = this.#gl, side = Math.min(500, Math.ceil(160 * k)), at = side / 160, seen = new Uint8Array(side * side * 4); let light = 1; this.#room(side, side);
    for (let turn = 0; turn < 3; turn += 1) {
      this.#wipe(side, side); this.#paint(body, { x: side / 2, y: side / 2, k: at, w: side, h: side, t: 5 }, light, 1); gl.readPixels(0, this.canvas.height - side, side, side, gl.RGBA, gl.UNSIGNED_BYTE, seen);
      let sum = 0, lit = 0, burnt = 0; for (let n = 0; n < seen.length; n += 4) { const most = Math.max(seen[n], seen[n + 1], seen[n + 2]); sum += most; if (most > 20) lit += 1; if (Math.min(seen[n], seen[n + 1], seen[n + 2]) > 235) burnt += 1; }
      const mean = sum / (side * side) / 255, over = burnt / Math.max(1, lit); light *= turn && over <= .05 ? 1 : over > .05 ? .72 : (EVEN * (k < 1.2 ? 1.6 : 1) / Math.max(mean, .004)) ** .7; light = Math.min(5, Math.max(.2, light));
    }
    body.bright.set(size, light); return light;
  }
  /** Drawn into its own canvas, at the top left, `w` by `h`. False when it cannot be. */
  draw(look: Look, w: number, h: number, k: number, t: number, light: number, made: number) {
    const body = this.body(look); if (!body) return false; const even = this.#even(body, k); this.#room(w, h); this.#wipe(w, h); this.#paint(body, { x: w / 2, y: h / 2, k, w, h, t }, even * light, made); return true;
  }
}
let stage: Stage | null | undefined;
function onStage() { if (stage?.lost) stage = undefined; if (stage === undefined) try { stage = new Stage(); } catch { stage = null; } return stage; }
/** Whether this one can be drawn here. */
export const drawable = (look: Look) => Boolean(onStage()?.body(look));

const smooth = (t: number) => { const at = Math.min(1, Math.max(0, t)); return at * at * (3 - 2 * at); };
/** The star, 360 by 220 round the middle of `pen`: drawn as shared/star-nebula.js draws, in whatever look it has. `small` 1: as in its corner. `first`: how much of the look it began with is shown instead. */
export function starBody(pen: CanvasRenderingContext2D, showing: () => Shown = () => now) {
  const ball = nebula(pen), layer = document.createElement('canvas');
  return (time: number, energy: number, x: number, y: number, small: number, dream: number, shape: number[], flash: number, first = 0) => {
    const { from, to, at, held = 0 } = showing(), s = pen.getTransform().a, W = Math.round(WIDE * s), H = Math.round(HIGH * s), rows: [Look | null, number, number][] = [];
    const add = (look: Look | null, made: number, seen: number) => { if (made <= .004 || seen <= .004) return; const same = rows.find(row => row[0] === look && row[1] === made); if (same) same[2] = Math.min(1, same[2] + seen); else rows.push([look, made, seen]); };
    if (at < 1) { add(from, 1 - smooth(at / .52), 1 - held); add(to, smooth((at - .3) / .7), 1 - held); add(from, 1, held); } else { add(to, 1, (1 - held) * (1 - first)); add(from, 1, held * (1 - first)); add(null, 1, first); }
    if (rows.length === 1 && !rows[0][0] && rows[0][1] === 1 && rows[0][2] > .996) return ball(time, energy, x, y, small > .5, dream, shape, flash);
    if (layer.width !== W || layer.height !== H) { layer.width = W; layer.height = H; }
    const back = layer.getContext('2d')!; back.setTransform(1, 0, 0, 1, 0, 0); back.clearRect(0, 0, W, H); back.globalCompositeOperation = 'lighter';
    const [, lead, , deep, fun, , kind] = shape, lift = Math.max(0, fun + flash * .8) * Math.sin(time * 1.95), k = s * (1 + .5 * small), grown = 1 + energy * .06 + .035 * lift + flash * .05;
    for (const [look, made, seen] of rows) {
      if (!look) { pen.save(); pen.clearRect(-WIDE / 2, -HIGH / 2, WIDE, HIGH); pen.scale(.2 + .8 * made, .2 + .8 * made); ball(time, energy, x, y, small > .5, dream, shape, flash); pen.restore(); back.globalAlpha = seen * made; back.drawImage(pen.canvas, 0, 0, W, H, 0, 0, W, H); continue; }
      const drawn = onStage(); if (!drawn?.draw(look, W, H, k, time, (look.dim ? .6 : 1) + energy * .3 + flash * .7 + kind * .08 - dream * .25, made)) { ball(time, energy, x, y, small > .5, dream, shape, flash); back.globalAlpha = seen; back.drawImage(pen.canvas, 0, 0, W, H, 0, 0, W, H); continue; }
      back.save(); back.globalAlpha = seen; back.translate(W / 2 + x * 7 * s, H / 2 + y * 5 * s); back.rotate(x * .14 - .16 * lead + .1 * deep + .06 * lift); back.scale(grown, grown); back.drawImage(drawn.canvas, 0, 0, W, H, -W / 2, -H / 2, W, H); back.restore();
    }
    // The one light everything goes into and comes out of.
    if (at < 1) { const shine = Math.sin(Math.PI * smooth(at * 1.08)) * (1 - held), r = (10 + 34 * shine) * s, look = to || from, glow = back.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, r); glow.addColorStop(0, '#fff'); glow.addColorStop(.12, look ? glowing(look) : '#9fd8ff'); glow.addColorStop(1, 'transparent'); back.globalAlpha = Math.max(0, shine) * .9; back.fillStyle = glow; back.fillRect(W / 2 - r, H / 2 - r, 2 * r, 2 * r); }
    back.globalAlpha = 1; pen.clearRect(-WIDE / 2, -HIGH / 2, WIDE, HIGH); pen.save(); pen.setTransform(1, 0, 0, 1, 0, 0); pen.globalAlpha = 1; pen.globalCompositeOperation = 'source-over'; pen.drawImage(layer, 0, 0); pen.restore();
  };
}
/** It sees itself: each look large, and small beside it as it is most of the time. */
export function mirror(looks: Look[]) {
  const canvas = document.createElement('canvas'), drawn = onStage(), pen = canvas.getContext('2d')!; canvas.width = 1000 * looks.length; canvas.height = 660; pen.fillStyle = '#0b0c0f'; pen.fillRect(0, 0, canvas.width, canvas.height);
  for (const [at, look] of looks.entries()) for (const [x, w, h, k] of [[0, 820, 660, 3.8], [810, 180, 180, .62]]) { if (!drawn?.draw(look, w, h, k, 5, 1, 1)) return; pen.drawImage(drawn.canvas, 0, 0, w, h, at * 1000 + x, (660 - h) / 2, w, h); }
  return canvas.toDataURL('image/jpeg', .9);
}
