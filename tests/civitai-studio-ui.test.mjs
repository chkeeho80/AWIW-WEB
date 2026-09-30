import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createCivitaiStudio} from '../src/civitai-studio.js';
import {galleryRelationConfidence} from '../src/gallery.js';

const decode=value=>value.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
class SurfaceNode {
  constructor(surface,tag,attributes,parent){this.surface=surface;this.tag=tag;this.attributes=attributes;this.parent=parent;this.dataset=Object.fromEntries(Object.entries(attributes).filter(([key])=>key.startsWith('data-')).map(([key,value])=>[key.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase()),value]));this.scrollTop=0;this.scrollLeft=0;this.textContent='';this.value=attributes.value||'';this.open=Object.hasOwn(attributes,'open');this.disabled=Object.hasOwn(attributes,'disabled');this.selectionStart=['input','textarea'].includes(tag)?0:null;this.selectionEnd=this.selectionStart;this.selectionDirection='none';this.listeners=new Map();}
  setAttribute(name,value){this.attributes[name]=String(value);}
  getAttribute(name){return this.attributes[name]??null;}
  appendChild(node){node.parent=this;if(!this.surface.nodes.includes(node))this.surface.nodes.push(node);return node;}
  remove(){this.parent=null;}
  hasAttribute(name){return Object.hasOwn(this.attributes,name);}
  matches(selector){if(selector===':disabled')return this.disabled||!!this.parent?.closest('fieldset[disabled]');return selector.split(',').some(part=>{const query=part.trim(),plain=query.replace(/\[[^\]]+\]/g,''),tag=plain.match(/^[\w-]+/)?.[0];if(tag&&tag!==this.tag)return false;for(const match of plain.matchAll(/\.([\w-]+)/g))if(!(this.attributes.class||'').split(/\s+/).includes(match[1]))return false;for(const match of query.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)){if(match[1]==='open'){if(!this.open)return false;}else if(!this.hasAttribute(match[1])||match[2]!==undefined&&this.attributes[match[1]]!==match[2])return false;}return true;});}
  closest(selector){for(let node=this;node;node=node.parent)if(node.matches(selector))return node;return null;}
  contains(node){for(let current=node;current;current=current.parent)if(current===this)return true;return false;}
  querySelectorAll(selector){return this.surface.nodes.filter(node=>node!==this&&this.contains(node)&&node.matches(selector));}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  focus(){if(globalThis.document)globalThis.document.activeElement=this;}
  setSelectionRange(start,end,direction='none'){this.selectionStart=start;this.selectionEnd=end;this.selectionDirection=direction;}
  showModal(){this.open=true;(this.querySelector('input, button, textarea, select')||this).focus();}
  close(){this.open=false;}
  addEventListener(type,handler){this.listeners.set(type,handler);}
}
class Surface {
  html='';listeners=new Map();nodes=[];
  set innerHTML(value){
    this.html=value;this.nodes=[];const stack=[];let end=0;
    for(const match of value.matchAll(/<\/?([a-z][\w-]*)\b([^>]*)>/gi)){
      const text=decode(value.slice(end,match.index));for(const node of stack)node.textContent+=text;end=match.index+match[0].length;
      const tag=match[1].toLowerCase();if(match[0].startsWith('</')){const index=stack.findLastIndex(node=>node.tag===tag);if(index>=0)stack.splice(index);continue;}
      const attrs={};for(const attribute of match[2].matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g))attrs[attribute[1]]=decode(attribute[2]??attribute[3]??attribute[4]??'');
      const node=new SurfaceNode(this,tag,attrs,stack.at(-1));this.nodes.push(node);if(!['input','img','br','hr','meta','link'].includes(tag))stack.push(node);
    }
    for(const node of this.nodes)if(node.tag==='textarea')node.value=node.textContent;
  }
  get innerHTML(){return this.html;}
  querySelectorAll(selector){return this.nodes.filter(node=>node.matches(selector));}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  addEventListener(type,fn,options={}){const listeners=this.listeners.get(type)||new Set();listeners.add(fn);this.listeners.set(type,listeners);options.signal?.addEventListener('abort',()=>listeners.delete(fn),{once:true});}
  emit(type,target){for(const fn of this.listeners.get(type)||[])fn({target,preventDefault(){}});}
  click(action,value=''){this.emit('click',{closest:()=>({dataset:{sAction:action,sValue:value,value}})});}
  input(field,value){this.emit('input',{dataset:{sField:field},value,hasAttribute:()=>false});}
  metadata(value){this.emit('input',{dataset:{},value,hasAttribute:name=>name==='data-s-meta'});}
  draftSearch(value){this.emit('input',{dataset:{sDraftSearch:''},value,hasAttribute:name=>name==='data-s-draft-search'});}
  parameter(key,value){this.emit('input',{dataset:{sParameter:key},value,hasAttribute:()=>false});}
  resource(index,key,value){this.emit('input',{dataset:{sResource:String(index),sResourceKey:key},value:String(value),checked:value,hasAttribute:()=>false});}
  metadataValue(){return decode(this.html.match(/<textarea data-s-meta[^>]*>([\s\S]*?)<\/textarea>/)?.[1]||'');}
}
async function until(predicate){const end=Date.now()+1500;while(!predicate()&&Date.now()<end)await delay(5);assert.ok(predicate(),'The frontend action did not finish.');}
async function setup(t,configuration={}){
  const originals={fetch:globalThis.fetch,window:globalThis.window,confirm:globalThis.confirm,FormData:globalThis.FormData,document:globalThis.document};
  const originalStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),storage=configuration.storage||new Map();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}});
  const records=configuration.records||new Map(),calls=[];let sequence=records.size,saveError=false;const favorites=new Set(configuration.favorites||[]),recent=new Set();let username='';
  globalThis.window=new EventTarget();globalThis.confirm=()=>false;globalThis.document={activeElement:null,body:{classList:{add(){},remove(){}}}};
  const make=body=>({id:'draft_'+(++sequence),kind:body.kind||'images',title:body.title||'',detail:'',content:body.content||'',tags:[],rating:'PG',category:null,coverId:'',modelVersionId:null,revision:1,state:'local',error:'',remote:null,attachments:[],images:(body.imageIds||[]).map(id=>({galleryId:id,name:id+'.png',width:10,height:10,size:20,positive:id+' prompt',negative:'blur',hideMeta:false,resources:[],references:[],meta:{seed:1}}))});
  globalThis.fetch=async(url,options={})=>{
    const route=String(url).replace('/api/civitai/studio',''),method=options.method||'GET',body=options.body?JSON.parse(options.body):null;calls.push({route,method,body});let result;
    if(method==='GET'&&route.startsWith('/resources?')){
      const query=new URL('http://local'+route).searchParams,versions=configuration.searchResult?.versions||(configuration.searchResult?.items||[]).flatMap(model=>model.versions||[]),filtered=versions.filter(v=>query.get('source')==='favorites'?favorites.has(v.id):query.get('source')==='recent'?recent.has(v.id):query.get('source')==='mine'?!username?false:true:true),offset=Number((query.get('cursor')||'local:0').split(':')[1]),limit=configuration.resourcePageSize||filtered.length;
      result={items:filtered.slice(offset,offset+limit).map(v=>({...v,favorite:favorites.has(v.id)})),nextCursor:offset+limit<filtered.length?'local:'+(offset+limit):null,username,hasApiKey:false};
    }
    else if(method==='GET'&&route.startsWith('/resource-previews?'))result={items:[]};
    else if(method==='POST'&&/^\/resources\/\d+\/(selected|favorite)$/.test(route)){
      const id=Number(route.split('/')[2]);if(route.endsWith('/selected'))recent.add(id);else{
        if(configuration.beforeFavorite)await configuration.beforeFavorite(body,id,options);
        const favorite=configuration.favoriteResult?configuration.favoriteResult(body,id):body.favorite;
        if(favorite)favorites.add(id);else favorites.delete(id);
      }result={id,favorite:favorites.has(id)};
    }
    else if(method==='POST'&&route==='/resource-profile'){username=body.username;result={username};}
    else if(method==='GET'&&route.startsWith('/api/gallery/images?'))result=configuration.galleryResult||{items:[],total:0};
    else if(method==='GET'&&route==='/drafts')result={items:[...records.values()].map(d=>({...d,imageCount:d.images.length}))};
    else if(method==='GET'&&route==='/categories')result={items:configuration.cachedCategories||[]};
    else if(method==='POST'&&route==='/categories'){if(configuration.beforeCategories)await configuration.beforeCategories();result={items:configuration.categoryResult||[{id:9,name:'tutorial'}]};}
    else if(method==='GET'&&route==='/templates')result={items:configuration.templates||[]};
    else if(method==='POST'&&route==='/drafts'){result=make(body);records.set(result.id,result);}
    else if(method==='POST'&&route==='/import'){result=make(body.document);records.set(result.id,result);}
    else if(method==='POST'&&/^\/drafts\/[^/]+\/(cover|images)$/.test(route)){
      const id=route.split('/')[2],current=records.get(id);assert.equal(body.revision,current.revision);
      result=structuredClone(current);result.revision++;
      const ids=route.endsWith('/cover')?[body.imageId].filter(Boolean):body.imageIds;
      for(const gid of ids)if(!result.images.some(image=>image.galleryId===gid))result.images.push({galleryId:gid,name:gid+'.png',width:10,height:10,size:20,positive:'',negative:'',hideMeta:false,resources:[],references:[],meta:{}});
      if(route.endsWith('/cover')){const previous=result.coverId;result.coverId=body.imageId;if(previous!==body.imageId&&!result.content.includes('gallery:'+previous))result.images=result.images.filter(image=>image.galleryId!==previous);}
      records.set(id,result);
    }
    else if(/^\/drafts\/[^/]+$/.test(route)){
      const id=route.split('/')[2],current=records.get(id);assert.ok(current,'A known draft is required');
      if(method==='GET')result=current;
      else if(method==='POST'){
        if(configuration.beforeSave)await configuration.beforeSave(body,id,options);
        if(saveError)return Response.json({error:{message:'Injected local save failure'}},{status:503});
        const latest=records.get(id);if(body.revision!==latest.revision)return Response.json({error:{message:'This draft changed. Reload before saving.'}},{status:409});result={...latest,...body,revision:latest.revision+1};records.set(id,result);
      }
    }
    assert.notEqual(result,undefined,'Unexpected local request '+method+' '+route);return Response.json(result);
  };
  const root=new Surface(),prompts=[],editors=[];
  const articleEditorFactory=(host,options)=>{
    const dom=new SurfaceNode(root,'div',{'data-rich-editor':'','class':'studio-rich-editor'},host);host.appendChild(dom);
    const editor={dom,content:options.content,images:options.images,formats:[],sets:0,destroyed:false,getMarkdown(){return this.content;},setContent(content){this.content=content;this.sets++;},replaceContent(content){if(this.readOnly)return false;this.emitChange(content);return true;},setImages(images){this.images=images;},setReadOnly(value){this.readOnly=value;},focus(){dom.focus();},format(action){this.formats.push(action);options.onSelection([action]);this.focus();},insertImage(id,alt){this.emitChange(this.content+'\n!['+alt+'](gallery:'+id+')');},getLink(){return '';},destroy(){this.destroyed=true;dom.remove();},emitChange(content){this.content=content;options.onChange(content);}};
    editors.push(editor);return editor;
  };
  const ui=createCivitaiStudio({articleEditorFactory,openPrompt:value=>prompts.push(value)});ui.mount(root);
  t.after(async()=>{await ui.unmount();Object.assign(globalThis,originals);if(originalStorage)Object.defineProperty(globalThis,'localStorage',originalStorage);else delete globalThis.localStorage;});
  await until(()=>root.html.includes('Prepare everything here.')||root.html.includes('studio-editor-header'));
  return{ui,root,records,calls,prompts,storage,get rich(){return editors.at(-1);},editors,setSaveError:value=>saveError=value,async images(ids=['image_one']){ui.open({imageIds:ids,source:'gallery'});await until(()=>records.size>0&&root.html.includes(ids[0]+'.png'));return [...records.values()].at(-1);}};
}

