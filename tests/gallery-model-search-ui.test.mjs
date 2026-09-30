import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createGalleryModelSearch,referenceSearchQuery,hasLookupIdentity} from '../src/gallery-model-search.js';
import {setLocale} from '../src/i18n.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
async function until(predicate){for(let i=0;i<100&&!predicate();i++)await tick();assert.ok(predicate(),'Expected dialog update did not complete');}

class Dialog{
 html='';open=false;removed=false;attributes={};
 set innerHTML(html){this.html=html;this.results={scrollTop:0};this.input={selectionStart:0,selectionEnd:0,focus(){document.activeElement=this;},setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;}};}
 get innerHTML(){return this.html;}
 setAttribute(name,value){this.attributes[name]=value;}
 querySelector(selector){if(selector==='[data-link-query]')return this.input;if(selector==='.gallery-model-search-results')return this.results;return null;}
 showModal(){this.open=true;}
 close(){this.open=false;}
 remove(){this.removed=true;this.parent.children=this.parent.children.filter(item=>item!==this);}
 click(action,value=''){this.onclick({target:{closest:()=>({dataset:{linkAction:action,value:String(value)}})}});}
 inputQuery(value){this.oninput({target:{value,hasAttribute:name=>name==='data-link-query'}});}
 submit(){this.onsubmit({preventDefault(){},target:{hasAttribute:name=>name==='data-link-search'}});}
 file(value){this.onchange({target:{value:String(value),hasAttribute:name=>name==='data-link-file'}});}
 cancel(){let prevented=false;this.oncancel({preventDefault(){prevented=true;}});return prevented;}
}

function setup(t,{request=async()=>({versions:[]}),detail,openModel=true}={}){
 const original=Object.getOwnPropertyDescriptor(globalThis,'document'),calls=[],linked=[],opened=[];
 const origin={isConnected:true,focusCount:0,focus(){this.focusCount++;}},body={children:[],append(node){node.parent=this;this.children.push(node);}};
 Object.defineProperty(globalThis,'document',{configurable:true,value:{activeElement:origin,documentElement:{lang:'en'},body,createElement(tag){assert.equal(tag,'dialog');return new Dialog();}}});
 let current=detail??{id:'image_old',modelLinksRevision:'revision-1',relations:[{referenceKey:'ref-key',canLink:true,reference:{kind:'lora',name:'Old_Model.safetensors'}}]};
 setLocale('en');
 const controller=createGalleryModelSearch({request:async(...args)=>{calls.push(args);return request(...args);},getDetail:()=>current,onLinked:value=>linked.push(value),...(openModel?{openModel:(...args)=>opened.push(args)}:{})});
 t.after(()=>{controller.close();setLocale('en');if(original)Object.defineProperty(globalThis,'document',original);else delete globalThis.document;});
 return{controller,calls,linked,opened,body,origin,get dialog(){return body.children.at(-1);},setDetail(value){current=value;}};
}

test('reference query removes local path and model extension while keeping searchable name, identity is independent',()=>{
 assert.equal(referenceSearchQuery({name:'C:\\old\\LoRAs\\My__Style_v2.safetensors'}),'My Style v2');
 assert.equal(referenceSearchQuery({name:'/assets/Old_Model.gguf'}),'Old Model');
 assert.equal(referenceSearchQuery({name:'a'.repeat(1100)}).length,1024);
 assert.equal(hasLookupIdentity({name:'Known model'}),false);
 for(const reference of [{hash:'abcdef1234'},{air:'urn:air:x:lora:civitai:1@2'},{versionId:'2'},{modelId:'1'},{hashes:[{digest:'abcd'}]}])assert.equal(hasLookupIdentity(reference),true);
});

