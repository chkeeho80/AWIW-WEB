import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {setTimeout as pause} from 'node:timers/promises';
import {videoGenerationView} from '../src/composer-video-generation.js';
import {createVideoAIAssistant} from '../src/composer-video-ai.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const markup=({audioEnabled=true,loras=''}={})=>videoGenerationView({
  draft:{recipeId:'ltx23',mode:'image',prompt:'A paper boat drifts forward.',negativePrompt:'',width:512,height:768,frames:241,fps:24,steps:8,cfg:1,seed:0,loras:[],output:{format:'mp4',folder:'',embedWorkflow:true}},
  recipe:{id:'ltx23',name:'LTX',available:true,modes:['text','image']},catalog:{recipes:[]},scene:{name:'Scene 1'},
  modelChoice:{html:'',current:{missingFields:[]}},source:'<div class="cv-source">Starting image</div>',
  loras,
  audio:`<div class="cv-audio-controls" data-cv-audio data-enabled="${audioEnabled}"><div class="cv-section-heading"><label class="cv-check"><input type="checkbox" data-cv-field="generateAudio"${audioEnabled?' checked':''}>Generate audio</label><span class="cv-tag" data-cv-audio-mode>${audioEnabled?'Audio on':'Silent video'}</span></div><p class="cv-muted cv-small cv-audio-description">Audio direction belongs in the scene prompt.</p>${audioEnabled?'<label class="field"><span>Audio VAE</span><select data-cv-field="models.audioVae"><option>LTX audio VAE</option></select></label>':''}</div>`,
  tr:key=>key,esc,button:(action,label)=>`<button type="button" data-cv-action="${action}">${label}</button>`,number:()=>'',check:()=>'',choices:()=>'',
});

test('inline LoRA stays in the material stack and disabled form with per-item controls',t=>{
  const loras='<section class="cv-section cv-loras"><div class="cv-section-heading"><h2>LoRAs <small>1</small></h2><div class="cv-actions"><button class="composer-icon-button">+</button></div></div><div class="cv-lora-list"><div class="cv-lora"><div class="cv-lora-identity"><span class="cv-lora-thumb">LoRA</span><span class="cv-lora-name"><strong>Saved motion</strong><small>motion.safetensors</small></span></div><div class="cv-lora-weight"><label class="field"><span>Weight</span><input type="number" value="0.6"></label></div><button class="composer-icon-button cv-lora-advanced">Advanced</button><button class="composer-icon-button cv-remove-lora">Remove</button><div class="cv-lora-triggers"><span>Triggers</span><div class="cv-trigger-chips"><button class="cv-trigger">+ Ocean motion</button></div></div></div></div></section>';
  const f=generationFixture(t,{loras}),section=f.find('.cv-loras'),row=f.find('.cv-lora'),weight=f.find('.cv-lora-weight input');
  assert.equal(section.parentElement,f.find('.video-materials-column'));assert.equal(section.closest('fieldset'),f.find('.cv-fields'));assert.equal(weight.form,f.find('.cv-form'));assert.equal(f.find('.cv-settings-drawer').contains(section),false);assert.equal(f.find('[data-cv-detail=loras]'),null);
  assert.equal(f.style(row).gridTemplateColumns,'minmax(0,1fr) 64px 28px 28px');assert.equal(f.style(row).minWidth,'0px');assert.equal(f.style(weight).width,'64px');assert.equal(f.style(weight).height,'34px');assert.equal(f.style(weight).textAlign,'center');
  assert.equal(f.style(f.find('.cv-lora-advanced')).width,'28px');assert.equal(f.style(f.find('.cv-remove-lora')).height,'28px');assert.equal(f.style(f.find('.cv-lora-triggers')).gridColumn,'1/-1');assert.equal(f.style(f.find('.cv-trigger-chips')).flexWrap,'wrap');
  assert.equal(f.style(f.find('.cv-lora-list')).maxHeight,'300px');assert.equal(f.style(f.find('.cv-lora-list')).overflow,'auto');
  f.find('.cv-fields').disabled=true;assert.equal(weight.matches(':disabled'),true);
});

