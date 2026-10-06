import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFile} from 'node:fs/promises';
import {createAssetDetailRegions,renderAssetDetail} from '../src/asset-detail.js';
import {patchAssetMedia} from '../src/asset-dom.js';

const markup=(type='video',id='one',extra='')=>renderAssetDetail({type,id,title:'Example',visual:'<span data-asset-video-holder data-asset-media-key="video:one"><video src="/clip.mp4" controls></video></span>',content:'<textarea>Keep my draft</textarea>'+extra,related:'<p>Related model</p>'});
const styles=await Promise.all(['asset-detail.css','assets-workbench.css'].map(file=>readFile(new URL('../src/'+file,import.meta.url),'utf8')));
// jsdom has no media-query layout engine; use each stylesheet's parsed screen
// rules for the requested width, preserving source order and selector cascade.
function screenStyles(width){
  const parser=new JSDOM(styles.map(css=>'<style>'+css+'</style>').join('')),selected=[];
  const collect=rules=>{for(const rule of rules){
    if(rule.type!==4){selected.push(rule.cssText);continue;}
    if(rule.conditionText.includes('prefers-reduced-motion'))continue;
    const min=Number(rule.conditionText.match(/min-width:\s*(\d+)/)?.[1]||0),max=Number(rule.conditionText.match(/max-width:\s*(\d+)/)?.[1]||Infinity);
    if(width>=min&&width<=max)collect(rule.cssRules);
  }};
  for(const sheet of parser.window.document.styleSheets)collect(sheet.cssRules);
  parser.window.close();return selected.join('\n');
}
function setup(t,{type='video',viewport=1920,width=1800,storage,dividerWidth=12,collapsedWidth=20}={}){
  const dom=new JSDOM('<main>'+markup(type)+'</main>',{url:'http://localhost/',pretendToBeVisual:true}),{window}=dom,root=window.document.querySelector('main');
  window.innerWidth=viewport;
  let hostWidth=width;
  function measure(){
    const grid=root.querySelector('.asset-detail-grid');
    grid.getBoundingClientRect=()=>({width:hostWidth});
    grid.style.setProperty('--panel-divider-width',dividerWidth+'px');grid.style.setProperty('--panel-collapsed-width',collapsedWidth+'px');
    for(const divider of grid.querySelectorAll('[data-asset-detail-divider]'))divider.getBoundingClientRect=()=>({width:dividerWidth});
    for(const pane of grid.querySelectorAll('[data-asset-region]'))pane.getBoundingClientRect=()=>({width:pane.dataset.assetRegionCollapsed==='true'?collapsedWidth:parseFloat(grid.style.getPropertyValue(pane.dataset.assetRegion==='visual'?'--asset-detail-visual-width':'--asset-detail-related-width'))||(hostWidth*(pane.dataset.assetRegion==='visual'?.34:.23))});
  }
  measure();
  const controller=createAssetDetailRegions({getRoot:()=>root,storage});controller.sync();
  t.after(()=>{controller.dispose();window.close();});
  const grid=()=>root.querySelector('.asset-detail-grid'),pane=name=>grid().querySelector(`[data-asset-region="${name}"]`),handle=name=>grid().querySelector(`[data-asset-detail-resize="${name}"]`);
  return{window,root,controller,grid,pane,handle,
    toggle(name){grid().querySelector(`[data-asset-region-toggle="${name}"]`).click();},
    pointer(name,type,x,id=1){const event=new window.MouseEvent(type,{clientX:x,button:0,bubbles:true,cancelable:true});Object.defineProperty(event,'pointerId',{value:id});handle(name).dispatchEvent(event);},
    press(name,key){handle(name).dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));},
    replace(type='video',{patch=false}={}){const old=root.querySelector('[data-asset-detail]'),template=window.document.createElement('template');template.innerHTML=markup(type,'one','<p>Prepared metadata</p>');const next=template.content.firstElementChild;if(patch)assert.equal(patchAssetMedia(old,next),true);else old.replaceWith(next);measure();controller.sync();},
    width(value){hostWidth=value;window.dispatchEvent(new window.Event('resize'));},
  };
}

test('all shared asset types expose named flat regions and bounded resize controls',t=>{
  for(const type of ['model','image','video','audio','component']){
    const f=setup(t,{type});
    assert.deepEqual([...f.grid().querySelectorAll('[data-asset-region]')].map(pane=>pane.dataset.assetRegion),['visual','details','related']);
    assert.equal(f.grid().querySelectorAll('.asset-detail-divider.asset-region-rail').length,2);
    for(const handle of f.grid().querySelectorAll('[data-asset-detail-resize]')){
      assert.equal(handle.getAttribute('role'),'separator');assert.equal(handle.getAttribute('aria-orientation'),'vertical');assert.equal(handle.getAttribute('aria-disabled'),'false');assert.ok(handle.getAttribute('aria-controls'));
    }
  }
});