test('Studio generation JSON survives resource redraw, validation errors and workspace unmount',async t=>{
  const f=await setup(t),draft=await f.images();
  const input='{"seed":999,"custom":{"note":"keep typed JSON"}}';f.root.metadata(input);
  f.root.click('add-resource');await until(()=>f.root.html.includes('data-s-resource="0"'));assert.equal(f.root.metadataValue(),input);
  f.root.click('remove-resource','0');await until(()=>!f.root.html.includes('data-s-resource="0"'));
  await f.ui.unmount();f.ui.mount(f.root);await until(()=>f.root.html.includes('studio-editor-header'));assert.deepEqual(JSON.parse(f.root.metadataValue()),JSON.parse(input));
  f.root.metadata('{"seed":');const before=f.calls.filter(c=>c.method==='POST').length;
  f.root.click('save');await until(()=>f.root.html.includes('Generation metadata must be a JSON object.'));assert.equal(f.root.metadataValue(),'{"seed":');assert.equal(f.calls.filter(c=>c.method==='POST').length,before);
  f.root.metadata(input);f.root.click('save');await until(()=>f.records.get(draft.id).revision===3);
  assert.deepEqual(f.records.get(draft.id).images[0].meta,JSON.parse(input));
});

test('Gallery handoff saves an existing dirty article before creating an image draft',async t=>{
  const f=await setup(t);f.root.click('kind','article');await delay(0);f.root.click('new');await until(()=>f.records.size===1&&f.root.html.includes('ARTICLE'));
  const article=[...f.records.values()][0];f.root.input('title','Retained article');f.root.input('content','Unfinished article body');
  f.ui.open({imageIds:['image_two'],source:'gallery'});await until(()=>f.records.size===2&&f.root.html.includes('image_two.png'));
  assert.equal(f.records.get(article.id).content,'Unfinished article body');assert.equal(f.records.get(article.id).title,'Retained article');
  const save=f.calls.findIndex(c=>c.route==='/drafts/'+article.id&&c.method==='POST'),create=f.calls.findLastIndex(c=>c.route==='/drafts'&&c.method==='POST');assert.ok(save>=0&&save<create);
});

