import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {renderAssetDetail,patchAssetDetail,patchAssetDetailContent} from '../src/asset-detail.js';
import {createModels} from '../src/models.js';
import {createGallery} from '../src/gallery.js';
import {setLocale} from '../src/i18n.js';

async function until(predicate){for(let n=0;n<100&&!predicate();n++)await tick();assert.ok(predicate(),'The async detail update should finish');}
function surface(t){
  const dom=new JSDOM('<!doctype html><html data-motion="reduced"><body class="asset-library-page"><main></main></body></html>',{url:'http://localhost/'});
  const keys=['document','window','navigator','AbortController','AbortSignal','Event','CustomEvent','fetch','setTimeout','clearTimeout'],saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of ['document','window','navigator','AbortController','AbortSignal','Event','CustomEvent'])Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
  dom.window.scrollTo=()=>{};
  const timers=new Map();let timerId=0;
  globalThis.setTimeout=(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
  setLocale('en');
  t.after(()=>{dom.window.close();setLocale('en');for(const[key,value]of saved)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];});
  return{dom,root:dom.window.document.querySelector('main'),timers,async timer(ms){const entry=[...timers].find(([,value])=>value.ms===ms);assert.ok(entry,'A '+ms+'ms refresh must be scheduled');timers.delete(entry[0]);await entry[1].fn();await tick();}};
}
const related=(id,title=id)=>`<article class="asset-related-card"><button data-g-action="model" data-value="${id}"><img src="/api/models/${id}/preview"><strong>${title}</strong></button></article>`;
const template=(root,html)=>{const value=root.ownerDocument.createElement('template');value.innerHTML=html;return value.content.firstElementChild;};

test('same-asset metadata updates keep all scrolling panes and unchanged images connected',t=>{
  const{root}=surface(t);
  const markup=content=>renderAssetDetail({type:'image',id:'one',title:'one.png',visual:'<img src="/api/gallery/images/one/thumbnail">',content,related:related('style')});
  root.innerHTML=markup('<p>Before preparation</p>');
  const detail=root.firstElementChild,grid=detail.querySelector('.asset-detail-grid'),pane=detail.querySelector('.asset-detail-related'),image=pane.querySelector('img'),visual=detail.querySelector('.asset-detail-visual'),content=detail.querySelector('.asset-detail-content');
  pane.scrollTop=687;visual.scrollTop=133;content.scrollTop=218;grid.style.setProperty('--asset-detail-related-width','340px');
  const relatedBody=pane.querySelector('.asset-detail-related-content'),visualBody=visual.querySelector('.asset-detail-visual-body'),contentBody=content.querySelector('.asset-detail-content-body');relatedBody.scrollTop=432;visualBody.scrollTop=97;contentBody.scrollTop=154;relatedBody.classList.add('is-scrolling');
  const observer=new root.ownerDocument.defaultView.MutationObserver(()=>{});observer.observe(root,{childList:true,subtree:true});
  assert.equal(patchAssetDetail(detail,template(root,markup('<p>Prepared prompt and settings</p>'))),true);
  assert.equal(root.querySelector('.asset-detail-related'),pane);assert.equal(pane.querySelector('img'),image);assert.equal(root.querySelector('.asset-detail-visual'),visual);assert.equal(root.querySelector('.asset-detail-content'),content);
  assert.equal(pane.scrollTop,687);assert.equal(visual.scrollTop,133);assert.equal(content.scrollTop,218);assert.equal(grid.style.getPropertyValue('--asset-detail-related-width'),'340px');
  assert.equal(pane.querySelector('.asset-detail-related-content'),relatedBody);assert.equal(relatedBody.scrollTop,432);assert.equal(visualBody.scrollTop,97);assert.equal(contentBody.scrollTop,154);
  assert.equal(relatedBody.classList.contains('is-scrolling'),true,'A poll cannot end an active scrollbar gesture');
  assert.match(content.textContent,/Prepared prompt and settings/);
  const removed=observer.takeRecords().flatMap(record=>[...record.removedNodes]);assert.ok(!removed.some(node=>node===pane||node.contains?.(image)),'A quiet metadata update must not detach the related pane or its decoded image');observer.disconnect();
});

