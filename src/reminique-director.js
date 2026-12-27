import { suggestionsVisible, watchSuggestions } from '../shared/image-pair.js';
import { memoryData } from '../ui/data/reminique.js';
import { markControl, controlHeaders } from './reminique-control-delivery.js';
import { variationPicker } from './reminique-variation.js';
import { isExpression, expressionLabel, varyExpression, withExpression } from '../shared/reminique-expression-fields.js';
import { getLocale } from '../shared/i18n.js';
import { standaloneCard, cardChoices, cardSetting, cardValue } from '../shared/reminique-director-fields.js';
import { shapeOf, sizeFor } from '../shared/canvas-direct-start.js';

// A card made by hand keeps its words, length and exact size in its settings.
const property=field=>field==='shape'?'ratio':'seconds';
const wordsOf=node=>cardChoices(node).prompt||'';
const keptIn=(node,field)=>node.settings&&field==='shape'?shapeOf(node.settings):cardChoices(node)[property(field)];
function put(node,values){
  if(node.settings)node.settings={...node.settings,...values};
  else Object.assign(node,values);
}
function putChoice(node,field,value){
  const setting=cardSetting(node.kind,field,value),{width,height}=node.settings||{};
  put(node,node.settings&&field==='shape'?sizeFor(node.kind,setting,Math.max(width,height)):{[property(field)]:setting});
}

