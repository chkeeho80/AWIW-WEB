import { html, nothing } from 'lit';
import { modelTitle, pictureDay, modelLabel, type Camera, type Arrangement } from './camera.ts';
import { styleMap } from 'lit/directives/style-map.js';
import { koEn as L } from '../../../shared/i18n.js';
import { libraryTitle, countText } from '../../parts/library/title.ts';
import { thumbnail, onScreen } from '../../data/library-media.ts';
import type { ImageTable } from '../../data/library-table.ts';

// Column, row, width, height. The top left 3×2 cells belong to the title.
const WALL = [[4, 1, 1, 1], [5, 1, 2, 2], [7, 1, 1, 1], [8, 1, 2, 1], [10, 1, 1, 2], [11, 1, 2, 1], [4, 2, 1, 1], [7, 2, 1, 1], [8, 2, 1, 1], [9, 2, 1, 1], [11, 2, 1, 1], [12, 2, 1, 1],
[1, 3, 1, 1], [2, 3, 2, 2], [4, 3, 2, 1], [6, 3, 1, 1], [7, 3, 2, 2], [9, 3, 1, 1], [10, 3, 1, 1], [11, 3, 2, 2], [1, 4, 1, 1], [4, 4, 1, 1], [5, 4, 2, 1], [9, 4, 2, 1],
[1, 5, 2, 2], [3, 5, 1, 1], [4, 5, 2, 1], [6, 5, 2, 2], [8, 5, 1, 1], [9, 5, 1, 1], [10, 5, 3, 2], [3, 6, 1, 1], [4, 6, 1, 1], [5, 6, 1, 1], [8, 6, 2, 1]];
// A small library gets fewer, larger places: a wall never repeats a picture to look full.
const WALL_MID = [[4, 1, 3, 2], [7, 1, 2, 2], [9, 1, 2, 2], [11, 1, 2, 2], [1, 3, 3, 2], [4, 3, 2, 2], [6, 3, 3, 2], [9, 3, 2, 2], [11, 3, 2, 2], [1, 5, 2, 2], [3, 5, 3, 2], [6, 5, 2, 2], [8, 5, 3, 2], [11, 5, 2, 2]];
const WALL_FEW = [[4, 1, 5, 4], [9, 1, 4, 2], [9, 3, 4, 2], [1, 3, 3, 4], [4, 5, 5, 2], [9, 5, 4, 2]];
const sample = (list: number[]) => list[Math.floor(Math.random() * list.length)];


export const searchHelp = () => L('파일 이름·모델·폴더, 프롬프트에 든 말로 찾아요. #을 붙이면 그 태그가 붙은 그림만, @을 붙이면 그 컬렉션에 든 그림만, .png처럼 쓰면 그 형식의 그림만 찾아요', 'Finds by file name, model, folder and words in the prompt. Start with # for a tag only, @ for a collection only, or write .png for that format only');
export type Door = { kind: Arrangement | 'favorite'; key: string; title: string; items: number[] };

function wallDoors(camera:Camera) {
  const doors: Door[] = [];
  const first=camera.groups[0];
  if (first && camera.by==='time') doors.push({kind:'time', key:first.key,
    title:L(first.sub+'년 '+first.title,first.title+' '+first.sub), items:first.units.map(u=>u.i)});
  if (camera.favorites.size) doors.push({kind:'favorite',key:'★',title:L('즐겨찾기','Favourites'),items:[...camera.favorites]});
  const models = new Map<number,Door>(), data=camera.data;
  for(const {i} of camera.units){
    const m=data.model[i], name=data.models[m];
    if (!name) continue;
    if (!models.has(m)) models.set(m,{kind:'model',key:'m'+m,title:modelTitle(name),items:[]});
    models.get(m)!.items.push(i);
  }
  return doors.concat([...models.values()].sort((a,b)=>b.items.length-a.items.length)).slice(0,camera.units.length<WALL_MID.length?3:6);
}

export class Wall {
  private pool: number[] = [];
  private shape = WALL_FEW;
  private hold = 0;
  private still = false;
  private preview = 0;
  private timer = 0;
  private generation = 0;
  private cards: {index: number; delay: number}[] = [];
  private hint = '';
  private all: number[] = [];
  private table!: ImageTable;
  private doors: Door[] = [];
  private active = false;
  private host: HTMLElement;
  private paint: () => void;