test('collapse and restore keep draft selection, scroll and playing-media identity',t=>{
  const f=setup(t),input=f.root.querySelector('textarea'),video=f.root.querySelector('video'),content=f.pane('details'),calls=[];
  input.focus();input.setSelectionRange(2,7);video.currentTime=4.5;video.pause=()=>calls.push('pause');video.load=()=>calls.push('load');content.scrollTop=117;
  f.toggle('visual');assert.equal(f.pane('visual').dataset.assetRegionCollapsed,'true');assert.equal(f.pane('visual').querySelector('.asset-detail-closed').hidden,false);
  f.toggle('visual');f.toggle('details');f.toggle('details');
  assert.equal(f.root.querySelector('textarea'),input);assert.equal(input.value,'Keep my draft');assert.equal(input.selectionStart,2);assert.equal(content.scrollTop,117);
  assert.equal(f.root.querySelector('video'),video);assert.equal(video.currentTime,4.5);assert.deepEqual(calls,[]);
});

test('last visible region cannot disappear and a closed named rail can restore another region',t=>{
  const f=setup(t);f.toggle('visual');f.toggle('related');
  assert.equal(f.pane('related').open,false);
  for(const button of f.grid().querySelectorAll('[data-asset-region-toggle="details"]'))assert.equal(button.getAttribute('aria-disabled'),'true');
  f.toggle('details');assert.equal(f.pane('details').dataset.assetRegionCollapsed,'false');
  f.pane('visual').querySelector('.asset-detail-closed').click();
  assert.equal(f.pane('visual').dataset.assetRegionCollapsed,'false');
  assert.equal(f.window.document.activeElement,f.pane('visual'),'Restoring a named rail keeps focus in the restored region');
  assert.equal(f.grid().querySelector('[data-asset-region-toggle="details"]').getAttribute('aria-disabled'),'false');
});

test('dragging each boundary and keyboard resizing preserve minimum metadata space',t=>{
  const f=setup(t,{width:1200});f.pointer('visual','pointerdown',400);f.pointer('visual','pointermove',550);f.pointer('visual','pointerup',550);
  assert.equal(f.grid().style.getPropertyValue('--asset-detail-visual-width'),'558px');
  assert.equal(f.window.localStorage.getItem('awiw.assets.detail.video.--asset-detail-visual-width'),'558');
  f.pointer('related','pointerdown',900);f.pointer('related','pointermove',830);f.pointer('related','pointerup',830);
  assert.equal(f.grid().style.getPropertyValue('--asset-detail-related-width'),'338px');
  assert.equal(1200-24-558-338,280);
  f.press('related','Home');assert.equal(f.grid().style.getPropertyValue('--asset-detail-related-width'),'200px');
  assert.equal(f.handle('related').getAttribute('aria-valuenow'),'200');
});

test('resize limits use current divider and collapsed-region geometry instead of fixed chrome widths',t=>{
  const f=setup(t,{width:1200,dividerWidth:18,collapsedWidth:30});f.toggle('related');f.press('visual','End');
  assert.equal(f.grid().style.getPropertyValue('--asset-detail-visual-width'),'854px');
  const dividers=[...f.grid().querySelectorAll('[data-asset-detail-divider]')];
  dividers[0].getBoundingClientRect=()=>({width:8});dividers[1].getBoundingClientRect=()=>({width:16});
  f.pane('related').getBoundingClientRect=()=>({width:28});f.press('visual','End');
  assert.equal(f.grid().style.getPropertyValue('--asset-detail-visual-width'),'868px');
  assert.equal(1200-8-16-28-868,280);
});

test('an async media patch retains the player and re-applies chosen widths and collapsed state',t=>{
  const f=setup(t),video=f.root.querySelector('video');video.currentTime=6.25;
  f.press('visual','Home');f.toggle('related');f.replace('video',{patch:true});
  assert.equal(f.root.querySelector('video'),video);assert.equal(video.currentTime,6.25);
  assert.equal(f.grid().style.getPropertyValue('--asset-detail-visual-width'),'240px');
  assert.equal(f.pane('related').open,false);assert.equal(f.pane('related').dataset.assetRegionCollapsed,'true');
});

test('state persists per asset type and unavailable storage does not break controls',t=>{
  const f=setup(t);f.toggle('visual');f.press('related','Home');
  assert.equal(JSON.parse(f.window.localStorage.getItem('awiw.assets.detail.video.collapsed')).visual,true);
  f.replace('image');assert.equal(f.pane('visual').dataset.assetRegionCollapsed,'false');
  f.replace('video');assert.equal(f.pane('visual').dataset.assetRegionCollapsed,'true');assert.equal(f.grid().style.getPropertyValue('--asset-detail-related-width'),'200px');
  const denied=setup(t,{storage:{getItem(){throw Error('denied');},setItem(){throw Error('denied');},removeItem(){throw Error('denied');}}});
  denied.toggle('related');denied.press('visual','Home');assert.equal(denied.pane('related').open,false);assert.equal(denied.grid().style.getPropertyValue('--asset-detail-visual-width'),'240px');
});

