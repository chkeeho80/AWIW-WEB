import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createCivitai} from '../src/civitai.js';
import {getLocale, setLocale} from '../src/i18n.js';

async function until(predicate) {
  for (let n=0; n<150 && !predicate(); n++) await tick();
  assert.ok(predicate(), 'The Civitai download interaction did not finish.');
}
const deferred = () => {let resolve; const promise=new Promise(done=>{resolve=done;}); return {promise, resolve};};

class Surface {
  isConnected=true; html=''; dialogs=[]; dialog=null;
  set innerHTML(value) {
    this.html=value;
    this.dialog=value.includes('id="c-download-dialog"') ? {
      open:false, showModal(){this.open=true;}, close(){this.open=false;}, oncancel:null,
    } : null;
    if (this.dialog) this.dialogs.push(this.dialog);
  }
  get innerHTML(){return this.html;}
  querySelector(selector) {return selector==='#c-download-dialog' ? this.dialog : null;}
  click(action, value='') {this.onclick?.({target:{closest:()=>({dataset:{cAction:action, value:String(value)}})}});}
  destination(value) {this.onchange?.({target:{id:'c-destination', value}});}
  hideNotice(checked) {this.onchange?.({target:{id:'c-hide-download-notice', checked}});}
  escape() {let prevented=false; this.dialog?.oncancel?.({preventDefault(){prevented=true;}}); return prevented;}
}

async function fixture(t, {locale='en', sources, version:versionOverride={}, settings:settingsOverride={}}={}) {
  const originalFetch=globalThis.fetch, originalLocale=getLocale();
  const calls=[], toasts=[], navigations=[];
  const version={id:34, modelId:12, modelName:'Example model', name:'Version 2', type:'Checkpoint', baseModel:'Anima',
    description:'Provider description', triggerWords:[], images:[], files:[{id:56, name:'weights.safetensors', sizeKB:1024, hashes:{SHA256:'a'.repeat(64)}}], ...versionOverride};
  const folders=sources||[{id:'first-source',path:'X:/Existing Models'}, {id:'chosen-source',path:'Y:/Selected Models'}];
  let storedSettings={downloadDefaultPath:'Z:/Downloads',downloadRouting:{defaultPath:'Z:/Downloads',kinds:{},categories:{}},showDownloadLocationNotice:true,...settingsOverride};
  let settingsReadHandler=()=>storedSettings;
  let settingsSaveHandler=body=>{storedSettings={...storedSettings,...body};return storedSettings;};
  let planHandler=body=>({versionId:body.versionId, fileId:body.fileId, filename:version.files[0].name,
    path:body.sourceId ? 'Y:/Selected Models/weights.safetensors' : 'Z:/Downloads/Diffusion/ANI/weights.safetensors',
    group:'diffusion', family:'ANI', rule:body.sourceId ? 'manual' : 'default'});
  let transferHandler=()=>({id:'download_1',status:'queued'});
  globalThis.fetch=async(url, options={})=>{
    const route=String(url).split('?')[0], body=options.body ? JSON.parse(options.body) : null;
    const call={route, method:options.method||'GET', body, signal:options.signal}; calls.push(call);
    let result;
    if (route==='/api/model-sources') result={items:folders};
    else if (route==='/api/civitai/settings') result=call.method==='POST' ? await settingsSaveHandler(body) : await settingsReadHandler();
    else if (route==='/api/civitai/search') result={versions:[version]};
    else if (route==='/api/civitai/download/plan') result=await planHandler(body);
    else if (route==='/api/civitai/download') result=await transferHandler(body);
    else assert.fail('Unexpected request '+call.method+' '+route);
    return result instanceof Response ? result : Response.json(result);
  };
  setLocale(locale);
  const ui=createCivitai({toast:value=>toasts.push(value),navigate:(...args)=>navigations.push(args)}), root=new Surface();
  t.after(()=>{ui.unmount();globalThis.fetch=originalFetch;setLocale(originalLocale);});
  ui.setContentRatings({configured:true,levels:['PG'],mask:1,revision:1});
  ui.openSearch('version:34'); ui.mount(root);
  await until(()=>root.html.includes('weights.safetensors') && !/role="status"/.test(root.html));
  return {ui, root, calls, toasts, navigations, version,
    plans:()=>calls.filter(call=>call.route==='/api/civitai/download/plan'),
    transfers:()=>calls.filter(call=>call.route==='/api/civitai/download'),
    settingsReads:()=>calls.filter(call=>call.route==='/api/civitai/settings'&&call.method==='GET'),
    settingsWrites:()=>calls.filter(call=>call.route==='/api/civitai/settings'&&call.method==='POST'),
    settings:()=>storedSettings, setSettings:value=>{storedSettings={...storedSettings,...value};},
    setSettingsReadHandler:handler=>{settingsReadHandler=handler;},
    setSettingsSaveHandler:handler=>{settingsSaveHandler=handler;},
    setPlanHandler:handler=>{planHandler=handler;}, setTransferHandler:handler=>{transferHandler=handler;},
    async review(){root.click('download',56);await until(()=>root.dialog?.open && !/role="status"/.test(root.html));},
  };
}