  constructor(host: HTMLElement, paint: () => void) {
    this.host = host;
    this.paint = paint;
  }

  show(camera: Camera) {
    const table=camera.data;
    this.stop();
    this.table = table;
    this.active = true;
    this.all = table.ids.map((_, i) => i);
    this.doors = wallDoors(camera);
    this.results('');
    this.hold = 0;
    this.timer = window.setInterval(() => {
      if (this.still || document.hidden || Date.now() < this.hold || this.host.shadowRoot?.querySelector('.lt-cell:hover')) return;
      const n = Math.floor(Math.random() * this.cards.length);
      this.cards[n] = {index:this.pick(n, new Set(this.cards.map(c => c.index))), delay:0};
      this.paint();
    }, 2400);
  }

  stop() {
    clearInterval(this.timer);
    clearTimeout(this.preview);
    this.generation++;
    this.active = false;
  }

  private usual() {
    if (this.all.length <= WALL.length) return this.all;
    const pool = this.all.slice(0,36);
    for (let i=0; i<220; i++) pool.push(sample(this.all));
    return pool;
  }

  private pick(slot: number, used: Set<number>) {
    const [,,w,h] = this.shape[slot];
    for (let n=0; n<16; n++) {
      const i = sample(this.pool);
      const ratio = Math.min(1.9, (this.table.w[i] || 1) / (this.table.h[i] || 1));
      if (!used.has(i) && (n > 10 || (Math.round(150*ratio)/150 > 1.1) === (w*1.25 > h*1.6))) return i;
    }
    return this.pool.find(i => !used.has(i)) ?? sample(this.pool);
  }

  private deal(pool: number[]) {
    this.pool = pool;
    const unique = [...new Set(pool)], used = new Set<number>();
    this.shape = unique.length >= WALL.length ? WALL : unique.length >= WALL_MID.length ? WALL_MID : WALL_FEW;
    this.still = unique.length <= this.shape.length;
    if (this.still) for (let i = unique.length-1; i>0; i--) {
      const j = Math.floor(Math.random() * (i+1));
      [unique[i],unique[j]] = [unique[j],unique[i]];
    }
    this.cards = this.shape.map(([c,r],n) => {
      const index = this.still ? (unique[n] ?? -1) : this.pick(n,used);
      used.add(index);
      return {index,delay:(c+r*1.6)*26};
    });
    this.paint();
  }

  /** The words could not be looked up: not the same as nothing matching. */
  unread() { this.hint = L('지금은 찾지 못했어요. 잠시 뒤에 다시 찾아 주세요.','Could not search just now. Try again in a moment.'); this.paint(); }

  results(q: string, hits: number[] = []) {
    clearTimeout(this.preview);
    this.hold = Date.now()+6000;
    this.hint = !q ? L('이름 · 모델 · 폴더를 쓰면 벽이 먼저 보여 줘요','Type a name, model or folder and the wall shows it first')
      : hits.length ? L(`${countText(hits.length)}장을 찾았어요 · Enter를 누르면 책상의 그 자리로 가요`, `${countText(hits.length)} found · press Enter to go to where they lie`)
      : L('맞는 그림이 없어요','Nothing matches');
    if (!q || hits.length) this.deal(q ? hits : this.usual());
    else this.paint();
  }

  private point(door?: Door) {
    clearTimeout(this.preview);
    if (this.host.shadowRoot?.querySelector<HTMLInputElement>('.lt-word input')?.value.trim()) return;
    this.preview = window.setTimeout(() => {
      if (!door) return this.results('');
      this.hold = Date.now()+6000;
      this.hint = door.title + ' · ' + countText(door.items.length) + L('장','');
      this.deal(door.items);
    }, door ? 160 : 420);
  }

