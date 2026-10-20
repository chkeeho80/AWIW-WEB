import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {createAssetDetailMotion,renderAssetDetail,patchAssetDetail} from '../src/asset-detail.js';
import {patchAssetMedia} from '../src/asset-dom.js';

const styles=await readFile(new URL('../src/asset-detail.css',import.meta.url),'utf8');
const rect={left:210,top:100,width:500,height:300};
const thumbnailRect={left:45,top:240,width:180,height:120};
const videoVisual=()=>'<span data-asset-video-holder data-asset-media-key="one:detail" data-video-state="paused"><span>Video</span><img class="asset-video-poster" src="/poster.webp"><video data-asset-video="detail" controls src="/clip.mp4"></video><button data-video-play>Play</button></span>';
const markup=(type,id='one')=>renderAssetDetail({type,id,title:id,visual:type==='video'?videoVisual():'<button><img data-asset-image src="/poster.webp"></button>',content:'Metadata'});

function setup(t,{type='video',reduced=false,unsupported=false,throws=false}={}){
  const dom=new JSDOM('<!doctype html><html><head><style>'+styles+'</style></head><body><main></main></body></html>',{url:'http://localhost/'});
  const keys=['document','window','requestAnimationFrame','matchMedia'],saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  const root=dom.window.document.querySelector('main'),frames=[],animations=[];
  globalThis.document=dom.window.document;
  let scrollX=0,scrollY=400;
  globalThis.window={get scrollX(){return scrollX;},get scrollY(){return scrollY;},scrollTo(value){scrollX=value.left??scrollX;scrollY=value.top??scrollY;}};
  globalThis.requestAnimationFrame=callback=>frames.push(callback);
  globalThis.matchMedia=()=>({matches:reduced});document.documentElement.dataset.motion=reduced?'reduced':'full';
  if(!unsupported)dom.window.HTMLImageElement.prototype.animate=function(keyframes,timing){
    if(throws)throw new Error('Animation unavailable');
    let resolve,reject;const finished=new Promise((done,fail)=>{resolve=done;reject=fail;});
    const animation={keyframes,timing,finished,finish:resolve,fail:reject,cancel(){this.canceled=true;reject(new Error('Canceled'));}};
    animations.push(animation);return animation;
  };
  Object.defineProperties(dom.window.HTMLImageElement.prototype,{naturalWidth:{get:()=>640},naturalHeight:{get:()=>360}});
  dom.window.HTMLElement.prototype.getBoundingClientRect=function(){return this.closest('[data-asset-detail]')?rect:thumbnailRect;};
  const cardMarkup='<button data-g-action="inspect" data-value="one">'+(type==='video'?videoVisual():'<img src="/poster.webp">')+'</button>';
  root.innerHTML='<div class="browser">'+cardMarkup+'</div>'+markup(type);
  const card=()=>root.querySelector('[data-g-action="inspect"]'),holder=()=>root.querySelector('[data-asset-hero] [data-asset-video-holder]'),hero=()=>root.querySelector('[data-asset-hero] img:not(.icon)');
  const motion=createAssetDetailMotion({getRoot:()=>root});
  t.after(()=>{motion.dispose();dom.window.close();for(const[key,value]of saved)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];});
  return{dom,root,motion,frames,animations,card,holder,hero,visibility:node=>dom.window.getComputedStyle(node).visibility,
    replaceDetail(id='one',{retainVideo=false,retainDetail=false}={}){
      const old=root.querySelector('[data-asset-detail]'),template=document.createElement('template');template.innerHTML=markup(type,id);
      const next=template.content.firstElementChild;
      if(retainDetail)assert.equal(patchAssetDetail(old,next),true);else if(retainVideo)assert.equal(patchAssetMedia(old,next),true);else old.replaceWith(next);
      motion.sync();return root.querySelector('[data-asset-detail]');
    },
    clear(){root.querySelector('[data-asset-detail]')?.remove();},
  };
}

