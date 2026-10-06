import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfy } from '../src/comfy.js';
import { setLocale } from '../src/i18n.js';

const settle = async () => { for (let n = 0; n < 10; n++) await new Promise(resolve => setImmediate(resolve)); };
const config = () => ({ memory:'automatic',manager:'disabled',attention:'automatic',previewMethod:'default',disableSmartMemory:false,outputDirectory:'',modelsDirectory:'',extraModelPathsConfigs:[],advancedArguments:'' });
const launchOptions = () => ({ config:config(),presets:[{id:'default',name:'Defaults',builtin:true,config:config()}],selectedPresetId:'default',defaultPresetId:'default',modelPaths:{defaultModelsDirectory:'C:/ComfyUI/models',automaticConfigs:[],configs:[]},capabilities:{known:true,flags:[]} });
const installations = () => [
  {id:'one',name:'Main ComfyUI',root:'C:/ComfyUI',python:'C:/ComfyUI/.venv/python.exe',url:'http://localhost:8188/',connection:'disconnected'},
  {id:'two',name:'Second ComfyUI',root:'D:/ComfyUI',python:'D:/ComfyUI/.venv/python.exe',url:'http://localhost:8288/',connection:'disconnected'},
];

function fixture(t, leaf = 'launcher', options = {}) {
  const dom = new JSDOM('<main id="host"></main>', { url:'http://localhost:4173/#comfy/'+leaf,pretendToBeVisual:true });
  const keys = ['window','document','location','localStorage','AbortController','CustomEvent','fetch','setInterval','clearInterval'];
  const previous = new Map(keys.map(key => [key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for (const key of keys.slice(0,6)) Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  const timers = new Map(); let timerId = 0;
  globalThis.setInterval = (callback,ms) => { const id=++timerId;timers.set(id,{callback,ms});return id; };
  globalThis.clearInterval = id => timers.delete(id);
  const calls=[], selected=[], componentMounts=[], envs=installations(); let connected=false;
  globalThis.fetch = async (url,request={}) => {
    calls.push({url,options:request}); let data=await options.handle?.(url,request);
    if(data!==undefined){}
    else if (url==='/api/comfy/environments') data={items:structuredClone(envs)};
    else if(url==='/api/comfy/setup/managed') data={builtin:null};
    else {
      const request=url.match(/^\/api\/comfy\/environments\/(one|two)\/(runtime|launch-options|check)$/);
      assert.ok(request,'Unexpected request: '+url);
      const [,id,action]=request;
      if (action==='launch-options') data=launchOptions();
      else if (action==='runtime') data={runtime:{state:'stopped',owned:false},history:[],logs:{runId:'existing-run',path:'C:/awiw/runtime.log',entries:[{at:'2026-10-04T00:00:00Z',seq:1,stream:'stdout',text:'Existing process transcript'}]}};
      else data={...envs.find(item=>item.id===id),connection:connected?'connected':'disconnected'};
    }
    return {ok:true,json:async()=>structuredClone(data)};
  };
  const stub = name => ({
    mount(host,options){componentMounts.push({name,options});host.innerHTML=`<section data-test-component="${name}">Existing ${name} surface</section>`;},
    unmount(){},
  });
  const ui=createComfy({onEnvironmentSelected:id=>selected.push(id),components:{workspace:stub('workspace'),terminal:stub('console'),modelHub:stub('model-hub'),manager:stub('manager')}});
  setLocale('en'); const host=document.querySelector('#host'); ui.mount(host,leaf);
  t.after(()=>{ui.unmount();setLocale('en');dom.window.close();for(const[key,value]of previous)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];});
  return {ui,dom,host,calls,selected,componentMounts,timers,connect(){connected=true;},select(id){const selector=host.querySelector('[data-comfy-env]');assert.ok(selector);selector.value=id;selector.dispatchEvent(new dom.window.Event('change',{bubbles:true}));}};
}

test('only Launcher owns environment selection and registration; other Comfy leaves render their own surface directly',async t=>{
  for (const leaf of ['model-hub','console','updates','custom-nodes','workspace']) await t.test(leaf,async t=>{
    const f=fixture(t,leaf);await settle();
    assert.equal(f.host.querySelector('[data-comfy-env]'),null);
    assert.equal(f.host.querySelector('.comfy-context,.comfy-hub-context,.comfy-launcher-environment,.comfy-registration'),null);
    assert.equal(f.host.querySelector('[data-comfy="check"]'),null);
    assert.ok(f.host.querySelector('[data-test-component]'));
    assert.equal(f.componentMounts.at(-1).options.environment.id,'one');
    assert.equal(f.componentMounts.at(-1).options.leaf,leaf);
    assert.equal(f.componentMounts.at(-1).options.renderEnvironment,undefined);
    assert.equal(f.selected.at(-1),'one');
    assert.deepEqual(f.calls.map(call=>call.url),['/api/comfy/environments','/api/comfy/setup/managed']);
  });
});

test('Launcher puts the one environment selector and registration manager inside its runtime-options region',async t=>{
  const f=fixture(t);await settle();
  const selector=f.host.querySelector('[data-comfy-env]'),manager=f.host.querySelector('.comfy-registration');
  assert.ok(selector);assert.equal(f.host.querySelectorAll('[data-comfy-env]').length,1);
  assert.ok(selector.closest('.cl-controls-scroll'));assert.ok(manager.closest('.cl-controls-scroll'));
  assert.equal(f.host.querySelector('.comfy-context,.comfy-hub-context'),null);
  assert.match(manager.querySelector('summary').textContent,/Registered installations/);
  assert.deepEqual([...selector.options].map(option=>option.textContent),['Main ComfyUI','Second ComfyUI']);
  assert.ok(manager.querySelector('[data-comfy="new-env"]'));assert.ok(manager.querySelector('[data-comfy="edit-env"]'));assert.ok(manager.querySelector('[data-comfy="remove-env"]'));
  assert.match(manager.textContent,/C:\/ComfyUI/);
  assert.ok(f.host.querySelector('[data-cl-field="advancedArguments"]'));
  assert.match(f.host.querySelector('[data-cl-log-content]').textContent,/Existing process transcript/);
  assert.equal(f.calls.some(call=>/\/runtime\/(?:start|stop|restart)$/.test(call.url)),false);
});

test('choosing a registered installation reports the shared selection and carries that installation into subsequent Comfy leaves',async t=>{
  const f=fixture(t);await settle();f.select('two');await settle();
  assert.equal(f.selected.at(-1),'two');
  assert.equal(f.host.querySelector('[data-comfy-env]').value,'two');
  assert.match(f.host.querySelector('.comfy-registration').textContent,/D:\/ComfyUI/);
  assert.ok(f.calls.some(call=>call.url==='/api/comfy/environments/two/launch-options'));
  f.ui.mount(f.host,'console');await settle();
  assert.equal(f.host.querySelector('[data-comfy-env]'),null);
  assert.equal(f.componentMounts.at(-1).name,'console');
  assert.equal(f.componentMounts.at(-1).options.environmentId,'two');
  assert.equal(f.componentMounts.at(-1).options.environment.root,'D:/ComfyUI');
  assert.equal(f.selected.at(-1),'two');
});

test('a connection check updates registration status without remounting runtime controls, losing draft input or closing registration',async t=>{
  const f=fixture(t);await settle();
  const field=f.host.querySelector('[data-cl-field="advancedArguments"]'),log=f.host.querySelector('[data-cl-log-content]');
  field.value='--preview-method auto';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  const registration=f.host.querySelector('.comfy-registration');registration.open=true;
  const optionsReads=f.calls.filter(call=>call.url.endsWith('/launch-options')).length;
  const runtimeReads=f.calls.filter(call=>call.url.endsWith('/runtime')).length;
  const checks=f.calls.filter(call=>call.url.endsWith('/check')).length;
  f.connect();f.host.querySelector('[data-comfy="check"]').click();await settle();
  assert.equal(f.calls.filter(call=>call.url.endsWith('/check')).length,checks+1);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/launch-options')).length,optionsReads);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/runtime')).length,runtimeReads);
  assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),field);
  assert.equal(field.value,'--preview-method auto');
  assert.equal(f.host.querySelector('[data-cl-log-content]'),log);
  const updated=f.host.querySelector('.comfy-registration');
  assert.equal(updated.open,true);assert.ok(updated.querySelector('[data-comfy="edit-env"]'));
  assert.match(updated.querySelector('[data-comfy="select-env"][data-value="one"] .status-pill').textContent,/Connected/);
  assert.equal(f.host.querySelector('[data-comfy="check"]').disabled,false);
  assert.equal(f.calls.some(call=>/\/runtime\/(?:start|stop|restart)$/.test(call.url)),false);
});

