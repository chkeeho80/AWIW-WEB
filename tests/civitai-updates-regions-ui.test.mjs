import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createCivitaiUpdates } from '../src/civitai-updates.js';
import { setLocale } from '../src/i18n.js';

const settle=async()=>{for(let n=0;n<8;n++)await new Promise(resolve=>setImmediate(resolve));};
const timestamp='2026-10-01T12:00:00.000Z';
const article={id:1,source:'announcement',title:'Saved official update',author:'Civitai',publishedAt:timestamp,updatedAt:timestamp,tags:['news'],type:'article',bodyFetchedAt:timestamp,bodyUpdatedAt:timestamp,bodyCached:true,bodyStale:false,pagePath:'/articles/1'};
async function fixture(t,{positiveGeometry=false,savedTimelineWidth}={}){
  const dom=new JSDOM('<main id="host"></main>',{url:'http://127.0.0.1:4173/#civitai/updates',pretendToBeVisual:true});
  Object.defineProperty(dom.window,'innerWidth',{configurable:true,writable:true,value:1800});
  const keys=['document','window','localStorage','AbortController','CustomEvent','fetch'];
  const previous=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys.slice(0,5))Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
  if(savedTimelineWidth)localStorage.setItem('awiw.civitai-region.updates-list.--civitai-region-size',String(savedTimelineWidth));
  if(positiveGeometry)dom.window.HTMLElement.prototype.getBoundingClientRect=function(){
    if(this.hasAttribute('data-civitai-region-layout'))return {width:this.dataset.civitaiRegionLayout==='updates-list'?1576:1800};
    if(this.hasAttribute('data-civitai-region-panel')){
      if(this.dataset.civitaiRegionCollapsed==='true')return {width:20};
      const list=this.dataset.civitaiRegionKey==='updates-list';
      if(list&&!this.closest('.cu-layout').classList.contains('has-selection'))return {width:1576};
      return {width:parseFloat(this.parentElement.style.getPropertyValue('--civitai-region-size'))||(list?400:224)};
    }
    return {width:0};
  };
  const calls=[];
  globalThis.fetch=async(route,options={})=>{calls.push({route,options});return Response.json(route.includes('/announcement/1')?{item:{...article,bodyHtml:'<p>Original saved body</p>'},cached:true}:{items:[article],sources:[{id:'articles',status:'ready',stale:false,count:1,archived:1}],counts:{announcement:1},facets:{types:['article'],tags:['news']},observedAt:timestamp});};
  setLocale('en');
  const host=document.querySelector('#host'),ui=createCivitaiUpdates({now:()=>Date.parse('2026-10-04T12:00:00Z')});
  t.after(()=>{ui.unmount();setLocale('en');dom.window.close();for(const[key,value]of previous)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];});
  ui.mount(host);await settle();
  function geometry(key,defaultWidth){
    const layout=host.querySelector(`[data-civitai-region-layout="${key}"]`),panel=host.querySelector(`[data-civitai-region-key="${key}"]`);
    layout.getBoundingClientRect=()=>({width:1800});
    panel.getBoundingClientRect=()=>({width:panel.dataset.civitaiRegionCollapsed==='true'?20:parseFloat(layout.style.getPropertyValue('--civitai-region-size'))||defaultWidth});
    return {layout,panel,toggle:panel.querySelector('[data-civitai-region-toggle]'),resize:panel.querySelector('[data-civitai-region-resize]')};
  }
  return {host,ui,dom,calls,geometry};
}

test('sources and article timeline resize independently without recreating search or the reader',async t=>{
  const f=await fixture(t);
  assert.ok(document.body.classList.contains('civitai-workbench-page'));
  assert.equal(f.host.querySelector('.cu-heading h1'),null);
  const search=f.host.querySelector('.cu-filters input'),sources=f.geometry('updates-sources',224);
  f.host.querySelector('[data-cu-action=select]').click();await settle();
  const timeline=f.geometry('updates-list',400),reader=f.host.querySelector('[data-cu-scroll=reader]');
  reader.scrollTop=210;
  sources.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  timeline.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(sources.layout.style.getPropertyValue('--civitai-region-size'),'240px');
  assert.equal(timeline.layout.style.getPropertyValue('--civitai-region-size'),'416px');
  const pointer=(type,x)=>{const event=new f.dom.window.MouseEvent(type,{button:0,clientX:x,bubbles:true,cancelable:true});Object.defineProperty(event,'pointerId',{value:7});timeline.resize.dispatchEvent(event);};
  pointer('pointerdown',500);pointer('pointermove',564);pointer('pointerup',564);
  assert.equal(timeline.layout.style.getPropertyValue('--civitai-region-size'),'480px');
  assert.equal(sources.layout.style.getPropertyValue('--civitai-region-size'),'240px','Resizing a nested timeline does not change the source pane.');
  assert.equal(f.host.querySelector('.cu-filters input'),search);
  assert.equal(f.host.querySelector('[data-cu-scroll=reader]'),reader);
  assert.equal(reader.scrollTop,210);
  assert.ok(f.calls.every(call=>!call.options.method));
});