test('video flight owns the whole destination before its first frame and after async detail redraws',async t=>{
  const s=setup(t);assert.equal(s.hero().hasAttribute('data-asset-image'),false);
  s.motion.capture(s.card());s.motion.enter();
  const original=s.holder();assert.equal(s.visibility(original),'hidden');assert.equal(s.visibility(original.querySelector('video')),'hidden');
  const entered=s.frames.shift()();assert.equal(s.animations.length,1);
  s.replaceDetail();assert.notEqual(s.holder(),original);assert.equal(s.visibility(original),'visible');
  assert.equal(s.visibility(s.holder()),'hidden','Metadata redraws retain exclusive clone ownership');
  assert.equal(s.visibility(s.holder().querySelector('[data-video-play]')),'hidden');
  s.animations[0].finish();await entered;
  assert.equal(s.visibility(s.holder()),'visible');assert.equal(document.querySelector('.asset-motion-image'),null);
  assert.equal(s.root.classList.contains('asset-motion-entering'),false);
});

test('preserved video ancestry keeps its player identity, source and playback position through motion',async t=>{
  const s=setup(t),holder=s.holder(),player=holder.querySelector('video'),calls=[];
  const ancestry=[];for(let node=player.parentElement;node&&node!==s.root;node=node.parentElement)ancestry.push(node);
  player.currentTime=6.75;player.pause=()=>calls.push('pause');player.load=()=>calls.push('load');player.play=()=>calls.push('play');
  s.motion.capture(s.card());s.motion.enter();const entered=s.frames.shift()();
  s.replaceDetail('one',{retainVideo:true});
  assert.equal(s.holder(),holder);assert.equal(s.holder().querySelector('video'),player);assert.equal(s.visibility(holder),'hidden');
  let parent=player.parentElement;for(const node of ancestry){assert.equal(parent,node);parent=parent.parentElement;}
  s.animations[0].finish();await entered;
  assert.equal(player.currentTime,6.75);assert.equal(player.getAttribute('src'),'/clip.mp4');assert.equal(player.controls,true);assert.deepEqual(calls,[]);
});

test('image flight keeps contain geometry and reveals its image when complete',async t=>{
  const s=setup(t,{type:'image'});s.motion.capture(s.card());s.motion.enter();assert.equal(s.visibility(s.hero()),'hidden');
  const entered=s.frames.shift()(),animation=s.animations[0];
  assert.equal(animation.timing.duration,360);assert.deepEqual(animation.keyframes[0],{left:'45px',top:'240px',width:'180px',height:'120px',borderRadius:'7px',opacity:1});
  assert.equal(animation.keyframes[1].height,'281.25px');assert.equal(animation.keyframes[1].top,'109.375px');
  animation.finish();await entered;assert.equal(s.visibility(s.hero()),'visible');
});

test('an asynchronously decoded image inherits the mask and is revealed without another owner redraw',async t=>{
  const s=setup(t,{type:'image'});s.motion.capture(s.card());s.motion.enter();const entered=s.frames.shift()();
  const current=s.hero(),decoded=current.cloneNode(true);decoded.src='/original.png';current.replaceWith(decoded);
  assert.equal(s.visibility(decoded),'hidden');
  s.animations[0].finish();await entered;
  assert.equal(s.visibility(decoded),'visible');assert.equal(decoded.classList.contains('asset-motion-destination'),false);
});

test('same-asset image hydration keeps the connected destination hidden until its flight finishes',async t=>{
  const s=setup(t,{type:'image'});s.motion.capture(s.card());s.motion.enter();const entered=s.frames.shift()();
  const hero=s.hero();s.replaceDetail('one',{retainDetail:true});
  assert.equal(s.hero(),hero);assert.equal(hero.classList.contains('asset-motion-destination'),true);assert.equal(s.visibility(hero),'hidden');
  s.animations[0].finish();await entered;assert.equal(s.visibility(hero),'visible');assert.equal(hero.classList.contains('asset-motion-destination'),false);
});

