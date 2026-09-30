import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createComfyNodeGuide} from '../src/comfy-node-guide.js';
import {NODE_GUIDE} from '../src/comfy-node-guide-data.js';
import {NODE_GUIDE_IMAGES} from '../src/comfy-node-guide-images.js';
import {CONNECTION_GUIDE,NODE_CONNECTIONS} from '../src/comfy-node-connections-data.js';
import {setLocale} from '../src/i18n.js';

function setup(t,{locale='en',entries,topics,connections,images,id}={}){
 const dom=new JSDOM('<button id="open">Guide</button>',{url:'http://localhost:4173/'});
 const saved=new Map(['document','window','CustomEvent'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of saved.keys())Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};setLocale(locale);
 const guide=createComfyNodeGuide({entries,topics,connections,images});document.querySelector('#open').focus();guide.open(id);
 t.after(()=>{guide.close();setLocale('en');dom.window.close();for(const[key,value]of saved)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];});
 const dialog=()=>document.querySelector('dialog'),nav=()=>dialog().querySelector('[data-guide-navigation]');
 return{guide,dom,dialog,nav,select(id){nav().querySelector(`[data-guide-node="${id}"]`).click();},search(value){const input=dialog().querySelector('[data-guide-search]');input.value=value;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));},title:()=>dialog().querySelector('.node-guide-explanation h2').textContent};
}

test('guide opens the connection overview above all 23 nodes without inventing topic ports or changing a workflow',t=>{
 const x=setup(t);assert.equal(x.title(),CONNECTION_GUIDE.find(topic=>topic.id==='connections').title.en);assert.equal(x.nav().querySelectorAll('[data-guide-node]').length,23);assert.equal(x.nav().querySelectorAll('[data-guide-topic]').length,CONNECTION_GUIDE.length);assert.equal(x.nav().querySelector('section').dataset.guideSection,'connections');assert.equal(x.nav().querySelector('button').dataset.guideTopic,'connections');assert.equal(x.dialog().querySelector('.node-guide-card,.node-guide-port-columns'),null);assert.ok(x.dialog().querySelector('.node-guide-topic > section'));assert.equal(x.dialog().querySelectorAll('[data-guide-flow] button').length,7);assert.match(x.dialog().querySelector('footer').textContent,/does not modify the open workflow/);assert.equal(document.activeElement.dataset.guideClose,'');
});

test('selection updates settings, explanation, flow state and keyboard focus together',t=>{
 const x=setup(t);x.select('SamplerStudio');assert.equal(x.title(),'Sampler Studio');assert.equal(x.nav().querySelector('[data-guide-node="SamplerStudio"]').getAttribute('aria-pressed'),'true');assert.equal(x.dialog().querySelector('[data-guide-flow] [data-guide-node="SamplerStudio"]').getAttribute('aria-pressed'),'true');assert.equal(document.activeElement.dataset.guideNode,'SamplerStudio');assert.match(x.dialog().querySelector('.node-guide-card').textContent,/Sampler Studio/);assert.equal(x.dialog().querySelector('[data-guide-content]').scrollTop,0);
});

test('search matches names, descriptions and controls while keeping the current explanation',t=>{
 const x=setup(t,{id:'ModelStudio'});x.search('Seed Memory');assert.ok(x.nav().querySelector('[data-guide-node="SeedMemory"]'));assert.ok(x.nav().querySelectorAll('[data-guide-node]').length<23);assert.equal(x.title(),'Model Studio');x.search('JPEG quality');assert.ok(x.nav().querySelector('[data-guide-node="GenerationArchive"]'));x.search('no-such-node-123');assert.match(x.nav().textContent,/No matching nodes/);assert.equal(x.title(),'Model Studio');x.search('');assert.equal(x.nav().querySelectorAll('[data-guide-node]').length,23);
});