test('a name search offers unconfirmed versions and saves only the deliberately selected reference and file',async t=>{
 const value={id:'image_old',modelLinksRevision:'revision-2',relations:[]};
 const f=setup(t,{request:async(url,method,body)=>method==='POST'?value:{versions:[{id:23,modelName:'Old model',name:'Version 2',files:[{id:91,name:'Old_model.safetensors'}]}]}});
 f.controller.open('ref-key');const dialog=f.dialog;
 assert.ok(dialog.open);assert.equal(f.body.children.length,1);
 await until(()=>dialog.html.includes('Version 2'));
 assert.equal(f.calls.length,1);assert.equal(new URL(f.calls[0][0],'http://local').searchParams.get('q'),'Old Model');
 assert.match(dialog.html,/name match alone does not verify/);assert.match(dialog.html,/data-link-action="link"[^>]*disabled/);
 dialog.click('link');await tick();assert.equal(f.calls.length,1,'Unselected candidate cannot be linked');
 dialog.click('select',23);dialog.file(91);await tick();assert.equal(f.calls.length,1,'Selection alone never changes the image or starts a download');
 dialog.click('link');await until(()=>f.linked.length===1);
 assert.deepEqual(f.calls[1],['/api/gallery/images/image_old/model-links','POST',{referenceKey:'ref-key',modelLinksRevision:'revision-1',versionId:23,fileId:91}]);
 assert.deepEqual(f.linked,[value]);assert.equal(dialog.removed,true);assert.equal(f.origin.focusCount,1);assert.deepEqual(f.opened,[]);
 assert.ok(f.calls.every(([url])=>!url.includes('/download')));
});

test('search dialog lives independently and close ignores a delayed response without replacing a later session',async t=>{
 const pending=deferred();let count=0;
 const f=setup(t,{request:()=>++count===1?pending.promise:Promise.resolve({versions:[{id:2,name:'Current result'}]})});
 f.controller.open('ref-key');const old=f.dialog;assert.equal(old.cancel(),true);assert.equal(old.removed,true);
 f.controller.open('ref-key');const current=f.dialog;await until(()=>current.html.includes('Current result'));
 pending.resolve({versions:[{id:1,name:'Stale result'}]});await tick();
 assert.equal(f.body.children.length,1);assert.equal(f.dialog,current);assert.doesNotMatch(current.html,/Stale result/);assert.deepEqual(f.linked,[]);
});

test('a newer search wins even when an earlier request finishes later',async t=>{
 const first=deferred(),second=deferred();let n=0;
 const f=setup(t,{request:()=>++n===1?first.promise:second.promise});f.controller.open('ref-key');const dialog=f.dialog;
 dialog.inputQuery('Different model');dialog.submit();second.resolve({versions:[{id:20,name:'Latest version'}]});await until(()=>dialog.html.includes('Latest version'));
 first.resolve({versions:[{id:10,name:'Obsolete version'}]});await tick();
 assert.doesNotMatch(dialog.html,/Obsolete version/);assert.equal(f.calls.length,2);assert.equal(new URL(f.calls[1][0],'http://local').searchParams.get('q'),'Different model');
});

test('a closed saving dialog does not apply an asynchronous result to the Gallery or another session',async t=>{
 const saving=deferred();const f=setup(t,{request:async(url,method)=>method==='POST'?saving.promise:{versions:[{id:7,name:'Chosen version'}]}});
 f.controller.open('ref-key');const first=f.dialog;await until(()=>first.html.includes('Chosen version'));first.click('select',7);first.click('link');await until(()=>f.calls.length===2);
 first.click('close');f.controller.open('ref-key');const next=f.dialog;await until(()=>next.html.includes('Chosen version'));
 saving.resolve({id:'image_old',modelLinksRevision:'saved'});await tick();
 assert.deepEqual(f.linked,[]);assert.equal(f.dialog,next);assert.equal(next.open,true);
});

test('model detail navigation is explicit and does not link or download the candidate',async t=>{
 const f=setup(t,{request:async()=>({versions:[{id:87,name:'Preview this'}]})});f.controller.open('ref-key');const dialog=f.dialog;await until(()=>dialog.html.includes('Preview this'));
 dialog.click('select',87);dialog.click('details',87);await tick();
 assert.deepEqual(f.opened,[['civitai:87',{fromDetail:true}]]);assert.equal(f.calls.length,1);assert.deepEqual(f.linked,[]);assert.equal(dialog.removed,true);
});

