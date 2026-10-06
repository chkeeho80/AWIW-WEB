import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyWorkspace, localCanvasUrl } from '../src/comfy-workspace.js';
import { setLocale } from '../src/i18n.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
class Node {
  isConnected=true; children=[]; dataset={}; style={}; hidden=false; disabled=false; open=false; listeners=new Map(); markup=''; parts=new Map(); attributes=new Map(); writes=0;textContent='';value='';navigations=[];
  classList={add(){},remove(){}};
  set innerHTML(value){
    this.markup=value;this.writes++;this.parts=new Map();
    for(const match of value.matchAll(/\b(data-(?:canvas|node-pack|workflow-template|execution)[a-z-]*)(?:="([^"]*)")?/g)){
      const selector='['+match[1]+(match[2]!==undefined?'="'+match[2]+'"':'')+']';
      const node=new Node();node.selector=selector;node.parent=this;node.setAttribute(match[1],match[2]??'');this.parts.set(selector,node);
    }
  }
  get innerHTML(){return this.markup;}
  get src(){return this._src;} set src(value){this._src=value;this.navigations.push(value);}
  querySelector(selector){return this.parts.get(selector)||[...this.children,...this.parts.values()].map(child=>child.matches(selector)?child:child.querySelector(selector)).find(Boolean)||null;}
  querySelectorAll(selector){return [...new Set([...this.children,...this.parts.values()].flatMap(child=>[...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)]))];}
  matches(selector){return selector.split(',').some(part=>{const item=part.trim();if(this.selector===item)return true;const attribute=item.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);if(!attribute)return false;const key=attribute[1].startsWith('data-')?attribute[1].slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase()):null;const value=this.attributes.get(attribute[1])??(key?this.dataset[key]:undefined);return value!==undefined&&(attribute[2]===undefined||value===attribute[2]);});}
  closest(selector){return this.matches(selector)?this:this.parent?.closest(selector)||null;}
  setAttribute(name,value){this.attributes.set(name,String(value));if(name.startsWith('data-'))this.dataset[name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=String(value);}
  getAttribute(name){return this.attributes.get(name)??null;} hasAttribute(name){return this.attributes.has(name);} removeAttribute(name){this.attributes.delete(name);if(name.startsWith('data-'))delete this.dataset[name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())];}
  append(node){this.children.push(node);node.parent=this;} insertAdjacentElement(_,node){this.append(node);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);this.isConnected=false;}
  focus(){if(globalThis.document)document.activeElement=this;} showModal(){this.open=true;} close(){this.open=false;}
  addEventListener(type,fn,{signal}={}){if(signal?.aborted)return;let listeners=this.listeners.get(type);if(!listeners)this.listeners.set(type,listeners=new Set());listeners.add(fn);signal?.addEventListener('abort',()=>listeners.delete(fn),{once:true});}
  removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}
  fire(type,target=this){const event={type,target,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};return Promise.all([...this.listeners.get(type)||[]].map(fn=>fn(event)));}
}
function browser(t) {
  const old={document:globalThis.document,location:globalThis.location,setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout,confirm:globalThis.confirm};
  const anchor=new Node(),body=new Node(),created=[],intervals=new Map(),timeouts=new Map();let id=0;
  globalThis.document=Object.assign(new Node(),{body,documentElement:{lang:'en'},hidden:false,getElementById:()=>anchor,createElement:tag=>{const node=new Node();node.tag=tag;created.push(node);return node;}});
  globalThis.location={origin:'http://127.0.0.1:4173'};globalThis.setInterval=(fn,ms)=>{intervals.set(++id,{fn,ms});return id;};globalThis.clearInterval=id=>intervals.delete(id);
  globalThis.setTimeout=(fn,ms)=>{timeouts.set(++id,{fn,ms});return id;};globalThis.clearTimeout=id=>timeouts.delete(id);
  globalThis.confirm=()=>{throw new Error('Native confirmation dialogs are unavailable in the embedded browser.');};
  t.after(()=>{setLocale('en');Object.assign(globalThis,old);}); return {anchor,created,intervals,timeouts,interval(ms){for(const interval of intervals.values())if(interval.ms===ms)interval.fn();},expire(){for(const [key,timeout] of [...timeouts]){timeouts.delete(key);timeout.fn();}}};
}
const env={id:'one',url:'http://127.0.0.1:8188/'};
test('native Comfy canvas survives navigation and keeps environment frames separate',async t=>{
  const b=browser(t); const workspace=createComfyWorkspace({api:async()=>({connection:'connected'}),esc:String});t.after(()=>workspace.unmount());
  workspace.mount(new Node(),{environment:env});await tick();
  const frame=b.created.find(n=>n.tag==='iframe'),surface=b.anchor.children[0];assert.equal(frame.src,env.url);
  workspace.unmount();assert.equal(surface.hidden,true);assert.equal(surface.children[0],frame);
  workspace.mount(new Node(),{environment:env});await tick();assert.equal(surface.children[0],frame);assert.equal(surface.hidden,false);
  workspace.mount(new Node(),{environment:{id:'two',url:'http://127.0.0.1:8189/'}});await tick();assert.equal(frame.hidden,true);assert.equal(surface.children.length,2);
});
test('an offline Comfy connection does not discard the already loaded canvas',async t=>{
  const b=browser(t);let connected=true;const workspace=createComfyWorkspace({api:async()=>({connection:connected?'connected':'offline'}),esc:String});t.after(()=>workspace.unmount());
  workspace.mount(new Node(),{environment:env});await tick();const frame=b.created.find(n=>n.tag==='iframe');workspace.unmount();connected=false;
  const host=new Node();workspace.mount(host,{environment:env});await tick();assert.match(host.querySelector('[data-canvas-status]').textContent,/Connection interrupted/);assert.equal(b.anchor.children[0].children[0],frame);
});
test('late connection checks cannot attach a canvas after leaving the workspace',async t=>{
  const b=browser(t);let finish;const workspace=createComfyWorkspace({api:()=>new Promise(resolve=>{finish=resolve;}),esc:String});
  workspace.mount(new Node(),{environment:env});workspace.unmount();finish({connection:'connected'});await tick();assert.equal(b.created.filter(n=>n.tag==='iframe').length,0);
});