test('a failed save keeps the existing draft and prevents Gallery handoff from replacing it',async t=>{
  const f=await setup(t),draft=await f.images();f.root.input('title','Keep this unsaved title');f.root.metadata('{"seed":321}');f.setSaveError(true);
  f.ui.open({imageIds:['image_two'],source:'gallery'});await until(()=>f.root.html.includes('Injected local save failure'));
  assert.equal(f.records.size,1);assert.ok(f.root.html.includes('Keep this unsaved title'));assert.ok(f.root.html.includes('image_one.png'));assert.equal(f.root.metadataValue(),'{"seed":321}');assert.equal(f.records.get(draft.id).revision,1);
});

test('separate image metadata edits are both included when the ordered draft is saved',async t=>{
  const f=await setup(t),draft=await f.images(['image_one','image_two']);f.root.metadata('{"seed":41}');f.root.click('image','image_two');
  await until(()=>f.root.querySelector('[data-s-field="image.positive"]')?.value==='image_two prompt');f.root.metadata('{"seed":42}');f.root.click('save');await until(()=>f.records.get(draft.id).revision===2);
  assert.deepEqual(f.records.get(draft.id).images.map(image=>image.meta),[{seed:41},{seed:42}]);
});

test('changing image order keeps each image prompt and generation metadata attached to its identity',async t=>{
  const f=await setup(t),draft=await f.images(['image_one','image_two']);f.root.input('image.positive','First image edits');f.root.metadata('{"seed":11,"custom":"one"}');f.root.click('image','image_two');
  await until(()=>f.root.querySelector('[data-s-field="image.positive"]')?.value==='image_two prompt');f.root.input('image.positive','Second image edits');f.root.metadata('{"seed":22,"custom":"two"}');f.root.click('move-left','image_two');
  f.root.click('save');await until(()=>f.records.get(draft.id).revision===2);
  assert.deepEqual(f.records.get(draft.id).images.map(image=>({id:image.galleryId,prompt:image.positive,meta:image.meta})),[{id:'image_two',prompt:'Second image edits',meta:{seed:22,custom:'two'}},{id:'image_one',prompt:'First image edits',meta:{seed:11,custom:'one'}}]);
  assert.ok(!f.calls.some(call=>/submit|upload/.test(call.route)));
});

test('invalid generation JSON prevents image switching and preserves its editing cursor',async t=>{
  const f=await setup(t);await f.images(['image_one','image_two']);f.root.metadata('{"seed":');const input=f.root.querySelector('[data-s-meta]');input.focus();input.setSelectionRange(8,8);input.scrollTop=24;
  f.root.click('image','image_two');await until(()=>f.root.html.includes('Generation metadata must be a JSON object.'));
  assert.equal(f.root.querySelector('[data-s-field="image.positive"]').value,'image_one prompt');assert.equal(f.root.metadataValue(),'{"seed":');
  const restored=f.root.querySelector('[data-s-meta]');assert.equal(globalThis.document.activeElement,restored);assert.equal(restored.selectionStart,8);assert.equal(restored.selectionEnd,8);assert.equal(restored.scrollTop,24);
  f.root.metadata('{"seed":11}');
});

test('importing another document saves current edits before replacing the open draft',async t=>{
  const f=await setup(t),draft=await f.images();f.root.input('title','Keep before import');
  const imported={format:'awiw-web-studio-v1',kind:'article',title:'Imported article',content:'Imported body',images:[]};
  f.root.emit('change',{dataset:{},hasAttribute:name=>name==='data-s-import',files:[{size:100,text:async()=>JSON.stringify(imported)}]});
  await until(()=>f.records.size===2&&f.root.html.includes('Imported article'));assert.equal(f.records.get(draft.id).title,'Keep before import');
  const save=f.calls.findIndex(c=>c.route==='/drafts/'+draft.id&&c.method==='POST'),load=f.calls.findIndex(c=>c.route==='/import');assert.ok(save>=0&&save<load);
});

test('Studio keeps prompt metadata editing local without a generation workspace action',async t=>{
  const f=await setup(t),draft=await f.images();assert.ok(!f.root.html.includes('Edit in Prompts'));assert.ok(!f.root.html.includes('data-s-action="prompt"'));
  f.root.input('image.positive','Existing image prompt');f.root.click('save');await until(()=>f.records.get(draft.id).revision===2);
  assert.equal(f.records.get(draft.id).images[0].positive,'Existing image prompt');assert.equal(f.prompts.length,0);
});