test('related model hydration changes titles and status while retaining cards, focus and expanded choices',t=>{
  const{root}=surface(t);root.innerHTML=`<details class="asset-detail-related" open><div class="asset-detail-related-content">${related('one')}<details data-g-expansion="choices" open><summary>Choices</summary><p>Candidate</p></details>${related('two')}</div></details>`;
  const pane=root.firstElementChild,current=pane.firstElementChild,button=current.querySelector('[data-value="two"]'),card=button.closest('article');pane.scrollTop=478;button.focus();
  const next=template(root,`<div class="asset-detail-related-content">${related('one','Hydrated model one')}<details data-g-expansion="choices"><summary>Choices</summary><p>Confirmed candidate</p></details>${related('two','Hydrated model two')}${related('three')}</div>`);
  assert.equal(patchAssetDetailContent(current,next),true);
  assert.equal(current.querySelector('[data-value="two"]'),button);assert.equal(button.closest('article'),card);assert.equal(document.activeElement,button);assert.equal(pane.scrollTop,478);assert.equal(current.querySelector('details').open,true);assert.match(card.textContent,/Hydrated model two/);assert.equal(current.querySelectorAll('article').length,3);
});

test('same-asset refresh retains measured scrollbar spacing without keeping unrelated stale styles',t=>{
  const{root}=surface(t);const markup=content=>renderAssetDetail({type:'image',id:'one',content,related:'Related'});
  root.innerHTML=markup('Original');const detail=root.firstElementChild,body=detail.querySelector('.asset-detail-content-body');
  body.classList.add('shell-balanced-scroll');body.style.setProperty('--shell-scroll-inset','20px');body.style.setProperty('--shell-scrollbar-size','10px');body.style.setProperty('--shell-scroll-outset','0px');body.style.color='red';body.scrollTop=317;
  assert.equal(patchAssetDetail(detail,template(root,markup('Refreshed metadata'))),true);
  assert.equal(detail.querySelector('.asset-detail-content-body'),body);assert.equal(body.scrollTop,317);
  assert.equal(body.classList.contains('shell-balanced-scroll'),true);assert.equal(body.style.getPropertyValue('--shell-scroll-inset'),'20px');assert.equal(body.style.getPropertyValue('--shell-scrollbar-size'),'10px');assert.equal(body.style.getPropertyValue('--shell-scroll-outset'),'0px');assert.equal(body.style.color,'');assert.match(body.textContent,/Refreshed metadata/);
});

test('a different asset is not patched with the previous asset scroll or a native player state',t=>{
  const{root}=surface(t);const markup=id=>renderAssetDetail({type:'video',id,title:id,visual:`<span data-asset-media-key="${id}:detail"><video src="/${id}.mp4"></video></span>`,content:'Metadata',related:related('style')});
  root.innerHTML=markup('one');const current=root.firstElementChild,player=current.querySelector('video');player.currentTime=8;current.querySelector('.asset-detail-related').scrollTop=471;
  assert.equal(patchAssetDetail(current,template(root,markup('one'))),true);assert.equal(root.querySelector('video'),player);assert.equal(player.currentTime,8);
  const next=template(root,markup('two'));assert.equal(patchAssetDetail(current,next),false);current.replaceWith(next);assert.notEqual(root.querySelector('video'),player);assert.equal(root.querySelector('.asset-detail-related').scrollTop,0);
});

test('quiet detail updates retain a decoded original hero and an unavailable related-preview fallback',t=>{
  const{root}=surface(t);
  const markup=revision=>renderAssetDetail({type:'image',id:'one',visual:`<img src="/thumb" data-g-preview-asset="one" data-g-preview-thumbnail="/thumb" data-g-preview-original="/original" data-g-preview-revision="${revision}">`,content:'Metadata',related:'<span><img src="/missing" data-related-preview><span class="asset-related-placeholder" hidden>Unavailable</span></span>'});
  root.innerHTML=markup('1');const detail=root.firstElementChild,hero=detail.querySelector('[data-g-preview-original]'),related=detail.querySelector('[data-related-preview]'),fallback=related.nextElementSibling;
  hero.src='/original';hero.dataset.gPreviewReady='/original';related.hidden=true;fallback.hidden=false;
  assert.equal(patchAssetDetail(detail,template(root,markup('1'))),true);assert.equal(detail.querySelector('[data-g-preview-original]'),hero);assert.equal(hero.getAttribute('src'),'/original');assert.equal(hero.dataset.gPreviewReady,'/original');assert.equal(related.hidden,true);assert.equal(fallback.hidden,false);
  assert.equal(patchAssetDetail(detail,template(root,markup('2'))),true);assert.notEqual(detail.querySelector('[data-g-preview-original]'),hero,'A new preview revision must use a new image');assert.equal(detail.querySelector('[data-g-preview-original]').getAttribute('src'),'/thumb');
  const changed=template(root,markup('2'));changed.querySelector('[data-related-preview]').src='/healthy';assert.equal(patchAssetDetail(detail,changed),true);assert.equal(detail.querySelector('[data-related-preview]').hidden,false);assert.equal(detail.querySelector('.asset-related-placeholder').hidden,true,'A changed preview URL resets its earlier failure fallback');
});