test('workflow preflight shares an in-flight connection check and ignores late results after navigation',async t=>{
  const b=browser(t),host=new Node();let finish,checks=0;
  const workspace=createComfyWorkspace({esc:String,api:path=>{
    if(path.endsWith('/check')){checks++;return new Promise(resolve=>{finish=resolve;});}
    return Promise.resolve(nodePackStatus());
  }});t.after(()=>workspace.unmount());
  workspace.mount(host,{environment:env});
  const click=host.fire('click',host.querySelector('[data-canvas="templates"]'));
  b.interval(10000);assert.equal(checks,1);
  workspace.unmount();finish({connection:'connected'});await click;await tick();
  assert.equal(b.created.filter(node=>node.tag==='iframe'||node.tag==='dialog').length,0);
});
test('native iframe URL is local, separate from AWIW, and retains same-site loopback naming',()=>{
  const parent='http://localhost:4173';assert.equal(localCanvasUrl(env.url,parent),'http://localhost:8188/');
  for(const url of ['https://example.com/','http://127.0.0.1:4173/','http://localhost:4173/','http://user:pass@localhost:8188/','http://localhost:8188/?token=abc','javascript:alert(1)'])assert.throws(()=>localCanvasUrl(url,parent));
});

async function reloadFixture(t){
  const b=browser(t),host=new Node(),toasts=[];
  const workspace=createComfyWorkspace({esc:String,toast:value=>toasts.push(value),api:async()=>({connection:'connected'})});
  t.after(()=>workspace.unmount());workspace.mount(host,{environment:env});await tick();
  const frame=b.created.find(node=>node.tag==='iframe');
  const click=async(action,targetHost=host)=>{const target=targetHost.querySelector(`[data-canvas="${action}"]`);assert.ok(target,`UI action ${action} exists`);await targetHost.fire('click',target);await tick();};
  return{b,host,toasts,workspace,frame,click,dialog:()=>host.querySelector('[data-canvas-reload-dialog]'),status:()=>host.querySelector('[data-canvas-status]').textContent};
}