function generationFixture(t,options={}) {
  const dom=new JSDOM(`<html data-ui="studio" data-studio-page="video"><main class="creation-workbench cv-workspace video-studio" data-view="single"><form class="cv-form">${markup(options)}</form></main></html>`,{url:'http://localhost'}),original={};
  for(const key of ['document','AbortController']){original[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  for(const file of ['composer-video.css','video-ideas.css','composer-video-prompt.css','composer-video-ai.css','composer-video-workbench.css','studio-video.css']) {
    const style=dom.window.document.createElement('style');
    // Container/starting-style rules concern animation and candidate cards. Resolve the border
    // color token because JSDOM cannot parse custom properties inside border shorthands.
    style.textContent=readFileSync(new URL(`../src/${file}`,import.meta.url),'utf8').replace(/^@import[^;]+;/gm,'').replace(/@container[^\{]+\{[^\{]*\{[^}]*\}\s*\}/g,'').replace(/@starting-style\s*\{[^\{]*\{[^}]*\}\s*\}/g,'').replaceAll('var(--line)','#64748b');
    dom.window.document.head.append(style);
  }
  const root=dom.window.document.querySelector('main'),context={environmentId:'env',projectId:'project',sceneId:'scene',recipeId:'ltx23',mode:'image',sourceId:'source',sourceName:'Boat.png',sourceReady:true,prompt:'A paper boat drifts forward.',durationSeconds:241/24,includeAudio:options.audioEnabled!==false,continuation:false,disabled:false},calls=[],store=new Map();
  const fetcher=async(url,options={})=>{calls.push({url,method:options.method||'GET'});const data=url.endsWith('/catalog')?{ready:true,models:['gemma.safetensors'],defaults:{seed:0,maxLength:512}}:url.split('?')[0].endsWith('/status')?{textReady:true,imageReady:true,textModelId:'gemma4-e4b',imageModelId:'gemma4-e4b',runtime:{ready:true,models:[{id:'gemma4-e4b',name:'Gemma 4 E4B',installed:true,vision:{installed:true}}]},runs:[]}:assert.fail('Unexpected layout request: '+url);return new Response(JSON.stringify(data));};
  const shared={getContext:()=>context,fetcher,storage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)}};
  const assistant=createVideoAIAssistant(shared);assistant.mount(root);
  t.after(()=>{assistant.unmount();dom.window.close();for(const key of Object.keys(original)){if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];}});
  return {root,dom,context,calls,assistant,find:selector=>root.querySelector(selector),style:node=>dom.window.getComputedStyle(node)};
}

async function settled(check){for(let index=0;index<100;index++){if(check())return;await pause(5);}assert.fail('Disclosure UI did not settle');}

test('the stacked video inspector can grow with its form instead of spilling over the following result',()=>{
  const dom=new JSDOM('<html data-ui="studio" data-studio-page="video"><main class="creation-workbench video-studio"><div class="cv-editing-grid"><section class="cv-inspector"></section><section class="cv-results"></section></div></main></html>');
  try {
    const {document}=dom.window,style=document.createElement('style');
    style.textContent=readFileSync(new URL('../src/composer-video-workbench.css',import.meta.url),'utf8');document.head.append(style);
    const studio=document.createElement('style');studio.textContent=readFileSync(new URL('../src/studio-video.css',import.meta.url),'utf8');document.head.append(studio);
    // JSDOM does not evaluate viewport media queries. Apply the exact authored
    // narrow-width rules to test their cascade against the workbench base.
    const narrow=[...studio.sheet.cssRules].find(rule=>rule.conditionText==='(max-width:999px)');assert.ok(narrow);
    const active=document.createElement('style');active.textContent=[...narrow.cssRules].map(rule=>rule.cssText).join('\n');document.head.append(active);
    const inspector=dom.window.getComputedStyle(document.querySelector('.cv-inspector'));
    assert.equal(inspector.maxHeight,'none');assert.equal(inspector.overflow,'visible');assert.equal(inspector.flex,'0 0 auto');
    assert.equal(dom.window.getComputedStyle(document.querySelector('.cv-editing-grid')).display,'flex');
  } finally { dom.window.close(); }
});

