import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createGalleryPreviewLoader} from '../src/gallery-preview.js';

function fixture(options={}){
 const probes=[];let root={nodes:[],querySelectorAll(){return this.nodes;}};
 const dataKey=name=>name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase());
 function element(){
  let source='';const attributes=new Map();
  return{dataset:{},sourceAssignments:0,hidden:false,alt:'',naturalWidth:1024,naturalHeight:1536,get src(){return source;},set src(value){source=value;this.sourceAssignments++;},
   getAttributeNames(){return['src',...Object.keys(this.dataset).map(name=>'data-'+name.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase())),...attributes.keys()];},
   getAttribute(name){return name==='src'?source:name.startsWith('data-')?this.dataset[dataKey(name)]??null:attributes.get(name)??null;},
   setAttribute(name,value){if(name==='src')this.src=value;else if(name.startsWith('data-'))this.dataset[dataKey(name)]=value;else attributes.set(name,value);},
   removeAttribute(name){if(name==='src')source='';else if(name.startsWith('data-'))delete this.dataset[dataKey(name)];else attributes.delete(name);},
   remove(){const index=root?.nodes.indexOf(this)??-1;if(index>=0)root.nodes.splice(index,1);},
   replaceWith(value){const index=root.nodes.indexOf(this);assert.ok(index>=0);root.nodes.splice(index,1,value);},parentElement:{querySelector:()=>null}};
 }
 const loader=createGalleryPreviewLoader({getRoot:()=>root,createImage:()=>{
  let decode;const probe=Object.assign(element(),{onload:null,onerror:null,decoding:'',decode:()=>new Promise(resolve=>decode=resolve),decoded(){decode();}});
  probes.push(probe);return probe;
 },...options});
 const image=(id='one',revision='a')=>Object.assign(element(),{dataset:{gPreviewAsset:id,gPreviewThumbnail:'/thumb/'+id+'?v='+revision,gPreviewOriginal:'/original/'+id+'?v='+revision},src:'/thumb/'+id+'?v='+revision});
 return{loader,probes,image,get root(){return root;},setRoot(value){root=value;}};
}

test('Gallery keeps the cached thumbnail visible until the full original has loaded and decoded',async()=>{
 const f=fixture(),image=f.image();f.root.nodes=[image];f.loader.sync();assert.equal(f.probes.length,1);assert.equal(image.src,'/thumb/one?v=a');
 f.probes[0].onload();await tick();assert.equal(image.src,'/thumb/one?v=a','Receiving original bytes is not enough while decoding is still pending');
 f.probes[0].decoded();await tick();const displayed=f.root.nodes[0];assert.equal(displayed,f.probes[0]);assert.equal(displayed.src,'/original/one?v=a');assert.equal(displayed.dataset.gPreviewReady,displayed.src);assert.equal(displayed.hidden,false);
 assert.equal(displayed.sourceAssignments,1,'The decoded image itself is promoted without assigning the uncached original URL again');assert.equal(image.src,'/thumb/one?v=a');
 f.loader.sync();assert.equal(f.probes.length,1,'A ready full-resolution image is retained');f.loader.dispose();
});

async function finish(f,index=f.probes.length-1){f.probes[index].onload();await tick();f.probes[index].decoded();await tick();return f.probes[index];}
function replaceRoot(f,...nodes){const next={nodes,querySelectorAll(){return this.nodes;}};f.setRoot(next);return next;}

test('Gallery restores a decoded original after leaving for a model without fetching or decoding it again',async()=>{
 const f=fixture();f.root.nodes=[f.image()];f.loader.sync();const displayed=await finish(f),previous=f.root;
 f.loader.dispose({retainReady:true});assert.equal(previous.nodes.length,0,'A saved original is detached from its old workspace');
 f.loader.dispose({retainReady:true});
 const returned=replaceRoot(f,f.image());f.loader.sync();assert.equal(returned.nodes[0],displayed);assert.equal(f.probes.length,1);assert.equal(displayed.sourceAssignments,1);assert.equal(displayed.src,'/original/one?v=a');
 f.loader.dispose();
});

test('Gallery retains a ready original before replacing the detail DOM and reuses it on return',async()=>{
 const f=fixture();f.root.nodes=[f.image()];f.loader.sync();const displayed=await finish(f);
 f.loader.retain();replaceRoot(f,f.image('two'));f.loader.sync();await finish(f);
 replaceRoot(f,f.image());f.loader.sync();assert.equal(f.root.nodes[0],displayed);assert.equal(f.probes.length,2);assert.equal(displayed.sourceAssignments,1);f.loader.dispose();
});

