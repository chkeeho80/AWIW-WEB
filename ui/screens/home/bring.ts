import {html,nothing} from 'lit';
import type {FoundFolder} from '../../data/first-run.ts';
import {motionReduced} from '../../parts/base.ts';
import type {Welcome} from './first-run.ts';
import {count,tr} from './first-run-text.ts';

type Amount='models'|'loras'|'images';
const AMOUNTS:Amount[]=['models','loras','images'];
const useful=(item:FoundFolder|null|undefined):item is FoundFolder=>!!(item?.models||item?.images);
/** What a folder adds; a part the app already has adds nothing. */
function amounts({models,images}:FoundFolder):Record<Amount,number>{
  const loras=models?.loras||0;
  return {models:models&&!models.registered?models.count-loras:0,loras:models&&!models.registered?loras:0,images:images&&!images.registered?images.count:0};
}

/** Step 1: the models and pictures already on this PC become assets. */
export async function bringAssets(welcome:Welcome){
  const {talk,data}=welcome;
  await talk.say(tr('hello'),'small');
  await talk.say(tr('bringQ'),'big');
  talk.add(tr('bringSub'));
  const how=await talk.choose([['scan',tr('scan'),'main'],['pick',tr('pick')],['none',tr('none'),'quiet']]);
  await talk.settle(tr('q_bring'),how.label);
  if(how.key==='none')return;
  let found:FoundFolder[]=[];
  if(how.key==='scan'){
    await talk.say(tr('scanning'));
    talk.add(tr('scanningSub'));
    talk.show(()=>html`<div class="scan"><i></i></div>`);
    found=(await talk.working(data.usualPlaces())).filter(({models,images})=>models&&!models.registered||images&&!images.registered);
    await talk.settle(tr('scan'),found.length?tr('a_n',{n:found.length}):tr('a_none'));
  }
  // Nothing found, or the person wants to choose: one folder, until there is one or they start without.
  for(let asked=how.key==='scan'?'foundNone':'';!found.length;asked='cancelled'){
    if(asked){
      await talk.say(tr(asked));
      const next=await talk.choose([['pick',tr(asked==='foundNone'?'tryPick':'pick'),'main'],['none',tr('noneGo'),'quiet']]);
      await talk.settle(tr(asked),next.label);
      if(next.key==='none')return;
    }
    const item=await pickFolder(welcome);
    if(useful(item))found=[item];
  }
  const chosen=await keep(welcome,found);
  if(chosen.length)await bringIn(welcome,chosen);
}
async function pickFolder({talk,data,context}:Welcome){
  const path=await context.chooseFolder({signal:talk.signal});
  return path?talk.working(data.inspectFolder(path)):null;
}
/** The found places as cards; the person leaves out what should not come in, all of them too. */
async function keep(welcome:Welcome,found:FoundFolder[]){
  const {talk}=welcome,places=found.map(item=>({item,on:true}));
  await talk.say(found.length>1?tr('foundN',{n:found.length}):tr('found1'));
  talk.add(tr('pickSub'));
  talk.show(()=>html`<div class="cards">${places.map((place,i)=>{
    const {app,root,models,images}=place.item,where=models?.path||images?.path||root;
    const name=({'models-folder':tr('appModels'),'images-folder':tr('appImages'),folder:tr('appFolder')} as Record<string,string>)[app]||app;
    const tag=(label:string,amount:number,partial?:boolean)=>html`<span class="tag">${label} <b>${count(amount)}${partial?'+':''}</b></span>`;
    return html`<button type="button" class="card ${place.on?'on':''}" aria-pressed=${place.on} style="--wait:${Math.min(i,found.length-1)*140}ms" @click=${()=>{place.on=!place.on;talk.changed();}}>
      <svg aria-hidden="true"><rect/></svg><span class="card-top">${tr(i?'other':'topFound')}<span class="check">✓</span></span>
      <strong>${name}</strong><span class="path" title=${where}>${where}</span>
      <span class="tags">${models?tag(tr('models'),models.count-(models.loras||0),models.partial):nothing}${models?.loras?tag(tr('loras'),models.loras):nothing}${
        images?tag(tr('images'),images.count,images.partial):nothing}</span></button>`;
  })}</div>`);
  await talk.wait(400);
  for(;;){
    const {key}=await talk.choose([['go',tr('bringGo'),'main'],['more',tr('pickMore'),'quiet']]);
    if(key==='more'){
      const item=await pickFolder(welcome).catch(error=>{talk.signal.throwIfAborted();talk.add(tr('error',{message:error.message}));return null;});
      if(useful(item))places.push({item,on:true});
      continue;
    }
    const chosen=places.filter(place=>place.on).map(place=>place.item);
    await talk.settle(tr('q_found'),chosen.length?tr('a_n',{n:chosen.length}):tr('a_none'));
    return chosen;
  }
}
/** Registers the chosen folders; the counters follow the real index for a while, then it goes on behind. */
async function bringIn({talk,data,background,root}:Welcome,chosen:FoundFolder[]){
  const shown={models:0,loras:0,images:0},expected=chosen.map(amounts).reduce((a,b)=>({models:a.models+b.models,loras:a.loras+b.loras,images:a.images+b.images}));
  const total=(of:typeof shown)=>of.models+of.loras+of.images,kinds=AMOUNTS.filter(kind=>expected[kind]),fresh=(part:'models'|'images')=>
    chosen.flatMap(item=>item[part]&&!item[part].registered?item[part].path:[]);
  await talk.say(tr('pouring'));
  talk.add(tr('pourSub'));
  talk.show(()=>html`<div class="pour"><div class="counters">${kinds.map(kind=>html`<div data-count=${kind}><b>${count(shown[kind])}</b><span>${tr(kind)}</span></div>`)}</div></div>`);
  for(const id of await data.bring(fresh('models'),fresh('images')))background.sources.add(id);
  background.watch();
  const from=Date.now(),allModels=expected.models+expected.loras;
  for(let tick=0;Date.now()-from<9000;tick++){
    await background.read();
    talk.signal.throwIfAborted();
    const {mine}=background,indexed=(kind:string)=>mine.filter(row=>row.kind===kind).reduce((n,row)=>n+(row.indexed||0),0);
    const models=Math.min(indexed('models'),allModels),loras=allModels?Math.round(models*expected.loras/allModels):0;
    const now={loras,models:models-loras,images:indexed('gallery')};
    for(const kind of kinds)if(shown[kind]!==now[kind]){shown[kind]=now[kind];arrive(root(),kind);}
    talk.changed();
    if(tick>2&&mine.length&&mine.every(row=>['complete','idle','ready'].includes(row.status)||row.phase==='complete'))break;
    await talk.wait(700);
  }
  await talk.say(tr('broughtN',{n:count(Math.max(total(shown),total(expected)))}));
  if(total(shown)<total(expected))talk.add(tr('keepGoing'));
  await talk.wait(1800);
  await talk.settle(tr('q_pour'),tr('a_assets',{n:count(total(expected))}));
}
/** A counter nods and a small label flies into it. */
function arrive(root:ParentNode,kind:Amount){
  const counter=root.querySelector<HTMLElement>(`[data-count=${kind}]`),area=counter?.closest<HTMLElement>('.pour');
  if(!counter||!area||motionReduced())return;
  counter.animate([{},{transform:'scale(1.04)',borderColor:getComputedStyle(counter).getPropertyValue('--color-accent')},{}],250);
  const label=Object.assign(document.createElement('span'),{className:'flying',textContent:tr(kind)});
  // Bounding boxes come back multiplied by the page zoom on large screens; positions are in the page's own pixels.
  const box=area.getBoundingClientRect(),to=counter.getBoundingClientRect(),zoom=box.width/area.clientWidth||1;
  const x=Math.random()<.5?0:Math.max(0,area.clientWidth-120),y=Math.random()*Math.max(0,area.clientHeight-24);
  Object.assign(label.style,{left:x+'px',top:y+'px'});
  area.append(label);
  void label.animate({transform:['none',`translate(${(to.left-box.left)/zoom+30-x}px,${(to.top-box.top)/zoom+20-y}px) scale(.6)`],opacity:[1,0]},
    {duration:900,easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'}).finished.finally(()=>label.remove());
}