test('collapse, focus reading and back retain saved body nodes and scroll position',async t=>{
  const f=await fixture(t),sources=f.geometry('updates-sources',224);
  f.host.querySelector('[data-cu-action=select]').click();await settle();
  const timeline=f.geometry('updates-list',400),reader=f.host.querySelector('[data-cu-scroll=reader]'),before=f.calls.length;
  reader.scrollTop=310;
  sources.toggle.click();timeline.toggle.click();
  assert.equal(sources.panel.querySelector('.civitai-region-main').hidden,true);
  assert.equal(timeline.panel.querySelector('.civitai-region-main').hidden,true);
  assert.equal(sources.panel.querySelector('.civitai-region-label').textContent,'Sources & search');
  assert.equal(timeline.toggle.getAttribute('aria-expanded'),'false');
  f.host.querySelector('[data-cu-action=focus]').click();
  assert.equal(sources.panel.hidden,true);assert.equal(timeline.panel.hidden,true);
  assert.equal(f.host.querySelector('[data-cu-scroll=reader]'),reader);
  assert.equal(reader.scrollTop,310);
  f.host.querySelector('[data-cu-action=focus]').click();
  assert.equal(sources.panel.hidden,false);assert.equal(timeline.panel.hidden,false);
  assert.equal(timeline.toggle.getAttribute('aria-expanded'),'false','Leaving reading focus retains collapsed timeline state.');
  f.host.querySelector('[data-cu-action=close-detail]').click();
  assert.equal(f.host.querySelector('.cu-reader').hidden,true);
  assert.equal(timeline.panel.querySelector('.civitai-region-main').hidden,false,'Returning to the timeline reveals the saved list.');
  assert.equal(timeline.panel.querySelector('.civitai-region-rail [data-civitai-region-toggle]').getAttribute('aria-expanded'),'true');
  assert.equal(timeline.panel.querySelector('.panel-header-toggle'),null,'The full-width timeline has no collapse control because its restore rail is hidden.');
  assert.equal(f.calls.length,before);
});

test('timeline custom header collapse and focus survive article refresh while the full-width timeline remains visible',async t=>{
  const f=await fixture(t);
  const panel=f.host.querySelector('[data-civitai-region-key="updates-list"]');
  assert.equal(panel.querySelector('.panel-header-toggle'),null); assert.equal(panel.querySelector('.civitai-region-heading'),null);
  f.host.querySelector('[data-cu-action=select]').click();await settle();
  const header=panel.querySelector('.cu-list-heading .panel-header-toggle'),list=panel.querySelector('[data-cu-scroll=list]'),reader=f.host.querySelector('[data-cu-scroll=reader]');
  assert.equal(panel.querySelectorAll('.panel-header-toggle').length,1); assert.equal(panel.querySelectorAll('[role=separator]').length,1);
  list.scrollTop=143;reader.scrollTop=219;header.focus();setLocale('ko');
  f.host.querySelector('[data-cu-action=refresh-detail]').click();await settle();
  const nextHeader=panel.querySelector('.panel-header-toggle');
  assert.notEqual(nextHeader,header,'The changed heading was repainted.');assert.equal(document.activeElement,nextHeader);assert.equal(panel.querySelector('[data-cu-scroll=list]').scrollTop,143);assert.equal(f.host.querySelector('[data-cu-scroll=reader]').scrollTop,219);
  nextHeader.click(); const restore=panel.querySelector('.civitai-region-rail [data-civitai-region-toggle]');
  assert.equal(document.activeElement,restore);assert.equal(restore.hidden,false);assert.equal(panel.querySelector('[role=separator]').hidden,true);
  restore.click();assert.equal(document.activeElement,nextHeader);assert.equal(panel.querySelector('[data-cu-scroll=list]').scrollTop,143);
});

