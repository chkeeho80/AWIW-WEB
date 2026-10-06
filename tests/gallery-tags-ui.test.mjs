import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createGallery} from '../src/gallery.js';
import {parseGalleryTags} from '../src/gallery-tags.js';
import {setLocale} from '../src/i18n.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const flush=async()=>{for(let index=0;index<5;index++)await tick();};
async function until(predicate,message='The Gallery interaction did not finish.'){
  for(let index=0;index<100&&!predicate();index++)await tick();
  assert.ok(predicate(),message);
}
const tagKey=value=>String(value).normalize('NFKC').trim().toLowerCase();

async function setup(t,{mediaType='',overrides={},onAnnotation}={}){
  const dom=new JSDOM('<!doctype html><html data-motion="reduced"><body><main id="workspace"></main></body></html>',{url:'http://localhost:4173/#assets/images'});
  const keys=['window','document','navigator','sessionStorage','localStorage','AbortController','CustomEvent','FormData','Image','fetch','setTimeout','clearTimeout'];
  const saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys.filter(key=>!['fetch','setTimeout','clearTimeout'].includes(key)))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  dom.window.scrollTo=()=>{};
  dom.window.HTMLMediaElement.prototype.pause=function(){};
  dom.window.HTMLMediaElement.prototype.load=function(){};
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const calls=[],toasts=[],notifications=[],changes=[],timers=new Map();let timerId=0;
  globalThis.setTimeout=(callback,ms)=>{const id=++timerId;timers.set(id,{callback,ms});return id;};
  globalThis.clearTimeout=id=>timers.delete(id);
  const records=new Map(['image','video','audio','missing','url-less'].map((kind,index)=>{
    const id='asset_'+kind;
    const type=kind==='video'?'video':kind==='audio'?'audio':'image';
    const format=type==='video'?'webm':type==='audio'?'flac':'png';
    const originalMetadata={status:'available',source:'PNG',positive:'Embedded positive '+kind,negative:'Embedded negative',parameters:[{label:'Steps',value:'28'}],references:[],tags:['Embedded '+kind,'shared'],raw:{parameters:'Original parameters',workflowLabel:'Retained raw fields'}};
    const annotation={positive:'Local positive '+kind,negative:'Local negative '+kind,notes:'Local note '+kind,tags:['Local '+kind]};
    const value={id,file:kind==='image'?'art & <edition>.png':kind+'.'+format,name:kind,mediaType:type,format,sourceId:'source',sourceName:'Fixtures',availability:kind==='missing'?'missing':'available',favorite:false,modified:'2026-10-03T00:00:00Z',size:4096,width:1024,height:1024,
      thumbnailUrl:'/api/gallery/images/'+id+'/thumbnail',previewUrl:kind==='url-less'?'':'/api/gallery/images/'+id+'/file?version='+index+'&original=1',...(type==='video'?{videoUrl:'/api/gallery/images/'+id+'/file?media=video'}:{}),...(type==='audio'?{audioUrl:'/api/gallery/images/'+id+'/file?media=audio',audio:{title:'Music fixture',duration:12}}:{}),
      path:'X:/fixtures/'+id+'.'+format,summary:{metadataStatus:'available'},originalMetadata,metadata:{...originalMetadata,positive:annotation.positive,negative:annotation.negative},annotation,relations:[],collections:[],...overrides[id]};
    return[id,value];
  }));
  const clone=value=>structuredClone(value);
  globalThis.fetch=async(url,options={})=>{
    const parsed=new URL(url,'http://localhost:4173'),method=options.method||'GET',body=options.body===undefined?undefined:JSON.parse(options.body);
    const call={path:parsed.pathname,query:parsed.searchParams,method,body};calls.push(call);
    if(method!=='GET')assert.equal(options.headers['X-AWIW-Request'],'1');
    if(call.path==='/api/gallery/sources')return Response.json({items:[{id:'source',name:'Fixtures',path:'X:/fixtures',count:records.size,status:'ready',watchEnabled:false}]});
    if(call.path==='/api/gallery/collections')return Response.json({items:[]});
    if(call.path==='/api/gallery/images'){
      const requestedType=parsed.searchParams.get('mediaType'),requestedTag=parsed.searchParams.get('tag');
      const items=[...records.values()].filter(value=>(!['image','video','audio'].includes(requestedType)||value.mediaType===requestedType)&&(!requestedTag||[...(value.annotation.tags||[]),...(value.originalMetadata.tags||[])].some(tag=>tagKey(tag)===tagKey(requestedTag))));
      return Response.json({items:clone(items),total:items.length,folders:[],favorites:0,searchIndex:{pending:0,presencePending:0}});
    }
    const match=call.path.match(/^\/api\/gallery\/images\/([^/]+)(\/annotation)?$/);
    if(match){
      const id=decodeURIComponent(match[1]),value=records.get(id);assert.ok(value,'The fixture must have a registered asset');
      if(!match[2]){assert.equal(method,'GET');return Response.json(clone(value));}
      assert.equal(method,'POST');
      if(onAnnotation){const result=await onAnnotation({id,body,value:clone(value),records,calls});return result instanceof Response?result:Response.json(result);}
      value.annotation={...value.annotation,...body};
      value.metadata={...value.metadata,...Object.fromEntries(['positive','negative'].filter(key=>Object.hasOwn(body,key)).map(key=>[key,body[key]]))};
      return Response.json(clone(value));
    }
    assert.fail('Unexpected Gallery request: '+method+' '+url);
  };
  setLocale('en');
  const root=dom.window.document.getElementById('workspace');
  const ui=createGallery({mediaType,toast:(message,options)=>{toasts.push(message);notifications.push({message,...options});},onDetailChange:(...args)=>changes.push(args)});
  t.after(()=>{ui.unmount();dom.window.close();setLocale('en');for(const[key,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  root.innerHTML=ui.render();ui.mount(root);
  await until(()=>root.querySelector('[data-g-card]'));
  await flush();
  const click=selector=>{const node=root.querySelector(selector);assert.ok(node,'Expected control: '+selector);node.click();return node;};
  const input=(selector,value)=>{const node=root.querySelector(selector);assert.ok(node,'Expected field: '+selector);node.value=value;node.dispatchEvent(new dom.window.Event('input',{bubbles:true}));return node;};
  const submit=()=>{const form=root.querySelector('[data-g-tags-form]');assert.ok(form,'Expected the independent tag editor');form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));};
  const open=async id=>{await ui.open(id,{navigate:false});await until(()=>root.querySelector('[data-asset-detail]')?.dataset.assetId===id&&!root.querySelector('.asset-detail-loading'));};
  const edit=()=>{if(!root.querySelector('[data-g-tags-form]'))click('[data-g-action="edit-tags"]');return root.querySelector('[data-g-tags-form]');};
  return{dom,root,ui,calls,records,toasts,notifications,changes,click,input,submit,open,edit,async timer(ms){const entry=[...timers].find(([,value])=>value.ms===ms);assert.ok(entry,'Expected a '+ms+'ms debounce');timers.delete(entry[0]);await entry[1].callback();await flush();}};
}

test('tag parsing preserves comma-containing labels and normalizes newline-separated Unicode labels',()=>{
  assert.deepEqual(parseGalleryTags('  Ｃａｔ  \r\ncat\nBlue, green\r서울\n\nblue, GREEN\n😀'),['Cat','Blue, green','서울','😀']);
  assert.deepEqual(parseGalleryTags(' \n \r\n'),[]);
  assert.deepEqual(parseGalleryTags(Array.from({length:50},(_,index)=>'tag '+index).join('\n')).length,50);
  assert.deepEqual(parseGalleryTags('😀'.repeat(80)),['😀'.repeat(80)],'The label limit counts Unicode code points');
  assert.deepEqual(parseGalleryTags(Array.from({length:55},()=> 'Same').join('\n')),['Same'],'Repeated labels do not consume the tag limit');
});

test('tag parsing rejects control characters, oversized labels and more than fifty distinct tags',()=>{
  for(const value of ['invalid\u0000tag','invalid\ttag','\tinvalid','invalid\t','invalid\u007ftag','invalid\u0085tag','invalid\u2028tag','invalid\u2029tag','invalid\ud800tag','😀'.repeat(81),Array.from({length:51},(_,index)=>'tag '+index).join('\n')])assert.throws(()=>parseGalleryTags(value),undefined,JSON.stringify(value));
});

for(const mediaType of ['image','video'])test(mediaType+' tag edits use their own annotation request and preserve existing prompts, notes and embedded metadata',async t=>{
  const f=await setup(t,{mediaType}),id='asset_'+mediaType,before=structuredClone(f.records.get(id));
  await f.open(id);
  const section=f.root.querySelector('[data-g-tags-section]');assert.ok(section);
  const chips=[...section.querySelectorAll('[data-g-action="filter-tag"]')].map(node=>node.dataset.value);
  assert.ok(chips.includes('Local '+mediaType));assert.ok(chips.includes('Embedded '+mediaType));
  f.edit();const textarea=f.root.querySelector('[data-g-tags-form] textarea[name="tags"]');
  assert.equal(textarea.rows,2);assert.equal(textarea.value,'Local '+mediaType,'Only local tags are editable');
  f.input('[data-g-tags-form] textarea[name="tags"]','  New tag\nnew TAG\nBlue, green\n서울');f.submit();
  await until(()=>f.calls.some(call=>call.method==='POST')&&!f.root.querySelector('[data-g-tags-form]'));
  const posts=f.calls.filter(call=>call.method==='POST');assert.equal(posts.length,1);
  assert.equal(posts[0].path,'/api/gallery/images/'+id+'/annotation');assert.deepEqual(posts[0].body,{tags:['New tag','Blue, green','서울']});
  assert.deepEqual(f.records.get(id).annotation,{...before.annotation,tags:['New tag','Blue, green','서울']});
  assert.deepEqual(f.records.get(id).metadata,before.metadata);assert.deepEqual(f.records.get(id).originalMetadata,before.originalMetadata);
  assert.deepEqual(f.notifications.map(item=>item.kind),['success']);
  const detail=f.root.querySelector('[data-asset-detail]');assert.match(detail.textContent,new RegExp('Local positive '+mediaType));assert.match(detail.textContent,new RegExp('Local note '+mediaType));
});

test('a failed tag save keeps the entered draft and renders an escaped inline error',async t=>{
  const message='<img src=x onerror="injected"> save failed';
  const f=await setup(t,{onAnnotation:async()=>Response.json({error:{message}},{status:503})});
  await f.open('asset_image');f.edit();const draft='Unsent tag\nBlue, green';f.input('[data-g-tags-form] textarea[name="tags"]',draft);f.submit();
  await until(()=>f.root.querySelector('[data-g-tags-section] [role="alert"]'));
  assert.equal(f.root.querySelector('[data-g-tags-form] textarea[name="tags"]').value,draft);
  assert.equal(f.root.querySelector('[data-g-tags-section] [role="alert"]').textContent,message);
  assert.equal(f.root.querySelector('[data-g-tags-section] img'),null);assert.deepEqual(f.toasts,[]);
  assert.equal(f.records.get('asset_image').annotation.tags[0],'Local image');
});

test('tag drafts remain specific to their asset when navigating between image and video details',async t=>{
  const f=await setup(t);await f.open('asset_image');f.edit();f.input('[data-g-tags-form] textarea[name="tags"]','Unsent image tag');
  await f.open('asset_video');f.edit();assert.equal(f.root.querySelector('[data-g-tags-form] textarea[name="tags"]').value,'Local video');
  f.input('[data-g-tags-form] textarea[name="tags"]','Unsent video tag');
  await f.open('asset_image');f.edit();assert.equal(f.root.querySelector('[data-g-tags-form] textarea[name="tags"]').value,'Unsent image tag');
  await f.open('asset_video');f.edit();assert.equal(f.root.querySelector('[data-g-tags-form] textarea[name="tags"]').value,'Unsent video tag');
  assert.equal(f.calls.filter(call=>call.method==='POST').length,0);
});

test('duplicate tag submissions issue one request and a delayed result cannot replace a different asset',async t=>{
  const pending=deferred(),f=await setup(t,{onAnnotation:()=>pending.promise});
  await f.open('asset_image');f.edit();f.input('[data-g-tags-form] textarea[name="tags"]','Saved image tag');f.submit();f.submit();
  assert.equal(f.calls.filter(call=>call.method==='POST').length,1);
  assert.equal(f.root.querySelector('[data-g-tags-form] button[type="submit"]').disabled,true);
  await f.open('asset_video');f.edit();f.input('[data-g-tags-form] textarea[name="tags"]','Unsent video tag');
  const result=structuredClone(f.records.get('asset_image'));result.annotation.tags=['Saved image tag'];pending.resolve(result);await flush();
  assert.equal(f.root.querySelector('[data-asset-detail]').dataset.assetId,'asset_video');
  assert.equal(f.root.querySelector('[data-g-tags-form] textarea[name="tags"]').value,'Unsent video tag');assert.deepEqual(f.toasts,[]);
  assert.doesNotMatch(f.root.querySelector('[data-asset-detail]').textContent,/Saved image tag/);
});

test('a save resolving after unmount cannot overwrite a new draft for the same asset after remount',async t=>{
  const pending=deferred(),f=await setup(t,{onAnnotation:()=>pending.promise});
  await f.open('asset_image');f.edit();f.input('[data-g-tags-form] textarea[name="tags"]','Old mount tag');f.submit();
  assert.equal(f.calls.filter(call=>call.method==='POST').length,1);
  f.ui.unmount();f.root.innerHTML=f.ui.render();f.ui.mount(f.root);await flush();await f.open('asset_image');f.edit();
  f.input('[data-g-tags-form] textarea[name="tags"]','New mount draft');
  const result=structuredClone(f.records.get('asset_image'));result.annotation.tags=['Old mount tag'];pending.resolve(result);await flush();
  assert.equal(f.root.querySelector('[data-asset-detail]').dataset.assetId,'asset_image');assert.deepEqual(f.toasts,[]);
  assert.equal(f.root.querySelector('[data-g-tags-form] textarea[name="tags"]').value,'New mount draft');
  assert.ok(![...f.root.querySelectorAll('[data-g-tags-section] [data-g-action="filter-tag"]')].some(node=>node.dataset.value==='Old mount tag'));
});

test('an old mount save cannot unlock or duplicate a new in-flight save for the same asset',async t=>{
  const oldSave=deferred(),newSave=deferred();let saves=0;
  const f=await setup(t,{onAnnotation:()=>++saves===1?oldSave.promise:newSave.promise});
  await f.open('asset_image');f.edit();f.input('[data-g-tags-form] textarea[name="tags"]','Old mount tag');f.submit();
  f.ui.unmount();f.root.innerHTML=f.ui.render();f.ui.mount(f.root);await flush();await f.open('asset_image');f.edit();
  f.input('[data-g-tags-form] textarea[name="tags"]','New mount tag');f.submit();assert.equal(saves,2);
  const oldResult=structuredClone(f.records.get('asset_image'));oldResult.annotation.tags=['Old mount tag'];oldSave.resolve(oldResult);await flush();
  f.submit();assert.equal(saves,2,'The obsolete response must not remove the newer request guard');
  assert.equal(f.root.querySelector('[data-g-tags-form] button[type="submit"]').disabled,true);
  const newResult=structuredClone(f.records.get('asset_image'));newResult.annotation.tags=['New mount tag'];newSave.resolve(newResult);
  await until(()=>!f.root.querySelector('[data-g-tags-form]'));
  const chips=[...f.root.querySelectorAll('[data-g-tags-section] [data-g-action="filter-tag"]')].map(node=>node.dataset.value);
  assert.ok(chips.includes('New mount tag'));assert.ok(!chips.includes('Old mount tag'));
});

test('local and embedded tag chips escape their labels and apply the exact tag query when clicked',async t=>{
  const tag='Blue, green <img src=x onerror="injected">';
  const f=await setup(t,{overrides:{asset_image:{annotation:{positive:'Local prompt',notes:'Local notes',tags:[tag]}}}});
  await f.open('asset_image');const section=f.root.querySelector('[data-g-tags-section]');
  assert.equal(section.querySelector('img'),null);
  const chip=[...section.querySelectorAll('[data-g-action="filter-tag"]')].find(node=>node.dataset.value===tag);
  assert.ok(chip);assert.equal(chip.textContent,tag);chip.click();
  await until(()=>!f.ui.hasDetail()&&f.calls.some(call=>call.path==='/api/gallery/images'&&call.query.get('tag')===tag));
  const query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;assert.equal(query.get('tag'),tag);assert.equal(query.get('q'),'');
  assert.deepEqual([...f.root.querySelectorAll('[data-g-card]')].map(node=>node.dataset.gCard),['asset_image']);
  assert.equal(f.root.querySelector('[data-g-select="tag"]').value,tag);assert.equal(f.root.querySelector('[data-g-filter-count]').textContent,'1');
  await f.open('asset_image');const embedded=[...f.root.querySelectorAll('[data-g-tags-section] [data-g-action="filter-tag"]')].find(node=>node.dataset.value==='Embedded image');assert.ok(embedded);embedded.click();
  await until(()=>!f.ui.hasDetail()&&f.calls.some(call=>call.path==='/api/gallery/images'&&call.query.get('tag')==='Embedded image'));
});

test('the advanced tag field debounces an exact filter, counts it and clears it with other advanced filters',async t=>{
  const f=await setup(t);f.click('[data-g-action="filters"]');
  f.input('[data-g-select="tag"]','Local image');f.input('[data-g-select="baseModel"]','SDXL');
  assert.equal(f.root.querySelector('[data-g-filter-count]').textContent,'2');assert.equal(f.root.querySelector('[data-g-action="clear-filters"]').disabled,false);
  await f.timer(220);const query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
  assert.equal(query.get('tag'),'Local image');assert.equal(query.get('baseModel'),'SDXL');assert.equal(query.get('q'),'');
  f.click('[data-g-action="clear-filters"]');await flush();
  const cleared=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;assert.equal(cleared.has('tag'),false);assert.equal(cleared.has('baseModel'),false);
  assert.equal(f.root.querySelector('[data-g-select="tag"]').value,'');assert.equal(f.root.querySelector('[data-g-select="baseModel"]').value,'');
  assert.equal(f.root.querySelector('[data-g-filter-count]').hidden,true);assert.equal(f.root.querySelector('[data-g-action="clear-filters"]').disabled,true);
});

test('original image downloads use the registered original URL and filename in detail and full preview',async t=>{
  const f=await setup(t);await f.open('asset_image');
  const detail=f.root.querySelector('[data-asset-detail]'),anchor=detail.querySelector('a[data-g-download-image]'),item=f.records.get('asset_image');
  assert.ok(anchor);assert.equal(anchor.getAttribute('href'),item.previewUrl);assert.equal(anchor.download,item.file);
  assert.notEqual(anchor.getAttribute('href'),item.thumbnailUrl);assert.equal(detail.querySelector('[data-g-download-video]'),null);
  f.click('[data-g-action="preview"]');const dialog=f.root.querySelector('[data-g-dialog="preview"]'),preview=dialog.querySelector('a[data-g-download-image]');
  assert.ok(dialog.open);assert.ok(preview);assert.equal(preview.getAttribute('href'),item.previewUrl);assert.equal(preview.download,item.file);
  assert.equal(dialog.querySelector('[data-g-download-video]'),null);assert.ok(f.calls.every(call=>call.method==='GET'),'Original download links need no mutation or metadata export');
});

test('unavailable and URL-less images omit original downloads while video downloads keep their original link',async t=>{
  const f=await setup(t);
  for(const id of ['asset_missing','asset_url-less']){
    await f.open(id);assert.equal(f.root.querySelector('[data-asset-detail] [data-g-download-image]'),null,id);
    f.click('[data-g-action="preview"]');assert.equal(f.root.querySelector('[data-g-dialog="preview"] [data-g-download-image]'),null,id);
    f.click('[data-g-action="close-preview"]');
  }
  await f.open('asset_video');const item=f.records.get('asset_video'),anchor=f.root.querySelector('[data-asset-detail] a[data-g-download-video]');
  assert.ok(anchor);assert.equal(anchor.getAttribute('href'),item.videoUrl);assert.equal(anchor.download,item.file);assert.equal(f.root.querySelector('[data-g-download-image]'),null);
  f.click('[data-g-action="preview"]');const preview=f.root.querySelector('[data-g-dialog="preview"] a[data-g-download-video]');
  assert.ok(preview);assert.equal(preview.getAttribute('href'),item.videoUrl);assert.equal(preview.download,item.file);assert.equal(f.root.querySelector('[data-g-dialog="preview"] [data-g-download-image]'),null);
});

test('audio details and libraries retain their audio download and exclude image/video tag controls',async t=>{
  const f=await setup(t,{mediaType:'audio'});await f.open('asset_audio');
  const detail=f.root.querySelector('[data-asset-detail="audio"]');assert.ok(detail);assert.equal(detail.querySelector('[data-g-tags-section]'),null);
  assert.equal(detail.querySelector('[data-g-action="edit-tags"]'),null);assert.equal(detail.querySelector('[data-g-download-image]'),null);assert.equal(detail.querySelector('[data-g-download-video]'),null);
  assert.equal(detail.querySelector('a[download]').getAttribute('href'),f.records.get('asset_audio').audioUrl);
  assert.equal(f.root.querySelector('[data-g-select="tag"]'),null);assert.ok(f.calls.every(call=>call.method==='GET'));
});

for(const first of ['tags','prompt'])test('a delayed '+first+' save keeps newer fields from the other editor for the same asset',async t=>{
  const delayed=deferred();let staleResult;
  const f=await setup(t,{onAnnotation:({id,body,records})=>{
    const value=records.get(id);value.annotation={...value.annotation,...body};
    value.metadata={...value.metadata,positive:value.annotation.positive,negative:value.annotation.negative};
    const result=structuredClone(value),kind=body.tags?'tags':'prompt';
    if(kind===first){staleResult=result;return delayed.promise;}
    return result;
  }});
  await f.open('asset_image');f.edit();f.click('[data-g-action="edit"]');
  f.input('[data-g-tags-form] textarea[name="tags"]','New saved tag');
  f.input('[data-g-edit] textarea[name="positive"]','New saved positive');
  f.input('[data-g-edit] textarea[name="notes"]','New saved notes');
  const savePrompt=()=>{const form=f.root.querySelector('[data-g-edit]');assert.ok(form);form.dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));};
  if(first==='tags'){f.submit();savePrompt();await until(()=>!f.root.querySelector('[data-g-edit]'));}
  else{savePrompt();f.submit();await until(()=>!f.root.querySelector('[data-g-tags-form]'));}
  assert.equal(f.calls.filter(call=>call.method==='POST').length,2);
  delayed.resolve(staleResult);await flush();
  const detail=f.root.querySelector('[data-asset-detail]');
  assert.match(detail.textContent,/New saved positive/);
  assert.match(detail.textContent,/New saved notes/);
  assert.ok([...detail.querySelectorAll('[data-g-action="filter-tag"]')].some(node=>node.dataset.value==='New saved tag'));
  assert.equal(f.records.get('asset_image').annotation.positive,'New saved positive');
  assert.deepEqual(f.records.get('asset_image').annotation.tags,['New saved tag']);
});

