import {css,html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import {t} from '../../../shared/i18n.js';
import '../../../shared/locales/model-blend.js';
import {blendChosen,blendText,blendWith,cellKey,sharesOf,withShares} from '../../../shared/model-blend.js';
import type {ImageSession} from '../../data/create-image.ts';
import {BlendCells,type BlendRow} from '../../data/model-blend.ts';
import {KinChoices,type ModelList} from '../../data/model-choices.ts';
import {motionReduced} from '../../parts/base.ts';
import {BlendField,stepCell} from '../../parts/create/blend-field.ts';
import {blendMark,blendMarkStyles} from '../../parts/create/blend-mark.ts';
import type {LineChip} from '../../parts/create/settings-deck.ts';
import {openModelChooser} from '../../parts/model-chooser/chooser.ts';
import '../../parts/word-menu/word-menu.ts';

const tr=(key:string,values?:Record<string,unknown>):string=>t('modelBlend.'+key,values);
/** Why the engine could not mix, in the person's language; anything else as it came. */
const REASONS=[['free graphics memory','noRoom'],['same family','notKin'],['8-bit form','light']];
const reasonOf=(error:Error)=>{const row=REASONS.find(([words])=>error.message?.includes(words));return row?new Error(tr(row[1])):error};
const ART='.result-frame>.result,.paper';

// Mixing the model with one or two others of its family: the sheet steps aside for the cells of every ratio, one is chosen, and the
// picture is made at it. The blend is part of the draft; nothing is drawn before it is asked for.
export class ImageBlend{
  private wide=false;
  private from?:DOMRect;
  private host:{session:()=>ImageSession;root:()=>ShadowRoot;save:()=>void;repaint:()=>void;report:(e:unknown)=>void;validate:()=>boolean;opened:()=>void;names:(files:string[])=>string[];list:()=>ModelList|null};
  private cells=new BlendCells(()=>this.host.repaint());
  private field=new BlendField({picture:key=>this.cells.pictures.get(key),mark:()=>this.host.root().querySelector('.how button')});
  constructor(host:ImageBlend['host']){this.host=host}
  private get s(){return this.host.session()}
  private get rows(){return this.s.draft.blend}
  /** A blend whose ratio is still to be chosen cannot be made, so its cells are always out. */
  get open(){return this.wide||!!this.rows&&!blendChosen(this.rows)}
  private get held(){return this.rows&&blendChosen(this.rows)?sharesOf(this.rows):null}
  private get can(){const r=this.s.recipe;return !!r?.available&&r.secondModel===undefined&&!!(r.modelSelection||r.modelFields?.modelName)&&!!this.s.draft.modelName}
  /** The recipe of a blend in words: "adonisAnima 5 · HomoFidelis 3". */
  text(rows:BlendRow[]){const names=this.host.names(rows.map(row=>row.name));return blendText(rows,file=>names[rows.findIndex(row=>row.name===file)])}

  clear(){this.wide=false;this.cells.clear();this.field.near=null}
  stop(){this.cells.clear();this.field.stop()}
  private step(change:()=>void){this.from=this.host.root().querySelector(ART)?.getBoundingClientRect();change();this.host.save()}
  private show(){this.step(()=>{this.s.peek=undefined;this.wide=true;this.field.near=this.held;this.host.opened()})}
  /** The sheet comes back to the middle; the ratio stays chosen. */
  shut(){if(this.open)this.step(()=>{this.wide=false;this.field.near=null;this.cells.stop()})}
  private single(){this.step(()=>{delete this.s.draft.blend;delete this.s.draft.fromCell;this.clear()})}
  /** Another way to begin takes the stage: a chosen ratio stays, a mix without one is let go. */
  aside(){if(this.held)this.shut();else if(this.open)this.single()}
  private toggle(){if(this.open)this.single();else this.show()}
  /** The blend of a result, to choose from it again. False when it was made another way. */
  again(rows:BlendRow[]){
    const d=this.s.draft;
    if(this.s.recipe?.modelFields?.modelName?.choices?.includes(rows[0].name)===false)return false;
    d.modelName=rows[0].name;d.blend=structuredClone(rows);this.show();return true;
  }
  private hold(shares:number[]|null){
    const rows=this.rows;if(!rows||this.s.submissionBlocked)return;
    this.wide=true;this.s.draft.blend=withShares(rows,shares??undefined);delete this.s.draft.fromCell;this.field.near=shares;this.host.save();
  }
  /** Lets the chosen cell go: a press on an empty place, or Escape. Says whether there was one. */
  release(){if(!this.open||!this.held)return false;this.hold(null);return true}
  private put(at:number,name:string){
    const d=this.s.draft,rows=this.rows??[{name:d.modelName,share:0}],next=blendWith(rows,at,name);
    this.wide=true;this.field.near=null;
    if(!at&&name)d.modelName=name;
    if(next)d.blend=next;else delete d.blend;
    delete d.fromCell;
    this.host.save();
  }
  private choose(at:number){
    // It goes into where the cells stand: the word pressed is another one by then.
    const {s}=this,element=this.host.root().querySelector<HTMLElement>('.blend-field')!,d=s.draft,rows=this.rows??[{name:d.modelName,share:0}],list=this.host.list();
    const choices=new KinChoices(d.recipeId,rows.filter((_,i)=>i!==at).map(row=>row.name),s.fetcher);
    void openModelChooser({choices,list:list&&choices.of(list),kind:'image',environmentId:s.work.environmentId,signal:s.signal,only:true,
      now:list=>list.items.find(row=>row.file===rows[at]?.name)??null,from:{element,title:tr('chooser'),ratio:d.width/d.height},
      use:({choice})=>{if(s.draft===d&&!s.submissionBlocked)this.put(at,choice.file)}});
  }

  /** What the lime button does while the cells are out and none is chosen; null when it makes the picture. */
  private get task(){return !this.open||this.held?null:this.cells.filling?'stop':this.left?'fill':'pick'}
  private get left(){return this.rows?this.cells.left(this.rows.length).length:0}
  get runLabel(){
    if(!this.open)return '';
    if(this.held)return tr('make',{ratio:this.held.join(' : ')});
    const {left}=this;
    return this.task==='stop'?tr('stop'):this.task==='fill'?tr('fill',{time:left>50?tr('minute'):tr('seconds',{n:left+10})}):tr(this.rows?'pickCell':'pickModel');
  }
  get runnable(){return this.task!=='pick'}
  /** The chosen cell stands there as a picture: what is made now is that picture grown, from the seed it was drawn with. */
  get drawn(){return this.open&&!!this.held&&this.cells.pictures.has(cellKey(this.held))}
  /** Fills the cells or stops that. True when the press was for the cells and not for a picture. */
  run(){
    const {task}=this;
    if(!task){if(this.drawn)this.s.draft.fromCell=true;return false}
    if(task==='stop'){this.cells.stop();this.host.repaint()}
    else if(task==='fill'&&this.host.validate()){this.s.error='';this.cells.fill(this.s).catch(error=>this.host.report(reasonOf(error)))}
    return true;
  }

  chips([model,...rest]:LineChip[]):LineChip[]{
    const {rows,held}=this,press=()=>{if(!this.s.submissionBlocked)this.toggle()};
    if(!this.can&&!this.open)return [model,...rest];
    const shown=held&&rows?{section:'model',body:html`${blendMark(held)}<strong title=${this.text(rows)}>${this.open?held.join(' : '):this.text(rows)}</strong>`,...(this.open?{}:{press})}:model;
    return [shown,{section:'blend',body:html`<b class="mixer">${tr(this.open?'back':held?'ratio':'mix')}</b>`,press},...rest];
  }
  /** Under a picture made from a blend: what it is made of. */
  label(rows:BlendRow[],again:()=>void){
    return html`<button type="button" class="blend-name" title=${tr('ratio')} @click=${again}>${blendMark(sharesOf(rows))}<b>${tr('name')}</b><span>${this.text(rows)}</span></button>`;
  }
  sentence(blocked:boolean){
    const {s}=this,rows=this.rows??[{name:s.draft.modelName,share:0}],{filling}=this.cells,names=this.host.names(rows.map(row=>row.name));
    const word=(at:number)=>html`<awiw-word-menu .label=${names[at]} .value=${''} ?disabled=${blocked}
      .options=${[{id:'other',label:tr('other'),detail:tr('otherHelp')},...(at?[{id:'drop',label:tr('drop'),detail:tr('dropHelp')}]:[])]}
      @awiw-pick=${(e:CustomEvent<{value:string}>)=>{if(e.detail.value==='drop')this.put(at,'');else this.choose(at)}}></awiw-word-menu>`;
    const pick=(at:number,key:string)=>html`<button type="button" class="pick-model" ?disabled=${blocked} @click=${()=>this.choose(at)}>${tr(key)}</button>`;
    const count=filling&&(filling.done?tr('count',filling):tr(filling.waiting?'waiting':'loading'));
    const help=count||(rows.length<2?tr('family'):this.held?tr(this.drawn?'taste':'direct'):this.left?tr('look',{count:this.left}):tr('pick'));
    return html`<div class="sentence blending">${tr('into')?html`<span>${tr('into')}</span>`:nothing}${word(0)}<span>${tr('with')}</span>${rows.length<2?pick(1,'choose'):html`${word(1)}
      ${rows.length>2?html`<span>${tr('and')}</span>${word(2)}<span>${tr('end')}</span>`:html`<span>${tr('endMore')}</span>${pick(2,'more')}`}`}
      <em role="status">${help}</em></div>`;
  }

  /** The stage while the cells are out: the sheet at the left, the cells at the right. */
  view(result?:string,made?:BlendRow[]){
    const {s,rows}=this,d=s.draft,point=this.held??this.field.near,key=point&&cellKey(point),{pictures,filling}=this.cells,names=this.host.names((rows??[]).map(row=>row.name));
    const same=made&&point&&rows&&JSON.stringify(made)===JSON.stringify(withShares(rows,point));
    const picture=key?pictures.get(key)??(same?result:undefined):filling?[...pictures.values()].at(-1):result||[...pictures.values()].at(-1);
    return html`<div class="paper-wrap blend-sheet"><div class="paper" style=${styleMap({'--aspect':String(d.width/d.height)})}>
        <div class="lights"><i></i><i></i><i></i></div>
        ${picture?html`<img class="cell-picture" src=${picture} alt=${point?this.text(withShares(rows!,point)):''}>`
          :html`<div class="copy"><h3>${point?point.join(' : '):tr('empty')}</h3>${point?html`<p>${tr('emptyCell')}</p>`:nothing}</div>`}</div></div>
      <div class="blend-field" role="application" tabindex=${rows?0:-1} aria-label=${tr('cells')} @pointermove=${this.over} @pointerleave=${this.away} @click=${this.press} @keydown=${this.key}>
        ${(rows??[]).map((_,i)=>html`<div class="corner"><b>${point?.[i]??''}</b>${names[i]}</div>`)}</div>`;
  }
  private look(shares:number[]|null){
    this.field.wake();
    if(this.held||(shares&&cellKey(shares))===(this.field.near&&cellKey(this.field.near)))return;
    this.field.near=shares;this.host.repaint();
  }
  private over=(e:PointerEvent)=>{
    const shares=this.rows?this.field.at(e):null;
    (e.currentTarget as HTMLElement).toggleAttribute('data-on',!!shares);
    if(this.held)this.field.near=shares;
    this.look(shares);
  };
  private away=()=>{this.field.hand=null;if(!this.held)this.look(null);else this.field.wake()};
  private press=(e:MouseEvent)=>{
    const shares=this.rows?this.field.at(e):null;
    if(!shares)return;
    e.stopPropagation();this.hold(this.held&&cellKey(this.held)===cellKey(shares)?null:shares);
  };
  private key=(e:KeyboardEvent)=>{
    const {rows,held}=this;if(!rows)return;
    const now=held??this.field.near;
    if(e.key==='Enter'){if(now)this.hold(held?null:now)}
    else{
      const next=now?stepCell(now,e.key):e.key.startsWith('Arrow')?rows.length>2?[5,3,2]:[5,5]:null;
      if(!next){if(e.key.startsWith('Arrow'))e.preventDefault();return}
      this.field.hand=null;if(held)this.hold(next);else this.look(next);
    }
    e.preventDefault();
  };

  /** Before each drawing of the screen: another wish empties the cells. */
  before(){this.cells.keep(this.s)}
  /** After it: the cells stand where the field is now, and the sheet moves from where it was. */
  updated(){
    const root=this.host.root(),{from}=this;
    this.field.held=this.open?this.held:null;
    this.field.stand(root.querySelector('.blend-cells'),root.querySelector('.blend-field'),this.open?this.rows?.length??0:0);
    this.from=undefined;
    const art=from&&!motionReduced()&&root.querySelector<HTMLElement>(ART),to=art&&art.getBoundingClientRect();
    if(!from||!to||!to.width)return;
    const x=from.left+from.width/2-to.left-to.width/2,y=from.top+from.height/2-to.top-to.height/2,zoom=(art as HTMLElement).currentCSSZoom||1;
    (art as HTMLElement).animate([{translate:`${x/zoom}px ${y/zoom}px`,scale:String(from.height/to.height)},{translate:'0 0',scale:'1'}],{duration:800,easing:'cubic-bezier(.2,.8,.2,1)'});
  }
}

export const blendStyles=css`
  ${blendMarkStyles}
  .blend-cells {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .stage[data-blend] {display:grid;grid-template-columns:auto minmax(38cqw,1fr);gap:2cqw;margin:0 4cqw 18px 6cqw}
  .stage[data-blend] .paper {--height:min(calc(50cqw / var(--aspect)),max(80px,100cqh - 120px));animation:none}
  .cell-picture {position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .blend-field {position:relative;align-self:stretch;min-width:0;margin-top:40px;touch-action:none;outline-offset:-6px}
  .blend-field[data-on] {cursor:pointer}
  .corner {position:absolute;left:0;top:0;text-align:center;white-space:nowrap;line-height:1.25;pointer-events:none;color:var(--create-muted);font-size:var(--font-size-14)}
  .corner b {display:block;min-height:1.25em;color:var(--create-paper);font-size:var(--font-size-blend-share);font-weight:350;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
  .mixer {color:var(--color-accent);font-weight:600}
  .blend-name {position:absolute;top:calc(100% + 10px);left:0;display:flex;align-items:center;gap:12px;height:36px;max-width:100%;white-space:nowrap}
  .blend-name .blend-mark {width:26px}
  .blend-name b {font-weight:650}
  .blend-name span {overflow:hidden;text-overflow:ellipsis;color:var(--create-muted)}
  .blend-name:hover span {color:var(--create-paper)}
  .blending {white-space:pre}
  .blending awiw-word-menu {margin-inline:-5px}
  .pick-model {height:35px;padding:0 12px;border-radius:var(--radius-8);color:var(--color-accent);background:color-mix(in srgb,var(--color-accent) 10%,transparent);font-weight:620}
  .pick-model:hover:enabled {background:color-mix(in srgb,var(--color-accent) 18%,transparent)}
  .blending em {margin-left:8px;font-style:normal;font-size:var(--font-size-14);letter-spacing:0;white-space:normal}
  @keyframes appear {from {opacity:0}}
  @container style(--motion:full){
    .cell-picture {animation:appear .28s}
    .corner,.blend-name {animation:appear .5s .2s backwards}
  }
`;