test('reload uses an in-page confirmation and cancel leaves the live workflow untouched',async t=>{
  const f=await reloadFixture(t),opener=f.host.querySelector('[data-canvas="reload"]');opener.focus();
  await f.click('reload');const dialog=f.dialog();assert.ok(dialog?.open);assert.match(dialog.innerHTML,/save|saved|workflow/i);
  assert.equal(f.frame.navigations.length,1);assert.equal(f.frame.src,env.url);
  await f.click('cancel-reload');assert.equal(f.dialog(),null);assert.equal(document.activeElement,opener);
  assert.equal(f.frame.navigations.length,1);assert.equal(f.b.created.filter(node=>node.tag==='iframe').length,1);
});

test('Escape dismisses the reload confirmation without navigating or replacing the frame',async t=>{
  const f=await reloadFixture(t);await f.click('reload');await f.dialog().fire('cancel');
  assert.equal(f.dialog(),null);assert.deepEqual(f.frame.navigations,[env.url]);
});

test('confirmed reload navigates the same iframe, reports loading, and completes after load',async t=>{
  const f=await reloadFixture(t);await f.click('reload');await f.click('confirm-reload');
  const firstUrl=new URL(f.frame.src);assert.equal(firstUrl.origin,new URL(env.url).origin);assert.equal(firstUrl.pathname,'/');assert.ok(firstUrl.searchParams.get('awiw_reload'));
  assert.equal(f.frame.dataset.source,env.url);assert.equal(f.b.anchor.children[0].children[0],f.frame);assert.equal(f.frame.navigations.length,2);
  assert.equal(f.dialog(),null);assert.equal(f.host.querySelector('[data-canvas="reload"]').disabled,true);assert.match(f.status(),/reloading/i);
  f.b.interval(10000);await tick();assert.match(f.status(),/reloading/i);assert.equal(f.frame.src,firstUrl.href);
  await f.frame.fire('load');await tick();assert.equal(f.host.querySelector('[data-canvas="reload"]').disabled,false);assert.doesNotMatch(f.status(),/reloading/i);
  assert.ok((f.frame.listeners.get('load')?.size||0)>=4,'all three feature bridges remain bound after loading');
  await f.click('reload');await f.click('confirm-reload');assert.notEqual(f.frame.src,firstUrl.href);assert.equal(f.frame.dataset.source,env.url);
  assert.equal(f.b.created.filter(node=>node.tag==='iframe').length,1);
  await f.frame.fire('load');
});

test('repeated reload clicks while navigation is pending cannot start a second navigation',async t=>{
  const f=await reloadFixture(t);await f.click('reload');const oldConfirm=f.dialog().querySelector('[data-canvas="confirm-reload"]');
  await f.click('confirm-reload');const url=f.frame.src;
  await f.host.fire('click',oldConfirm);await f.click('reload');assert.equal(f.frame.src,url);assert.equal(f.frame.navigations.length,2);assert.equal(f.dialog(),null);
  await f.frame.fire('load');
});