  // The previous picture stays in the cell until its replacement has faded in.
  private loaded = new WeakMap<HTMLElement,typeof this.cards[number]>();
  syncImages() {
    if (!this.active) return;
    const epoch = this.generation;
    this.host.shadowRoot?.querySelectorAll<HTMLElement>('.lt-cell').forEach((cell,n) => {
      const card = this.cards[n];
      if (!card || this.loaded.get(cell) === card) return;
      this.loaded.set(cell,card);
      const old = Array.from(cell.querySelectorAll('img'));
      if (card.index < 0) { old.forEach(img => img.remove()); return; }
      const id = this.table.ids[card.index], img = new Image();
      const current = () => epoch === this.generation && this.loaded.get(cell) === card && cell.isConnected;
      img.alt = ''; img.draggable = false;
      img.style.transitionDelay = card.delay + 'ms';
      img.onload = () => {
        img.onload = null;
        if (!current()) return;
        cell.append(img);
        requestAnimationFrame(() => requestAnimationFrame(() => img.classList.add('is-in')));
        setTimeout(() => { img.style.transitionDelay = ''; old.forEach(item => item.remove()); },card.delay+1200);
        const [,,w,h] = this.shape[n];
        if (w*h >= 4) {
          const sharp = new Image();
          sharp.onload = () => { if (current()) img.src = sharp.src; };
          sharp.src = onScreen(id);
        }
      };
      img.src = thumbnail(id);
    });
  }

  private caption(index: number) {
    if (index < 0) return '';
    return pictureDay(this.table.t[index])+' · '+modelLabel(this.table,index);
  }

  view(actions: {
    down: () => void; open: (i:number) => void; through: (door:Door) => void; search: (q:string) => void;
    enter: () => void; create: () => void; folders: () => void;
  }, lost: string[]) {
    if (!this.table) return nothing;
    const total = this.all.length, few = total < WALL_MID.length;
    const away = !total && lost.length;
    const note = away ? L('그림 폴더에 닿지 못해요: ','The folder of pictures cannot be reached: ')+lost.join(', ')
      : !total ? L('아직 그림이 없어요 · 만들면 이 벽에 걸려요','No pictures yet · what you make hangs on this wall')
      : few ? L('장의 그림 · 만들수록 벽이 채워져요','pictures · the wall fills as you make more')
      : L('장의 그림 · 벽은 들를 때마다 다르게 뽑아요','pictures · a different wall every visit');
    return html`<div class="lt-wall" @click=${(e:Event) => { if(e.target===e.currentTarget) actions.down(); }}>
      <div class="lt-word" @click=${(e:Event) => {
        if (!(e.target as Element).closest('button')) (e.currentTarget as Element).querySelector('input')?.focus();
      }}>
        <small>${libraryTitle(L('라이브러리 · 이미지','Library · Images'),L('전체를 표로 보기','See them all on the table'),actions.down)}</small>
        <b>${countText(total)}</b><span>${note}</span>
        ${total ? html`<input type="text" placeholder=${L('찾는 것을 써 보세요','Type what you are looking for')} title=${searchHelp()}
          autocomplete="off" spellcheck="false"
          @input=${(e:Event) => { clearTimeout(this.preview); actions.search((e.target as HTMLInputElement).value); }}
          @keydown=${(e:KeyboardEvent) => { if (e.key==='Enter' && !e.isComposing) actions.enter(); }}>
          <em>${this.hint}</em>` : nothing}
        <nav>${this.doors.map(d => html`<button type="button" @pointerenter=${() => this.point(d)}
          @pointerleave=${() => this.point()} @click=${() => actions.through(d)}>${d.title}<i>${countText(d.items.length)}</i></button>`)}
        ${few && !away ? html`<button type="button" class="lt-make" @click=${actions.create}>${L('그림 만들러 가기','Make a picture')}</button>` : nothing}
        ${!total ? html`<button type="button" @click=${actions.folders}>${away ? L('폴더 관리','Folders') : L('폴더 등록하기','Register a folder')}</button>` : nothing}</nav>
      </div>
      ${this.cards.map(({index},n) => {
        const [c,r,w,h] = this.shape[n];
        return html`<button type="button" class=${index<0?'lt-cell is-bare':'lt-cell'} aria-label=${this.caption(index)}
          style=${styleMap({gridColumn:`${c}/span ${w}`,gridRow:`${r}/span ${h}`,'--d':((c+r*1.6)*.026).toFixed(3)+'s',
            '--wash':index<0 ? `var(--table-wash-${n})` : undefined})}
          @click=${() => { if(index>=0) actions.open(index); }}><span class="lt-cap">${this.caption(index)}</span></button>`;
      })}
    </div>`;
  }
}