test('automatic download plans before transfer and confirms the reviewed destination without sourceId', async t=>{
  const f=await fixture(t);
  assert.match(f.root.html,/<option value="">Automatic · category folders<\/option>/);
  assert.doesNotMatch(f.root.html,/<option value="first-source" selected/);
  await f.review();
  assert.equal(f.transfers().length,0);
  assert.deepEqual(f.plans()[0].body,{versionId:34,fileId:56});
  assert.match(f.root.html,/Diffusion \/ ANI/);
  assert.match(f.root.html,/Z:\/Downloads\/Diffusion\/ANI\/weights\.safetensors/);
  f.root.click('start-download');await until(()=>f.toasts.length===1);
  assert.deepEqual(f.transfers()[0].body,{versionId:34,fileId:56,expectedDestination:'Z:/Downloads/Diffusion/ANI/weights.safetensors'});
  assert.equal(f.root.dialog,null);
  assert.ok(f.calls.indexOf(f.plans()[0])<f.calls.indexOf(f.transfers()[0]));
});

test('a selected source overrides automatic routing only when explicitly chosen', async t=>{
  const f=await fixture(t);f.root.destination('chosen-source');await f.review();
  assert.deepEqual(f.plans()[0].body,{versionId:34,fileId:56,sourceId:'chosen-source'});
  assert.match(f.root.html,/This download only/);
  f.root.click('start-download');await until(()=>f.toasts.length===1);
  assert.deepEqual(f.transfers()[0].body,{versionId:34,fileId:56,sourceId:'chosen-source',expectedDestination:'Y:/Selected Models/weights.safetensors'});
  f.root.destination('');await f.review();
  assert.deepEqual(f.plans()[1].body,{versionId:34,fileId:56});
});

test('Cancel and the dialog cancel event dismiss a review without a transfer', async t=>{
  const f=await fixture(t);await f.review();const first=f.root.dialog;
  f.root.click('close-download');assert.equal(f.root.dialog,null);assert.equal(first.open,false);
  await f.review();const second=f.root.dialog;
  assert.equal(f.root.escape(),true);assert.equal(f.root.dialog,null);assert.equal(second.open,false);
  assert.equal(f.plans().length,2);assert.equal(f.transfers().length,0);assert.equal(f.toasts.length,0);
});

test('a failed plan starts no transfer and can be retried from the file action', async t=>{
  const f=await fixture(t);f.setPlanHandler(()=>Response.json({error:{message:'Choose a default download folder.'}},{status:409}));
  f.root.click('download',56);await until(()=>f.root.html.includes('Choose a default download folder.'));
  assert.equal(f.root.dialog,null);assert.equal(f.transfers().length,0);
  f.setPlanHandler(body=>({...body,filename:'weights.safetensors',path:'Z:/Fixed/weights.safetensors',group:'diffusion',family:'ANI',rule:'category'}));
  await f.review();assert.match(f.root.html,/Category folder/);assert.doesNotMatch(f.root.html,/Choose a default download folder\./);
  assert.equal(f.transfers().length,0);
});

test('a destination conflict keeps the review open and Refresh location confirms a new plan before retry', async t=>{
  const f=await fixture(t);await f.review();
  f.setTransferHandler(()=>Response.json({error:{message:'Download destination changed. Review it again.'}},{status:409}));
  f.root.click('start-download');await until(()=>f.root.html.includes('Download destination changed.'));
  assert.ok(f.root.dialog.open);assert.equal(f.toasts.length,0);
  f.setPlanHandler(body=>({...body,filename:'weights.safetensors',path:'Z:/Changed/weights.safetensors',group:'diffusion',family:'ANI',rule:'category'}));
  f.root.click('refresh-download');await until(()=>f.root.html.includes('Z:/Changed/weights.safetensors') && !/role="status"/.test(f.root.html));
  assert.equal(f.transfers().length,1);assert.equal(f.plans().length,2);assert.doesNotMatch(f.root.html,/Download destination changed\./);
  f.setTransferHandler(()=>({id:'download_2',status:'queued'}));
  f.root.click('start-download');await until(()=>f.toasts.length===1);
  assert.equal(f.transfers()[1].body.expectedDestination,'Z:/Changed/weights.safetensors');
});