test('related and flow links select nodes and clear a conflicting search filter',t=>{
 const x=setup(t,{id:'ModelStudio'});x.search('Model Studio');x.dialog().querySelector('.node-guide-related [data-guide-node="LoRAStudio"]').click();assert.equal(x.title(),'LoRA Studio');assert.equal(x.dialog().querySelector('[data-guide-search]').value,'');assert.equal(x.nav().querySelectorAll('[data-guide-node]').length,23);x.dialog().querySelector('[data-guide-flow] [data-guide-node="ImagePreview"]').click();assert.equal(x.title(),'Image Preview');
});

test('long setting lists are collapsed after six while preserving the complete inventory',t=>{
 const x=setup(t,{id:'ModelStudio'}),controls=x.dialog().querySelector('.node-guide-controls'),definition=NODE_GUIDE.find(n=>n.id==='ModelStudio');assert.equal(controls.querySelectorAll(':scope > span').length,6);assert.equal(controls.querySelectorAll('span').length,definition.controls.length);assert.equal(controls.querySelector('details').open,false);assert.match(controls.querySelector('summary').textContent,/More settings \(10\)/);controls.querySelector('details').open=true;assert.equal(controls.querySelector('details').open,true);
});

test('Node Pocket is identified as a canvas extension without invented input/output ports',t=>{
 const x=setup(t);x.select('NodePocket');assert.equal(x.title(),'Node Pocket');assert.match(x.dialog().querySelector('.node-guide-diagram-note').textContent,/Canvas extension/);assert.equal(x.dialog().querySelector('.node-guide-port-columns'),null);
});

test('close button and Escape dismiss the guide and restore the opener',t=>{
 const x=setup(t);x.dialog().querySelector('[data-guide-close]').click();assert.equal(x.dialog(),null);assert.equal(document.activeElement.id,'open');x.guide.open('SamplerStudio');assert.equal(x.title(),'Sampler Studio');const event=new x.dom.window.Event('cancel',{cancelable:true});x.dialog().dispatchEvent(event);assert.equal(event.defaultPrevented,true);assert.equal(x.dialog(),null);assert.equal(document.activeElement.id,'open');
});

test('reopening creates only one guide and resets the search, with safe fallback for unknown node ids',t=>{
 const x=setup(t);x.search('nope');x.guide.open('no-such-node');assert.equal(document.querySelectorAll('dialog').length,1);assert.equal(x.dialog().querySelector('[data-guide-search]').value,'');assert.equal(x.nav().querySelectorAll('[data-guide-node]').length,23);assert.equal(x.title(),CONNECTION_GUIDE.find(topic=>topic.id==='connections').title.en);
});

test('Korean explanations and labels render without raw translation identifiers',t=>{
 const x=setup(t,{locale:'ko'});assert.match(x.dialog().textContent,/AWIW 노드 가이드/);assert.equal(x.title(),CONNECTION_GUIDE.find(topic=>topic.id==='connections').title.ko);assert.match(x.nav().querySelector('h3').textContent,/연결과 무선 연결/);x.select('ModelStudio');assert.match(x.dialog().textContent,/사용 순서/);assert.match(x.dialog().textContent,/설정 더 보기/);assert.match(x.dialog().querySelector('.node-guide-summary').textContent,/[가-힣]/);x.search('존재하지않는노드');assert.match(x.nav().textContent,/일치하는 노드나 가이드 항목이 없어요/);
});

test('guide text and port names are escaped instead of becoming page markup',t=>{
 const x=setup(t,{id:'ModelStudio',images:{},entries:[{id:'ModelStudio',name:'<script>title</script>',group:'core',inputs:['<img src=x>'],outputs:[],controls:['<b>control</b>'],summary:{en:'<i>summary</i>'},steps:{en:['<em>step</em>']},notes:{en:[]}}]});assert.equal(x.dialog().querySelector('script,img,b,i,em'),null);assert.match(x.dialog().textContent,/<script>title<\/script>/);assert.match(x.dialog().textContent,/<img src=x>/);
});