test('Gallery evidence labels distinguish resource identity from verified file content',()=>{
  assert.equal(galleryRelationConfidence({status:'matched',remote:{confidence:'resource'}}),'resource');
  assert.equal(galleryRelationConfidence({status:'matched',candidates:[{confidence:'resource'}]}),'resource');
  assert.equal(galleryRelationConfidence({status:'candidate',candidates:[{confidence:'candidate'}]}),'candidate');
  assert.equal(galleryRelationConfidence({status:'matched',remote:{confidence:'resource'},candidates:[{confidence:'exact'}]}),'exact');
  assert.equal(galleryRelationConfidence({status:'matched'}),'unresolved');
});

test('generation settings update outgoing metadata while keeping large seeds and custom JSON intact',async t=>{
 const f=await setup(t),draft=await f.images();f.root.metadata('{"seed":1,"custom":{"note":"keep"}}');
 f.root.parameter('steps','28');f.root.parameter('seed','18446744073709551615');f.root.parameter('sampler','Euler');f.root.parameter('cfgScale','5.5');
 f.root.click('save');await until(()=>f.records.get(draft.id).revision===2);await delay(20);
 assert.deepEqual(f.records.get(draft.id).images[0].meta,{seed:'18446744073709551615',custom:{note:'keep'},steps:28,sampler:'Euler',cfgScale:5.5});
 f.root.parameter('sampler','');f.root.click('save');await until(()=>f.records.get(draft.id).revision===3);assert.equal(f.records.get(draft.id).images[0].meta.sampler,undefined);
});

test('resource names and inclusion survive saving and do not require JSON editing',async t=>{
 const f=await setup(t),draft=await f.images();f.root.click('add-resource');await until(()=>f.root.html.includes('data-s-resource="0"'));
 f.root.resource(0,'versionId','101');f.root.resource(0,'included',false);f.root.resource(0,'weight','0.75');f.root.click('save');await until(()=>f.records.get(draft.id).revision===2);
 const resource=f.records.get(draft.id).images[0].resources[0];assert.equal(resource.versionId,101);assert.equal(resource.included,false);assert.equal(resource.weight,0.75);
 assert.ok(f.root.html.includes('Find a model'));assert.ok(f.root.html.includes('data-s-parameter="seed"'));assert.ok(!f.root.html.includes('<pre>[]</pre>'));
});

test('Gallery picker requests images only and uses cached thumbnails for large collections',async t=>{
 const f=await setup(t,{galleryResult:{items:[{id:'image_one',file:'one.png',previewUrl:'/original-one',thumbnailUrl:'/thumb-one'},{id:'image_two',file:'two.png',previewUrl:'/original-two',thumbnailUrl:'/thumb-two'}],total:2}});await f.images();f.root.click('pick');await until(()=>f.root.html.includes('data-s-pick="image_two"'));
 const request=f.calls.find(call=>call.route.startsWith('/api/gallery/images?'));assert.equal(new URL('http://local'+request.route).searchParams.get('mediaType'),'image');
 assert.ok(f.root.html.includes('src="/thumb-two"'));assert.ok(!f.root.html.includes('src="/original-two"'));assert.match(f.root.html,/<input[^>]*data-s-pick="image_one"[^>]*disabled/);
});

test('article uses a single rendered editor and retains it through dialog redraws',async t=>{
 const f=await setup(t);f.root.click('kind','article');await delay(0);f.root.click('new');await until(()=>f.root.html.includes('ARTICLE'));f.rich.emitChange('# My draft');
 const editor=f.rich;editor.focus();f.root.querySelector('[data-s-scroll="article-body"]').scrollTop=180;
 f.root.click('open-drafts');f.root.click('close-draftsOpen');
 assert.equal(f.rich,editor);assert.equal(editor.sets,0);assert.equal(editor.content,'# My draft');assert.equal(f.root.querySelector('[data-s-scroll="article-body"]').scrollTop,180);
 assert.ok(f.root.html.includes('data-s-rich-host'));assert.ok(!f.root.html.includes('article-view'));assert.ok(!f.root.html.includes('Full preview'));assert.ok(!f.root.html.includes('data-s-field="content"'));
 await f.ui.flush();assert.equal([...f.records.values()][0].content,'# My draft');
});

test('resource search adds the selected named version to the image and excludes it without deleting it',async t=>{
 const f=await setup(t,{searchResult:{items:[{versions:[{id:555,modelName:'Cloud style',name:'Version two',type:'LORA',baseModel:'SDXL'}]}]}}),draft=await f.images();
 f.root.click('find-resource');await until(()=>f.root.html.includes('data-s-resource-search'));
 globalThis.FormData=class{constructor(form){this.form=form;}get(){return 'Cloud style';}};
 f.root.emit('submit',{hasAttribute:attribute=>attribute==='data-s-resource-search'});await until(()=>f.root.html.includes('data-s-action="choose-resource"'));
 f.root.click('choose-resource','0');f.root.click('close-resourcePicker');f.root.resource(0,'included',false);f.root.click('save');await until(()=>f.records.get(draft.id).revision===2);
 const resource=f.records.get(draft.id).images[0].resources[0];assert.deepEqual(resource,{versionId:555,type:'LORA',weight:null,included:false,name:'Cloud style',versionName:'Version two'});
 assert.equal(f.calls.filter(call=>call.route.startsWith('/resources?')).length,2);assert.ok(!f.calls.some(call=>/submit|upload/.test(call.route)));
});

test('Studio layout class is removed when leaving and restored only when mounted again',async t=>{
 const f=await setup(t),original=globalThis.document,classes=new Set();globalThis.document={body:{classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)}}};t.after(()=>{globalThis.document=original;});
 f.ui.unmount();assert.ok(!classes.has('studio-page'));f.ui.mount(f.root);assert.ok(classes.has('studio-page'));f.ui.unmount();assert.ok(!classes.has('studio-page'));
});