test('model import needs a checked item, blocks duplicate requests and reports connection restart without discarding launch edits',async t=>{
  let resolveImport;const importing=new Promise(resolve=>{resolveImport=resolve;});
  const f=fixture(t,'launcher',{handle:async url=>{
    if(url==='/api/comfy/migration/review')return{id:'review',warnings:[],items:[{id:'model',kind:'models',name:'loras'}]};
    if(url==='/api/comfy/migration/apply')return importing;
  }});await settle();
  const field=f.host.querySelector('[data-cl-field="advancedArguments"]');field.value='--reserve-vram 3';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.host.querySelector('[data-comfy="review-import"]').click();await settle();
  const apply=f.host.querySelector('[data-comfy="apply-import"]');assert.equal(apply.disabled,true);
  apply.click();await settle();assert.equal(f.calls.some(call=>call.url.endsWith('/migration/apply')),false);
  const choice=f.host.querySelector('[data-migration-item]');choice.checked=true;choice.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.equal(apply.disabled,false);apply.click();await settle();assert.equal(apply.disabled,true);
  assert.equal(f.host.querySelector('[data-comfy="review-import"]').disabled,true);
  apply.dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true}));await settle();
  assert.equal(f.calls.filter(call=>call.url.endsWith('/migration/apply')).length,1);
  resolveImport({status:'complete',items:[{id:'model',status:'complete'}],modelPaths:{status:'complete',restartRequired:true,automaticRestart:false}});await settle();
  assert.match(f.host.textContent,/Model folders connected\. Restart this environment when your current work finishes\./);
  assert.equal(f.host.querySelector('[data-comfy="review-import"]').disabled,false);
  assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),field);assert.equal(field.value,'--reserve-vram 3');
  assert.equal(f.calls.some(call=>/\/runtime\/(?:start|stop|restart)$/.test(call.url)),false);
});