// A suggestion belongs to the current draft, never to the board layout.
// Only cards started by hand in this session can receive defaults.
export function createDirectorRecall({board,selected,request,checkpoint,touch,paint}){
  let drafts=new WeakMap(),active,typed;
  const fixed=new WeakMap();
  const pending=new Map();
  const owner=node=>({surface:node.kind,canvas:board().id,work:node.id});
  function fresh(node){
    if(!standaloneCard(board(),node))return;
    drafts.set(node,{shape:keptIn(node,'shape'),seconds:keptIn(node,'seconds')});
    fixed.delete(node);
  }
  function cancel(){
    if(!active)return;
    clearTimeout(active.timer);
    active.controller.abort();
    active.strip?.remove();
    active=undefined;
  }
  function reset(){
    cancel();
    drafts=new WeakMap();
    typed=undefined;
    pending.clear();
  }
  function remember(node,field,proposal=false){
    const entry={node,board:board()};
    pending.set(JSON.stringify([node.id,field,proposal]),entry);
    return entry;
  }
  function take(){
    const tokens=[];
    for(const entry of pending.values()){
      if(entry.token&&entry.board===board()&&board().nodes.includes(entry.node))tokens.push(entry.token);
    }
    pending.clear();
    return controlHeaders(tokens);
  }
  // Called before the native change handler. Protect a touched control
  // even when the change was made programmatically, but never learn it.
  function change(event){
    const node=selected(),target=event.target,key=target.dataset.dcField;
    if(!node)return;
    cancel();
    if(key!=='seconds'&&key!=='ratio')return;
    const value=cardValue({kind:node.kind,ratio:target.value,seconds:Number(target.value)},key==='ratio'?'shape':'seconds');
    const bar=target.closest?.('[data-dc-bar]');
    choose(node,key==='ratio'?'shape':'seconds',value,event.isTrusted&&!target.disabled,()=>bar?.querySelector('[data-dc-prompt]'));
  }
  // The same for a card made by hand: what the person is about to put in its settings.
  function chosen(node,values){
    const next={...node,settings:{...node.settings,...values}};
    for(const field of ['shape','seconds']){
      if(!((field==='shape'?'width':'seconds') in values)||keptIn(next,field)===keptIn(node,field))continue;
      cancel();
      choose(node,field,cardValue(next,field),true,()=>typed);
    }
  }
  function choose(node,field,value,direct,promptOf){
    const draft=drafts.get(node);
    if(draft)delete draft[field];
    if(draft&&fixed.has(node))delete fixed.get(node)[field];
    if(!direct||!standaloneCard(board(),node))return;
    if(value===undefined||value===cardValue(node,field))return;
    if(draft&&node.kind==='video'){
      fixed.set(node,{...fixed.get(node),[field]:value});
      queueMicrotask(()=>{
        const prompt=promptOf();
        if(prompt&&selected()===node&&cardValue(node,field)===value)schedule(prompt,node);
      });
    }
    const entry=remember(node,field);
    markControl(entry,{...owner(node),field,value},{request});
  }
  function current(job){
    return active===job&&suggestionsVisible(job.win)&&board()===job.board&&selected()===job.node&&
      wordsOf(job.node)===job.prompt&&standaloneCard(job.board,job.node);
  }
  function input(event,node){
    cancel();
    typed=event.target;
    if(event.isTrusted&&!event.isComposing)schedule(event.target,node);
  }
  function schedule(target,node){
    cancel();
    const draft=drafts.get(node),prompt=wordsOf(node);
    if(!draft||!prompt.trim()||prompt.length>4000||
        !standaloneCard(board(),node)||!Object.keys(draft).length)return;
    const win=target.ownerDocument?.defaultView;
    if(!suggestionsVisible(win))return;
    const controller=new AbortController();
    watchSuggestions(win,controller.signal,cancel);
    const job=active={win,controller,node,board:board(),prompt,draft,target,bar:target.closest('[data-dc-bar]')};
    job.timer=setTimeout(()=>refresh(job),650);
  }
  async function refresh(job,confirm){
    if(!current(job))return;
    const {node,draft,target}=job;
    let data;
    try{
      data=await memoryData.model({action:'compose',...owner(node),idea:job.prompt,confirm,variation:confirm?job.variation:undefined,fixed:fixed.get(node)},{request});
    }catch{if(active===job)cancel();return;}
    if(!current(job))return;
    if(!Array.isArray(data?.choices))return cancel();
    const cues=data.choices.filter(c=>isExpression(c.field)&&!c.automatic);
    const prompt=withExpression(node.kind,job.prompt,cues);
    const changes=data.choices.filter(c=>{
      if(confirm&&!job.preview.some(o=>o.field===c.field&&o.value===c.value))return false;
      if(isExpression(c.field))return !c.automatic&&prompt!==job.prompt&&
        prompt.length<=4000&&(!(target.maxLength>0)||prompt.length<=target.maxLength);
      return Object.hasOwn(draft,c.field)&&draft[c.field]===keptIn(node,c.field)&&cardValue(node,c.field)!==c.value&&
        cardSetting(node.kind,c.field,c.value)!==undefined;
    });
    const apply=changes.filter(c=>isExpression(c.field)?confirm&&c.confirmed:c.receipt&&(confirm||c.automatic));
    if(confirm&&job.variation&&!apply.some(c=>c.varied&&c.field===job.variation))return cancel();
    const options=changes.filter(c=>!c.automatic);
    if(!confirm&&data.offer&&options.length){
      job.options=options;
      job.strip=suggestion(job,data.offer);
    }else cancel();
    if(apply.length){
      const focused=target.ownerDocument.activeElement===target;
      const start=target.selectionStart,end=target.selectionEnd;
      checkpoint();
      const directions=apply.filter(c=>isExpression(c.field));
      if(directions.length)put(node,{prompt:withExpression(node.kind,job.prompt,directions)});
      for(const c of apply){
        if(isExpression(c.field))continue;
        delete draft[c.field];
        putChoice(node,c.field,c.value);
        remember(node,c.field,true).token=c.receipt;
      }
      touch();
      paint();
      // The bar is rebuilt when the ratio or length changes.
      if(focused&&job.bar){
        const next=job.bar.querySelector('[data-dc-prompt]');
        next?.focus({preventScroll:true});
        next?.setSelectionRange(start,end);
        job.target=next;
      }
    }else if(job.strip&&active===job)paint();
  }
  function suggestion(job,offer){
    const doc=job.target.ownerDocument,ko=getLocale()==='ko';
    const box=doc.createElement('div'),label=doc.createElement('span');
    box.className='dc-bar-row';
    box.setAttribute('data-dc-reminique','');
    label.className='dc-cap';
    label.setAttribute('aria-live','polite');
    const preview=field=>{
      job.variation=field||undefined;
      job.preview=varyExpression(job.options,field);
      label.textContent=[ko?'레미니크':'Reminique',...job.preview.map(c=>
        isExpression(c.field)?expressionLabel(c,!ko):c.field==='seconds'?c.value+(ko?'초':' s'):cardSetting(job.node.kind,c.field,c.value))].join(' · ');
    };
    preview();
    box.append(label);
    const variation=variationPicker(doc,job.options,!ko,preview);
    if(variation){variation.classList.add('dc-btn');box.append(variation);}
    const button=(name,action)=>{
      const el=doc.createElement('button');
      el.type='button';el.className='dc-btn';el.textContent=name;
      el.addEventListener('click',event=>{
        if(!event.isTrusted||!current(job))return;
        el.disabled=true;action();
      });
      box.append(el);
    };
    button(ko?'적용':'Apply',()=>{
      if(variation)variation.disabled=true;
      void refresh(job,offer);
    });
    button(ko?'닫기':'Dismiss',()=>{drafts.delete(job.node);cancel();});
    return box;
  }
  function strip(node){
    if(!active)return;
    if(active.node!==node||!current(active))return void cancel();
    return active.strip;
  }
  function render(bar,node){
    const row=strip(node);
    if(!active)return;
    active.bar=bar;
    if(row&&!bar.contains(row))bar.querySelector('.dc-opts')?.before(row);
  }
  return {fresh,input,change,chosen,render,strip,cancel,reset,take};
}