test('retained disposal cancels incomplete decoding and never stores its late result',async()=>{
 const f=fixture();f.root.nodes=[f.image()];f.loader.sync();f.probes[0].onload();await tick();
 f.loader.dispose({retainReady:true});f.probes[0].decoded();await tick();
 replaceRoot(f,f.image());f.loader.sync();assert.equal(f.probes.length,2);assert.equal(f.root.nodes[0].src,'/thumb/one?v=a');assert.equal(f.probes[0].src,'');f.loader.dispose();
});

test('ready original cache invalidates a changed file revision even while its old thumbnail URL remains',async()=>{
 const f=fixture(),first=f.image();first.dataset.gPreviewRevision='["old",100]';f.root.nodes=[first];f.loader.sync();const displayed=await finish(f);f.loader.dispose({retainReady:true});
 const revised=f.image();revised.dataset.gPreviewRevision='["new",200]';replaceRoot(f,revised);f.loader.sync();assert.equal(f.probes.length,2);assert.notEqual(f.root.nodes[0],displayed);assert.equal(f.root.nodes[0].src,'/thumb/one?v=a');f.loader.dispose();
});

test('ready original cache evicts old assets at the configured image limit',async()=>{
 const f=fixture({maxReadyImages:2});
 for(const id of ['one','two','three']){replaceRoot(f,f.image(id));f.loader.sync();await finish(f);f.loader.dispose({retainReady:true});}
 replaceRoot(f,f.image('two'));f.loader.sync();assert.equal(f.probes.length,3,'A recently viewed asset remains reusable');assert.equal(f.root.nodes[0],f.probes[1]);f.loader.dispose({retainReady:true});
 replaceRoot(f,f.image('one'));f.loader.sync();assert.equal(f.probes.length,4,'The least recent asset must be reloaded');f.loader.dispose();
});

test('ready original cache respects its decoded pixel budget and does not clear visible images on eviction',async()=>{
 const f=fixture({maxReadyImages:2,maxReadyPixels:2_000_000});f.root.nodes=[f.image()];f.loader.sync();const first=await finish(f);
 f.root.nodes.push(f.image('two'));f.loader.sync();const second=await finish(f);assert.equal(first.src,'/original/one?v=a','Eviction does not strip a visible original');assert.equal(f.root.nodes[0],first);
 f.loader.dispose({retainReady:true});replaceRoot(f,f.image('two'));f.loader.sync();assert.equal(f.root.nodes[0],second);assert.equal(f.probes.length,2);
 f.loader.dispose({retainReady:true});replaceRoot(f,f.image());f.loader.sync();assert.equal(f.probes.length,3,'Only one of these decoded images fits the pixel budget');f.loader.dispose();
});

test('oversized decoded images stay visible but are not retained after leaving the workspace',async()=>{
 const f=fixture({maxReadyPixels:1_000_000});f.root.nodes=[f.image()];f.loader.sync();const displayed=await finish(f);assert.equal(f.root.nodes[0],displayed);
 f.loader.dispose({retainReady:true});replaceRoot(f,f.image());f.loader.sync();assert.equal(f.probes.length,2);f.loader.dispose();
});

test('explicit invalidation and final disposal prevent reuse of a removed image',async()=>{
 const f=fixture();f.root.nodes=[f.image()];f.loader.sync();await finish(f);f.loader.dispose({retainReady:true});f.loader.invalidate('one');
 replaceRoot(f,f.image());f.loader.sync();assert.equal(f.probes.length,2);await finish(f);f.loader.dispose();
 replaceRoot(f,f.image());f.loader.sync();assert.equal(f.probes.length,3);f.loader.dispose();
});

test('invalidating a visible ready image prevents retain or unmount from caching it again',async()=>{
 const f=fixture();f.root.nodes=[f.image()];f.loader.sync();const displayed=await finish(f);
 f.loader.invalidate('one');f.loader.retain();f.loader.dispose({retainReady:true});assert.equal(displayed.src,'/original/one?v=a','Invalidation does not strip the current screen before its replacement');
 replaceRoot(f,f.image());f.loader.sync();assert.equal(f.probes.length,2);assert.notEqual(f.root.nodes[0],displayed);f.loader.dispose();
});