test('topic body search finds connection rules without replacing the reader or search focus',t=>{
 const topics=[{id:'connections',title:{en:'Overview'},summary:{en:'Connection rules'},sections:[{title:{en:'Manual inputs'},items:{en:['A uniquely searchable queue-only-routing explanation.']}}]}];
 const x=setup(t,{id:'ModelStudio',topics}),input=x.dialog().querySelector('[data-guide-search]');input.focus();x.dialog().querySelector('[data-guide-content]').scrollTop=81;x.search('queue-only-routing');assert.equal(document.activeElement,input);assert.equal(x.title(),'Model Studio');assert.equal(x.dialog().querySelector('[data-guide-content]').scrollTop,81);assert.equal(x.nav().querySelectorAll('[data-guide-node]').length,0);assert.equal(x.nav().querySelector('[data-guide-topic]').textContent,'Overview');x.nav().querySelector('[data-guide-topic]').click();assert.equal(x.title(),'Overview');assert.match(x.dialog().querySelector('.node-guide-topic').textContent,/queue-only-routing/);assert.equal(document.activeElement.dataset.guideTopic,'connections');assert.equal(x.dialog().querySelector('[data-guide-content]').scrollTop,0);assert.equal(input.value,'queue-only-routing');
});

test('node connection rules precede usage and return to the overview while clearing filtered navigation',t=>{
 const id=Object.keys(NODE_CONNECTIONS).find(id=>NODE_GUIDE.some(node=>node.id===id));assert.ok(id,'Bundled nodes need connection rules');
 const x=setup(t,{id}),rules=x.dialog().querySelector('.node-guide-node-connections');assert.ok(rules);for(const item of NODE_CONNECTIONS[id].en)assert.ok(rules.textContent.includes(item));assert.ok(rules.compareDocumentPosition(x.dialog().querySelector('.node-guide-explanation > ol')) & x.dom.window.Node.DOCUMENT_POSITION_FOLLOWING);x.search(NODE_GUIDE.find(node=>node.id===id).name);x.nav().scrollTop=73;rules.querySelector('[data-guide-topic="connections"]').click();assert.equal(x.dialog().querySelector('[data-guide-search]').value,'');assert.equal(x.title(),CONNECTION_GUIDE.find(topic=>topic.id==='connections').title.en);assert.equal(x.nav().querySelectorAll('[data-guide-node]').length,23);assert.equal(x.nav().scrollTop,73);assert.equal(document.activeElement.dataset.guideTopic,'connections');assert.equal(x.dialog().querySelector('.node-guide-card'),null);
});

test('topic and per-node connection text is escaped and localized',t=>{
 const topics=[{id:'connections',title:{en:'English title',ko:'<b>연결</b>'},summary:{en:'English summary',ko:'<img src=x> 설명'},sections:[{title:{en:'English section',ko:'<i>수동 선택</i>'},items:{en:['English rule'],ko:['<script>규칙</script>']}}]}];
 const x=setup(t,{locale:'ko',images:{},topics,connections:{ModelStudio:{en:['English source'],ko:['<em>입력 출처</em>']}}});assert.equal(x.title(),'<b>연결</b>');assert.match(x.dialog().querySelector('.node-guide-topic').textContent,/<script>규칙<\/script>/);assert.equal(x.dialog().querySelector('script,img,b,i,em'),null);x.select('ModelStudio');assert.match(x.dialog().querySelector('.node-guide-node-connections').textContent,/<em>입력 출처<\/em>/);assert.equal(x.dialog().querySelector('script,img,b,i,em'),null);x.search('입력 출처');assert.ok(x.nav().querySelector('[data-guide-node="ModelStudio"]'));
});