test('feed details stay inside sources and mounting elsewhere detaches old region controls',async t=>{
  const f=await fixture(t),sources=f.geometry('updates-sources',224);
  f.host.querySelector('[data-cu-action=sources]').click();
  assert.ok(sources.panel.querySelector('.cu-feeds'));
  assert.equal(f.host.querySelector('.cu-layout .cu-feeds'),null);
  const second=document.createElement('main');document.body.append(second);
  f.ui.mount(second);await settle();
  sources.toggle.click();sources.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(sources.panel.dataset.civitaiRegionCollapsed,'false');
  assert.equal(sources.layout.style.getPropertyValue('--civitai-region-size'),'');
  f.ui.unmount();
  assert.equal(document.body.classList.contains('civitai-workbench-page'),false);
});

test('compact article reading does not replace the source width or reader position',async t=>{
  const f=await fixture(t),sources=f.geometry('updates-sources',224),search=f.host.querySelector('.cu-filters input');
  f.host.querySelector('[data-cu-action=select]').click();await settle();
  const reader=f.host.querySelector('[data-cu-scroll=reader]');reader.scrollTop=223;
  sources.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  const stored=localStorage.getItem('awiw.civitai-region.updates-sources.--civitai-region-size');
  assert.equal(stored,'240');
  f.dom.window.innerWidth=900;sources.panel.getBoundingClientRect=()=>({width:0});
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  sources.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(sources.resize.getAttribute('aria-disabled'),'true');
  assert.equal(sources.layout.style.getPropertyValue('--civitai-region-size'),'240px');
  assert.equal(localStorage.getItem('awiw.civitai-region.updates-sources.--civitai-region-size'),stored);
  f.dom.window.innerWidth=1800;sources.panel.getBoundingClientRect=()=>({width:240});
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  assert.equal(sources.resize.getAttribute('aria-disabled'),'false');
  assert.equal(sources.layout.style.getPropertyValue('--civitai-region-size'),'240px');
  assert.equal(f.host.querySelector('.cu-filters input'),search);
  assert.equal(f.host.querySelector('[data-cu-scroll=reader]'),reader);assert.equal(reader.scrollTop,223);
});

for(const savedTimelineWidth of [undefined,352])test(`full-width timeline retains ${savedTimelineWidth?'saved':'default'} reader pane width across close and reopen`,async t=>{
  const f=await fixture(t,{positiveGeometry:true,savedTimelineWidth});
  const layout=f.host.querySelector('[data-civitai-region-layout="updates-list"]'),panel=f.host.querySelector('[data-civitai-region-key="updates-list"]'),rail=panel.querySelector('.civitai-region-rail'),resize=panel.querySelector('[data-civitai-region-resize]');
  assert.equal(panel.getBoundingClientRect().width,1576,'The unopened timeline has actual positive full-workspace geometry.');
  assert.equal(rail.hidden,true);
  assert.equal(resize.getAttribute('aria-disabled'),'true');
  assert.equal(layout.style.getPropertyValue('--civitai-region-size'),'','The full-width measurement must not clamp and replace the desired side pane width.');
  f.host.querySelector('[data-cu-action=select]').click();await settle();
  assert.equal(rail.hidden,false);assert.equal(resize.getAttribute('aria-disabled'),'false');
  assert.equal(panel.getBoundingClientRect().width,savedTimelineWidth||400);
  resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  const resizedWidth=(savedTimelineWidth||400)+16;
  assert.equal(layout.style.getPropertyValue('--civitai-region-size'),resizedWidth+'px');
  f.host.querySelector('[data-cu-action=close-detail]').click();
  assert.equal(panel.getBoundingClientRect().width,1576);
  assert.equal(rail.hidden,true);assert.equal(resize.getAttribute('aria-disabled'),'true');
  assert.equal(layout.style.getPropertyValue('--civitai-region-size'),resizedWidth+'px',"Closing the article retains the user's pane width while the timeline fills the workspace.");
  f.host.querySelector('[data-cu-action=select]').click();await settle();
  assert.equal(rail.hidden,false);assert.equal(resize.getAttribute('aria-disabled'),'false');
  assert.equal(panel.getBoundingClientRect().width,resizedWidth);
});