test('node support results toggle without another inspection and explicit refresh preserves launch edits and logs',async t=>{
  let inspections=0;
  const f=fixture(t,'launcher',{handle:async url=>{
    if(url.includes('/api/execution/environments/')){inspections++;return{capabilities:{image:{state:'supported'},video_wan:{state:'unsupported',reason:inspections===1?'Missing sampler node':'Updated sampler inspection'},video_ltx:{state:'unknown'},awiw_nodes:{state:'supported'}}};}
  }});await settle();
  const field=f.host.querySelector('[data-cl-field="advancedArguments"]'),log=f.host.querySelector('[data-cl-log-content]');
  field.value='--reserve-vram 3';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  const button=()=>f.host.querySelector('[data-comfy="check-features"]');assert.equal(button().getAttribute('aria-expanded'),'false');
  assert.equal(f.host.querySelector('[data-comfy-capabilities]'),null);button().click();await settle();
  assert.equal(button().getAttribute('aria-expanded'),'true');
  const facts=f.host.querySelector('[data-comfy-capabilities]');assert.ok(facts);
  assert.deepEqual([...facts.querySelectorAll('dt')].map(row=>row.textContent),['Image generation','Wan video','LTX video','AWIW nodes']);
  assert.match(facts.textContent,/Missing sampler node/);assert.equal(inspections,1);
  button().click();await settle();assert.equal(button().getAttribute('aria-expanded'),'false');assert.equal(f.host.querySelector('[data-comfy-capabilities]'),null);
  button().click();await settle();assert.equal(button().getAttribute('aria-expanded'),'true');assert.equal(inspections,1);
  assert.match(f.host.querySelector('[data-comfy-capabilities]').textContent,/Missing sampler node/);
  f.host.querySelector('[data-comfy="refresh-features"]').click();await settle();assert.equal(inspections,2);
  assert.match(f.host.querySelector('[data-comfy-capabilities]').textContent,/Updated sampler inspection/);
  assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),field);assert.equal(field.value,'--reserve-vram 3');assert.equal(f.host.querySelector('[data-cl-log-content]'),log);
  assert.equal(f.calls.some(call=>/\/runtime\/(?:start|stop|restart)$/.test(call.url)),false);
});

