import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssetDetailMotion} from '../src/asset-detail.js';

function setup(t,{reduced=false}={}){
  const names=['document','window','matchMedia','requestAnimationFrame'],saved=new Map(names.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  t.after(()=>{for(const[k,value]of saved)value?Object.defineProperty(globalThis,k,value):delete globalThis[k];});
  const frames=[],clones=[],animations=[],classes=new Set();let detail=true,id='one',focused=false;
  const classList={add:(...v)=>v.forEach(k=>classes.add(k)),remove:(...v)=>v.forEach(k=>classes.delete(k)),toggle:(k,v)=>v?classes.add(k):classes.delete(k),contains:()=>false};
  const photo=(src,rect)=>({tagName:'IMG',classList,src,currentSrc:src,naturalWidth:600,naturalHeight:900,getBoundingClientRect:()=>rect});
  const small=photo('/small',{left:60,top:250,width:180,height:240}),large=photo('/large',{left:220,top:150,width:450,height:600});
  const card={dataset:{mSelect:'one'},isConnected:true,querySelector:()=>small,closest(selector){return selector==='[data-asset-detail]'?null:this;},focus(){focused=true;}};
  const hero={querySelector:()=>large,closest:()=>null};
  const section={dataset:{get assetId(){return id;}},style:{setProperty(){}},getBoundingClientRect:()=>({top:120}),querySelector:()=>({focus(){}})};
  const root={classList,querySelector:s=>s==='[data-asset-detail]'?(detail?section:null):s==='[data-asset-hero]'?hero:null,querySelectorAll:()=>[card]};
  globalThis.window={scrollX:0,scrollY:400,scrollTo(value){this.scrollY=value.top;}};
  globalThis.matchMedia=()=>({matches:reduced});globalThis.requestAnimationFrame=fn=>frames.push(fn);
  globalThis.document={documentElement:{dataset:{motion:reduced?'reduced':'full'}},body:{classList,append:node=>clones.push(node)},createElement:()=>({style:{},setAttribute(){},remove(){this.removed=true;},animate(keyframes,timing){let finish;const finished=new Promise(resolve=>finish=resolve),animation={finished,keyframes,timing,finish,cancel:finish};animations.push(animation);return animation;}})};
  const motion=createAssetDetailMotion({getRoot:()=>root});
  return{motion,card,clones,animations,classes,frames,root,setId:value=>id=value,clear:()=>detail=false,focused:()=>focused};
}
test('A newer asset transition cancels the old image and unmount cleans up pending motion',async t=>{
  const s=setup(t);s.motion.capture(s.card);s.motion.enter();const first=s.frames.shift()();
  assert.equal(s.animations.length,1);assert.equal(s.animations[0].timing.duration,360);
  s.setId('two');s.motion.capture(s.card);s.motion.enter();await first;assert.equal(s.clones[0].removed,true);
  const second=s.frames.shift()();assert.equal(s.animations.length,2);s.motion.dispose();await second;
  assert.ok(s.clones.every(i=>i.removed));assert.equal(s.classes.has('asset-motion-entering'),false);
  s.motion.capture(s.card);s.motion.enter();s.motion.dispose();await s.frames.shift()();assert.equal(s.animations.length,2);
});
test('Reduced motion skips image flight but still restores the list, scroll and keyboard focus',async t=>{
  const s=setup(t,{reduced:true});s.motion.capture(s.card);s.motion.enter();await s.frames.shift()();
  assert.equal(s.animations.length,0);assert.equal(window.scrollY,0);
  await s.motion.leave(s.clear);assert.equal(window.scrollY,400);assert.equal(s.focused(),true);assert.equal(s.classes.has('asset-detail-active'),false);
});

test('an unchecked AWIW setting permits image motion despite the system reduced-motion preference',async t=>{
  const s=setup(t);globalThis.matchMedia=()=>({matches:true});s.motion.capture(s.card);s.motion.enter();
  const transition=s.frames.shift()();assert.equal(s.animations.length,1);
  s.animations[0].finish();await transition;s.motion.dispose();
});