test('failed iframe navigation remains visible across connection checks and can be retried',async t=>{
  const f=await reloadFixture(t);await f.click('reload');await f.click('confirm-reload');const firstUrl=f.frame.src;
  await f.frame.fire('error');await tick();const failure=f.status();assert.match(failure,/reload|load/i);assert.doesNotMatch(failure,/reloading/i);
  assert.equal(f.host.querySelector('[data-canvas="reload"]').disabled,false);f.b.interval(10000);await tick();assert.equal(f.status(),failure);
  await f.click('reload');await f.click('confirm-reload');assert.notEqual(f.frame.src,firstUrl);assert.equal(f.b.anchor.children[0].children[0],f.frame);
  await f.frame.fire('load');await tick();assert.doesNotMatch(f.status(),/failed|reload/i);
});

test('reload timeout exposes a retry without destroying the workflow iframe',async t=>{
  const f=await reloadFixture(t);await f.click('reload');await f.click('confirm-reload');
  assert.ok([...f.b.timeouts.values()].some(timer=>timer.ms===30000));f.b.expire();await tick();
  assert.equal(f.host.querySelector('[data-canvas="reload"]').disabled,false);assert.match(f.status(),/reload|load/i);assert.doesNotMatch(f.status(),/reloading/i);
  assert.equal(f.b.anchor.children[0].children[0],f.frame);await f.click('reload');assert.ok(f.dialog()?.open);await f.click('cancel-reload');
});

test('an unconfirmed reload restores existing canvas integrations, then accepts only a newly ready document',async t=>{
  const oldWindow=globalThis.window,listeners=new Set(),posts=[];
  const scope={addEventListener(type,fn){if(type==='message')listeners.add(fn);},removeEventListener(type,fn){if(type==='message')listeners.delete(fn);}};
  globalThis.window=scope;t.after(()=>{globalThis.window=oldWindow;});
  const f=await reloadFixture(t);
  f.frame.contentWindow={postMessage(message,origin){posts.push({message,origin});}};
  const send=data=>{const event={source:f.frame.contentWindow,origin:new URL(env.url).origin,data:{channel:'awiw-comfy-workflow-import',version:1,...data}};for(const fn of [...listeners])fn(event);};
  send({type:'ready',sessionId:'old'});
  await f.click('reload');await f.click('confirm-reload');
  const baselineProbe=posts.filter(post=>post.message.channel==='awiw-comfy-workflow-import'&&post.message.type==='discover').at(-1);
  assert.ok(baselineProbe);send({type:'result',requestId:baselineProbe.message.requestId,ok:true,data:{sessionId:'old',formats:['comfy-ui']}});
  assert.equal(f.frame.listeners.get('load').size,1,'only the read-only reload controller remains attached');
  send({type:'ready',sessionId:'old'});f.b.interval(10000);await tick();assert.match(f.status(),/reloading/i);
  f.b.expire();await tick();
  const existingProbe=posts.filter(post=>post.message.channel==='awiw-comfy-workflow-import'&&post.message.type==='discover').at(-1);
  assert.ok(existingProbe);send({type:'result',requestId:existingProbe.message.requestId,ok:true,data:{sessionId:'old',formats:['comfy-ui']}});
  assert.equal(f.host.querySelector('[data-canvas-status]').dataset.state,'reloadUnconfirmed');
  assert.ok(f.frame.listeners.get('load').size>=6,'timeout reattaches integrations to the retained canvas');
  assert.equal(f.host.querySelector('[data-canvas="reload"]').disabled,false);
  assert.equal(f.toasts.some(value=>value==='Canvas reloaded.'),false);
  send({type:'ready',sessionId:'new'});
  const probe=posts.filter(post=>post.message.channel==='awiw-comfy-workflow-import'&&post.message.type==='discover').at(-1);
  assert.ok(probe);send({type:'result',requestId:probe.message.requestId,ok:true,data:{sessionId:'new',formats:['comfy-ui']}});
  assert.equal(f.status(),'Connected');assert.equal(f.toasts.filter(value=>value==='Canvas reloaded.').length,1);
  assert.equal(f.frame.navigations.length,2);assert.equal(f.b.anchor.children[0].children[0],f.frame);
  assert.ok(posts.every(post=>['discover','subscribe','unsubscribe'].includes(post.message.type)),'reload never sends a mutating workflow command');
});