test('a mismatched plan response is rejected before it can be confirmed', async t=>{
  const f=await fixture(t);
  for (const response of [{versionId:99,fileId:56,path:'Z:/wrong.safetensors'}, {versionId:34,fileId:99,path:'Z:/wrong.safetensors'}, {versionId:34,fileId:56,path:''}]) {
    f.setPlanHandler(()=>response);f.root.click('download',56);
    await until(()=>f.root.html.includes('The download location could not be verified.'));
    assert.equal(f.root.dialog,null);assert.equal(f.transfers().length,0);
  }
});

test('a delayed plan response cannot reopen a review after unmount and remount', async t=>{
  const f=await fixture(t), pending=deferred();f.setPlanHandler(()=>pending.promise);
  f.root.click('download',56);await until(()=>f.plans().length===1);const signal=f.plans()[0].signal;
  f.ui.unmount();assert.equal(signal.aborted,true);const next=new Surface();f.ui.mount(next);
  await until(()=>next.html.includes('weights.safetensors') && !/role="status"/.test(next.html));
  pending.resolve({versionId:34,fileId:56,filename:'weights.safetensors',path:'Z:/Stale/weights.safetensors',group:'diffusion',family:'ANI',rule:'default'});
  await tick();await tick();assert.equal(next.dialog,null);assert.doesNotMatch(f.ui.render(),/Z:\/Stale/);
  assert.equal(f.transfers().length,0);assert.equal(f.toasts.length,0);
});

test('a delayed transfer response cannot clear a new review or toast after unmount', async t=>{
  const f=await fixture(t), pending=deferred();await f.review();f.setTransferHandler(()=>pending.promise);
  f.root.click('start-download');await until(()=>f.transfers().length===1);f.ui.unmount();
  const next=new Surface();f.ui.mount(next);await until(()=>next.html.includes('weights.safetensors') && !/role="status"/.test(next.html));
  f.setPlanHandler(body=>({...body,filename:'weights.safetensors',path:'Z:/NewReview/weights.safetensors',group:'diffusion',family:'ANI',rule:'default'}));
  next.click('download',56);await until(()=>next.dialog?.open && !/role="status"/.test(next.html));
  pending.resolve({id:'download_old',status:'queued'});await tick();await tick();
  assert.equal(f.toasts.length,0,'A response from the old mount must not notify the current screen.');
  assert.match(f.ui.render(),/Z:\/NewReview\/weights\.safetensors/,'A response from the old mount must not clear the current review.');
  assert.ok(next.dialog.open);
});

test('a missing notice preference shows the initial location notice without saving a default', async t=>{
  const f=await fixture(t,{settings:{showDownloadLocationNotice:undefined}});await f.review();
  const dialog=f.root.html.slice(f.root.html.indexOf('<dialog id="c-download-dialog"'));
  assert.match(dialog,/id="c-hide-download-notice"/);assert.match(dialog,/data-c-action="download-settings"/);
  assert.match(dialog,/>Z:\/Downloads</,'The configured default folder is shown separately from the resolved file destination.');
  assert.match(dialog,/Z:\/Downloads\/Diffusion\/ANI\/weights\.safetensors/);
  assert.equal(f.settingsReads().length,2);assert.equal(f.settingsWrites().length,0);assert.equal(f.transfers().length,0);
  f.root.click('start-download');await until(()=>f.toasts.length===1);
  assert.equal(f.settingsWrites().length,0,'Leaving the checkbox unchecked must not write preferences.');
});

