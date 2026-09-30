import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { initializeMotionPreference, isMotionReduced, setMotionReduced } from '../src/motion.js';

function fixture(t,saved){
  const dom=new JSDOM('<!doctype html><body></body>');t.after(()=>dom.window.close());
  const values=new Map(saved===undefined?[]:[['awiw.reduce-motion',saved]]),writes=[];
  const storage={getItem:key=>values.get(key)??null,setItem(key,value){values.set(key,value);writes.push([key,value]);}};
  const previous=Object.getOwnPropertyDescriptor(globalThis,'matchMedia');
  Object.defineProperty(globalThis,'matchMedia',{configurable:true,value:()=>({matches:true})});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'matchMedia',previous);else delete globalThis.matchMedia;});
  return{doc:dom.window.document,storage,writes,values};
}

test('saved false explicitly enables full motion even when the system requests reduced motion',t=>{
  const f=fixture(t,'false');assert.equal(initializeMotionPreference(f),false);
  assert.equal(f.doc.documentElement.dataset.motion,'full');assert.equal(f.doc.body.classList.contains('reduce-motion'),false);
  assert.equal(isMotionReduced(f.doc),false);assert.equal(f.writes.length,0);
});

test('saved true restores both app motion signals on reload',t=>{
  const f=fixture(t,'true');assert.equal(initializeMotionPreference(f),true);
  assert.equal(f.doc.documentElement.dataset.motion,'reduced');assert.equal(f.doc.body.classList.contains('reduce-motion'),true);
  assert.equal(isMotionReduced(f.doc),true);assert.equal(f.writes.length,0);
});

test('no saved value starts with the unchecked full-motion default',t=>{
  const f=fixture(t);initializeMotionPreference(f);assert.equal(isMotionReduced(f.doc),false);
  assert.equal(f.doc.documentElement.dataset.motion,'full');assert.equal(f.values.has('awiw.reduce-motion'),false);
});

test('checkbox toggles apply immediately and preserve the existing storage key across reload',t=>{
  const f=fixture(t,'false');initializeMotionPreference(f);
  for(const reduced of [true,false,true]){
    assert.equal(setMotionReduced(reduced,f),true);
    assert.equal(f.doc.documentElement.dataset.motion,reduced?'reduced':'full');
    assert.equal(f.doc.body.classList.contains('reduce-motion'),reduced);assert.equal(isMotionReduced(f.doc),reduced);
    assert.equal(f.values.get('awiw.reduce-motion'),String(reduced));
  }
  f.doc.body.classList.remove('reduce-motion');delete f.doc.documentElement.dataset.motion;
  initializeMotionPreference(f);assert.equal(isMotionReduced(f.doc),true);
  assert.deepEqual(f.writes,[['awiw.reduce-motion','true'],['awiw.reduce-motion','false'],['awiw.reduce-motion','true']]);
});

test('unavailable storage reads keep full motion and unavailable writes still update the current UI',t=>{
  const f=fixture(t),storage={getItem(){throw new Error('Blocked');},setItem(){throw new Error('Quota');}};
  f.doc.body.classList.add('reduce-motion');f.doc.documentElement.dataset.motion='reduced';
  assert.equal(initializeMotionPreference({doc:f.doc,storage}),false);assert.equal(isMotionReduced(f.doc),false);
  assert.equal(setMotionReduced(true,{doc:f.doc,storage}),false);assert.equal(isMotionReduced(f.doc),true);
  assert.equal(f.doc.body.classList.contains('reduce-motion'),true);
  assert.equal(setMotionReduced(false,{doc:f.doc,storage:null}),false);assert.equal(f.doc.documentElement.dataset.motion,'full');
});

test('a blocked global localStorage getter cannot prevent motion initialization or toggling',t=>{
  const f=fixture(t),previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new Error('SecurityError');}});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;});
  assert.equal(initializeMotionPreference({doc:f.doc}),false);assert.equal(f.doc.documentElement.dataset.motion,'full');
  assert.equal(setMotionReduced(true,{doc:f.doc}),false);assert.equal(isMotionReduced(f.doc),true);
});

test('motion query supports existing body-class callers without consulting system preference',t=>{
  const f=fixture(t);assert.equal(isMotionReduced(f.doc),false);
  f.doc.body.classList.add('reduce-motion');assert.equal(isMotionReduced(f.doc),true);
  f.doc.documentElement.dataset.motion='full';assert.equal(isMotionReduced(f.doc),false);
  assert.equal(isMotionReduced(null),false);
});