test('Gallery retains its thumbnail when fetching or decoding the original fails',async()=>{
 const f=fixture(),image=f.image();f.root.nodes=[image];f.loader.sync();f.probes[0].onerror();await tick();assert.equal(image.src,'/thumb/one?v=a');assert.equal(image.hidden,false);
 f.loader.sync();f.probes[1].decode=async()=>{throw new Error('Unsupported image');};f.probes[1].onload();await tick();assert.equal(image.src,'/thumb/one?v=a');assert.equal(image.hidden,false);f.loader.dispose();
});

test('Gallery cancels discarded originals and ignores a late decode after navigating to another asset',async()=>{
 const f=fixture(),first=f.image();f.root.nodes=[first];f.loader.sync();f.probes[0].onload();await tick();
 const next=f.image('two');f.root.nodes=[next];f.loader.sync();assert.equal(f.probes[0].src,'');assert.equal(f.probes.length,2);
 f.probes[0].decoded();await tick();assert.equal(next.src,'/thumb/two?v=a');assert.equal(first.src,'/thumb/one?v=a');
 f.probes[1].onload();await tick();f.probes[1].decoded();await tick();assert.equal(f.root.nodes[0],f.probes[1]);assert.equal(f.root.nodes[0].src,'/original/two?v=a');f.loader.dispose();
});

test('Gallery preserves the actual image node through metadata and related-card hydration',async()=>{
 const f=fixture(),image=f.image();f.root.nodes=[image];f.loader.sync();
 const next={nodes:[f.image()],querySelectorAll(){return this.nodes;}};next.nodes[0].replaceWith=value=>next.nodes.splice(0,1,value);
 f.loader.preserve(f.root,next);assert.equal(next.nodes[0],image);f.setRoot(next);f.loader.sync();assert.equal(f.probes.length,1,'Hydration shares the in-flight original');
 f.probes[0].onload();await tick();f.probes[0].decoded();await tick();
 const hydrated={nodes:[f.image()],querySelectorAll(){return this.nodes;}};hydrated.nodes[0].replaceWith=value=>hydrated.nodes.splice(0,1,value);
 f.loader.preserve(next,hydrated);f.setRoot(hydrated);f.loader.sync();assert.equal(hydrated.nodes[0],f.probes[0]);assert.equal(hydrated.nodes[0].src,'/original/one?v=a');assert.equal(f.probes.length,1);assert.equal(f.probes[0].sourceAssignments,1);f.loader.dispose();
});

test('Gallery treats a changed thumbnail revision as a new original and guards unmount completion',async()=>{
 const f=fixture(),image=f.image();f.root.nodes=[image];f.loader.sync();f.probes[0].onload();await tick();
 const replacement=f.image('one','b');f.root.nodes=[replacement];f.loader.sync();f.probes[0].decoded();await tick();assert.equal(replacement.src,'/thumb/one?v=b');
 f.probes[1].onload();await tick();f.loader.dispose();f.probes[1].decoded();await tick();assert.equal(replacement.src,'/thumb/one?v=b');assert.equal(f.probes[1].src,'');
});

test('a preserved comparison image relinquishes the current hero marker',()=>{
 const f=fixture(),first=f.image();let hero=true;first.toggleAttribute=(name,value)=>{if(name==='data-asset-image')hero=value;};f.root.nodes=[first];
 const comparison=f.image();comparison.alt='Comparison image';comparison.hasAttribute=()=>false;const next={nodes:[comparison],querySelectorAll(){return this.nodes;}};comparison.replaceWith=value=>next.nodes.splice(0,1,value);
 f.loader.preserve(f.root,next);assert.equal(hero,false,'The animation must target the newly selected image, not the pinned comparison');assert.equal(next.nodes[0],first);assert.equal(first.alt,'Comparison image');f.loader.dispose();
});

test('duplicate visible instances never steal an already-promoted original node from one another',async()=>{
 const f=fixture();f.root.nodes=[f.image(),f.image()];f.loader.sync();assert.equal(f.probes.length,1);
 f.probes[0].onload();await tick();f.probes[0].decoded();await tick();assert.equal(f.root.nodes[0],f.probes[0]);assert.equal(f.root.nodes[1].src,'/thumb/one?v=a');assert.equal(f.probes.length,2);
 f.probes[1].onload();await tick();f.probes[1].decoded();await tick();assert.equal(f.root.nodes[0],f.probes[0]);assert.equal(f.root.nodes[1],f.probes[1]);assert.ok(f.probes.every(probe=>probe.sourceAssignments===1));f.loader.dispose();
});