test('a pending reload survives route navigation without a hidden environment changing current status',async t=>{
  const f=await reloadFixture(t);await f.click('reload');await f.click('confirm-reload');const url=f.frame.src;
  f.workspace.unmount();assert.equal(f.b.anchor.children[0].children[0],f.frame);
  const otherHost=new Node(),otherEnv={id:'two',url:'http://127.0.0.1:8189/'};f.workspace.mount(otherHost,{environment:otherEnv});await tick();
  const otherStatus=otherHost.querySelector('[data-canvas-status]').textContent;assert.equal(f.frame.hidden,true);await f.frame.fire('load');await tick();
  assert.equal(otherHost.querySelector('[data-canvas-status]').textContent,otherStatus);
  f.workspace.mount(f.host,{environment:env});await tick();assert.equal(f.frame.hidden,false);assert.equal(f.frame.src,url);assert.equal(f.frame.navigations.length,2);
  assert.equal(f.host.querySelector('[data-canvas="reload"]').disabled,false);assert.doesNotMatch(f.status(),/reloading/i);
});

test('leaving the workspace dismisses reload confirmation without applying it to another environment',async t=>{
  const f=await reloadFixture(t);await f.click('reload');const dialog=f.dialog();
  f.workspace.unmount();assert.equal(dialog.isConnected,false);assert.deepEqual(f.frame.navigations,[env.url]);
  const otherHost=new Node();f.workspace.mount(otherHost,{environment:{id:'two',url:'http://127.0.0.1:8189/'}});await tick();
  assert.equal(otherHost.querySelector('[data-canvas-reload-dialog]'),null);assert.equal(f.frame.navigations.length,1);
});

const nodePackStatus=(patch={})=>({state:'missing',canInstall:true,runtime:'stopped',loaded:false,targetPath:'C:\\ComfyUI\\custom_nodes\\Anythingwhatiwant',bundleVersion:'1.0.0',bundleId:'awiw-nodes-v1',...patch});
async function nodePackFixture(t,initial=nodePackStatus()){
  const b=browser(t),host=new Node(),calls=[],posts=[];let current=initial;
  const workspace=createComfyWorkspace({esc:String,api:async(path,body)=>{
    calls.push({path,body});
    if(path.endsWith('/node-pack'))return current;
    return {connection:'connected'};
  }});
  t.after(()=>workspace.unmount());workspace.mount(host,{environment:env});await tick();
  const frame=b.created.find(node=>node.tag==='iframe');frame.contentWindow={postMessage(message,origin){posts.push({message,origin});}};
  const click=async action=>{const target=host.querySelector(`[data-canvas="${action}"]`);assert.ok(target);await host.fire('click',target);await tick();};
  return {b,host,workspace,calls,posts,click,setStatus(value){current=value;},
    packDialog:()=>host.querySelector('[aria-labelledby="comfy-node-pack-title"]'),
    workflowDialog:()=>host.querySelector('[aria-labelledby="comfy-template-title"]'),
  };
}