test('canceling an edited registration discards only setup input and preserves the selected installation and live launcher draft',async t=>{
  const f=fixture(t);await settle();
  const field=f.host.querySelector('[data-cl-field="advancedArguments"]'),log=f.host.querySelector('[data-cl-log-content]'),selector=f.host.querySelector('[data-comfy-env]');
  field.value='--preview-method auto --reserve-vram 4';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  const reads=f.calls.filter(call=>/\/(?:launch-options|runtime)$/.test(call.url)).length,writes=f.calls.filter(call=>call.options.method&&call.options.method!=='GET').length;
  f.host.querySelector('[data-comfy="edit-env"]').click();await settle();
  const path=f.host.querySelector('[data-csetup-field="path"]');assert.equal(path.value,'C:/ComfyUI');
  path.value='D:/Not saved ComfyUI';path.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.ok(field.isConnected);assert.ok(log.isConnected);
  f.host.querySelector('[data-comfy="cancel-setup"]').click();await settle();
  assert.equal(f.host.querySelector('[data-csetup-field="path"]'),null);
  assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),field);assert.equal(field.value,'--preview-method auto --reserve-vram 4');
  assert.equal(f.host.querySelector('[data-cl-log-content]'),log);assert.equal(f.host.querySelector('[data-comfy-env]'),selector);assert.equal(selector.value,'one');
  assert.equal(f.calls.filter(call=>/\/(?:launch-options|runtime)$/.test(call.url)).length,reads);
  assert.equal(f.calls.filter(call=>call.options.method&&call.options.method!=='GET').length,writes);
  assert.equal(f.selected.at(-1),'one');
  f.host.querySelector('[data-comfy="edit-env"]').click();await settle();assert.equal(f.host.querySelector('[data-csetup-field="path"]').value,'C:/ComfyUI');
  f.host.querySelector('[data-comfy="cancel-setup"]').click();await settle();assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),field);
});

test('changing the migration source discards the reviewed selections and requires a new review before applying',async t=>{
  const third={...installations()[1],id:'three',name:'Third ComfyUI',root:'E:/ComfyUI'};
  const f=fixture(t,'launcher',{handle:async(url,request)=>{
    if(url==='/api/comfy/environments')return{items:[...installations(),third]};
    if(url==='/api/comfy/migration/review'){const body=JSON.parse(request.body);return{id:'review-'+body.sourceEnvironmentId,warnings:[],items:[{id:'model-'+body.sourceEnvironmentId,kind:'models',name:body.sourceEnvironmentId+' models'}]};}
    if(url==='/api/comfy/migration/apply')return{status:'complete',items:[]};
  }});await settle();
  const field=f.host.querySelector('[data-cl-field="advancedArguments"]'),log=f.host.querySelector('[data-cl-log-content]');field.value='--reserve-vram 6';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.host.querySelector('[data-comfy="review-import"]').click();await settle();
  const oldChoice=f.host.querySelector('[data-migration-item="model-two"]');oldChoice.checked=true;oldChoice.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.equal(f.host.querySelector('[data-comfy="apply-import"]').disabled,false);
  const source=f.host.querySelector('[data-migration-source]');source.value='three';source.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await settle();
  assert.equal(f.host.querySelector('[data-migration-source]').value,'three');assert.equal(f.host.querySelector('[data-migration-item]'),null);assert.equal(f.host.querySelector('[data-comfy="apply-import"]'),null);
  assert.equal(f.calls.some(call=>call.url==='/api/comfy/migration/apply'),false);
  f.host.querySelector('[data-comfy="review-import"]').click();await settle();
  assert.equal(f.host.querySelector('[data-comfy="apply-import"]').disabled,true);
  const newChoice=f.host.querySelector('[data-migration-item="model-three"]');newChoice.checked=true;newChoice.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));f.host.querySelector('[data-comfy="apply-import"]').click();await settle();
  const applied=f.calls.find(call=>call.url==='/api/comfy/migration/apply');assert.deepEqual(JSON.parse(applied.options.body),{reviewId:'review-three',items:[{id:'model-three',mode:'link'}]});
  assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),field);assert.equal(field.value,'--reserve-vram 6');assert.equal(f.host.querySelector('[data-cl-log-content]'),log);
});