test('image list and editing panes preserve separate positions while selecting a new image resets only its details',async t=>{
 const f=await setup(t),draft=await f.images(['image_one','image_two']),list=f.root.querySelector('[data-s-scroll="images"]'),details=f.root.querySelector('[data-s-scroll="details"]');list.scrollTop=120;list.scrollLeft=43;details.scrollTop=739;
 const disclosure=f.root.querySelector('.studio-parameters');disclosure.open=false;
 f.root.click('add-resource');await until(()=>f.root.html.includes('data-s-resource="0"'));assert.equal(f.root.querySelector('[data-s-scroll="details"]').scrollTop,739);assert.equal(f.root.querySelector('[data-s-scroll="images"]').scrollTop,120);assert.equal(f.root.querySelector('[data-s-scroll="images"]').scrollLeft,43);assert.equal(f.root.querySelector('.studio-parameters').open,false);
 f.root.click('remove-resource','0');const raw=f.root.querySelector('[data-s-meta]');raw.focus();raw.setSelectionRange(2,5,'backward');f.root.click('image','image_two');await until(()=>f.root.querySelector('[data-s-scroll="details"]')?.dataset.sScrollKey.endsWith('image_two'));
 assert.equal(f.root.querySelector('[data-s-scroll="details"]').scrollTop,0);assert.equal(f.root.querySelector('[data-s-scroll="images"]').scrollTop,120);assert.notEqual(globalThis.document.activeElement,f.root.querySelector('[data-s-meta]'));
 f.root.click('save');await until(()=>f.records.get(draft.id).revision===2);await delay(20);f.root.click('new');await until(()=>f.root.querySelector('.studio-editor-scroll')?.dataset.sDraft!==draft.id);assert.equal(f.root.querySelector('.studio-editor-scroll').scrollTop,0);assert.equal(f.root.querySelector('[data-s-scroll="images"]')?.scrollTop||0,0);
});

test('the on-demand draft picker keeps unfinished edits and image selection while search retains focus',async t=>{
 const f=await setup(t),draft=await f.images(['image_one','image_two']);f.root.click('image','image_two');f.root.input('title','Keep my working title');f.root.metadata('{"seed":');
 const writes=f.calls.filter(call=>call.method==='POST').length;assert.equal(f.root.querySelector('[data-s-dialog="draftsOpen"]'),null);
 f.root.click('open-drafts');await until(()=>f.root.querySelector('[data-s-dialog="draftsOpen"]')?.open);const search=f.root.querySelector('[data-s-draft-search]');search.focus();search.setSelectionRange(4,4);f.root.draftSearch('Keep');
 const nextSearch=f.root.querySelector('[data-s-draft-search]');assert.equal(globalThis.document.activeElement,nextSearch);assert.equal(nextSearch.selectionStart,4);assert.equal(nextSearch.value,'Keep');
 f.root.click('close-draftsOpen');await until(()=>!f.root.querySelector('[data-s-dialog="draftsOpen"]'));assert.equal(f.root.querySelector('[data-s-field="title"]').value,'Keep my working title');assert.equal(f.root.querySelector('[data-s-field="image.positive"]').value,'image_two prompt');assert.equal(f.root.metadataValue(),'{"seed":');assert.equal(f.records.get(draft.id).revision,1);assert.equal(f.calls.filter(call=>call.method==='POST').length,writes);
 f.root.metadata('{"seed":42}');
});

const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
const savedDraft=(id='draft_1')=>({id,kind:'article',title:'Saved article',detail:'',content:'Saved body',tags:[],rating:'PG',category:null,coverId:'',modelVersionId:null,revision:1,state:'local',error:'',remote:null,attachments:[],images:[]});
const recoveryStorage=(draft,revision=draft.revision)=>new Map([['awiw.studio.last.v1',JSON.stringify({id:draft.id,kind:draft.kind})],['awiw.studio.recovery.v1.'+draft.id,JSON.stringify({writer:'previous-page',revision,updatedAt:Date.now(),draft,metadata:{}})]]);

test('article cover selects exactly one image without editing the body, and can be changed or cleared',async t=>{
 const draft={...savedDraft(),content:'Existing article body'},storage=new Map([['awiw.studio.last.v1',JSON.stringify({id:draft.id,kind:'article'})]]),galleryResult={items:['image_one','image_two'].map(id=>({id,file:id+'.png',thumbnailUrl:'/thumb-'+id})),total:2},f=await setup(t,{records:new Map([[draft.id,draft]]),storage,galleryResult});
 assert.ok(!f.root.html.includes(' / 20</small>'));assert.ok(!f.root.html.includes('Insert selected image'));
 f.root.click('pick-cover');await until(()=>f.root.html.includes('data-s-pick="image_two"'));
 const select=id=>{const el=f.root.querySelector('[data-s-pick="'+id+'"]');el.checked=true;f.root.emit('change',el);};
 assert.equal(f.root.querySelector('[data-s-pick="image_one"]').getAttribute('type'),'radio');
 select('image_one');select('image_two');f.root.click('add-picked');await until(()=>f.root.html.includes('studio-cover-preview'));await delay(0);
 assert.equal(f.records.get(draft.id).content,'Existing article body');assert.equal(f.rich.content,'Existing article body');assert.ok(f.root.html.includes('studio-cover-preview'));
 f.root.click('clear-cover');await until(()=>f.records.get(draft.id).coverId==='');assert.equal(f.records.get(draft.id).content,'Existing article body');
 assert.ok(!f.calls.some(call=>/submit|upload/.test(call.route)));
});

test('body image insertion reuses an attached image without changing the cover or staging it again',async t=>{
 const image={galleryId:'image_one',name:'one.png',width:10,height:10,size:20,positive:'',negative:'',hideMeta:false,resources:[],references:[],meta:{}},draft={...savedDraft(),coverId:'image_one',images:[image]},storage=new Map([['awiw.studio.last.v1',JSON.stringify({id:draft.id,kind:'article'})]]),f=await setup(t,{records:new Map([[draft.id,draft]]),storage,galleryResult:{items:[{id:'image_one',file:'one.png',thumbnailUrl:'/thumb-one'}],total:1}});
 const editor=f.rich;f.root.click('pick-body');await until(()=>f.root.html.includes('Insert body images'));
 const el=f.root.querySelector('[data-s-pick="image_one"]');assert.equal(el.disabled,false);el.checked=true;f.root.emit('change',el);f.root.click('add-picked');await until(()=>editor.content.includes('gallery:image_one'));await f.ui.flush();
 assert.equal(f.rich,editor);assert.equal(f.records.get(draft.id).coverId,'image_one');assert.equal(f.records.get(draft.id).images.length,1);assert.ok(!f.calls.some(call=>call.method==='POST'&&call.route.endsWith('/images')));
});

