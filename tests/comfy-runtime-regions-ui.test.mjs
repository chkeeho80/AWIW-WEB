import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyLauncher } from '../src/comfy-launcher.js';
import { createComfyTerminal } from '../src/comfy-terminal.js';
import { setLocale } from '../src/i18n.js';

const settle = async () => { for (let n = 0; n < 8; n++) await new Promise(resolve => setImmediate(resolve)); };
function fixture(t) {
  const dom = new JSDOM('<main id="host"></main>', { url:'http://127.0.0.1:4173/#comfy/console', pretendToBeVisual:true });
  const keys = ['document','window','localStorage','AbortController','CustomEvent','setInterval','clearInterval'];
  const previous = new Map(keys.map(key => [key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for (const key of keys.slice(0,5)) Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
  globalThis.setInterval = () => 1;
  globalThis.clearInterval = () => {};
  t.after(() => { setLocale('en'); dom.window.close(); for (const [key,value] of previous) value ? Object.defineProperty(globalThis,key,value) : delete globalThis[key]; });
  setLocale('en');
  const host = document.querySelector('#host');
  function geometry(defaultWidth) {
    const layout = host.querySelector('[data-comfy-region-layout]'), panel = host.querySelector('[data-comfy-region-panel]');
    layout.getBoundingClientRect = () => ({width:1800});
    panel.getBoundingClientRect = () => ({width:panel.dataset.comfyRegionCollapsed === 'true' ? 20 : parseFloat(layout.style.getPropertyValue('--comfy-region-size')) || defaultWidth});
    return {layout,panel,toggle:panel.querySelector('[data-comfy-region-toggle]'),resize:panel.querySelector('[data-comfy-region-resize]')};
  }
  return {host,dom,geometry};
}

test('launcher region collapse and keyboard resize preserve the edited options and live log nodes', async t => {
  const f=fixture(t), calls=[];
  const config={memory:'automatic',manager:'disabled',attention:'automatic',previewMethod:'default',disableSmartMemory:false,outputDirectory:'',modelsDirectory:'',extraModelPathsConfigs:[],advancedArguments:''};
  const options={config,presets:[{id:'default',name:'Defaults',builtin:true,config}],selectedPresetId:'default',defaultPresetId:'default',capabilities:{known:true,flags:[]}};
  const snapshot={runtime:{state:'stopped',owned:false},history:[],logs:{entries:[{at:'2026-10-04T00:00:00Z',seq:1,stream:'stdout',text:'Existing transcript'}]}};
  const ui=createComfyLauncher({getEnvironment:()=>({id:'local'}),api:async(path,body)=>{calls.push({path,body});return path.endsWith('launch-options')?structuredClone(options):structuredClone(snapshot);}});
  t.after(()=>ui.unmount()); ui.mount(f.host); await settle();
  const field=f.host.querySelector('[data-cl-field="advancedArguments"]'), log=f.host.querySelector('[data-cl-log-content]'), g=f.geometry(480);
  field.value='--vram-headroom 2';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  g.toggle.click();assert.equal(g.panel.dataset.comfyRegionCollapsed,'true');
  g.toggle.click();g.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(g.layout.style.getPropertyValue('--comfy-region-size'),'496px');
  assert.equal(f.host.querySelector('[data-cl-field="advancedArguments"]'),field);
  assert.equal(field.value,'--vram-headroom 2');assert.equal(f.host.querySelector('[data-cl-log-content]'),log);
  assert.match(log.textContent,/Existing transcript/);assert.ok(calls.every(call=>!call.body));
});

test('console rail and saved-command controls share collapse state without replacing the command or transcript', async t => {
  const f=fixture(t), calls=[];
  const session={id:'session',title:'Existing session',status:'ready',cwd:'C:/ComfyUI',canCommand:true,canEnd:true,history:[],output:'Existing transcript',outputStart:0,outputEnd:19,retainedFrom:0};
  const snapshot={session,sessions:[session],removedSessions:[],savedCommands:[],capabilities:{shell:'cmd.exe'}};
  const ui=createComfyTerminal({api:async(path,body)=>{calls.push({path,body});return structuredClone(snapshot);}});
  t.after(()=>ui.unmount());ui.mount(f.host,{environmentId:'local'});await settle();
  const input=f.host.querySelector('[data-terminal-command]'), transcript=f.host.querySelector('[data-terminal-output]'), opener=f.host.querySelector('[data-terminal-action="reuse"]'), body=f.host.querySelector('[data-terminal-reuse]'),g=f.geometry(300);
  input.value='Keep this unsent command';assert.equal(body.hidden,true);
  opener.click();assert.equal(body.hidden,false);assert.equal(opener.getAttribute('aria-expanded'),'true');
  g.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));assert.equal(g.layout.style.getPropertyValue('--comfy-region-size'),'316px');
  g.toggle.click();assert.equal(body.hidden,true);assert.equal(opener.getAttribute('aria-expanded'),'false');
  g.toggle.click();assert.equal(body.hidden,false);assert.equal(opener.getAttribute('aria-expanded'),'true');
  input.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(body.hidden,false);
  f.host.querySelector('[data-terminal-template]').dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(body.hidden,true);
  assert.equal(f.host.querySelector('[data-terminal-command]'),input);assert.equal(input.value,'Keep this unsent command');
  assert.equal(f.host.querySelector('[data-terminal-output]'),transcript);assert.equal(transcript.textContent,'Existing transcript');
  assert.ok(calls.every(call=>!call.body));
});
