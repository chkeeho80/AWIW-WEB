import {getLocale} from './i18n.js';
import {NODE_GUIDE} from './comfy-node-guide-data.js';
import {NODE_GUIDE_IMAGES} from './comfy-node-guide-images.js';
import {CONNECTION_GUIDE,NODE_CONNECTIONS} from './comfy-node-connections-data.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const words={title:['AWIW node guide','AWIW 노드 가이드'],intro:['Start with connection rules, or choose a node to see its role, settings and usage.','연결 규칙부터 살펴보거나, 노드를 선택해 역할과 설정, 사용 순서를 확인하세요.'],close:['Close','닫기'],search:['Find nodes or connection rules','노드나 연결 규칙 찾기'],connections:['Connections & wireless','연결과 무선 연결'],connectionRules:['Connections and sources','연결과 입력 출처'],connectionOverview:['Read the connection overview','연결 개요 보기'],core:['Image workflow','이미지 워크플로'],prompt:['Text & prompts','텍스트와 프롬프트'],utility:['Workflow tools','워크플로 도구'],internal:['Internal helpers','내부 보조 노드'],steps:['How to use','사용 순서'],notes:['Things to know','알아둘 점'],related:['Use with','함께 사용하기'],inputs:['Inputs','입력'],outputs:['Outputs','출력'],controls:['Key settings','주요 설정'],diagram:['Node structure · key ports and settings','노드 구조도 · 주요 입출력과 설정'],extension:['Canvas extension','캔버스 확장 기능'],noResults:['No matching nodes or guide topics.','일치하는 노드나 가이드 항목이 없어요.'],flow:['Basic image flow','기본 이미지 생성 흐름'],footer:['This guide does not modify the open workflow.','가이드는 열려 있는 워크플로를 변경하지 않아요.']};
const tr=key=>words[key]?.[getLocale()==='ko'?1:0]||key;
const imageWords={actual:['Actual ComfyUI node · example settings','실제 ComfyUI 노드 · 예시 설정'],actualTool:['Actual ComfyUI canvas · example layout','실제 ComfyUI 캔버스 · 예시 배치'],exampleNote:['Nodes are shown individually before execution; waiting or missing-input labels are expected. Library examples use sample text.','실행 전 노드를 각각 촬영해 대기·입력 없음 표시가 보일 수 있어요. 라이브러리 내용은 예시 문구예요.'],structure:['View node structure','노드 구조 보기']};
const imageText=key=>imageWords[key][getLocale()==='ko'?1:0];
const screenshotIds=new Set(NODE_GUIDE.filter(entry=>entry.group!=='internal').map(entry=>entry.id));
const coreOrder=['ModelStudio','LoRAStudio','EmptyLatentStudio','PromptEncoder','SamplerStudio','VAEDecodeStudio','ImagePreview','ImageRefiner','UpscaleStudio','GenerationArchive'];
export function createComfyNodeGuide({entries=NODE_GUIDE,topics=CONNECTION_GUIDE,connections=NODE_CONNECTIONS,images=NODE_GUIDE_IMAGES}={}){
 let dialog=null,opener=null,selected='connections',query='';
 const failedImages=new Set();
 const text=value=>value?.[getLocale()==='ko'?'ko':'en']||value?.en||'';
 const choose=(id,label,cls='',kind='node')=>`<button type="button" class="${cls}" data-guide-${kind}="${esc(id)}" aria-pressed="${selected===id}">${esc(label)}</button>`;
 const matchesText=values=>values.join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase());
 const nodeConnections=entry=>text(connections[entry.id])||[];
 function matches(entry){return matchesText([entry.name,text(entry.summary),...(text(entry.steps)||[]),...(entry.controls||[]),...nodeConnections(entry)]);}
 function topicMatches(topic){return matchesText([text(topic.title),text(topic.summary),...(topic.sections||[]).flatMap(section=>[text(section.title),...(text(section.items)||[])])]);}
 function navigation(){
  const list=entries.filter(matches),guides=topics.filter(topicMatches);
  const overview=guides.length?`<section class="node-guide-connection-nav" data-guide-section="connections"><h3>${tr('connections')}</h3>${guides.map(topic=>choose(topic.id,text(topic.title),'','topic')).join('')}</section>`:'';
  const nodes=['core','prompt','utility','internal'].map(group=>{const rows=list.filter(n=>n.group===group);if(group==='core')rows.sort((a,b)=>coreOrder.indexOf(a.id)-coreOrder.indexOf(b.id));if(!rows.length)return '';return `<section><h3>${tr(group)}</h3>${rows.map(n=>choose(n.id,n.name)).join('')}</section>`;}).join('');
  return overview+nodes||`<p class="muted">${tr('noResults')}</p>`;
 }
 function imageSource(entry){
  if(entry.group==='internal'||!screenshotIds.has(entry.id)||failedImages.has(entry.id)||!Object.hasOwn(images||{},entry.id))return '';
  const path=images[entry.id];return path===`/public/assets/node-guide/${entry.id}.webp`?path:'';
 }
 const imageCaption=entry=>imageText(entry.kind==='frontend-tool'?'actualTool':'actual');
 function diagram(entry){
  const port=(values,side)=>`<div class="node-guide-ports ${side}"><strong>${tr(side)}</strong>${values.map(p=>`<span>${esc(p)}</span>`).join('')||'<small>—</small>'}</div>`;
  const controls=entry.controls||[],controlMarkup=values=>values.map(p=>`<span>${esc(p)}</span>`).join('');
  const moreLabel=getLocale()==='ko'?'설정 더 보기':'More settings';
  return `<figure class="node-guide-card" data-group="${esc(entry.group)}"><figcaption><small>AWIW ${tr(entry.group)}</small><h3>${esc(entry.name)}</h3></figcaption>
   ${entry.kind==='frontend-tool'?'':`<div class="node-guide-port-columns">${port(entry.inputs||[],'inputs')}${port(entry.outputs||[],'outputs')}</div>`}
   ${controls.length?`<div class="node-guide-controls"><strong>${tr('controls')}</strong>${controlMarkup(controls.slice(0,6))}${controls.length>6?`<details><summary>${moreLabel} (${controls.length-6})</summary><div>${controlMarkup(controls.slice(6))}</div></details>`:''}</div>`:''}
  </figure><p class="node-guide-diagram-note">${esc(entry.id==='NodePocket'?tr('extension'):tr('diagram'))}</p>`;
 }
 function visual(entry){
  const source=imageSource(entry),structure=diagram(entry);
  if(!source)return structure;
  return `<figure class="node-guide-screenshot"><div class="node-guide-image-frame"><img src="${esc(source)}" alt="${esc(entry.name+' · '+imageCaption(entry))}" data-guide-image="${esc(entry.id)}" decoding="async"></div><figcaption>${imageCaption(entry)}${entry.kind==='frontend-tool'?'':`<small class="node-guide-example-note">${imageText('exampleNote')}</small>`}</figcaption></figure><details class="node-guide-structure" data-guide-structure><summary>${imageText('structure')}</summary>${structure}</details>`;
 }
 function content(){
  const topic=topics.find(item=>item.id===selected);
  if(topic)return `<article class="node-guide-topic node-guide-explanation"><h2>${esc(text(topic.title))}</h2><p class="node-guide-summary">${esc(text(topic.summary))}</p>${(topic.sections||[]).map(section=>`<section><h3>${esc(text(section.title))}</h3><ul>${(text(section.items)||[]).map(item=>`<li>${esc(item)}</li>`).join('')}</ul></section>`).join('')}</article>`;
  const entry=entries.find(n=>n.id===selected)||entries[0];if(!entry)return '';
  return `<div class="node-guide-visual">${visual(entry)}</div>
  <article class="node-guide-explanation"><h2>${esc(entry.name)}</h2><p class="node-guide-summary">${esc(text(entry.summary))}</p>${nodeConnections(entry).length?`<section class="node-guide-node-connections"><h3>${tr('connectionRules')}</h3><ul>${nodeConnections(entry).map(item=>`<li>${esc(item)}</li>`).join('')}</ul>${topics.some(topic=>topic.id==='connections')?choose('connections',tr('connectionOverview'),'button','topic'):''}</section>`:''}<h3>${tr('steps')}</h3><ol>${(text(entry.steps)||[]).map(s=>`<li>${esc(s)}</li>`).join('')}</ol>${(text(entry.notes)||[]).length?`<section class="node-guide-notes"><h3>${tr('notes')}</h3><ul>${text(entry.notes).map(s=>`<li>${esc(s)}</li>`).join('')}</ul></section>`:''}${entry.related?.length?`<h3>${tr('related')}</h3><div class="node-guide-related">${entry.related.map(id=>entries.find(e=>e.id===id)).filter(Boolean).map(n=>choose(n.id,n.name,'button')).join('')}</div>`:''}</article>`;
 }
 function imageFailed(id){
  const entry=entries.find(item=>item.id===id);if(!entry)return;
  failedImages.add(id);
  if(selected===id){const target=dialog?.querySelector('.node-guide-visual');if(target)target.innerHTML=diagram(entry);}
 }
 function paintSelection(){if(!dialog)return;const nav=dialog.querySelector('[data-guide-navigation]'),scroll=nav.scrollTop;nav.innerHTML=navigation();nav.scrollTop=scroll;dialog.querySelector('[data-guide-content]').innerHTML=content();dialog.querySelectorAll('[data-guide-flow] button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.guideNode===selected)));dialog.querySelector('[data-guide-content]').scrollTop=0;}
 function open(id='connections'){
  close();failedImages.clear();opener=document.activeElement;selected=entries.some(n=>n.id===id)||topics.some(topic=>topic.id===id)?id:topics.find(topic=>topic.id==='connections')?.id||topics[0]?.id||entries[0]?.id;query='';dialog=document.createElement('dialog');dialog.className='comfy-node-guide';dialog.setAttribute('aria-labelledby','node-guide-title');
  dialog.innerHTML=`<header><div><h2 id="node-guide-title">${tr('title')}</h2><p>${tr('intro')}</p></div><button type="button" class="button" data-guide-close>${tr('close')}</button></header><section class="node-guide-flow"><span>${tr('flow')}</span><div data-guide-flow>${['ModelStudio','LoRAStudio','PromptEncoder','SamplerStudio','VAEDecodeStudio','ImagePreview','GenerationArchive'].map(id=>entries.find(n=>n.id===id)).filter(Boolean).map(n=>choose(n.id,n.name)).join('<span aria-hidden="true">→</span>')}</div></section><div class="node-guide-layout"><aside><input type="search" data-guide-search aria-label="${tr('search')}" placeholder="${tr('search')}"><nav data-guide-navigation aria-label="${tr('title')}"></nav></aside><div class="node-guide-content" data-guide-content></div></div><footer>${tr('footer')}</footer>`;
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('click',e=>{
   if(e.target.closest('[data-guide-close]')){close();return;}
   const button=e.target.closest('[data-guide-node],[data-guide-topic]'),id=button?.dataset.guideNode||button?.dataset.guideTopic;
   if(id&&(entries.some(n=>n.id===id)||topics.some(topic=>topic.id===id))){if(!button.closest('[data-guide-navigation]')){query='';dialog.querySelector('[data-guide-search]').value='';}selected=id;paintSelection();[...dialog.querySelectorAll('[data-guide-navigation] button')].find(b=>(b.dataset.guideNode||b.dataset.guideTopic)===id)?.focus({preventScroll:true});}
  });dialog.addEventListener('input',e=>{if(e.target.matches('[data-guide-search]')){query=e.target.value;dialog.querySelector('[data-guide-navigation]').innerHTML=navigation();}});
  dialog.addEventListener('error',event=>{const id=event.target.dataset?.guideImage;if(id)imageFailed(id);},{capture:true});
  document.body.append(dialog);paintSelection();dialog.showModal?.();dialog.querySelector('[data-guide-close]').focus();
 }
 function close(){dialog?.close?.();dialog?.remove();dialog=null;if(opener?.isConnected)opener.focus?.();opener=null;}
 return{open,close};
}