test('Gallery hero error state and motion identity persist only for the same image revision',t=>{
  const{root}=surface(t);const markup=revision=>renderAssetDetail({type:'image',id:'one',visual:`<button><img src="/thumb" data-g-preview-asset="one" data-g-preview-thumbnail="/thumb" data-g-preview-original="/original" data-g-preview-revision="${revision}"><span class="gallery-image-error" hidden>Unavailable</span></button>`,content:'Metadata'});
  root.innerHTML=markup('1');const detail=root.firstElementChild,hero=detail.querySelector('img[data-g-preview-original]'),fallback=hero.nextElementSibling;hero.hidden=true;hero.classList.add('asset-motion-destination');fallback.hidden=false;
  assert.equal(patchAssetDetail(detail,template(root,markup('1'))),true);assert.equal(detail.querySelector('[data-g-preview-original]'),hero);assert.equal(hero.classList.contains('asset-motion-destination'),true);assert.equal(hero.hidden,true);assert.equal(fallback.hidden,false);
  assert.equal(patchAssetDetail(detail,template(root,markup('2'))),true);assert.notEqual(detail.querySelector('[data-g-preview-original]'),hero);assert.equal(detail.querySelector('[data-g-preview-original]').hidden,false);assert.equal(detail.querySelector('.gallery-image-error').hidden,true);
});

test('inserted model metadata fields do not inherit another field expansion or focus',t=>{
  const{root}=surface(t);const metadata=(key,count='')=>`<details class="model-metadata-item"><summary>${key}${count?` <small>${count}</small>`:''}</summary><pre>Saved value</pre></details>`;
  root.innerHTML='<div class="asset-detail-content-body">'+metadata('alpha')+metadata('Training tags','2')+'</div>';const body=root.firstElementChild,alpha=body.firstElementChild,tags=body.lastElementChild;alpha.open=true;tags.open=true;alpha.querySelector('summary').focus();
  assert.equal(patchAssetDetailContent(body,template(root,'<div class="asset-detail-content-body">'+metadata('new')+metadata('alpha')+metadata('Training tags','3')+'</div>')),true);
  assert.equal(body.children[0].open,false);assert.equal(body.children[1],alpha);assert.equal(alpha.open,true);assert.equal(body.children[2],tags);assert.equal(tags.open,true);assert.equal(document.activeElement,alpha.querySelector('summary'));
});

test('Models keeps related image scroll and connected thumbnails across actual relation-index polls',async t=>{
  const f=surface(t);let revision=0;
  const models=[0,1].map(index=>({id:'model_'+index,name:'Local model '+index,file:'local-'+index+'.safetensors',group:'diffusion',kind:'Diffusion',family:'SDXL',availability:'available',sourceId:'source',hasPreview:true,hashStatus:'ready',metadataSummary:{}}));
  globalThis.fetch=async url=>{const parsed=new URL(url,'http://localhost');
    if(parsed.pathname==='/api/model-assets/sources'){
      assert.equal(parsed.searchParams.get('purpose'),'all');
      assert.equal(parsed.searchParams.get('scope'),null,'The standalone Models fixture uses the default complete-library scope');
      return Response.json({items:[{id:'source',name:'Models',status:'ready',path:'X:/Models',modelCount:2}]});
    }
    if(parsed.pathname==='/api/model-assets')return Response.json({items:models,total:2,facets:{groups:[{id:'diffusion',count:2}],familyGroups:[]}});
    const match=parsed.pathname.match(/^\/api\/(?:model-assets|models)\/(model_\d+)(\/related-images)?$/);
    if(match?.[2])return Response.json({items:Array.from({length:24},(_,n)=>({id:'image_'+n,file:'image-'+n+'.png',thumbnailUrl:'/api/gallery/images/image_'+n+'/thumbnail',confidence:'exact'})),total:24,relationIndex:{pending:revision?0:2},coverage:{indexedImages:24,metadataReadImages:revision?24:20}});
    if(match)return Response.json({...models.find(item=>item.id===match[1]),metadata:{caption:'Cached metadata'},hashStatus:'ready'});
    assert.fail('Unexpected Models request '+url);
  };
  const ui=createModels({openGallery(){}});f.root.innerHTML=ui.render();ui.mount(f.root);t.after(()=>ui.unmount());await until(()=>f.root.textContent.includes('Local model 1')).catch(error=>{throw new Error(error.message+' '+f.root.textContent);});
  await ui.open('model_0',{navigate:false});await until(()=>f.root.querySelectorAll('[data-m-action="related-image"]').length===24);
  const pane=f.root.querySelector('.asset-detail-related'),body=pane.querySelector('.asset-detail-related-content'),image=pane.querySelector('img[data-related-preview]');body.scrollTop=724;revision=1;await f.timer(2000);
  assert.equal(f.root.querySelector('.asset-detail-related'),pane);assert.equal(pane.querySelector('.asset-detail-related-content'),body);assert.equal(pane.querySelector('img[data-related-preview]'),image);assert.equal(body.scrollTop,724);assert.match(pane.textContent,/24 of 24/);
  await ui.open('model_1',{navigate:false});assert.notEqual(f.root.querySelector('.asset-detail-related'),pane);assert.equal(f.root.querySelector('.asset-detail-related-content').scrollTop,0,'Opening another model starts a fresh related panel');
});