test('checking the notice preference persists on Download and later clicks skip the notice until it is reenabled', async t=>{
  const f=await fixture(t);await f.review();f.root.hideNotice(true);
  assert.equal(f.settingsWrites().length,0,'Changing the checkbox alone does not save it.');
  f.root.click('start-download');await until(()=>f.toasts.length===1);
  assert.deepEqual(f.settingsWrites().map(call=>call.body),[{showDownloadLocationNotice:false}]);
  assert.equal(f.settings().showDownloadLocationNotice,false);
  assert.ok(f.calls.indexOf(f.settingsWrites()[0])<f.calls.indexOf(f.transfers()[0]));
  const dialogs=f.root.dialogs.length;
  f.root.click('download',56);await until(()=>f.toasts.length===2);
  assert.equal(f.root.dialog,null);assert.equal(f.root.dialogs.length,dialogs,'A hidden notice must not flash open.');
  assert.equal(f.settingsWrites().length,1);assert.equal(f.plans().length,2);assert.equal(f.settingsReads().length,3);
  assert.deepEqual(f.transfers()[1].body,{versionId:34,fileId:56,expectedDestination:'Z:/Downloads/Diffusion/ANI/weights.safetensors'});
  f.setSettings({showDownloadLocationNotice:true});await f.review();
  assert.equal(f.transfers().length,2);assert.equal(f.settingsReads().length,4);
  assert.doesNotMatch(f.ui.render().match(/<input\b[^>]*id="c-hide-download-notice"[^>]*>/)?.[0]||'',/\bchecked\b/,'A new notice starts with a fresh unchecked draft.');
});

test('a preference changed after mount is read before auto-start and retains a manual destination', async t=>{
  const f=await fixture(t);f.setSettings({showDownloadLocationNotice:false});f.root.destination('chosen-source');
  f.root.click('download',56);await until(()=>f.toasts.length===1);
  assert.equal(f.root.dialog,null);assert.equal(f.root.dialogs.length,0);assert.equal(f.settingsReads().length,2);
  assert.equal(f.settingsWrites().length,0);
  assert.deepEqual(f.plans()[0].body,{versionId:34,fileId:56,sourceId:'chosen-source'});
  assert.deepEqual(f.transfers()[0].body,{versionId:34,fileId:56,sourceId:'chosen-source',expectedDestination:'Y:/Selected Models/weights.safetensors'});
});

test('a checked preference survives location refresh but Cancel, Escape, and Settings never save it', async t=>{
  const f=await fixture(t);await f.review();f.root.hideNotice(true);
  f.setPlanHandler(body=>({...body,filename:'weights.safetensors',path:'Z:/Refreshed/weights.safetensors',group:'diffusion',family:'ANI',rule:'category'}));
  f.root.click('refresh-download');await until(()=>f.root.html.includes('Z:/Refreshed/weights.safetensors')&&!/role="status"/.test(f.root.html));
  assert.match(f.ui.render().match(/<input\b[^>]*id="c-hide-download-notice"[^>]*>/)?.[0]||'',/\bchecked\b/);
  f.root.click('close-download');await f.review();
  assert.doesNotMatch(f.ui.render().match(/<input\b[^>]*id="c-hide-download-notice"[^>]*>/)?.[0]||'',/\bchecked\b/);
  f.root.hideNotice(true);assert.equal(f.root.escape(),true);await f.review();f.root.hideNotice(true);
  f.root.click('download-settings');assert.deepEqual(f.navigations.at(-1),['settings','downloads']);
  assert.doesNotMatch(f.ui.render(),/id="c-download-dialog"/);
  assert.equal(f.settingsWrites().length,0);assert.equal(f.transfers().length,0);assert.equal(f.settings().showDownloadLocationNotice,true);
});

test('a preference save must finish successfully before a transfer can start', async t=>{
  const f=await fixture(t), pending=deferred();await f.review();f.root.hideNotice(true);
  f.setSettingsSaveHandler(()=>pending.promise);f.root.click('start-download');await until(()=>f.settingsWrites().length===1);
  assert.equal(f.transfers().length,0,'The transfer waits for preference persistence.');
  pending.resolve(Response.json({error:{message:'Could not save the download notice preference.'}},{status:503}));
  await until(()=>f.root.html.includes('Could not save the download notice preference.'));
  assert.ok(f.root.dialog.open);assert.equal(f.transfers().length,0);assert.equal(f.toasts.length,0);
  assert.match(f.ui.render().match(/<input\b[^>]*id="c-hide-download-notice"[^>]*>/)?.[0]||'',/\bchecked\b/);
});

