import {css,html,nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {styleMap} from 'lit/directives/style-map.js';
import {unsafeHTML} from 'lit/directives/unsafe-html.js';
import {koEn,t} from '../../../shared/i18n.js';
import '../../../shared/locales/composer-image-materials.js';
import {MATERIAL_CATALOG,materialIllustration} from '../../../shared/prompts-materials.js';
import {restoreImageMaterials} from '../../../shared/image-materials.js';
import type {ImageSession,MaterialChoice} from '../../data/create-image.ts';
import {motionReduced} from '../../parts/base.ts';
import {fitDials,wordDial} from '../../parts/create/word-dial.ts';
import {wheelSideways} from '../../parts/wheel-sideways.ts';
import {PHRASE_ORDER,phraseAround,phraseWord} from './phrases.ts';

const say=(key:string)=>t('imageMaterials.'+key);
const LISTS=['lighting','composition','camera','mood','colors','styles','action','environment'];
const PREVIEW=/^\/public\/prompts\/previews\/[\w.-]+$/,COLOR=/^#[\da-f]{6}$/i;
// The light a word brings colours the edge of the box.
const LIGHT:Record<string,string>={'lighting_golden-hour':'golden','lighting_blue-hour':'blue-hour',lighting_neon:'neon',lighting_dappled:'leaves',environment_underwater:'water'};
const colorsOf=(row?:MaterialChoice)=>(row?.colors||[]).filter(value=>COLOR.test(value));
const bright=(hex:string)=>[.3,.59,.11].reduce((sum,part,i)=>sum+part*parseInt(hex.slice(1+i*2,3+i*2),16),0);

// What the person adds to their own words: light, framing, a style. The chosen ones read on as a sentence and are turned
// where they stand; the whole list of a kind unfolds inside the composer.
export class ImageWords{
  open='';
  private shown='lighting';
  private query='';
  private group='';
  private over='';
  private asked=false;
  private spin=new Map<string,number>(); // the word a shuffle is passing over, on its way to the chosen one
  private timers=new Set<number>();
  private host:{session:()=>ImageSession;save:()=>void;repaint:()=>void;report:(e:unknown)=>void;opened:()=>void};
  constructor(host:ImageWords['host']){this.host=host}
  private get s(){return this.host.session()}

  clear(){this.close();this.stop();this.asked=false}
  close(){this.open='';this.query='';this.over=''}
  private stop(){this.timers.forEach(clearTimeout);this.timers.clear();this.spin.clear()}
  private list(key:string):MaterialChoice[]{return this.s.choices?.[key]||(['styles','colors'].includes(key)?[]:MATERIAL_CATALOG[key]||[])}
  private async load(){
    if(this.s.choices||this.asked)return;
    this.asked=true;
    try{await this.s.materials();this.host.repaint()}catch(e){this.host.report(e)}
  }
  private toggle(key:string){
    if(this.open===key){this.close();this.host.repaint();return}
    this.open=this.shown=key;this.query='';this.group='';this.over='';this.asked=false;
    this.host.opened();void this.load();this.host.repaint();
  }
  private take(key:string,choice?:MaterialChoice){
    const {s}=this,rest=s.work.materials.filter(row=>row.sourceType!==key);
    this.stop();
    s.work.materials=restoreImageMaterials(choice?[...rest,s.material(key,choice)]:rest);
    this.host.save();
  }
  /** Three or four kinds at random: as many as still read as one sentence. */
  async shuffle(blocked:()=>boolean){
    const {s}=this,{signal}=s;
    if(!s.choices)await s.materials();
    if(signal.aborted||blocked())return;
    const kinds=PHRASE_ORDER.filter(key=>this.list(key).length).sort(()=>Math.random()-.5).slice(0,3+Math.round(Math.random()));
    const picked=kinds.map(key=>({key,at:Math.floor(Math.random()*this.list(key).length)}));
    this.stop();
    s.work.materials=restoreImageMaterials(picked.map(({key,at})=>s.material(key,this.list(key)[at])));
    if(!motionReduced())picked.sort((a,b)=>PHRASE_ORDER.indexOf(a.key)-PHRASE_ORDER.indexOf(b.key)).forEach(({key,at},n)=>this.roll(key,at,5+n*2));
    this.host.save();
  }
  // Rolls to the chosen word, slower and slower: down the list, or up it when the word stands near the top.
  private roll(key:string,to:number,steps:number){
    const last=this.list(key).length,way=to<steps?1:-1;
    const step=(left:number)=>{
      if(!left)this.spin.delete(key);else this.spin.set(key,Math.min(last-1,to+way*left));
      this.host.repaint();
      if(left){const timer=window.setTimeout(()=>{this.timers.delete(timer);step(left-1)},left>3?60:240-left*50);this.timers.add(timer)}
    };
    step(steps);
  }

  /** The line after the person's own words. */
  sentence(blocked:boolean){
    const {s}=this,rows=PHRASE_ORDER.flatMap(key=>s.work.materials.filter(row=>row.sourceType===key));
    if(rows.some(row=>['styles','colors'].includes(row.sourceType)))void this.load();
    return html`<div class="sentence" ?data-any=${rows.length>0}>
      ${repeat(rows,row=>row.sourceType,(row,n)=>{
        const key=row.sourceType,list=this.list(key),found=list.findIndex(item=>item.id===row.sourceId);
        // A word the catalogue does not hold (an AI wrote it, or the list is still on its way) stands first in the list.
        const items:MaterialChoice[]=found<0?[{id:row.sourceId,name:row.name,preview:row.preview,colors:row.colors},...list]:list;
        const at=this.spin.get(key)??Math.max(0,found),item=items[at],[before,after]=phraseAround(key,item),colors=colorsOf(item).sort((a,b)=>bright(b)-bright(a));
        return html`<span class="phrase" style=${styleMap(colors.length?{'--word-colors':colors.slice(0,3).join(',')}:{})} ?data-colors=${colors.length>0} ?data-rolling=${this.spin.has(key)}>${before?html`<span>${before}</span>`:nothing}${key==='styles'&&item.preview&&PREVIEW.test(item.preview)?html`<img src=${item.preview} alt="">`:nothing}${
          wordDial({key,label:say(key),words:[say('off'),...items.map(one=>phraseWord(key,one))],now:at+1,open:this.open===key,disabled:blocked,
            turn:to=>this.take(key,to?items[to-1]:undefined),press:()=>this.toggle(key)})}<span>${after}${n<rows.length-1?',':''}</span></span>`;
      })}
      <button type="button" class="add" ?disabled=${blocked} aria-expanded=${!!this.open} @click=${()=>this.toggle(this.open||LISTS.find(key=>!rows.some(row=>row.sourceType===key))||LISTS[0])}>${say(rows.length?'add':'addFirst')}</button>
      <button type="button" class="mix" ?disabled=${blocked} title=${say('mixHelp')} aria-label=${say('mix')} @click=${(e:Event)=>{
        if(!motionReduced())(e.currentTarget as HTMLElement).firstElementChild?.animate({rotate:['0deg','180deg']},{duration:500,easing:'cubic-bezier(.2,.8,.2,1)'});
        void this.shuffle(()=>this.host.session().submissionBlocked).catch(this.host.report);
      }}><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5h3.5l8 10H18M2 15h3.5l2.3-2.9M11.2 7.9 13.5 5H18M15.6 2.6 18 5l-2.4 2.4M15.6 12.6 18 15l-2.4 2.4"/></svg></button>
    </div>`;
  }

  /** Every word of one kind, inside the composer. */
  pane(blocked:boolean){
    const key=this.shown,{s}=this,items=this.list(key),pictures=['styles','colors'].includes(key);
    const chosen=s.work.materials.find(row=>row.sourceType===key)?.sourceId;
    const groups=[...new Set(items.flatMap(row=>row.group?[row.group]:[]))],find=this.query.trim().toLocaleLowerCase();
    const rows=items.filter(item=>(!this.group||item.group===this.group)&&[item.name,item.nameKo,item.group,item.text].join(' ').toLocaleLowerCase().includes(find));
    const art=MATERIAL_CATALOG[key]?.find((item:{id:string})=>item.id===(this.over||chosen))||MATERIAL_CATALOG[key]?.[0];
    const press=(row:MaterialChoice)=>()=>this.take(key,row.id===chosen?undefined:row);
    const name=(row:MaterialChoice)=>koEn(row.nameKo||row.name,row.name).replace(/ Style$/,'');
    return html`<div class="fold" ?data-open=${!!this.open}><div><section class="words-pane" aria-label=${say(key)}>
      <header>${LISTS.map(one=>html`<button type="button" aria-current=${one===key} ?data-has=${s.work.materials.some(row=>row.sourceType===one)}
          @click=${()=>{if(one!==key)this.toggle(one)}}>${say(one)}</button>`)}
        ${items.length>40?html`<input type="search" aria-label=${say('find')} placeholder=${say('find')} .value=${this.query}
          @input=${(e:Event)=>{this.query=(e.target as HTMLInputElement).value;this.host.repaint()}}>`:nothing}
        <button type="button" class="shut" aria-label=${koEn('닫기','Close')} @click=${()=>{this.close();this.host.repaint()}}>×</button></header>
      ${groups.length>1?html`<div class="groups" @wheel=${wheelSideways}>${['',...groups].map(group=>html`<button type="button" aria-pressed=${this.group===group}
        @click=${()=>{this.group=group;this.host.repaint()}}>${group.replace(/ Style$/,'')||say('all')}</button>`)}</div>`:nothing}
      ${pictures?html`<div class="film" @wheel=${wheelSideways}>${rows.map(row=>html`<button type="button" ?disabled=${blocked} aria-pressed=${row.id===chosen} title=${name(row)} @click=${press(row)}>
          ${row.preview&&PREVIEW.test(row.preview)?html`<img loading="lazy" src=${row.preview} alt="">`:html`<i>${colorsOf(row).map(value=>html`<u style=${styleMap({backgroundColor:value})}></u>`)}</i>`}<span>${name(row)}</span></button>`)}
          ${rows.length?nothing:html`<p>${say(items.length?'none':'loading')}</p>`}</div>`:
        html`<div class="all"><div>${repeat(rows,row=>row.id,(row,n)=>html`<button type="button" style=${styleMap({'--i':String(n)})} ?disabled=${blocked} aria-pressed=${row.id===chosen} title=${s.material(key,row).text}
          @pointerenter=${()=>{this.over=row.id;this.host.repaint()}} @focus=${()=>{this.over=row.id;this.host.repaint()}} @click=${press(row)}>${name(row)}</button>`)}</div>
          ${art?html`<figure>${unsafeHTML(materialIllustration(art))}</figure>`:nothing}</div>`}
    </section></div></div>`;
  }
  get light(){
    const rows=this.s.work.materials,lit=rows.map(row=>LIGHT[row.sourceId]).find(Boolean);
    return lit?'var(--light-'+lit+')':rows.length?'var(--create-word)':'';
  }
  updated(root:ParentNode){fitDials(root)}
}

export const wordStyles=css`
  .sentence {--dial-from:0%;--dial-tint:var(--create-word);display:flex;flex-wrap:wrap;align-items:center;gap:0 9px;padding:3px 28px 24px;font-size:var(--font-size-create-phrase);letter-spacing:-.015em;color:var(--create-muted)}
  .phrase {display:flex;align-items:center;height:35px;white-space:pre;transition:opacity var(--duration-base)}
  .phrase img {width:1.35em;height:1.35em;margin:0 .35em 0 .1em;border-radius:var(--radius-6);object-fit:cover}
  .phrase .dial button {font-weight:620}
  .phrase[data-colors] [data-away="0"] {background:linear-gradient(90deg,var(--word-colors)) text;color:transparent}
  /* The words above and below lie over the lines around them on a piece of the box, and the rest steps back. */
  .phrase .dial [data-away="1"] {padding-inline:.4em;margin-inline:-.4em;border-radius:var(--radius-8);background:var(--create-panel);color:var(--create-muted)}
  .phrase .dial:not(:hover,:has(:focus-visible)) [data-away="1"] {opacity:0;pointer-events:none}
  .phrase .dial:is(:hover,:has(:focus-visible)) {z-index:var(--layer-create-settings)}
  .phrase .dial:is(:hover,:has(:focus-visible)) [data-away="1"] {opacity:1}
  .phrase .dial [data-away="1"]:hover {color:var(--create-paper)}
  .sentence:has(.dial:is(:hover,:has(:focus-visible))) :is(.phrase:not(:has(.dial:is(:hover,:has(:focus-visible)))),.add,.mix),
  .dock:has(.dial:is(:hover,:has(:focus-visible))) .prompt {opacity:.22}
  .add,.mix {height:35px;font-size:var(--font-size-create-add);color:var(--create-muted);transition:color var(--duration-fast),opacity var(--duration-base)}
  .add::before {content:'+';margin-right:7px}
  :is(.add,.mix):hover:enabled {color:var(--create-paper)}
  .mix {padding-inline:6px}
  .mix svg {display:block;width:18px}
  .dock[data-resting] .sentence {display:none}
  .words-pane {padding:20px 28px 4px;font-size:var(--font-size-create-how)}
  .words-pane header {display:flex;align-items:center;gap:18px;height:32px;margin-bottom:8px;color:var(--create-muted)}
  .words-pane header button:is(:hover,[aria-current=true]) {color:var(--create-paper)}
  .words-pane header [aria-current=true] {font-weight:700}
  .words-pane header button[data-has] {color:var(--create-word)}
  .words-pane header input {width:190px;height:32px;border:0;outline:0;background:var(--create-line)}
  .words-pane header .shut {margin-left:auto;font-size:var(--font-size-20)}
  .groups {display:flex;gap:14px;overflow-x:auto;scrollbar-width:none;white-space:nowrap;padding-block:4px;color:var(--create-muted);font-size:var(--font-size-create-tile)}
  .groups button {flex:none}
  .groups :is([aria-pressed=true],button:hover) {color:var(--create-paper)}
  .film {display:flex;gap:10px;overflow-x:auto;scrollbar-width:none;margin-inline:-28px;padding:8px 28px 6px}
  .film button {flex:none;width:112px;text-align:left;font-size:var(--font-size-create-tile);color:var(--create-muted);transition:color var(--duration-fast),translate .5s var(--ease-motion)}
  .film :is(img,i) {display:flex;width:100%;height:min(140px,17cqh);object-fit:cover;overflow:hidden;border-radius:var(--radius-12);margin-bottom:6px}
  .film u {flex:1}
  .film span {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .film button:hover {translate:0 -4px}
  :is(.film,.all) button:hover {color:var(--create-paper)}
  :is(.film,.all) button[aria-pressed=true] {color:var(--create-word)}
  .all {display:flex;align-items:start;justify-content:space-between;gap:30px}
  .all>div {display:flex;flex-wrap:wrap;gap:6px 28px}
  .all button {font-size:var(--font-size-create-choice);font-weight:600;line-height:1.75;letter-spacing:-.015em;color:var(--create-muted);transition:color .25s,translate .4s var(--ease-motion)}
  .all button:hover {translate:0 -3px}
  .all figure {flex:none;width:170px;margin:0;overflow:hidden;border-radius:var(--radius-12)}
  .all figure svg {display:block;width:100%;height:auto}
  @keyframes join {from {opacity:0;translate:-12px 0}}
  @container style(--motion:full){
    .phrase {animation:join .6s var(--ease-motion)}
    .phrase[data-rolling] :is(.dial,.dial button) {transition-duration:.06s}
    .all button {animation:rise .5s var(--ease-motion) backwards;animation-delay:calc(var(--i) * 18ms)}
  }
`;
