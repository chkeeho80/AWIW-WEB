import test from 'node:test';
import assert from 'node:assert/strict';
import {createGalleryComparison} from '../src/gallery-comparison.js';

function surface({position='50',ratio='1.5',width=900,height=600,left=100,hasInput=true}={}){
 const listeners=new Map(),attributes=new Map(),captured=new Set(),properties=new Map();
 const viewport={bounds:{width,height},getBoundingClientRect(){return this.bounds;}};
 const input={value:position,focusCalls:[],captures:[],releases:[],
  addEventListener(type,handler){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(handler);},
  removeEventListener(type,handler){listeners.get(type)?.delete(handler);},
  setAttribute(name,value){attributes.set(name,value);},
  focus(options){this.focusCalls.push(options);},
  setPointerCapture(id){captured.add(id);this.captures.push(id);},
  hasPointerCapture(id){return captured.has(id);},
  releasePointerCapture(id){captured.delete(id);this.releases.push(id);},
  emit(type,values={}){const event={pointerId:1,button:0,isPrimary:true,clientX:left,prevented:false,preventDefault(){this.prevented=true;},...values};for(const handler of [...listeners.get(type)||[]])handler(event);return event;},
 };
 const images=[{src:'/first/original'},{src:'/second/original'}];
 const stage={dataset:{gCompareRatio:ratio},parentElement:viewport,images,
  style:{setProperty(name,value){properties.set(name,value);}},
  querySelector(selector){assert.equal(selector,'[data-g-compare-position]');return hasInput?input:null;},
  getBoundingClientRect(){return{left,width:Number.parseFloat(this.style.width)||width,height:Number.parseFloat(this.style.height)||height};},
 };
 return{stage,input,viewport,attributes,captured,properties,listeners,images};
}

function fixture(options={}){
 let current=surface(options);const changes=[],observers=[];
 const root={querySelector(selector){assert.equal(selector,'[data-g-compare-stage]');return current?.stage||null;}};
 const controller=createGalleryComparison({getRoot:()=>root,onChange:value=>changes.push(value),valueText:value=>`Left image ${value} percent`,createResizeObserver:callback=>{
  const observer={targets:[],disconnected:false,observe(target){this.targets.push(target);},disconnect(){this.disconnected=true;},notify:callback};observers.push(observer);return observer;
 }});
 controller.sync();return{controller,changes,observers,get current(){return current;},replace(next){current=next;controller.sync();}};
}

test('comparison native range input updates the divider and accessible value without intercepting keyboard controls',()=>{
 const f=fixture(),{input,properties,attributes,listeners}=f.current;
 assert.equal(properties.get('--compare-position'),'50%');assert.equal(attributes.get('aria-valuetext'),'Left image 50 percent');
 assert.equal(listeners.has('keydown'),false,'Arrow, Home and End handling stays with the native range');
 for(const [value,expected]of [['51',51],['0',0],['100',100],['-4',0],['104',100],['invalid',50]]){
  input.value=value;input.emit('input');assert.equal(input.value,String(expected));assert.equal(properties.get('--compare-position'),`${expected}%`);assert.equal(attributes.get('aria-valuetext'),`Left image ${expected} percent`);assert.equal(f.changes.at(-1),expected);
 }
 f.controller.dispose();
});

test('comparison pointer dragging captures the active pointer and clamps movement beyond either edge',()=>{
 const f=fixture(),{input,stage,properties}=f.current,initialSize=[stage.style.width,stage.style.height];
 const down=input.emit('pointerdown',{pointerId:7,clientX:325});assert.equal(down.prevented,true);assert.deepEqual(input.captures,[7]);assert.deepEqual(input.focusCalls,[{preventScroll:true}]);assert.equal(input.value,'25');
 input.emit('pointermove',{pointerId:7,clientX:-500});assert.equal(input.value,'0');
 input.emit('pointermove',{pointerId:7,clientX:5000});assert.equal(input.value,'100');
 input.emit('pointerup',{pointerId:7,clientX:775});assert.equal(input.value,'75');assert.equal(properties.get('--compare-position'),'75%');assert.deepEqual(input.releases,[7]);
 assert.deepEqual([stage.style.width,stage.style.height],initialSize,'Moving the divider must not resize the image canvas');
 input.emit('pointermove',{pointerId:7,clientX:100});assert.equal(input.value,'75','Released pointers no longer drag');f.controller.dispose();
});