test('an old preference-save response cannot start a transfer or clear a new review after unmount', async t=>{
  const f=await fixture(t), pending=deferred();await f.review();f.root.hideNotice(true);f.setSettingsSaveHandler(()=>pending.promise);
  f.root.click('start-download');await until(()=>f.settingsWrites().length===1);f.ui.unmount();
  const next=new Surface();f.ui.mount(next);await until(()=>next.html.includes('weights.safetensors') && !/role="status"/.test(next.html));
  f.setPlanHandler(body=>({...body,filename:'weights.safetensors',path:'Z:/NewPreferenceReview/weights.safetensors',group:'diffusion',family:'ANI',rule:'default'}));
  next.click('download',56);await until(()=>next.dialog?.open&&!/role="status"/.test(next.html));
  pending.resolve({...f.settings(),showDownloadLocationNotice:false});await tick();await tick();
  assert.equal(f.transfers().length,0);assert.equal(f.toasts.length,0);assert.ok(next.dialog.open);
  assert.match(f.ui.render(),/Z:\/NewPreferenceReview\/weights\.safetensors/);
});

test('a delayed fresh-settings response cannot auto-start a download after unmount', async t=>{
  const f=await fixture(t), pending=deferred();f.setSettingsReadHandler(()=>pending.promise);
  f.root.click('download',56);await until(()=>f.settingsReads().length===2&&f.plans().length===1);f.ui.unmount();
  pending.resolve({...f.settings(),showDownloadLocationNotice:false});await tick();await tick();
  assert.equal(f.transfers().length,0);assert.equal(f.settingsWrites().length,0);assert.equal(f.toasts.length,0);
  assert.doesNotMatch(f.ui.render(),/id="c-download-dialog"/);
});

test('hidden notices still require a successful current plan and settings read for each download', async t=>{
  const f=await fixture(t,{settings:{showDownloadLocationNotice:false}});
  f.root.click('download',56);await until(()=>f.toasts.length===1);
  f.setPlanHandler(()=>Response.json({error:{message:'The selected destination is unavailable.'}},{status:409}));
  f.root.click('download',56);await until(()=>f.root.html.includes('The selected destination is unavailable.'));
  assert.equal(f.plans().length,2);assert.equal(f.transfers().length,1);assert.equal(f.root.dialog,null);
  f.setPlanHandler(body=>({...body,filename:'weights.safetensors',path:'Z:/New/weights.safetensors',group:'diffusion',family:'ANI',rule:'default'}));
  f.setSettingsReadHandler(()=>Response.json({error:{message:'Download settings are unavailable.'}},{status:503}));
  f.root.click('download',56);await until(()=>f.root.html.includes('Download settings are unavailable.'));
  assert.equal(f.transfers().length,1);assert.equal(f.settingsWrites().length,0);assert.equal(f.toasts.length,1);assert.equal(f.root.dialog,null);
});

for (const locale of ['en','ko']) test(`download review is localized and escapes provider fields in ${locale}`, async t=>{
  const f=await fixture(t,{locale,sources:[{id:'source"<&',path:'X:/<img src=x onerror="bad">&'}],settings:{downloadDefaultPath:'Z:/Default<folder>&"name"'}});
  const filename='weights.safetensors <img src=x onerror="bad"> & "quote"', destination='X:/<script>bad</script>/'+filename;
  f.setPlanHandler(body=>({...body,filename,path:destination,group:'diffusion',family:'ANI<script>bad</script>',rule:'category'}));
  await f.review();
  assert.match(f.root.html,locale==='ko' ? /다운로드 확인/ : /Review download/);
  assert.match(f.root.html,locale==='ko' ? /세부 카테고리 지정/ : /Category folder/);
  assert.match(f.root.html,locale==='ko' ? /저장 위치 다시 확인/ : /Refresh location/);
  assert.match(f.root.html,locale==='ko' ? /현재 기본 저장 폴더/ : /Current default folder/);
  assert.match(f.root.html,locale==='ko' ? /다음부터 이 안내 표시 안 함/ : /Don't show this notice again/);
  assert.match(f.root.html,locale==='ko' ? /설정 → 다운로드에서 이 안내를 다시 켤 수 있습니다/ : /You can turn this notice back on in Settings → Downloads/);
  assert.match(f.root.html,/Z:\/Default&lt;folder&gt;&amp;&quot;name&quot;/);
  assert.match(f.root.html,/&lt;script&gt;bad&lt;\/script&gt;/);assert.match(f.root.html,/&lt;img src=x onerror=&quot;bad&quot;&gt;/);
  assert.match(f.root.html,/source&quot;&lt;&amp;/);assert.doesNotMatch(f.root.html,/<script>|<img src=x/);
  f.root.click('start-download');await until(()=>f.toasts.length===1);
  assert.equal(f.transfers()[0].body.expectedDestination,destination,'Only HTML rendering is escaped; the API keeps the original destination.');
  assert.match(f.toasts[0],locale==='ko' ? /다운로드가 시작됐습니다/ : /Download started/);
});