test('compact mount retains a saved width until resize is available and unmount ends an active drag',t=>{
  const memory=new Map([['awiw.assets.detail.video.--asset-detail-visual-width','500']]),storage={getItem:key=>memory.get(key)??null,setItem:(key,value)=>memory.set(key,value),removeItem:key=>memory.delete(key)};
  const f=setup(t,{viewport:900,storage});
  assert.equal(f.handle('visual').getAttribute('aria-disabled'),'true');assert.equal(f.grid().style.getPropertyValue('--asset-detail-visual-width'),'');
  f.window.innerWidth=1920;f.window.dispatchEvent(new f.window.Event('resize'));
  assert.equal(f.grid().style.getPropertyValue('--asset-detail-visual-width'),'500px');
  f.pointer('visual','pointerdown',500);f.pointer('visual','pointermove',520);assert.equal(f.window.document.body.classList.contains('composer-is-resizing'),true);
  f.root.replaceChildren();f.controller.sync();assert.equal(f.window.document.body.classList.contains('composer-is-resizing'),false);
});

test('compact region headings collapse and restore their content while protecting the last open region',t=>{
  const f=setup(t,{viewport:760});
  const headerToggle=name=>f.pane(name).querySelector('.asset-detail-stack-toggle');
  headerToggle('visual').click();assert.equal(f.pane('visual').dataset.assetRegionCollapsed,'true');
  f.pane('visual').querySelector('.asset-detail-closed').click();assert.equal(f.pane('visual').dataset.assetRegionCollapsed,'false');
  headerToggle('details').click();f.pane('related').querySelector('summary').click();
  assert.equal(headerToggle('visual').disabled,true);headerToggle('visual').click();assert.equal(f.pane('visual').dataset.assetRegionCollapsed,'false');
  f.pane('details').querySelector('.asset-detail-closed').click();assert.equal(headerToggle('visual').disabled,false);
});

test('shared rail CSS preserves desktop widths and hides every compact resize boundary',t=>{
  for(const width of [1920,999,760]){
    const f=setup(t,{viewport:width}),document=f.window.document;
    document.body.classList.add('asset-library-page');
    document.head.insertAdjacentHTML('beforeend','<style>'+screenStyles(width)+'</style>');
    const css=node=>f.window.getComputedStyle(node),compact=width<1000;
    for(const divider of f.grid().querySelectorAll('.asset-detail-divider'))assert.equal(css(divider).display,compact?'none':'flex');
    assert.equal(css(f.pane('details').querySelector('.asset-detail-stack-toggle')).display,compact?'flex':'none');
    f.toggle('visual');f.toggle('related');
    const closed=f.pane('visual').querySelector('.asset-detail-closed');
    assert.equal(css(closed).width,compact?'100%':'var(--panel-collapsed-width,20px)');assert.equal(css(closed).flexDirection,compact?'row':'column');
    assert.equal(css(closed.querySelector('.asset-region-toggle')).width,compact?'38px':'calc(var(--panel-collapsed-width,20px) - 2px)');
    assert.equal(css(f.pane('related').querySelector('.asset-detail-related-closed>.asset-region-toggle')).height,'40px');
    assert.equal(css(f.pane('related').querySelector('.asset-region-label')).writingMode,compact?'horizontal-tb':'vertical-rl');
    if(compact){assert.equal(css(closed).height,'40px');assert.equal(css(f.pane('related').querySelector('summary')).height,'40px');}
  }
});

test('native Related disclosure keeps its persisted open state and guards the last visible region',async t=>{
  const f=setup(t);f.pane('related').open=false;await new Promise(resolve=>f.window.setTimeout(resolve,0));
  assert.equal(f.pane('related').dataset.assetRegionCollapsed,'true');assert.equal(JSON.parse(f.window.localStorage.getItem('awiw.assets.detail.video.collapsed')).related,true);
  f.pane('related').open=true;await new Promise(resolve=>f.window.setTimeout(resolve,0));f.toggle('visual');f.toggle('details');
  f.pane('related').open=false;await new Promise(resolve=>f.window.setTimeout(resolve,0));assert.equal(f.pane('related').open,true);
});

test('an asset without related content starts compact and remembers an explicit expansion',t=>{
  const f=setup(t,{type:'audio'});
  f.root.innerHTML=renderAssetDetail({type:'audio',id:'music',title:'A song',visual:'<audio controls></audio>',content:'Lyrics'});
  f.controller.dispose();f.controller.sync();
  assert.equal(f.pane('related').open,false);assert.equal(f.pane('related').dataset.assetRegionCollapsed,'true');
  f.pane('related').querySelector('summary').click();assert.equal(f.pane('related').open,true);
  f.controller.dispose();f.controller.sync();assert.equal(f.pane('related').open,true);
});