test('renavigating to another image prevents saving a reference from the previous detail',async t=>{
 const f=setup(t,{request:async()=>({versions:[{id:4,name:'Old reference'}]})});f.controller.open('ref-key');const dialog=f.dialog;await until(()=>dialog.html.includes('Old reference'));dialog.click('select',4);
 f.setDetail({id:'image_new',modelLinksRevision:'different',relations:[]});dialog.click('link');await tick();
 assert.equal(f.calls.length,1);assert.deepEqual(f.linked,[]);assert.equal(dialog.removed,true);
});

test('search candidates and provider errors are escaped, foreign media is omitted and invalid version IDs cannot be selected',async t=>{
 let query=0;const injection='<img src=x onerror="oops">';
 const f=setup(t,{detail:{id:'image_old',modelLinksRevision:'rev',relations:[{referenceKey:'ref-key',canLink:true,reference:{name:injection+'.safetensors'}}]},request:async()=>{if(query++)throw Error(injection);return{versions:[{id:1,modelName:injection,name:'<Version>',creator:injection,files:[{id:2,name:injection}],images:[{type:'image',previewUrl:'https://untrusted.example/cover.jpg'}]},{id:'2" onclick="oops',name:'Invalid identity'}]};}});
 f.controller.open('ref-key');const dialog=f.dialog;await until(()=>dialog.html.includes('candidate versions'));
 assert.doesNotMatch(dialog.html,/<img\b[^>]*onerror=|https:\/\/untrusted|Invalid identity/);assert.match(dialog.html,/&lt;img src=x onerror=&quot;oops&quot;&gt;/);
 dialog.click('select',1);assert.doesNotMatch(dialog.html,/<img\b[^>]*onerror=/);assert.match(dialog.html,/&lt;Version&gt;/);
 dialog.inputQuery('fails');dialog.submit();await until(()=>dialog.html.includes('role="alert"'));
 assert.doesNotMatch(dialog.html,/<img\b[^>]*onerror=/);assert.match(dialog.html,/role="alert">&lt;img/);
});

test('a conflicting link keeps the choice visible for review, and duplicate save clicks issue only one request',async t=>{
 const saving=deferred();const f=setup(t,{request:async(url,method)=>method==='POST'?saving.promise:{versions:[{id:55,name:'Chosen version'}]}});
 f.controller.open('ref-key');const dialog=f.dialog;await until(()=>dialog.html.includes('Chosen version'));dialog.click('select',55);dialog.click('link');dialog.click('link');
 assert.equal(f.calls.length,2);saving.reject(Error('The image metadata changed. Refresh the image.'));await until(()=>dialog.html.includes('role="alert"'));
 assert.match(dialog.html,/The image metadata changed/);assert.match(dialog.html,/data-link-action="select" data-value="55" aria-pressed="true"/);assert.equal(dialog.open,true);assert.deepEqual(f.linked,[]);
});

test('pagination retains choices and removes repeated versions without saving',async t=>{
 let n=0;const f=setup(t,{request:async()=>++n===1?{versions:[{id:1,name:'First'}],nextCursor:'opaque+cursor'}:{versions:[{id:1,name:'First'},{id:2,name:'Second'}]}});
 f.controller.open('ref-key');const dialog=f.dialog;await until(()=>dialog.html.includes('First'));dialog.click('select',1);dialog.inputQuery('Edited but not submitted');dialog.click('more');await until(()=>dialog.html.includes('Second'));
 const page=new URL(f.calls[1][0],'http://local');assert.equal(page.searchParams.get('cursor'),'opaque+cursor');assert.equal(page.searchParams.get('q'),'Old Model','Pagination must keep the query that produced its cursor');assert.equal((dialog.html.match(/data-link-action="select" data-value="1"/g)||[]).length,1);assert.match(dialog.html,/data-value="1" aria-pressed="true"/);assert.ok(f.calls.every(([,method])=>!method));assert.deepEqual(f.linked,[]);
});