test('article tools keep their own position while editor changes and a different draft starts fresh',async t=>{
 const draft=savedDraft(),storage=new Map([['awiw.studio.last.v1',JSON.stringify({id:draft.id,kind:'article'})]]),f=await setup(t,{records:new Map([[draft.id,draft]]),storage});
 f.root.querySelector('.studio-editor-scroll').scrollTop=430;f.root.querySelector('[data-s-scroll="article-tools"]').scrollTop=260;
 f.root.click('open-drafts');f.root.click('close-draftsOpen');assert.equal(f.root.querySelector('.studio-editor-scroll').scrollTop,430);assert.equal(f.root.querySelector('[data-s-scroll="article-tools"]').scrollTop,260);
 f.root.click('new');await until(()=>f.records.size===2);assert.equal(f.root.querySelector('.studio-editor-scroll').scrollTop,0);assert.equal(f.root.querySelector('[data-s-scroll="article-tools"]').scrollTop,0);
});

test('editing debounces local autosave and shows saved state without a remote operation',async t=>{
 const f=await setup(t),draft=await f.images();f.root.input('title','First typing');await delay(400);f.root.input('title','Latest typing');await delay(450);
 assert.equal(f.records.get(draft.id).revision,1);await until(()=>f.records.get(draft.id).revision===2);await until(()=>f.root.querySelector('.studio-state').dataset.saveState==='saved');
 assert.equal(f.records.get(draft.id).title,'Latest typing');assert.equal(f.calls.filter(call=>call.route==='/drafts/'+draft.id&&call.method==='POST').length,1);assert.ok(!f.calls.some(call=>/submit|upload/.test(call.route)));assert.equal(f.storage.get('awiw.studio.recovery.v1.'+draft.id),undefined);
});

test('new edits during a save are queued after its revision and navigation never aborts either save',async t=>{
 const first=deferred();let attempts=0;const sent=[];const f=await setup(t,{beforeSave:async(body,id,options)=>{sent.push({body,signal:options.signal});if(++attempts===1)await first.promise;}}),draft=await f.images();
 f.root.input('title','First snapshot');const saving=f.ui.flush();await until(()=>sent.length===1);f.root.input('title','Typed while saving');const leaving=f.ui.unmount();assert.equal(sent[0].signal.aborted,false);first.resolve();await Promise.all([saving,leaving]);
 assert.deepEqual(sent.map(call=>[call.body.revision,call.body.title]),[[1,'First snapshot'],[2,'Typed while saving']]);assert.equal(f.records.get(draft.id).revision,3);assert.equal(f.records.get(draft.id).title,'Typed while saving');assert.equal(f.storage.get('awiw.studio.recovery.v1.'+draft.id),undefined);
});

test('switching authoring type and double-clicking New save edits without discard prompts or duplicate drafts',async t=>{
 const f=await setup(t),draft=await f.images();let prompts=0;globalThis.confirm=()=>{prompts++;return false;};f.root.input('title','Keep image title');f.root.click('kind','article');await until(()=>f.root.html.includes('Prepare everything here.'));
 assert.equal(f.records.get(draft.id).title,'Keep image title');f.root.click('new');f.root.click('new');await until(()=>f.records.size===2&&f.root.html.includes('ARTICLE'));assert.equal(prompts,0);
 const article=[...f.records.values()].at(-1);f.root.input('content','Keep article body when navigating');await f.ui.unmount();assert.equal(f.records.get(article.id).content,'Keep article body when navigating');assert.equal(f.records.size,2);
});

test('a page reload restores a pending browser draft and saves it to the existing local record',async t=>{
 const stored=savedDraft(),pending={...stored,title:'Recovered title',content:'Recovered body'},f=await setup(t,{records:new Map([[stored.id,stored]]),storage:recoveryStorage(pending)});
 assert.match(f.root.html,/Recovered title/);assert.equal(f.rich.content,'Recovered body');await until(()=>f.records.get(stored.id).revision===2);assert.equal(f.records.size,1);assert.equal(f.records.get(stored.id).content,'Recovered body');assert.ok(!f.calls.some(call=>call.route==='/drafts'&&call.method==='POST'));
});

test('a reload after the server committed but before acknowledgement recognizes the already saved content',async t=>{
 const pending={...savedDraft(),title:'Committed title',content:'Committed body'},committed={...pending,revision:2},f=await setup(t,{records:new Map([[committed.id,committed]]),storage:recoveryStorage(pending)});
 assert.equal(f.root.querySelector('.studio-state').dataset.saveState,'saved');assert.equal(f.rich.content,'Committed body');assert.equal(f.storage.get('awiw.studio.recovery.v1.'+pending.id),undefined);assert.ok(!f.calls.some(call=>call.method==='POST'&&call.route!=='/categories'));
});

test('a newer different server revision never gets overwritten by a recovered editing buffer',async t=>{
 const original=savedDraft(),pending={...original,content:'My unsaved body'},remote={...original,revision:2,content:'Newer other window body'},f=await setup(t,{records:new Map([[remote.id,remote]]),storage:recoveryStorage(pending)});
 assert.equal(f.rich.content,'My unsaved body');assert.equal(f.root.querySelector('.studio-state').dataset.saveState,'error');await delay(850);f.root.click('save');await delay(20);
 assert.equal(f.records.get(remote.id).content,'Newer other window body');assert.ok(!f.calls.some(call=>call.method==='POST'&&call.route!=='/categories'));assert.ok(f.storage.has('awiw.studio.recovery.v1.'+remote.id));
});

test('a conflict can explicitly switch to the saved version without writing over it',async t=>{
 const original=savedDraft(),pending={...original,content:'My unsaved body'},remote={...original,revision:2,content:'Latest saved body'},f=await setup(t,{records:new Map([[remote.id,remote]]),storage:recoveryStorage(pending)});globalThis.confirm=()=>true;f.root.click('use-saved');await until(()=>f.rich.content==='Latest saved body');
 assert.equal(f.storage.get('awiw.studio.recovery.v1.'+remote.id),undefined);assert.equal(f.root.querySelector('.studio-state').dataset.saveState,'saved');assert.equal(f.records.get(remote.id).revision,2);assert.ok(!f.calls.some(call=>call.method==='POST'&&call.route!=='/categories'));
});

