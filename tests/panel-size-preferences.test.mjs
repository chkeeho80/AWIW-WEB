import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {resetPanelSizes, PANEL_SIZE_RESET_EVENT, PANEL_SIZE_RESET_KEY} from '../src/panel-size-preferences.js';
import {bindComposerSplitters} from '../src/composer-regions.js';

test('all workspace widths reset while drafts, collapse, appearance and output dimensions survive', () => {
  const dom = new JSDOM('', {url:'http://localhost'}), view = dom.window, storage = view.localStorage;
  const sizes = [
    ...['models','components','prompts','activity','gallery-image','gallery-video','gallery-audio'].map(scope => `awiw.asset-navigation.${scope}.width.--asset-navigation-size`),
    ...['model','image','video','audio'].flatMap(type => ['visual','related'].map(region => `awiw.assets.detail.${type}.--asset-detail-${region}-width`)),
    'awiw.asset-regions.components.--components-inspector-size', 'prompt.--p-materials-width',
    'awiw.composer.image.regions.v1.--ci-result-width', 'awiw.composer.image.edit.regions.v1.--ie-settings-width',
    'awiw.composer.video.studio.regions.v1.--cv-input-width',
    ...['idea','listen'].map(region => `awiw.composer.music.regions.--cm-${region}-width`),
    ...['idea','listen'].map(region => `awiw.composer.radio.regions.--cr-${region}-width`),
    'awiw.comfy-region.launcher-options.--comfy-region-size', 'awiw.civitai-region.studio-tools.--civitai-region-size',
  ];
  const keep = {
    'awiw.asset-navigation.models.collapsed':'true', 'awiw.assets.detail.image.collapsed':'{"visual":true}',
    'awiw.asset-regions.components.inspector.collapsed':'true', 'awiw.comfy-region.launcher-options.collapsed':'false',
    'awiw.composer.music.regions.v1':'{"ideaCollapsed":true}', 'awiw.theme':'dark', 'awiw.locale':'ko',
    'awiw.composer.works.image':'{"prompt":"Keep my draft","width":1024,"height":1536}',
    'awiw.civitai-region.studio-tools.draft':'{"width":720}', 'unrelated.--panel-width':'888',
  };
  for (const key of sizes) storage.setItem(key,'560');
  for (const [key,value] of Object.entries(keep)) storage.setItem(key,value);
  let signals = 0; view.addEventListener(PANEL_SIZE_RESET_EVENT,()=>signals++);
  const result = resetPanelSizes({view});
  assert.equal(result.persisted,true); assert.equal(result.removed,sizes.length); assert.equal(signals,1);
  for (const key of sizes) assert.equal(storage.getItem(key),null,key);
  for (const [key,value] of Object.entries(keep)) assert.equal(storage.getItem(key),value,key);
  assert.ok(storage.getItem(PANEL_SIZE_RESET_KEY));
  assert.deepEqual(resetPanelSizes({view}),{persisted:true,removed:0}); dom.window.close();
});

function fixture({compact=false,hidden=false}={}) {
  const dom = new JSDOM('<main><section><textarea>Unsaved text</textarea><video></video></section><div></div></main>',{url:'http://localhost',pretendToBeVisual:true});
  const view=dom.window,host=view.document.querySelector('main'),panel=host.querySelector('section'),handle=host.querySelector('div');
  view.innerWidth=compact?700:1600; panel.hidden=hidden; panel.scrollTop=123;
  host.getBoundingClientRect=()=>({width:1400});
  panel.getBoundingClientRect=()=>({width:panel.hidden?0:Number.parseFloat(host.style.getPropertyValue('--ci-result-width'))||400});
  const key='awiw.composer.image.regions.v1.--ci-result-width'; view.localStorage.setItem(key,'600');
  const binder=bindComposerSplitters(host,{key:'awiw.composer.image.regions.v1',splitters:[{selector:handle,panel,variable:'--ci-result-width',min:300,preservePreferredWidth:true}]});
  const pointer=(type,x)=>{const event=new view.MouseEvent(type,{clientX:x,button:0,bubbles:true});Object.defineProperty(event,'pointerId',{value:3});handle.dispatchEvent(event);};
  return {dom,view,host,panel,handle,key,binder,pointer,close(){binder.dispose();view.close();}};
}

test('reset restores a live width without remounting inputs, focus, scroll or media', () => {
  const f=fixture(),text=f.panel.querySelector('textarea'),video=f.panel.querySelector('video');
  text.focus();text.setSelectionRange(2,5); assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'600px');
  resetPanelSizes({view:f.view});
  assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'');assert.equal(f.handle.getAttribute('aria-valuenow'),'400');
  assert.equal(f.panel.querySelector('textarea'),text);assert.equal(f.panel.querySelector('video'),video);
  assert.equal(text.value,'Unsaved text');assert.equal(text.selectionStart,2);assert.equal(f.view.document.activeElement,text);assert.equal(f.panel.scrollTop,123);
  f.view.dispatchEvent(new f.view.Event('resize'));assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'');f.close();
});

test('another tab reset cancels an in-progress drag and disposal removes reset subscriptions', () => {
  const f=fixture(); f.pointer('pointerdown',500);f.pointer('pointermove',560);
  assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'660px');
  f.view.localStorage.removeItem(f.key);
  f.view.dispatchEvent(new f.view.StorageEvent('storage',{key:'unrelated',newValue:'1',storageArea:f.view.localStorage}));
  assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'660px');
  f.view.dispatchEvent(new f.view.StorageEvent('storage',{key:PANEL_SIZE_RESET_KEY,newValue:'other-tab-reset',storageArea:f.view.localStorage}));
  assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'');assert.equal(f.host.classList.contains('composer-regions-resizing'),false);
  f.pointer('pointermove',900);f.pointer('pointerup',900);
  assert.equal(f.view.localStorage.getItem(f.key),null);assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'');
  f.binder.dispose();f.host.style.setProperty('--ci-result-width','777px');
  f.view.dispatchEvent(new f.view.CustomEvent(PANEL_SIZE_RESET_EVENT));assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'777px');f.close();
});

test('hidden and compact panels discard pending widths before they become resizable', () => {
  for (const options of [{compact:true},{hidden:true}]) {
    const f=fixture(options);assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'');
    resetPanelSizes({view:f.view});f.panel.hidden=false;f.view.innerWidth=1600;f.binder.refresh();
    assert.equal(f.host.style.getPropertyValue('--ci-result-width'),'');assert.equal(f.handle.getAttribute('aria-valuenow'),'400');
    f.handle.dispatchEvent(new f.view.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
    assert.equal(f.view.localStorage.getItem(f.key),'416');f.close();
  }
});

test('blocked or partial storage reports failure but still notifies live panels', () => {
  const dom=new JSDOM('',{url:'http://localhost'}),view=dom.window;let signals=0;
  view.addEventListener(PANEL_SIZE_RESET_EVENT,()=>signals++);
  assert.deepEqual(resetPanelSizes({view,storage:null}),{persisted:false,removed:0});
  const values=new Map([['prompt.--p-materials-width','550'],['awiw.composer.image.regions.v1.--ci-result-width','600']]);
  const storage={get length(){return values.size;},key(index){return [...values.keys()][index];},getItem(key){return values.get(key)??null;},setItem(){throw Error('blocked');},removeItem(key){if(key.startsWith('prompt.'))throw Error('blocked');values.delete(key);}};
  assert.deepEqual(resetPanelSizes({view,storage}),{persisted:false,removed:1});assert.equal(values.get('prompt.--p-materials-width'),'550');assert.equal(signals,2);view.close();
});