test('video grid defines its tracks where splitter widths are applied, including collapsed rails',()=>{
  const css=readFileSync(new URL('../src/composer-video-workbench.css',import.meta.url),'utf8');
  const dom=new JSDOM('<main class="creation-workbench cv-workspace" data-view="single"><div class="cv-editing-grid"></div></main>');
  try {
    const {document}=dom.window,workspace=document.querySelector('main'),grid=document.querySelector('.cv-editing-grid'),style=document.createElement('style');
    // Only the initial layout rules are needed; JSDOM cannot lay out pixel tracks.
    style.textContent=css.slice(0,css.indexOf('.creation-workbench .cv-projects-panel'));
    document.head.append(style);
    const tracks=()=>Object.fromEntries(['projects','input'].map(name=>[name,dom.window.getComputedStyle(grid).getPropertyValue(`--cv-${name}-track`).trim()]));
    for(const readOnly of ['false','true']) {
      workspace.dataset.videoReadonly=readOnly;
      grid.style.setProperty('--cv-projects-width','264px');grid.style.setProperty('--cv-input-width','752px');
      const current=tracks();
      assert.match(current.projects,/var\(--cv-projects-width\b/);assert.match(current.input,/var\(--cv-input-width\b/);
      // Ancestor-scoped var() values resolve before inheriting and ignore a descendant's live resize value.
      assert.equal(dom.window.getComputedStyle(workspace).getPropertyValue('--cv-projects-track'),'');
      assert.equal(dom.window.getComputedStyle(workspace).getPropertyValue('--cv-input-track'),'');
      workspace.dataset.projectsCollapsed='true';workspace.dataset.inputCollapsed='true';
      assert.ok(Object.values(tracks()).every(value=>value.includes('--composer-collapsed-width')));
      assert.equal(grid.style.getPropertyValue('--cv-projects-width'),'264px');assert.equal(grid.style.getPropertyValue('--cv-input-width'),'752px');
      workspace.dataset.projectsCollapsed='false';workspace.dataset.inputCollapsed='false';
      assert.deepEqual(tracks(),current);
    }
  } finally { dom.window.close(); }
});

test('single-video orientation remains usable while archived work hides editable inputs and result tools',()=>{
  const dom=new JSDOM('<html data-ui="studio" data-studio-page="video"><main class="creation-workbench cv-workspace video-studio" data-view="single" data-video-readonly="false"><div class="cv-editing-grid"><aside class="cv-inspector"><div class="cv-orientation"><button class="button" aria-pressed="true">Landscape</button><button class="button">Portrait</button></div></aside><div class="cv-input-divider"></div><section class="cv-results"><section data-cv-single-tools><div class="cv-trim"></div></section><section data-cv-archive><ol data-cv-archive-items><li><button aria-pressed="true"><strong>Saved source</strong><small>2 seconds</small></button></li></ol></section></section></div></main></html>');
  try {
    const {document}=dom.window;
    for(const file of ['composer-video.css','composer-video-workbench.css','studio-video.css']) {
      const style=document.createElement('style');
      // Use concrete theme colors because JSDOM does not resolve var() colors.
      style.textContent=readFileSync(new URL('../src/'+file,import.meta.url),'utf8').replace(/^@import[^;]+;/gm,'').replace(/@container[^\{]+\{[^\{]*\{[^}]*\}\s*\}/g,'').replaceAll('var(--line)','#64748b').replaceAll('var(--studio-selection-fill)','#176b5b');
      document.head.append(style);
    }
    const style=selector=>dom.window.getComputedStyle(document.querySelector(selector)),workspace=document.querySelector('main');
    assert.equal(style('.cv-orientation').display,'flex');assert.equal(style('.cv-orientation > button').whiteSpace,'nowrap');
    assert.equal(style('[data-cv-single-tools]').display,'grid');assert.notEqual(style('.cv-inspector').display,'none');
    assert.equal(style('[data-cv-archive-items]').overflow,'auto');
    workspace.dataset.videoReadonly='true';
    assert.equal(style('.cv-inspector').display,'none');assert.equal(style('.cv-input-divider').display,'none');assert.equal(style('[data-cv-single-tools]').display,'none');
    assert.equal(style('.cv-editing-grid').gridTemplateColumns,'minmax(0,1fr)');assert.equal(style('.cv-editing-grid').maxWidth,'1100px');
    assert.equal(style('[data-cv-archive-items] > li > button').textAlign,'left');
    assert.equal(style('[data-cv-archive-items] > li > button').backgroundColor,'rgb(23, 107, 91)');
  } finally {dom.window.close();}
});

test('scene assistance has one disclosure and one full-width planning surface below the prompt',async t=>{
  const f=generationFixture(t),prompt=f.find('[data-cv-field=prompt]'),panel=f.find('[data-cvai-panel]'),ideas=f.find('[data-cvi-panel]');
  assert.equal(panel.closest('.cv-generation-prompt'),prompt.closest('.cv-generation-prompt'));
  assert.ok(prompt.compareDocumentPosition(panel)&f.dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(panel.contains(ideas),true);assert.equal(f.find('[data-cvp-panel]'),null);assert.equal(f.find('[data-cvai-mode]'),null);assert.equal(panel.contains(f.find('[data-cv-audio]')),false);
  assert.equal(f.root.querySelectorAll('details[data-cvi-panel],details[data-cvp-panel]').length,0);
  const summary=panel.querySelector(':scope > summary'),style=f.style(summary),body=summary.nextElementSibling;
  assert.equal(panel.tagName,'DETAILS');assert.equal(panel.open,false);assert.equal(f.style(body).display,'none');
  assert.equal(style.display,'flex');assert.equal(style.minHeight,'36px');assert.equal(style.color,'var(--studio-ai-ink)');
  assert.equal(style.borderRadius,'7px');assert.equal(style.cursor,'pointer');
  summary.click();await settled(()=>panel.open&&f.calls.length===1&&!f.find('[data-cvi-action=refresh]').disabled);
  assert.equal(f.style(body).display,'grid');assert.equal(f.style(body).minWidth,'0px');
  assert.equal(ideas.hidden,false);assert.equal(f.find('[data-cvi-revision]').hidden,true);
  assert.ok(f.calls.every(call=>call.method==='GET'));assert.equal(f.find('.cv-generation-prompt').parentElement,f.find('.video-direction-column'));assert.equal(prompt.form,f.find('.cv-form'));
});

test('disclosure and context updates preserve the mounted idea draft and focused input caret',async t=>{
  const f=generationFixture(t),panel=f.find('[data-cvai-panel]'),ideas=f.find('[data-cvi-panel]');
  panel.querySelector(':scope > summary').click();await settled(()=>panel.open&&f.calls.length===1&&!f.find('[data-cvi-action=refresh]').disabled);
  const idea=f.find('[data-cvi-idea]');idea.value='A boat finds its way downstream.';idea.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  idea.focus();idea.setSelectionRange(2,5);f.context.includeAudio=false;f.assistant.sync();
  assert.equal(f.find('[data-cvi-idea]'),idea);assert.equal(f.dom.window.document.activeElement,idea);assert.equal(idea.selectionStart,2);assert.equal(idea.selectionEnd,5);
  panel.open=false;await pause(5);f.assistant.sync();panel.open=true;await pause(5);f.assistant.sync();
  idea.focus();idea.setSelectionRange(2,5);f.assistant.sync();
  assert.equal(f.find('[data-cvi-panel]'),ideas);assert.equal(f.find('[data-cvi-idea]'),idea);assert.equal(f.dom.window.document.activeElement,idea);
  assert.equal(idea.value,'A boat finds its way downstream.');assert.equal(idea.selectionStart,2);assert.equal(idea.selectionEnd,5);assert.equal(panel.open,true);
  assert.equal(f.calls.length,1);
});

test('Audio stays in the direction stack with the toggle, state and optional VAE grouped together',t=>{
  for(const audioEnabled of [false,true]) {
    const f=generationFixture(t,{audioEnabled}),section=f.find('.cv-generation-audio'),controls=f.find('[data-cv-audio]'),header=controls.querySelector('.cv-section-heading'),toggle=f.find('[data-cv-field=generateAudio]'),badge=f.find('[data-cv-audio-mode]'),vae=f.find('[data-cv-field="models.audioVae"]');
    assert.equal(section.parentElement,f.find('.video-direction-column'));assert.equal(section.closest('fieldset'),f.find('.cv-fields'));assert.equal(section.contains(controls),true);assert.equal(section.contains(badge),true);assert.equal(header.contains(toggle),true);assert.equal(badge.parentElement,header);assert.equal(toggle.checked,audioEnabled);assert.equal(toggle.form,f.find('.cv-form'));
    f.find('.cv-fields').disabled=true;assert.equal(toggle.matches(':disabled'),true);
    assert.equal(Boolean(vae),audioEnabled);if(vae){assert.equal(controls.contains(vae),true);assert.ok(header.compareDocumentPosition(vae)&f.dom.window.Node.DOCUMENT_POSITION_FOLLOWING);}
    assert.equal(f.style(controls.querySelector('.cv-audio-description')).display,audioEnabled?'block':'none');assert.equal(f.calls.length,0);
  }
});
