import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createGallery} from '../src/gallery.js';
import {setLocale} from '../src/i18n.js';

const flush=async()=>{for(let n=0;n<5;n++)await tick();};
async function until(predicate){for(let n=0;n<100&&!predicate();n++)await tick();assert.ok(predicate(),'The Gallery interaction did not finish.');}

async function setup(t,mediaType,total=1,{extraSources=[],folders=[]}={}){
  const dom=new JSDOM('<!doctype html><html data-motion="reduced"><body><main id="workspace"></main></body></html>',{url:'http://localhost:4173/#assets/images'});
  const keys=['window','document','navigator','sessionStorage','localStorage','AbortController','CustomEvent','FormData','Image','fetch','setTimeout','clearTimeout'];
  const saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys.filter(key=>!['fetch','setTimeout','clearTimeout'].includes(key)))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  dom.window.scrollTo=()=>{};
  dom.window.HTMLMediaElement.prototype.pause=function(){};
  dom.window.HTMLMediaElement.prototype.load=function(){};
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const calls=[],timers=new Map();let timerId=0;
  globalThis.setTimeout=(callback,ms)=>{const id=++timerId;timers.set(id,{callback,ms});return id;};
  globalThis.clearTimeout=id=>timers.delete(id);
  const format={image:'png',video:'mp4',audio:'flac'}[mediaType];
  const source={id:'source',name:'Fixtures',path:'X:/fixtures',count:1,status:'ready',watchEnabled:true};
  const item={id:'asset',file:'fixture.'+format,name:'fixture',mediaType,format,sourceId:'source',sourceName:'Fixtures',availability:'available',favorite:false,modified:'2026-10-03T00:00:00Z',size:4096,width:1024,height:768,thumbnailUrl:'/api/gallery/images/asset/thumbnail',previewUrl:'/api/gallery/images/asset/file',videoUrl:'/api/gallery/images/asset/file',audioUrl:'/api/gallery/images/asset/file',summary:{metadataStatus:'available'}};
  globalThis.fetch=async(url,options={})=>{
    const parsed=new URL(url,'http://localhost:4173');calls.push({path:parsed.pathname,query:parsed.searchParams,method:options.method||'GET'});
    if(parsed.pathname==='/api/gallery/sources')return Response.json({items:[source,...extraSources]});
    if(parsed.pathname==='/api/gallery/collections')return Response.json({items:[]});
    if(parsed.pathname==='/api/gallery/images')return Response.json({items:[item],total,folders,favorites:Number(item.favorite),searchIndex:{total,completed:total,partial:false}});
    assert.fail('Unexpected request: '+url);
  };
  setLocale('en');
  const root=dom.window.document.getElementById('workspace'),ui=createGallery({mediaType,icon:name=>`<svg data-glyph="${name}" aria-hidden="true"></svg>`});
  t.after(()=>{ui.unmount();dom.window.close();setLocale('en');for(const[key,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  root.innerHTML=ui.render();ui.mount(root);await until(()=>root.querySelector('[data-g-card]'));await flush();
  const click=selector=>{const node=root.querySelector(selector);assert.ok(node,'Expected control: '+selector);node.click();return node;};
  return{dom,root,ui,calls,item,source,click,setTotal(value){total=value;},async timer(ms){const entry=[...timers].find(([,value])=>value.ms===ms);assert.ok(entry,'Expected '+ms+'ms timer');timers.delete(entry[0]);await entry[1].callback();await flush();}};
}

for(const mediaType of ['image','video','audio'])test(mediaType+' library keeps navigation collapse through search, selection, polling and remount',async t=>{
  const f=await setup(t,mediaType),{root,dom}=f;
  const gap=root.querySelector('[data-asset-navigation-gap]'),handle=gap.querySelector('[data-asset-navigation-resize]');
  const assertGap=()=>{
    assert.equal(root.querySelectorAll('[data-asset-navigation-gap]').length,1,'Navigation redraws cannot accumulate sibling resize gaps');
    const panel=root.querySelector('[data-asset-navigation-panel]'),currentGap=root.querySelector('[data-asset-navigation-gap]');
    assert.equal(panel.querySelector('[data-asset-navigation-resize]'),null);
    assert.equal(panel.nextElementSibling,currentGap);
    assert.ok(currentGap.nextElementSibling.matches('.gallery-main'));
    assert.equal(currentGap.querySelector('[data-asset-navigation-resize]').getAttribute('aria-controls'),'gallery-'+mediaType+'-navigation');
    return currentGap;
  };
  assertGap();
  assert.equal(root.querySelector('.assets-top-actions'),null,'The floating Local library row is removed.');
  assert.equal(root.querySelector('.gallery-library-header').hidden,true,'An idle library starts with its actual controls.');
  const manage=root.querySelector('.asset-navigation-actions [data-g-action="manage"]');assert.ok(manage,'Folder management belongs to the navigation footer.');
  const toolbar=root.querySelector('.gallery-toolbar');
  const scroller=root.querySelector('.asset-library-scroll'),footer=root.querySelector('.asset-list-footer');
  assert.equal(scroller.querySelector('.gallery-results,.gallery-more,.gallery-search-coverage'),null,'Result status remains outside the scrolling media pane');
  assert.ok(footer.querySelector('.gallery-results'));
  const search=toolbar.querySelector('[data-g-search]'),select=toolbar.querySelector('[data-g-action="selection-mode"]');
  assert.ok(search&&select);assert.equal(select.querySelector('svg'),null,'Select has no checkbox-shaped decoration.');
  assert.ok(search.compareDocumentPosition(select)&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  if(mediaType!=='audio')assert.ok(select.compareDocumentPosition(toolbar.querySelector('.asset-view-switch'))&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);

  root.querySelector('.asset-navigation-content').scrollTop=83;
  root.querySelector('[data-asset-navigation-toggle]:not([hidden])').focus();
  const toggle=f.click('[data-asset-navigation-toggle]:not([hidden])');
  assert.equal(toggle.getAttribute('aria-expanded'),'false');assert.equal(root.querySelector('[data-asset-navigation-body]').hidden,true);
  assert.equal(dom.window.localStorage.getItem('awiw.asset-navigation.gallery-'+mediaType+'.collapsed'),'true');
  assert.equal(handle.hidden,true,'Collapsing the named sidebar disables its external resize hit area');
  const calls=f.calls.length;f.source.count=2;await f.timer(3000);
  assert.ok(f.calls.length>calls);assert.equal(root.querySelector('[data-asset-navigation-body]').hidden,true,'Polling preserves the hidden navigation.');
  assert.equal(root.querySelector('.asset-navigation-content').scrollTop,83,'Polling retains the navigation scroll owner.');
  assert.equal(dom.window.document.activeElement,root.querySelector('[data-asset-navigation-toggle]:not([hidden])'),'Polling retains the focused collapse control.');
  assert.equal(assertGap(),gap);assert.equal(handle.isConnected,true,'Polling replaces only the sidebar contents, leaving its external resize handle connected');
  const query=root.querySelector('[data-g-search]');query.focus();query.value='fixture';query.dispatchEvent(new dom.window.Event('input',{bubbles:true}));await f.timer(220);
  assert.equal(root.querySelector('[data-g-search]'),query);assert.equal(dom.window.document.activeElement,query);
  assert.equal(f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query.get('q'),'fixture');
  assert.equal(assertGap(),gap);
  f.click('[data-g-action="selection-mode"]');f.click('[data-g-action="select-loaded"]');
  assert.equal(root.querySelector('[data-g-select-image="asset"]').checked,true,'The real card selector remains functional.');
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden,true,'Selection does not reopen navigation.');
  assert.equal(root.querySelector('.asset-navigation-content').scrollTop,83,'Selection redraw retains the navigation position.');
  assertGap();
  await f.timer(3000);assert.equal(root.querySelector('[data-g-select-image="asset"]').checked,true);
  f.ui.unmount();root.innerHTML=f.ui.render();f.ui.mount(root);await flush();
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden,true);assert.equal(root.querySelector('[data-g-search]').value,'fixture');
  assert.equal(root.querySelector('.asset-navigation-content').scrollTop,83,'Remount restores the navigation position.');
  assertGap();assert.equal(root.querySelector('[data-asset-navigation-gap] [data-asset-navigation-resize]').hidden,true);
  f.click('[data-asset-navigation-toggle]:not([hidden])');assert.equal(root.querySelector('[data-asset-navigation-body]').hidden,false);
  assert.equal(root.querySelector('[data-asset-navigation-gap] [data-asset-navigation-resize]').hidden,false);
  f.click('.asset-navigation-actions [data-g-action="manage"]');assert.equal(root.querySelector('[data-g-dialog="manage"]').open,true);
  assert.ok(f.calls.every(call=>call.method==='GET'),'Presentation controls do not mutate or scan the library.');
});

test('media paging and complete search status remain in the fixed footer through refresh',async t=>{
  const f=await setup(t,'image',2),footer=f.root.querySelector('.asset-list-footer');
  assert.ok(footer.querySelector('[data-g-action="more"]'),'Load more stays reachable below the scrolling cards');
  const status=footer.querySelector('[data-g-list-status]');status.open=true;await flush();
  assert.match(status.querySelector('.gallery-search-coverage').textContent,/2 \/ 2 items ready/);
  status.querySelector('summary').focus();f.setTotal(3);f.item.favorite=true;await f.timer(3000);
  assert.equal(f.root.querySelector('[data-g-list-status]').open,true,'Refreshing result cards retains an opened preparation status');
  assert.equal(document.activeElement,f.root.querySelector('[data-g-list-status] > summary'),'Changing readiness totals retains keyboard focus on their disclosure');
  assert.ok(f.root.querySelector('.asset-list-footer [data-g-action="more"]'));
});

test('video navigation collapse and background refresh leave the connected video ancestry intact',async t=>{
  const f=await setup(t,'video'),video=f.root.querySelector('video'),grid=f.root.querySelector('.gallery-grid'),scroller=f.root.querySelector('.asset-library-scroll');
  const detached=[];
  const observer=new f.dom.window.MutationObserver(records=>{for(const record of records)for(const node of record.removedNodes)if(node===video||node.contains?.(video))detached.push(node);});
  observer.observe(f.root,{subtree:true,childList:true});t.after(()=>observer.disconnect());
  f.click('[data-asset-navigation-toggle]:not([hidden])');await flush();
  assert.equal(f.root.querySelector('video'),video);assert.equal(video.isConnected,true);
  f.source.count=2;f.item.favorite=true;await f.timer(3000);
  const search=f.root.querySelector('[data-g-search]');search.value='fixture';search.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await f.timer(220);
  assert.equal(f.root.querySelector('video'),video);assert.equal(f.root.querySelector('.gallery-grid'),grid);assert.equal(f.root.querySelector('.asset-library-scroll'),scroller);
  assert.equal(video.isConnected,true);assert.deepEqual(detached,[],'Polling and searching cannot detach an unchanged video or its ancestors.');
});

for(const mediaType of ['image','video','audio'])test(mediaType+' folder sorting preserves expanded ancestry and selected folder through polling and recreation',async t=>{
  const leaf={image:'images',video:'videos',audio:'music'}[mediaType];
  const f=await setup(t,mediaType,1,{
    extraSources:[{id:'z',name:'Folder 10',path:'/z',count:8},{id:'a',name:'Folder 2',path:'/a',count:8}],
    folders:[{sourceId:'source',folder:'Branch 10\\Leaf',count:2},{sourceId:'source',folder:'Branch 2\\Leaf',count:5},{sourceId:'source',folder:'Branch 2\\Other',count:1}],
  });
  const key=path=>JSON.stringify(['source',path]);
  const toggle=path=>[...f.root.querySelectorAll('[data-g-action="toggle-folder"]')].find(node=>node.dataset.value===key(path));
  assert.equal(toggle('').querySelector('svg').dataset.glyph,'chevron-right');
  f.click('[data-g-action="source"][data-value="source"]');await flush();
  assert.equal(toggle('').querySelector('svg').dataset.glyph,'chevron-down');
  const branch=[...f.root.querySelectorAll('[data-g-action="toggle-folder"]')].find(node=>node.dataset.value===key('Branch 2')); assert.ok(branch); branch.click(); await flush();
  assert.equal(toggle('Branch 2').querySelector('svg').dataset.glyph,'chevron-down');
  const folder=[...f.root.querySelectorAll('[data-g-action="folder"]')].find(node=>node.dataset.value===key('Branch 2\\Leaf')); assert.ok(folder); folder.click(); await flush();
  const selector=`[data-asset-folder-sort="${leaf}"]`,before=f.calls.length,control=f.root.querySelector(selector);
  control.focus();control.value='count';control.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await flush();
  const rootOrder=()=>[...f.root.querySelectorAll('.gallery-folder-tree > li')].map(node=>JSON.parse(node.dataset.gFolderNode)[0]);
  assert.deepEqual(rootOrder(),['source','a','z']);
  assert.equal(f.calls.length,before,'Presentation sorting does not query, move or rescan library assets.');
  assert.equal(document.activeElement,f.root.querySelector(selector));
  const rootNode=[...f.root.querySelectorAll('.gallery-folder-tree > li')].find(node=>JSON.parse(node.dataset.gFolderNode)[0]==='source');
  assert.deepEqual([...rootNode.querySelector(':scope > ul').children].map(node=>JSON.parse(node.dataset.gFolderNode)[1]),['Branch 10','Branch 2']);
  assert.equal([...f.root.querySelectorAll('[data-g-action="folder"]')].find(node=>node.dataset.value===key('Branch 2\\Leaf')).getAttribute('aria-pressed'),'true');
  assert.equal([...f.root.querySelectorAll('[data-g-action="toggle-folder"]')].find(node=>node.dataset.value===key('Branch 2')).getAttribute('aria-expanded'),'true');
  await f.timer(3000);
  assert.equal(f.root.querySelector(selector).value,'count');assert.equal(document.activeElement,f.root.querySelector(selector));
  assert.equal([...f.root.querySelectorAll('[data-g-action="folder"]')].find(node=>node.dataset.value===key('Branch 2\\Leaf')).getAttribute('aria-pressed'),'true');
  assert.equal(localStorage.getItem(`awiw.asset-folder-sort.${leaf}`),'count');
  f.ui.unmount();const next=createGallery({mediaType});f.root.innerHTML=next.render();next.mount(f.root);await flush();
  assert.equal(f.root.querySelector(selector).value,'count');assert.deepEqual(rootOrder(),['source','a','z']);next.unmount();
  assert.ok(f.calls.every(call=>call.method==='GET'));
});

for(const mediaType of ['image','video','audio'])test(mediaType+' integrates folder heading and date sorting into the same compact control',async t=>{
  const leaf={image:'images',video:'videos',audio:'music'}[mediaType];
  const f=await setup(t,mediaType,1,{
    extraSources:[{id:'new',name:'New folder',path:'/new',count:1},{id:'unknown',name:'Unknown date',path:'/empty',count:0,lastScanAt:'2099-01-01'}],
    folders:[{sourceId:'source',folder:'Nested\\Leaf',count:1,latestModified:'2025-06-01',oldestModified:'2020-01-01'},{sourceId:'new',folder:'New',count:1,latestModified:'2026-10-01',oldestModified:'2024-01-01'}],
  });
  const heading=f.root.querySelector('[data-asset-folder-heading]');assert.ok(heading);
  assert.equal(heading.querySelector('span').textContent,'Folders');
  assert.equal(heading.querySelector('select').getAttribute('aria-label'),'Sort folders');
  assert.equal(f.root.querySelector('.gallery-scope-content > .gallery-rail-heading').textContent,'Collections','The separate Folders and Sort rows are replaced by one control.');
  const selector=`[data-asset-folder-sort="${leaf}"]`,order=()=>[...f.root.querySelectorAll('.gallery-folder-tree > li')].map(node=>JSON.parse(node.dataset.gFolderNode)[0]),before=f.calls.length;
  const change=value=>{const control=f.root.querySelector(selector);control.focus();control.value=value;control.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));};
  change('recent');assert.deepEqual(order(),['new','source','unknown']);assert.equal(document.activeElement,f.root.querySelector(selector));
  change('oldest');assert.deepEqual(order(),['source','new','unknown']);assert.equal(f.calls.length,before);
  await f.timer(3000);assert.equal(f.root.querySelector(selector).value,'oldest');assert.deepEqual(order(),['source','new','unknown']);
  assert.equal(localStorage.getItem(`awiw.asset-folder-sort.${leaf}`),'oldest');
});