test('comparison ignores secondary pointers and buttons while keeping the original drag active',()=>{
 const f=fixture(),{input}=f.current;
 assert.equal(input.emit('pointerdown',{button:2,clientX:100}).prevented,false);
 assert.equal(input.emit('pointerdown',{isPrimary:false,pointerId:2,clientX:100}).prevented,false);assert.equal(input.value,'50');assert.deepEqual(input.captures,[]);
 input.emit('pointerdown',{pointerId:3,clientX:550});
 input.emit('pointerdown',{pointerId:4,clientX:100});input.emit('pointermove',{pointerId:4,clientX:100});input.emit('pointerup',{pointerId:4,clientX:100});input.emit('pointercancel',{pointerId:4});
 assert.equal(input.value,'50');assert.deepEqual(input.captures,[3]);assert.deepEqual(input.releases,[]);
 input.emit('pointermove',{pointerId:3,clientX:280});assert.equal(input.value,'20');input.emit('pointerup',{pointerId:3,clientX:280});assert.deepEqual(input.releases,[3]);f.controller.dispose();
});

test('comparison cancellation and lost capture stop dragging without jumping the divider',()=>{
 for(const end of ['pointercancel','lostpointercapture']){
  const f=fixture(),{input,captured}=f.current;input.emit('pointerdown',{pointerId:8,clientX:370});assert.equal(input.value,'30');
  if(end==='lostpointercapture')captured.delete(8);
  input.emit(end,{pointerId:8,clientX:9999});input.emit('pointermove',{pointerId:8,clientX:100});assert.equal(input.value,'30');assert.equal(input.hasPointerCapture(8),false);
  input.emit('pointerdown',{pointerId:9,clientX:640});assert.equal(input.value,'60','A new drag works after cancellation');f.controller.dispose();
 }
});

test('comparison canvas fits its viewport at one stable aspect ratio and reacts to resize',()=>{
 const f=fixture({ratio:'2',width:1000,height:300}),{stage,viewport,input}=f.current;
 assert.equal(stage.style.width,'600px');assert.equal(stage.style.height,'300px');assert.deepEqual(f.observers[0].targets,[viewport]);
 input.value='23';input.emit('input');viewport.bounds={width:400,height:500};f.observers[0].notify();assert.equal(stage.style.width,'400px');assert.equal(stage.style.height,'200px');assert.equal(input.value,'23');
 viewport.bounds={width:0,height:0};f.observers[0].notify();assert.equal(stage.style.width,'400px');assert.equal(stage.style.height,'200px','A temporarily hidden viewport does not collapse the comparison');f.controller.dispose();
});

test('comparison repeated sync preserves the active input, image nodes, drag and divider position',()=>{
 const f=fixture(),{input,stage,images}=f.current;input.emit('pointerdown',{pointerId:6,clientX:280});const changes=f.changes.length;
 f.controller.sync();f.controller.sync();assert.equal(f.current.stage,stage);assert.equal(f.current.input,input);assert.equal(f.current.stage.images,images);assert.equal(f.current.stage.images[0],images[0]);assert.equal(input.value,'20');assert.equal(f.changes.length,changes);assert.equal(f.observers.length,1);
 input.emit('pointermove',{pointerId:6,clientX:820});assert.equal(input.value,'80');assert.equal(f.changes.length,changes+1,'Repeated sync must not accumulate input listeners');assert.equal(input.hasPointerCapture(6),true);f.controller.dispose();
});

test('comparison replacement and disposal disconnect observers, listeners and pointer capture',()=>{
 const f=fixture(),first=f.current;first.input.emit('pointerdown',{pointerId:5,clientX:280});
 const next=surface({position:'65',ratio:'1',width:400,height:300});f.replace(next);assert.equal(f.observers[0].disconnected,true);assert.deepEqual(first.input.releases,[5]);assert.ok([...first.listeners.values()].every(handlers=>handlers.size===0));
 const changes=f.changes.length;first.input.value='9';first.input.emit('input');assert.equal(f.changes.length,changes);assert.equal(next.input.value,'65');
 next.input.emit('pointerdown',{pointerId:6,clientX:250});f.controller.dispose();assert.equal(f.observers[1].disconnected,true);assert.deepEqual(next.input.releases,[6]);assert.ok([...next.listeners.values()].every(handlers=>handlers.size===0));
 const disposedChanges=f.changes.length;next.input.emit('pointermove',{pointerId:6,clientX:100});f.observers[1].notify();assert.equal(f.changes.length,disposedChanges);assert.doesNotThrow(()=>f.controller.dispose());
 f.replace(null);f.replace(surface({hasInput:false}));assert.equal(f.observers.length,2,'An absent or incomplete comparison has no observer or listeners');
});