test('temporary local save failure preserves edits and retrying on return saves the same draft',async t=>{
 const f=await setup(t),draft=await f.images();f.setSaveError(true);f.root.input('title','Unsaved during outage');await until(()=>f.root.querySelector('.studio-state').dataset.saveState==='error');assert.equal(f.records.get(draft.id).title,'');assert.ok(f.storage.has('awiw.studio.recovery.v1.'+draft.id));
 await f.ui.unmount();f.setSaveError(false);f.ui.mount(f.root);await until(()=>f.records.get(draft.id).revision===2);assert.equal(f.records.get(draft.id).title,'Unsaved during outage');assert.equal(f.records.size,1);
});

test('page close keeps a recovery copy and starts a local flush without a discard warning',async t=>{
 const f=await setup(t),draft=await f.images();f.root.input('title','Saved from page lifecycle');const event=new Event('beforeunload',{cancelable:true});globalThis.window.dispatchEvent(event);assert.equal(event.defaultPrevented,false);assert.ok(f.storage.has('awiw.studio.recovery.v1.'+draft.id));await f.ui.flush();assert.equal(f.records.get(draft.id).title,'Saved from page lifecycle');
});


test('Studio simple settings exclude denoise and clip skip without dropping original metadata',async t=>{
 const f=await setup(t),draft=await f.images();f.root.metadata('{"seed":4,"denoise":0.8,"clipSkip":2}');f.root.parameter('steps','20');f.root.click('save');await until(()=>f.records.get(draft.id).revision===2);
 assert.ok(!f.root.html.includes('data-s-parameter="denoise"'));assert.ok(!f.root.html.includes('data-s-parameter="clipSkip"'));assert.ok(f.root.html.includes('data-s-parameter="scheduler"'));assert.ok(f.root.html.includes('data-s-parameter="Size"'));
 assert.deepEqual(f.records.get(draft.id).images[0].meta,{seed:4,denoise:0.8,clipSkip:2,steps:20});
});

test('Studio model picker browses immediately and supports local favorites and recent choices',async t=>{
 const version={id:555,modelId:55,modelName:'Cloud style',name:'v2',type:'LORA',baseModel:'SDXL',thumbnailUrl:'/api/civitai/media/'+ 'a'.repeat(64)};
 const f=await setup(t,{searchResult:{versions:[version]}});await f.images();f.root.click('find-resource');await until(()=>f.root.html.includes('Cloud style'));
 assert.ok(f.root.html.includes('studio-model-cover'));assert.ok(f.root.html.includes(version.thumbnailUrl));assert.ok(f.calls.some(c=>c.route.includes('source=all&q=')));
 f.root.click('resource-favorite','0');await until(()=>f.calls.some(c=>c.route.endsWith('/favorite')));await delay(5);f.root.click('resource-source','favorites');await until(()=>f.root.html.includes('Saved on this PC with the star button')&&f.root.html.includes('Cloud style'));
 assert.ok(f.root.html.includes('Cloud style'));f.root.click('choose-resource','0');await until(()=>f.calls.some(c=>c.route.endsWith('/selected')));f.root.click('resource-source','recent');await until(()=>f.root.html.includes('Versions recently selected in AWIW')&&f.root.html.includes('Cloud style'));
 assert.ok(f.root.html.includes('Cloud style'));await until(()=>f.root.html.includes('Added'));assert.ok(!f.calls.some(c=>/submit|upload/.test(c.route)));
});

test('rich editor commands and rendered edits flow into local autosave',async t=>{
 const f=await setup(t);f.root.click('kind','article');await delay(0);f.root.click('new');await until(()=>f.records.size===1);
 const editor=f.rich;editor.emitChange('A quiet forest');f.root.click('article-format','bold');
 assert.deepEqual(editor.formats,['bold']);assert.equal(globalThis.document.activeElement,editor.dom);
 editor.emitChange('A **quiet** forest');await f.ui.flush();assert.equal([...f.records.values()][0].content,'A **quiet** forest');assert.equal(f.rich,editor);assert.equal(editor.sets,0);
 f.root.click('new');await until(()=>f.records.size===2);assert.equal(editor.destroyed,true);assert.notEqual(f.rich,editor);
});

test('Studio favorites ignore repeated clicks for one pending version while other versions remain usable',async t=>{
 const first=deferred(),versions=[{id:555,modelName:'Cloud style',name:'v2'},{id:556,modelName:'Rain style',name:'v1'}];
 const f=await setup(t,{searchResult:{versions},beforeFavorite:async(body,id)=>{if(id===555)await first.promise;}});
 await f.images();f.root.click('find-resource');await until(()=>f.root.querySelectorAll('[data-s-star]').length===2);
 f.root.click('resource-favorite','0');f.root.click('resource-favorite','0');
 assert.equal(f.calls.filter(c=>c.route==='/resources/555/favorite').length,1);
 assert.equal(f.root.querySelectorAll('[data-s-star]')[0].disabled,true);
 assert.equal(f.root.querySelectorAll('[data-s-star]')[1].disabled,false);
 f.root.click('resource-favorite','1');await until(()=>f.root.querySelectorAll('[data-s-star]')[1].attributes['aria-pressed']==='true');
 first.resolve();await until(()=>f.root.querySelectorAll('[data-s-star]')[0].attributes['aria-pressed']==='true'&&!f.root.querySelectorAll('[data-s-star]')[0].disabled);
 assert.deepEqual(f.calls.filter(c=>c.route.endsWith('/favorite')).map(c=>c.body),[{favorite:true},{favorite:true}]);
});

test('Studio favorite stars apply the server result instead of toggling the stale local value',async t=>{
 const f=await setup(t,{searchResult:{versions:[{id:555,modelName:'Cloud style',name:'v2'}]},favoriteResult:()=>false});
 await f.images();f.root.click('find-resource');await until(()=>f.root.querySelector('[data-s-star]'));
 f.root.click('resource-favorite','0');await until(()=>f.calls.some(c=>c.route.endsWith('/favorite'))&&!f.root.querySelector('[data-s-star]').disabled);
 assert.equal(f.calls.find(c=>c.route.endsWith('/favorite')).body.favorite,true);
 assert.equal(f.root.querySelector('[data-s-star]').attributes['aria-pressed'],'false');
});