test('AWIW node installation stays immediately before Create workflow in the workspace toolbar',async t=>{
  const f=await nodePackFixture(t);
  const nodes=f.host.innerHTML.indexOf('data-canvas="nodes"'),templates=f.host.innerHTML.indexOf('data-canvas="templates"');
  assert.ok(nodes>=0&&templates>nodes);
  assert.doesNotMatch(f.host.innerHTML.slice(nodes+'data-canvas="nodes"'.length,templates),/data-canvas="/);
  assert.equal(f.host.querySelector('[data-canvas="nodes"]').title,'Install AWIW nodes');
  await f.click('nodes');assert.ok(f.packDialog()?.open);assert.equal(f.workflowDialog(),null);
});

test('Create workflow with missing AWIW nodes opens installation guidance without installing or discovering a workflow',async t=>{
  const f=await nodePackFixture(t),postCount=f.calls.filter(call=>call.body!==undefined&&!call.path.endsWith('/check')).length;
  await f.click('templates');
  assert.ok(f.packDialog()?.open);assert.match(f.packDialog().innerHTML,/AWIW nodes are not installed/);
  assert.ok(f.packDialog().querySelector('[data-node-pack="install"]'));
  assert.equal(f.workflowDialog(),null);assert.equal(f.posts.length,0);
  assert.equal(f.calls.filter(call=>call.body!==undefined&&!call.path.endsWith('/check')).length,postCount);
  assert.equal(f.calls.filter(call=>call.path.endsWith('/node-pack/install')).length,0);
});

for(const state of ['installed','existing','update-available'])test(`Create workflow permits ${state} AWIW nodes only after current loaded status is confirmed`,async t=>{
  const f=await nodePackFixture(t,nodePackStatus({state,canInstall:false,runtime:'running',loaded:true}));
  const checks=f.calls.filter(call=>call.path.endsWith('/node-pack')).length;
  await f.click('templates');
  assert.equal(f.calls.filter(call=>call.path.endsWith('/node-pack')).length,checks+1);
  assert.ok(f.workflowDialog()?.open);assert.match(f.workflowDialog().innerHTML,/Create workflow/);assert.equal(f.packDialog(),null);
  assert.deepEqual(f.posts.map(post=>post.message.type),['discover']);
  assert.equal(f.posts[0].message.channel,'awiw-comfy-workflow');
  assert.equal(f.calls.filter(call=>call.path.endsWith('/node-pack/install')).length,0);
  if(state==='update-available'){assert.equal(f.host.querySelector('[data-canvas="nodes"]').title,'AWIW nodes · update available');assert.equal(f.host.querySelector('[data-canvas="nodes"]').dataset.nodeState,'update-available');}
});

test('Create workflow rechecks a previously ready pack and blocks if ComfyUI has stopped',async t=>{
  const f=await nodePackFixture(t,nodePackStatus({state:'installed',canInstall:false,runtime:'running',loaded:true}));
  f.setStatus(nodePackStatus({state:'installed',canInstall:false,runtime:'stopped',loaded:false}));await f.click('templates');
  assert.ok(f.packDialog()?.open);assert.match(f.packDialog().innerHTML,/Start ComfyUI in Launcher/);
  assert.equal(f.workflowDialog(),null);assert.equal(f.posts.length,0);
});

for(const lateStatus of [nodePackStatus(),nodePackStatus({state:'installed',canInstall:false,runtime:'running',loaded:true})])test(`late ${lateStatus.state} node status after a route switch never opens either old dialog`,async t=>{
  const b=browser(t),host=new Node();let delay=false,finish;
  const workspace=createComfyWorkspace({esc:String,api:path=>{
    if(path==='/environments/one/node-pack'&&delay)return new Promise(resolve=>{finish=resolve;});
    if(path.endsWith('/node-pack'))return Promise.resolve(nodePackStatus({state:'installed',canInstall:false,runtime:'running',loaded:true}));
    return Promise.resolve({connection:'connected'});
  }});
  t.after(()=>workspace.unmount());workspace.mount(host,{environment:env});await tick();delay=true;
  const click=host.fire('click',host.querySelector('[data-canvas="templates"]'));await tick();assert.equal(typeof finish,'function');
  workspace.unmount();const otherHost=new Node();workspace.mount(otherHost,{environment:{id:'two',url:'http://127.0.0.1:8189/'}});await tick();
  finish(lateStatus);await click;await tick();
  for(const target of [host,otherHost]){
    assert.equal(target.querySelector('[aria-labelledby="comfy-node-pack-title"]'),null);
    assert.equal(target.querySelector('[aria-labelledby="comfy-template-title"]'),null);
  }
  assert.equal(b.created.filter(node=>node.tag==='dialog').length,0);
});