for(const options of [{reduced:true},{unsupported:true},{}])test(`detail without a usable flight leaves the destination visible (${JSON.stringify(options)})`,async t=>{
  const s=setup(t,options);if(options.reduced||options.unsupported)s.motion.capture(s.card());s.motion.enter();
  assert.equal(s.visibility(s.holder()),'visible');await s.frames.shift()();
  assert.equal(s.animations.length,0);assert.equal(document.querySelector('.asset-motion-image'),null);
});

for(const throws of [true,false])test(`failed video animation reveals every destination layer (${throws?'animate throws':'finished rejects'})`,async t=>{
  const s=setup(t,{throws});s.motion.capture(s.card());s.motion.enter();const entered=s.frames.shift()();
  if(!throws)s.animations[0].fail(new Error('Animation failed'));await entered;
  assert.equal(s.visibility(s.holder()),'visible');assert.equal(document.querySelector('.asset-motion-image'),null);
  assert.equal(s.root.classList.contains('asset-motion-entering'),false);
});

test('an old canceled animation cannot reveal or remove the classes of a newer transition',async t=>{
  const s=setup(t);s.motion.capture(s.card());s.motion.enter();const old=s.frames.shift()();
  s.replaceDetail('two');s.motion.capture(s.card());s.motion.enter();await old;
  assert.equal(s.animations[0].canceled,true);assert.equal(s.visibility(s.holder()),'hidden');assert.equal(s.root.classList.contains('asset-motion-entering'),true);
  const entered=s.frames.shift()();s.animations[1].finish();await entered;assert.equal(s.visibility(s.holder()),'visible');
});

test('cancel before first frame and unmount during animation always reveal video',async t=>{
  const s=setup(t);s.motion.capture(s.card());s.motion.enter();s.motion.dispose();await s.frames.shift()();
  assert.equal(s.visibility(s.holder()),'visible');assert.equal(s.animations.length,0);
  s.motion.capture(s.card());s.motion.enter();const entered=s.frames.shift()();s.motion.dispose();await entered;
  assert.equal(s.visibility(s.holder()),'visible');assert.equal(document.querySelector('.asset-motion-image'),null);
});

test('closing flies back to the current list card, restores focus and reveals the entire card visual',async t=>{
  const s=setup(t);s.motion.capture(s.card());s.motion.enter();const entered=s.frames.shift()();s.animations[0].finish();await entered;
  const oldCard=s.card();
  const leaving=s.motion.leave(()=>{s.clear();oldCard.outerHTML=oldCard.outerHTML;s.motion.sync();});await Promise.resolve();
  const current=s.card(),holder=current.querySelector('[data-asset-video-holder]');
  assert.notEqual(current,oldCard);assert.equal(s.animations[1].timing.duration,260);assert.equal(s.visibility(holder),'hidden');assert.equal(window.scrollY,400);
  s.animations[1].finish();await leaving;
  assert.equal(s.visibility(holder),'visible');assert.equal(document.activeElement,current);assert.equal(document.querySelector('.asset-motion-image'),null);
  assert.equal(s.root.classList.contains('asset-motion-leaving'),false);
});

test('a canceled close update cannot run a reverse animation behind an existing detail',async t=>{
  const s=setup(t);s.motion.capture(s.card());s.motion.enter();const entered=s.frames.shift()();s.animations[0].finish();await entered;
  await s.motion.leave(()=>{});assert.equal(s.animations.length,1);assert.equal(window.scrollY,0);assert.equal(s.visibility(s.holder()),'visible');
});

test('changing the visible motion setting while a flight runs reveals the destination',async t=>{
  const s=setup(t);s.motion.capture(s.card());s.motion.enter();const entered=s.frames.shift()();
  document.documentElement.dataset.motion='reduced';s.motion.sync();await entered;
  assert.equal(s.animations[0].canceled,true);assert.equal(s.visibility(s.holder()),'visible');assert.equal(document.querySelector('.asset-motion-image'),null);
});