test('reset waits for a pending tag save so its late response cannot restore cleared tags',async t=>{
  const delayed=deferred();let tagResult;
  const f=await setup(t,{onAnnotation:({id,body,records})=>{
    const value=records.get(id);
    if(body.reset){value.annotation={};value.metadata={...value.metadata,positive:value.originalMetadata.positive,negative:value.originalMetadata.negative};return structuredClone(value);}
    value.annotation={...value.annotation,...body};tagResult=structuredClone(value);return delayed.promise;
  }});
  await f.open('asset_image');f.edit();f.click('[data-g-action="edit"]');
  f.input('[data-g-tags-form] textarea[name="tags"]','Saved before reset');f.submit();
  f.click('[data-g-action="reset-edit"]');await flush();
  assert.equal(f.calls.filter(call=>call.method==='POST'&&call.body.reset).length,0,'A pending tag save blocks reset.');
  delayed.resolve(tagResult);await until(()=>!f.root.querySelector('[data-g-tags-form]'));
  f.click('[data-g-action="reset-edit"]');await until(()=>!f.root.querySelector('[data-g-edit]'));
  assert.equal(f.calls.filter(call=>call.method==='POST'&&call.body.reset).length,1);
  assert.deepEqual(f.records.get('asset_image').annotation,{});
  assert.ok(![...f.root.querySelectorAll('[data-g-action="filter-tag"]')].some(node=>node.dataset.value==='Saved before reset'));
});