test('Removing a Studio favorite reloads the first page so subsequent pages do not skip models',async t=>{
 const versions=Array.from({length:5},(_,index)=>({id:index+1,modelName:'Favorite model '+(index+1),name:'v1'}));
 const f=await setup(t,{searchResult:{versions},favorites:versions.map(v=>v.id),resourcePageSize:2});
 await f.images();f.root.click('find-resource');await until(()=>f.root.querySelectorAll('[data-s-star]').length===2);
 f.root.click('resource-source','favorites');await until(()=>f.root.html.includes('Saved on this PC with the star button')&&f.root.querySelectorAll('[data-s-star]').length===2);
 f.root.click('resource-favorite','0');await until(()=>f.root.html.includes('Favorite model 3')&&!f.root.html.includes('Favorite model 1'));
 const requests=f.calls.filter(c=>c.method==='GET'&&c.route.includes('source=favorites'));
 assert.equal(requests.length,2);assert.ok(requests.every(c=>!c.route.includes('cursor=')));
 f.root.click('resource-more');await until(()=>f.root.querySelectorAll('.studio-resource-card').length===4);
 assert.deepEqual(f.root.querySelectorAll('.studio-resource-card-info').map(card=>card.querySelector('strong').textContent),['Favorite model 2','Favorite model 3','Favorite model 4','Favorite model 5']);
 assert.ok(f.root.querySelectorAll('[data-s-star]').every(star=>star.attributes['aria-pressed']==='true'));
});

test('A failed Studio favorite change releases its lock and can be retried',async t=>{
 let attempts=0;const f=await setup(t,{searchResult:{versions:[{id:555,modelName:'Cloud style',name:'v2'}]},beforeFavorite:()=>{if(++attempts===1)throw new Error('Favorite write failed');}});
 await f.images();f.root.click('find-resource');await until(()=>f.root.querySelector('[data-s-star]'));
 f.root.click('resource-favorite','0');await until(()=>f.root.html.includes('Favorite write failed'));
 assert.equal(f.root.querySelector('[data-s-star]').disabled,false);assert.equal(f.root.querySelector('[data-s-star]').attributes['aria-pressed'],'false');
 f.root.click('resource-favorite','0');await until(()=>f.root.querySelector('[data-s-star]').attributes['aria-pressed']==='true');
 assert.equal(attempts,2);assert.ok(!f.root.html.includes('Favorite write failed'));
});


test('an article loads missing categories in the background without replacing writing or its saved selection',async t=>{
 let release;const gate=new Promise(resolve=>{release=resolve;}),draft={...savedDraft(),category:{id:9,name:'tutorial'}},storage=new Map([['awiw.studio.last.v1',JSON.stringify({id:draft.id,kind:'article'})]]);
 const f=await setup(t,{records:new Map([[draft.id,draft]]),storage,beforeCategories:()=>gate,categoryResult:[{id:9,name:'tutorial'},{id:12,name:'workflows'}]});
 assert.equal(f.calls.filter(c=>c.route==='/categories'&&c.method==='POST').length,1);assert.match(f.root.html,/Loading Civitai categories/);assert.notEqual(f.rich.readOnly,true);
 assert.match(f.root.html,/<option value="9" selected>tutorial/);f.rich.emitChange('Text written while categories load');release();
 await until(()=>f.root.html.includes('value="12"'));assert.equal(f.rich.content,'Text written while categories load');assert.match(f.root.html,/<option value="9" selected>tutorial/);
 f.root.input('category','12');f.root.click('save');await until(()=>f.records.get(draft.id).category?.id===12);assert.equal(f.records.get(draft.id).content,'Text written while categories load');
});

test('cached article categories appear immediately and a failed refresh keeps them with a local retry state',async t=>{
 const draft=savedDraft(),storage=new Map([['awiw.studio.last.v1',JSON.stringify({id:draft.id,kind:'article'})]]),f=await setup(t,{records:new Map([[draft.id,draft]]),storage,cachedCategories:[{id:9,name:'tutorial'}],beforeCategories:()=>{throw new Error('Category service offline');}});
 assert.match(f.root.html,/>tutorial</);assert.equal(f.calls.filter(c=>c.route==='/categories'&&c.method==='POST').length,0);
 f.root.click('categories');await until(()=>f.root.html.includes('Retry categories'));assert.match(f.root.html,/>tutorial</);assert.equal(f.rich.content,draft.content);assert.equal(f.root.querySelector('[data-s-field="category"]').disabled,false);
});

test('a failed initial category lookup does not retry on every redraw and can recover explicitly',async t=>{
 let fail=true;const draft=savedDraft(),storage=new Map([['awiw.studio.last.v1',JSON.stringify({id:draft.id,kind:'article'})]]),f=await setup(t,{records:new Map([[draft.id,draft]]),storage,beforeCategories:()=>{if(fail)throw new Error('Offline');}});
 await until(()=>f.root.html.includes('Categories unavailable'));f.root.click('open-drafts');f.root.click('close-draftsOpen');
 assert.equal(f.calls.filter(c=>c.route==='/categories'&&c.method==='POST').length,1);fail=false;f.root.click('categories');await until(()=>f.root.html.includes('>tutorial<'));assert.doesNotMatch(f.root.html,/Categories unavailable/);
});

test('local writing templates are previewed first and applied only by an explicit body action',async t=>{
 const draft={...savedDraft(),category:{id:9,name:'tutorial'},coverId:'keep-cover'},storage=new Map([['awiw.studio.last.v1',JSON.stringify({id:draft.id,kind:'article'})]]),template={id:'guide',name:'Practical guide',description:'A repeatable explanation',content:'# New guide\n\nA practical outline.'},f=await setup(t,{records:new Map([[draft.id,draft]]),storage,templates:[template],cachedCategories:[draft.category]});
 f.root.emit('change',{dataset:{},value:'guide',hasAttribute:key=>key==='data-s-template'});await until(()=>f.root.html.includes('Template preview'));
 assert.equal(f.rich.content,'Saved body');assert.equal(f.records.get(draft.id).revision,1);assert.match(f.root.html,/Local writing templates/);
 f.root.click('template-apply');assert.equal(f.rich.content,'Saved body');globalThis.confirm=()=>true;f.root.click('template-apply');await until(()=>f.rich.content===template.content);
 f.root.click('save');await until(()=>f.records.get(draft.id).revision===2);assert.equal(f.records.get(draft.id).coverId,'keep-cover');assert.deepEqual(f.records.get(draft.id).category,draft.category);assert.equal(f.records.get(draft.id).content,template.content);
});