test('Gallery keeps related model scroll across actual async hydration and metadata preparation',async t=>{
  const f=surface(t);let revision=0,release;const held=new Promise(resolve=>{release=resolve;});
  const items=[0,1].map(index=>({id:'image_'+index,file:'image-'+index+'.png',sourceId:'source',sourceName:'Images',format:'png',availability:'available',thumbnailUrl:'/api/gallery/images/image_'+index+'/thumbnail',summary:{width:512,height:768,checkedAt:'before'}}));
  const relations=Array.from({length:9},(_,n)=>({reference:{kind:'lora',name:'Style '+n},candidates:[{id:'model_'+n,name:'Style '+n,confidence:'exact'}],status:'matched'}));
  const detail=id=>({...items.find(item=>item.id===id),width:512,height:768,metadata:{status:'available',positive:revision?'Prepared prompt':'Original prompt',parameters:[],references:[]},originalMetadata:{status:'available',positive:revision?'Prepared prompt':'Original prompt',parameters:[],references:[]},relations,generationReferences:[],collections:[]});
  globalThis.fetch=async url=>{const parsed=new URL(url,'http://localhost');
    if(parsed.pathname==='/api/gallery/sources')return Response.json({items:[{id:'source',name:'Images',status:'ready',count:2,watchEnabled:true}]});
    if(parsed.pathname==='/api/gallery/collections')return Response.json({items:[]});
    if(parsed.pathname==='/api/gallery/images')return Response.json({items,total:2,folders:[],favorites:0});
    const model=parsed.pathname.match(/^\/api\/models\/(model_\d+)$/);if(model){await held;return Response.json({id:model[1],displayName:'Hydrated '+model[1],file:model[1]+'.safetensors',hasPreview:true,availability:'available'});}
    const image=parsed.pathname.match(/^\/api\/gallery\/images\/(image_\d+)$/);if(image)return Response.json(detail(image[1]));
    assert.fail('Unexpected Gallery request '+url);
  };
  const ui=createGallery({openModel(){}});f.root.innerHTML=ui.render();ui.mount(f.root);t.after(()=>ui.unmount());await until(()=>f.root.querySelectorAll('[data-g-card]').length===2).catch(error=>{throw new Error(error.message+' '+f.root.textContent);});await ui.open('image_0',{navigate:false});
  const pane=f.root.querySelector('.asset-detail-related'),body=pane.querySelector('.asset-detail-related-content'),card=pane.querySelector('.asset-related-card');body.scrollTop=655;release();await until(()=>pane.textContent.includes('Hydrated model_8')).catch(error=>{throw new Error(error.message+' ROOT '+f.root.textContent+' PANE '+pane.textContent);});
  assert.equal(f.root.querySelector('.asset-detail-related'),pane);assert.equal(pane.querySelector('.asset-detail-related-content'),body);assert.equal(pane.querySelector('.asset-related-card'),card);assert.equal(body.scrollTop,655);
  const image=pane.querySelector('img[data-related-preview]');revision=1;items[0].summary.checkedAt='after';await f.timer(3000);await until(()=>f.root.textContent.includes('Prepared prompt')).catch(error=>{throw new Error(error.message+' '+f.root.textContent);});
  assert.equal(f.root.querySelector('.asset-detail-related'),pane);assert.equal(pane.querySelector('img[data-related-preview]'),image);assert.equal(body.scrollTop,655);
  await ui.open('image_1',{navigate:false});assert.notEqual(f.root.querySelector('.asset-detail-related'),pane);assert.equal(f.root.querySelector('.asset-detail-related-content').scrollTop,0);
});
