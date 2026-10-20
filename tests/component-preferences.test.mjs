import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createComponentPreferences, assetLeavesWithComponents} from '../src/component-preferences.js';
import {createComponentSettings} from '../src/component-settings.js';

const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const setting=(visible,visibility='auto',activated=visible)=>({visible,visibility,activated});
const leaves=[['models','Models'],['components','Components'],['gallery','Gallery']];

test('Korean component settings names the localized asset navigation path',()=>{
  const preferences={get:()=>({loaded:true,busy:false,visible:true,visibility:'show'})};
  const ui=createComponentSettings({preferences,tr:(_en,ko)=>ko,escapeHtml:String,navigate:()=>{}});
  const html=ui.render();
  assert.match(html,/자산 → 보조 모델/);
  assert.doesNotMatch(html,/Assets|Components/);
});

test('fresh navigation has two tabs; persisted registration activates Components without starting scans',async()=>{
  const requests=[],changes=[];let server=setting(false);
  const prefs=createComponentPreferences({request:async(url,options)=>{requests.push({url,options});return Response.json(server);},onChange:next=>changes.push(next)});
  assert.deepEqual(assetLeavesWithComponents(leaves,prefs.get().visible).map(l=>l[0]),['models','gallery']);
  await prefs.refresh();assert.equal(prefs.get().loaded,true);
  server=setting(true);await prefs.refresh();
  assert.deepEqual(assetLeavesWithComponents(leaves,prefs.get().visible).map(l=>l[0]),['models','components','gallery']);
  assert.ok(requests.every(({url,options})=>url==='/api/components/settings'&&options.method==='GET'));
  assert.equal(changes.at(-1).activated,true);prefs.dispose();
});

test('a late automatic preference read cannot undo a user hide choice',async()=>{
  const old=deferred(),calls=[];
  const prefs=createComponentPreferences({request:async(url,options)=>{
    calls.push(options);return options.method==='GET'?old.promise:Response.json(setting(false,'hide',true));
  }});
  const first=prefs.refresh(),joined=prefs.refresh();assert.equal(first,joined);
  await tick();
  await prefs.setVisibility('hide');assert.equal(calls[0].signal.aborted,true);
  assert.equal(calls[1].headers['X-AWIW-Request'],'1');
  old.resolve(Response.json(setting(true)));await first;
  assert.equal(prefs.get().visibility,'hide');assert.equal(prefs.get().visible,false);prefs.dispose();
});

test('registration and newer accepted settings supersede an in-flight pre-registration read',async()=>{
  const first=deferred(),second=deferred();let reads=0;
  const prefs=createComponentPreferences({request:()=>++reads===1?first.promise:second.promise});
  const before=prefs.refresh();await tick();const after=prefs.refresh({force:true});await tick();assert.equal(reads,2);
  second.resolve(Response.json(setting(true)));await after;
  first.resolve(Response.json(setting(false)));await before;assert.equal(prefs.get().visible,true);
  const late=deferred();const other=createComponentPreferences({request:()=>late.promise});
  const read=other.refresh();await tick();other.accept(setting(true));late.resolve(Response.json(setting(false)));await read;
  assert.equal(other.get().visible,true);prefs.dispose();other.dispose();
});

test('a synchronous transport error leaves Retry able to issue a new request',async()=>{
  let requests=0;
  const prefs=createComponentPreferences({request:()=>{if(++requests===1)throw new Error('Offline');return Response.json(setting(true));}});
  await prefs.refresh();assert.match(prefs.get().error,/Offline/);await prefs.refresh();assert.equal(requests,2);assert.equal(prefs.get().visible,true);prefs.dispose();
});

test('failed saves preserve the confirmed category and can be retried; disposed reads are ignored',async()=>{
  const late=deferred();let fail=true,hold=false,notifications=0;
  const prefs=createComponentPreferences({request:async(url,options)=>hold?late.promise:options.method==='PUT'&&fail?Response.json({error:{message:'Settings unavailable'}},{status:503}):Response.json(setting(options.method==='GET','auto',true)),onChange:()=>notifications++});
  await prefs.refresh();await prefs.setVisibility('hide');
  assert.equal(prefs.get().visible,true);assert.equal(prefs.get().busy,false);assert.match(prefs.get().error,/unavailable/);
  fail=false;await prefs.refresh();assert.equal(prefs.get().error,'');
  hold=true;const read=prefs.refresh();prefs.dispose();const count=notifications;
  late.resolve(Response.json(setting(false)));await read;assert.equal(notifications,count);assert.equal(prefs.get().visible,true);
});

test('settings changes the shared preference and opens the supporting library without scanning',async t=>{
  const dom=new JSDOM('<main></main>',{url:'http://localhost/'});t.after(()=>dom.window.close());
  const root=dom.window.document.querySelector('main'),calls=[],destinations=[];
  const prefs=createComponentPreferences({request:async(url,options)=>{
    calls.push({url,options});const visibility=options.body?JSON.parse(options.body).visibility:'auto';
    return Response.json(setting(visibility==='show',visibility));
  }});
  const ui=createComponentSettings({preferences:prefs,tr:en=>en,escapeHtml:String,navigate:route=>destinations.push(route)});
  t.after(()=>{ui.unmount();prefs.dispose();});ui.mount(root);await tick();await tick();
  assert.equal(root.querySelector('#component-visibility').disabled,false);
  const select=root.querySelector('#component-visibility');select.value='show';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  await tick();await tick();assert.equal(prefs.get().visible,true);
  root.querySelector('[data-component-setting-open]').click();assert.deepEqual(destinations,['assets/components']);
  assert.ok(calls.every(call=>call.url==='/api/components/settings'));
  assert.equal(calls.filter(call=>call.options.method==='PUT').length,1);
});