test('choosing the current installation as the creation default refreshes metadata without remounting dirty launch controls',async t=>{
  let chosen=false;
  const f=fixture(t,'launcher',{handle:async(url,request)=>{
    if(url==='/api/execution/environments/default'){assert.equal(request.method,'PUT');assert.deepEqual(JSON.parse(request.body),{adapterId:'comfy',environmentId:'one'});chosen=true;return{environment:{environmentId:'one'}};}
    if(url==='/api/comfy/environments'&&chosen)return{items:installations().map(row=>({...row,defaultForNewWork:row.id==='one'}))};
  }});await settle();
  const field=f.host.querySelector('[data-cl-field="advancedArguments"]'),log=f.host.querySelector('[data-cl-log-content]');field.value='--reserve-vram 5';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  const reads=f.calls.filter(call=>/\/(?:launch-options|runtime)$/.test(call.url)).length,selections=f.selected.length;
  f.host.querySelector('[data-comfy="default-env"]').click();await settle();assert.equal(chosen,true);
  assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),field);assert.equal(field.value,'--reserve-vram 5');assert.equal(f.host.querySelector('[data-cl-log-content]'),log);
  assert.equal(f.calls.filter(call=>/\/(?:launch-options|runtime)$/.test(call.url)).length,reads);assert.equal(f.selected.length,selections);assert.equal(f.host.querySelector('[data-comfy-env]').value,'one');
  assert.match(f.host.querySelector('[data-comfy-env] option:checked').textContent,/Default/);
  assert.equal(f.host.querySelector('[data-comfy="default-env"]'),null);
  assert.equal(f.calls.some(call=>/\/runtime\/(?:start|stop|restart)$/.test(call.url)),false);
});

test('a managed-summary response from an unmounted Launcher cannot remount the current Launcher or discard its launch draft',async t=>{
  let finishOldSummary,summaryReads=0;
  const oldSummary=new Promise(resolve=>{finishOldSummary=resolve;});
  const f=fixture(t,'launcher',{handle:async url=>{
    if(url==='/api/comfy/setup/managed')return ++summaryReads===1?oldSummary:{builtin:null};
  }});await settle();
  assert.equal(summaryReads,1);assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),null);
  f.ui.mount(f.host,'launcher');await settle();assert.equal(summaryReads,2);
  const field=f.host.querySelector('[data-cl-field="advancedArguments"]'),log=f.host.querySelector('[data-cl-log-content]');
  assert.ok(field);field.value='--reserve-vram 7';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  const reads=f.calls.filter(call=>/\/(?:launch-options|runtime)$/.test(call.url)).length,selections=f.selected.length;
  finishOldSummary({builtin:null});await settle();
  assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),field);
  assert.equal(field.value,'--reserve-vram 7');assert.equal(f.host.querySelector('[data-cl-log-content]'),log);
  assert.equal(f.calls.filter(call=>/\/(?:launch-options|runtime)$/.test(call.url)).length,reads);
  assert.equal(f.selected.length,selections);
});