test('tag submissions wait for a pending reset and retain their draft until reset finishes',async t=>{
  const delayed=deferred();let resetResult;
  const f=await setup(t,{onAnnotation:({id,body,records})=>{
    const value=records.get(id);
    if(body.reset){value.annotation={};value.metadata={...value.metadata,positive:value.originalMetadata.positive,negative:value.originalMetadata.negative};resetResult=structuredClone(value);return delayed.promise;}
    value.annotation={...value.annotation,...body};return structuredClone(value);
  }});
  await f.open('asset_image');f.edit();f.click('[data-g-action="edit"]');
  f.input('[data-g-tags-form] textarea[name="tags"]','Draft after reset');
  f.click('[data-g-action="reset-edit"]');f.submit();await flush();
  assert.equal(f.calls.filter(call=>call.method==='POST'&&Array.isArray(call.body.tags)).length,0,'Reset blocks tag submissions until it finishes.');
  assert.equal(f.root.querySelector('[data-g-tags-form] textarea[name="tags"]').value,'Draft after reset');
  delayed.resolve(resetResult);await until(()=>!f.root.querySelector('[data-g-edit]'));
  assert.equal(f.root.querySelector('[data-g-tags-form]'),null,'The completed full reset clears the old local draft.');
  f.edit();assert.equal(f.root.querySelector('[data-g-tags-form] textarea[name="tags"]').value,'');
  f.input('[data-g-tags-form] textarea[name="tags"]','Draft after reset');
  f.submit();await until(()=>!f.root.querySelector('[data-g-tags-form]'));
  assert.equal(f.calls.filter(call=>call.method==='POST'&&Array.isArray(call.body.tags)).length,1);
  assert.deepEqual(f.records.get('asset_image').annotation.tags,['Draft after reset']);
  assert.ok([...f.root.querySelectorAll('[data-g-action="filter-tag"]')].some(node=>node.dataset.value==='Draft after reset'));
});

test('an obsolete reset acknowledgement cannot clear a new tag draft after remount',async t=>{
  const delayed=deferred(),f=await setup(t,{onAnnotation:()=>delayed.promise});
  await f.open('asset_image');f.click('[data-g-action="edit"]');f.click('[data-g-action="reset-edit"]');
  f.ui.unmount();f.root.innerHTML=f.ui.render();f.ui.mount(f.root);await flush();
  await f.open('asset_image');f.edit();f.input('[data-g-tags-form] textarea[name="tags"]','New mount draft');
  const result=structuredClone(f.records.get('asset_image'));result.annotation={};delayed.resolve(result);await flush();
  f.click('[data-g-action="edit"]');await flush();
  assert.equal(f.root.querySelector('[data-g-tags-form] textarea[name="tags"]').value,'New mount draft');
  assert.deepEqual(f.toasts,[]);
});
