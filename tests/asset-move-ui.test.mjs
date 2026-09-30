import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {setImmediate as tick} from 'node:timers/promises';
import {createAssetMove} from '../src/asset-move.js';
import {bindAssetMoveDrag} from '../src/asset-operations.js';
import {setLocale} from '../src/i18n.js';

async function setup(t,{conflict=false,partial=false,destination}={}){
 const dom=new JSDOM('<button id="open">Move</button><main></main>',{url:'http://localhost/'}),keys=['document','fetch','AbortController'],saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 globalThis.document=dom.window.document;globalThis.AbortController=dom.window.AbortController;
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const calls=[],applied=[];setLocale('en');
 globalThis.fetch=async(url,options)=>{const parsed=new URL(url,'http://localhost/'),body=options.body?JSON.parse(options.body):null;calls.push({path:parsed.pathname,query:parsed.searchParams,body});
  if(parsed.pathname.endsWith('/destinations'))return Response.json({sources:[{id:'target',path:'C:/Registered',name:'Registered'}],sourceId:parsed.searchParams.get('sourceId')||'',relativePath:parsed.searchParams.get('relativePath')||'',folders:parsed.searchParams.get('relativePath')?[]:[{name:'Art',relativePath:'Art',path:'C:/Registered/Art'}]});
  if(parsed.pathname.endsWith('/review'))return conflict?Response.json({error:{message:'A file already exists at the destination.'}},{status:409}):Response.json({review:{id:'move',nonce:'nonce',items:body.items.map(item=>({...item,name:item.assetId,files:[{from:'C:/Old/a.png',to:'C:/Registered/Art/a.png'}]})),warnings:[]}});
  if(parsed.pathname.endsWith('/apply'))return Response.json({operation:{status:partial?'partial':'completed',error:partial?'b.png is locked':'',items:partial?[{assetId:'two',status:'failed',error:'b.png is locked'}]:[]},assets:[{kind:'image',id:'one'}]});
  assert.fail('Unexpected URL '+url);
 };
 const component=createAssetMove({onApplied:(assets,operation)=>applied.push({assets,operation})});document.getElementById('open').focus();await component.open([{kind:'image',id:'one',file:'a.png'},{kind:'image',id:'two',file:'b.png'}],destination);
 t.after(()=>{component.close();dom.window.close();for(const[k,v]of saved)v?Object.defineProperty(globalThis,k,v):delete globalThis[k];});
 const settle=async()=>{for(let n=0;n<10;n++)await tick();};
 const click=async(action,value)=>{document.querySelector('[data-move-action="'+action+'"]'+(value?'[data-value="'+value+'"]':'')).click();await settle();};
 const select=async value=>{const select=document.querySelector('[data-move-source]');select.value=value;select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await settle();};
 return{component,calls,applied,click,select,dom};
}

test('move picker browses registered subfolders and reviews before applying',async t=>{
 const x=await setup(t);assert.equal(document.querySelector('[data-move-action="review"]').disabled,true);await x.select('target');await x.click('folder','Art');
 assert.match(document.querySelector('.asset-move-location').textContent,/C:\/Registered\/Art/);assert.ok(x.calls.every(call=>!call.body));
 await x.click('review');assert.deepEqual(x.calls.at(-1).body,{items:[{kind:'image',assetId:'one'},{kind:'image',assetId:'two'}],destination:{sourceId:'target',relativePath:'Art'}});assert.equal(x.applied.length,0);
 assert.match(document.querySelector('.asset-delete-pending').textContent,/Existing files will never be overwritten/);await x.click('apply');assert.deepEqual(x.calls.at(-1).body,{reviewId:'move',nonce:'nonce'});assert.equal(x.applied.length,1);assert.equal(document.querySelector('dialog'),null);
});

test('dropped destination opens a review but cancel never submits an apply',async t=>{
 const x=await setup(t,{destination:{sourceId:'target',relativePath:'Art'}});assert.equal(x.calls.length,2);assert.equal(x.calls.at(-1).path,'/api/asset-moves/review');assert.ok(document.querySelector('[data-move-action="apply"]'));await x.click('close');assert.equal(x.calls.length,2);assert.equal(x.applied.length,0);
});

test('name collision blocks final move and lets the user choose another folder',async t=>{
 const x=await setup(t,{conflict:true});await x.select('target');await x.click('review');assert.match(document.querySelector('[role="alert"]').textContent,/already exists/);assert.equal(document.querySelector('[data-move-action="apply"]'),null);assert.ok(document.querySelector('[data-move-source]'));assert.equal(x.applied.length,0);
});

test('partial move reports only committed assets to the owning selection',async t=>{
 const x=await setup(t,{partial:true,destination:{sourceId:'target',relativePath:'Art'}});await x.click('apply');assert.deepEqual(x.applied[0].assets.map(item=>item.id),['one']);assert.match(document.querySelector('[role="alert"]').textContent,/b.png is locked/);assert.equal(document.querySelector('[data-move-action="apply"]'),null);
});

test('dragging a selection only offers registered destinations and never silently omits missing files',async t=>{
 const x=await setup(t),root=document.querySelector('main');x.component.close();root.innerHTML='<article data-card="one" draggable="true"><img id="image"></article><article data-card="two"></article><button id="registered" data-asset-move-source="target" data-asset-move-path="Art">Art</button><button id="outside">Outside</button>';
 const moves=[],selected=new Set(['one','two']),items=[{id:'one',availability:'available'},{id:'two',availability:'available'}],controller=new AbortController();
 bindAssetMoveDrag(root,{signal:controller.signal,cardSelector:'[data-card]',idAttribute:'data-card',kind:'image',getItems:()=>items,getSelection:()=>selected,openMove:(...args)=>moves.push(args)});
 const emit=(selector,type)=>{const event=new x.dom.window.Event(type,{bubbles:true,cancelable:true});Object.defineProperty(event,'dataTransfer',{value:{setData(){}}});root.querySelector(selector).dispatchEvent(event);return event;};
 emit('#image','dragstart');assert.equal(emit('#outside','dragover').defaultPrevented,false);assert.equal(emit('#registered','dragover').defaultPrevented,true);assert.ok(root.querySelector('#registered').classList.contains('asset-drop-target'));emit('#registered','drop');assert.deepEqual(moves[0][0].map(item=>item.id),['one','two']);assert.deepEqual(moves[0][1],{sourceId:'target',relativePath:'Art'});
 items[1].availability='missing';assert.equal(emit('#image','dragstart').defaultPrevented,true);emit('#registered','drop');assert.equal(moves.length,1);controller.abort();
});