test('public nodes show genuine capture paths first and keep the diagram collapsed as secondary information',t=>{
 const x=setup(t,{id:'ModelStudio'}),shot=x.dialog().querySelector('.node-guide-screenshot'),image=shot.querySelector('img'),structure=x.dialog().querySelector('[data-guide-structure]');
 assert.equal(image.getAttribute('src'),'/public/assets/node-guide/ModelStudio.webp');assert.match(image.alt,/Model Studio.*Actual ComfyUI node/);assert.match(shot.querySelector('figcaption').textContent,/Actual ComfyUI node · example settings/);assert.equal(structure.open,false);assert.ok(structure.querySelector('.node-guide-card'));assert.ok(shot.compareDocumentPosition(structure)&x.dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
 assert.equal(Object.keys(NODE_GUIDE_IMAGES).length,21);assert.ok(!Object.keys(NODE_GUIDE_IMAGES).some(id=>id.endsWith('Finalize')));
 assert.match(shot.querySelector('.node-guide-example-note').textContent,/before execution.*Library examples use sample text/);
});

test('failed captures fall back to the complete diagram without leaving a broken-image claim or refetching on selection',t=>{
 const x=setup(t,{id:'ModelStudio'}),explanation=x.dialog().querySelector('.node-guide-explanation');x.dialog().querySelector('[data-guide-image]').dispatchEvent(new x.dom.window.Event('error'));
 assert.equal(x.dialog().querySelector('.node-guide-screenshot,img,[data-guide-enlarge],[data-guide-structure]'),null);assert.ok(x.dialog().querySelector('.node-guide-card'));assert.doesNotMatch(x.dialog().textContent,/Actual ComfyUI node/);assert.equal(x.dialog().querySelector('.node-guide-explanation'),explanation);
 x.select('SamplerStudio');x.select('ModelStudio');assert.equal(x.dialog().querySelector('img'),null);x.guide.open('ModelStudio');assert.ok(x.dialog().querySelector('[data-guide-image]'),'A later opening can retry a repaired capture');
});

test('only known local capture paths are accepted and finalizers never claim public-node screenshots',t=>{
 const paths=['https://example.com/node.webp','//example.com/node.webp','data:image/png;base64,AA','/public/assets/node-guide/../private.webp','/public/assets/node-guide/SamplerStudio.webp','/public/assets/node-guide/ModelStudio.webp?remote=1'];
 const images={ModelStudio:paths[0],PromptGeneratorFinalize:'/public/assets/node-guide/PromptGeneratorFinalize.webp'},x=setup(t,{id:'ModelStudio',images});
 for(const path of paths){images.ModelStudio=path;x.guide.open('ModelStudio');assert.equal(x.dialog().querySelector('img'),null,path);assert.ok(x.dialog().querySelector('.node-guide-card'));}
 images.ModelStudio='/public/assets/node-guide/ModelStudio.webp';x.guide.open('ModelStudio');assert.ok(x.dialog().querySelector('img'));x.select('PromptGeneratorFinalize');assert.equal(x.dialog().querySelector('img'),null);assert.doesNotMatch(x.dialog().textContent,/Actual ComfyUI node/);
});

test('capture captions are localized, and Pocket uses an actual-canvas caption only when supplied',t=>{
 const x=setup(t,{locale:'ko',id:'ModelStudio',images:{ModelStudio:'/public/assets/node-guide/ModelStudio.webp',NodePocket:'/public/assets/node-guide/NodePocket.webp'}});assert.match(x.dialog().querySelector('.node-guide-screenshot figcaption').textContent,/실제 ComfyUI 노드 · 예시 설정/);assert.equal(x.dialog().querySelector('[data-guide-enlarge]'),null);x.select('NodePocket');assert.match(x.dialog().querySelector('.node-guide-screenshot figcaption').textContent,/실제 ComfyUI 캔버스 · 예시 배치/);assert.equal(x.dialog().querySelector('.node-guide-port-columns'),null);
 assert.equal(x.dialog().querySelector('.node-guide-example-note'),null);x.select('ModelStudio');assert.match(x.dialog().querySelector('.node-guide-example-note').textContent,/실행 전 노드를 각각 촬영해.*라이브러리 내용은 예시 문구예요/);
});

