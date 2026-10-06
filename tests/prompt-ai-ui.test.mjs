import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createPromptAi, promptAiCandidateHandoff } from '../src/prompt-ai.js';
import { createDraft, draftOutput, openImportedDraft, insertMaterial } from '../src/prompts-core.js';
import { setLocale } from '../src/i18n.js';

async function settle() { for(let i=0;i<8;i++) await tick(); }
class Fragment {
  innerHTML=''; hidden=false; open=false; writes=0;
  contains(){return false;}
  querySelectorAll(){return [];}
}
class Modal extends Fragment {
  handlers=new Map();opens=0;closes=0;
  showModal(){this.open=true;this.opens++;}
  close(){this.open=false;this.closes++;}
  addEventListener(name,handler,{signal}={}){this.handlers.set(name,handler);signal?.addEventListener('abort',()=>{if(this.handlers.get(name)===handler)this.handlers.delete(name);},{once:true});}
  cancel(){this.handlers.get('cancel')?.({preventDefault(){}});}
}
class Surface {
  isConnected=true; listeners=new Map();
  fragments=new Map(['runtime','results','history','error','model-settings','refine-confirm','active','readiness'].map(key=>[`[data-p-ai-${key}]`,new Fragment()]));
  dialogs={settings:new Modal(),candidates:new Modal()};
  generate={disabled:true}; refine={disabled:true};saveSettings={disabled:true};focusCount=0;
  topic={value:'',selectionStart:0,selectionEnd:0};
  innerHTML='';
  addEventListener(name,handler,{signal}={}) { this.listeners.set(name,handler); signal?.addEventListener('abort',()=>{if(this.listeners.get(name)===handler)this.listeners.delete(name);},{once:true}); }
  querySelector(selector){if(selector==='[data-p-ai-action="generate"]')return this.generate;if(selector==='[data-p-ai-action="refine"]')return this.refine;if(selector==='[data-p-ai-action="save-settings"]')return this.saveSettings;if(selector==='[data-p-ai-dialog="settings"]')return this.dialogs.settings;if(selector==='[data-p-ai-dialog="candidates"]')return this.dialogs.candidates;if(selector==='[data-p-source="positive"]')return {focus:()=>this.focusCount++};return this.fragments.get(selector) || null;}
  querySelectorAll(selector){return selector==='[data-p-ai-dialog]'?Object.values(this.dialogs):[];}
  contains(){return true;}
  click(action,value=''){const control={disabled:false,dataset:{pAiAction:action,pAiValue:value}};this.listeners.get('click')?.({target:{closest:()=>control}});}
  input(field,value){if(field==='topic')this.topic.value=value;this.listeners.get('input')?.({target:{dataset:{pAiField:field},value}});}
  change(field,value){this.listeners.get('change')?.({target:{dataset:{pAiField:field},value}});}
}
const candidate=(id='candidate-1',changes={})=>({id,label:'Quiet city',status:'ready',modelId:'writer',positive:'A traveller in a quiet city.',negative:'',summary:'Focus on the traveller.',review:{issues:[],summary:'All requested details retained.'},validation:{valid:true,issues:[]},...changes});
const run=(changes={})=>({id:'run-1',kind:'draft',status:'complete',phase:'complete',completedStages:6,totalStages:6,createdAt:'2026-09-23T10:00:00Z',input:{topic:'여행자',outputFormat:'natural',language:'ko'},candidates:[candidate(),candidate('candidate-2'),candidate('candidate-3')],...changes});

test('source remix review shows escaped original and candidate evidence without treating it as an automatic edit',async t=>{
  const review={status:'complete',scope:'selected-materials',advisory:true,summary:'Possible conflict.',issues:[{kind:'conflict',description:'Review the old background.',actionable:false}],sourceConflicts:[{sourceEvidence:'A <paper> background',candidateEvidence:'A <paper> background beside a city',verified:true}]};
  const f=await setup(t,{initialRun:run({kind:'refine',status:'partial',input:{operation:'remix',outputFormat:'natural'},candidates:[candidate('candidate-1',{status:'needs_attention',review})]})});
  f.surface.click('show-results');await settle();
  const html=f.ai.render();assert.match(html,/Original passage/);assert.match(html,/Result passage to review/);assert.match(html,/A &lt;paper&gt; background/);assert.doesNotMatch(html,/<paper>/);assert.equal(f.refinementCalls.length,0);
});

async function setup(t,{runtime={ready:true,status:'ready',models:[]},initialRun=null,requestRun=run({status:'running',phase:'drafting',completedStages:0,candidates:[]})}={}){
  setLocale('en');
  const f={surface:new Surface(),calls:[],refinementCalls:[],openCalls:[],toasts:[],feedback:[],timers:new Map(),data:{runtime,activeRun:initialRun?.status==='running'?initialRun:null,runs:initialRun?[initialRun]:[]},requestRun,runs:new Map(initialRun?[[initialRun.id,initialRun]]:[]),collection:{draft:createDraft({positive:'Existing scene.',negative:'Existing exclusion.',title:'My work'}),retainedDrafts:[]}};
  let serial=0;
  f.executionUpdates=[];
  f.ai=createPromptAi({onExecutionChange:value=>f.executionUpdates.push(value),getDraft:()=>draftOutput(f.collection.draft),openCandidate:value=>{f.openCalls.push(value);f.collection=openImportedDraft(f.collection,value);return true;},applyRefinement:(value,context)=>{f.refinementCalls.push({value,context});if(f.applyError)throw new Error(f.applyError);if(f.rejectRefinement)return false;f.collection=openImportedDraft(f.collection,value);return true;},toast:(message,options)=>{f.toasts.push(message);f.feedback.push({message,...options});},scheduleTask:(fn,ms)=>{const id=++serial;f.timers.set(id,{fn,ms});return id;},cancelTask:id=>f.timers.delete(id),api:async(route,body)=>{
    f.calls.push({route,body});if(f.error===route)throw new Error('Local inference failed.');
    if(route==='status')return structuredClone(f.data);
    if(route==='runs' && body){if(f.startGate)await f.startGate;f.requestRun={...f.requestRun,input:body};f.runs.set(f.requestRun.id,f.requestRun);f.data.activeRun=f.requestRun;return structuredClone(f.requestRun);}
    if(route==='runtime/prepare'){f.data.runtime={status:'downloading',progress:{downloadedBytes:20,totalBytes:100}};return {runtime:f.data.runtime};}
    if(route==='runtime/cancel'){f.data.runtime={status:'not_ready'};return {runtime:f.data.runtime};}
    if(route==='preferences'){if(f.preferencesGate)await f.preferencesGate;f.data.preferences={modelIds:body.modelIds};f.data.runtime={...f.data.runtime,defaultModelIds:body.modelIds,selectedModelIds:body.modelIds};return {preferences:f.data.preferences,runtime:f.data.runtime};}
    if(route.endsWith('/cancel')){const result={...f.runs.get(route.split('/')[1]),status:'canceled'};f.runs.set(result.id,result);f.data.activeRun=null;return result;}
    if(route.startsWith('runs/'))return structuredClone(f.runs.get(route.split('/')[1]));
    throw new Error(`Unexpected route ${route}`);
  }});
  f.surface.innerHTML=f.ai.renderToolbar()+f.ai.renderDraftTools()+f.ai.render();f.ai.mount(f.surface);await settle();
  f.poll=async()=>{const entry=[...f.timers.entries()].at(-1);assert.ok(entry,'poll scheduled');f.timers.delete(entry[0]);entry[1].fn();await settle();};
  t.after(()=>{f.ai.unmount();setLocale('en');});return f;
}

test('execution dock observer reports real stages and preparation bytes with matching cancellation',async t=>{
  const running=run({status:'running',phase:'reviewing',completedStages:3,totalStages:6});
  const f=await setup(t,{initialRun:running});
  assert.equal(f.executionUpdates.at(-1).active,true);
  assert.equal(f.ai.execution().value,3);assert.equal(f.ai.execution().max,6);
  assert.equal(f.ai.execution().runId,'run-1');assert.equal(f.ai.execution().cancelAction,'cancel');
  f.surface.click('cancel','run-1');await settle();
  assert.equal(f.executionUpdates.at(-1).active,false);assert.equal(f.ai.execution().state,'canceled');
  f.data.runtime={status:'downloading',preparation:{completedBytes:40,totalBytes:200}};
  await f.poll();
  assert.equal(f.ai.execution().value,40);assert.equal(f.ai.execution().max,200);
  assert.equal(f.ai.execution().cancelAction,'cancel-prepare');assert.equal(f.ai.execution().canCancel,true);
  f.surface.click('cancel-prepare');await settle();
  assert.equal(f.executionUpdates.at(-1).active,false);
});

test('a pending new request never borrows completion progress or elapsed time from selected history',async t=>{
  const old=run({startedAt:new Date(Date.now()-3600000).toISOString(),finishedAt:new Date(Date.now()-3500000).toISOString()}),current=run({id:'run-2',status:'running',phase:'drafting',startedAt:new Date().toISOString(),completedStages:0,candidates:[]});
  const f=await setup(t,{initialRun:old,requestRun:current});f.surface.change('history',old.id);await settle();const draft=structuredClone(f.collection.draft),field=f.surface.topic;field.selectionStart=2;field.selectionEnd=4;
  let release;f.startGate=new Promise(resolve=>release=resolve);f.surface.input('topic','A new request');f.surface.click('generate');await settle();
  const waiting=f.ai.execution();assert.equal(waiting.state,'running');assert.equal(waiting.active,true);assert.equal(waiting.title,'Starting your request…');assert.equal(waiting.value,null);assert.equal(waiting.max,null);assert.equal(waiting.elapsedMs,null);assert.equal(waiting.runId,'');assert.equal(waiting.canCancel,false);
  release();await settle();const started=f.ai.execution();assert.equal(started.runId,'run-2');assert.equal(started.value,0);assert.equal(started.max,6);assert.ok(started.elapsedMs>=0 && started.elapsedMs<2000);assert.equal(started.canCancel,true);assert.ok(f.runs.has(old.id));
  assert.deepEqual(f.collection.draft,draft);assert.equal(f.surface.topic,field);assert.equal(field.selectionStart,2);assert.equal(field.selectionEnd,4);assert.equal(f.calls.filter(call=>call.route==='runs').length,1);assert.equal(f.calls.some(call=>call.route.endsWith('/cancel')),false);
});

test('failed status polling clears observed progress without losing the exact server job and recovers on the next successful check',async t=>{
  const current=run({status:'running',phase:'reviewing',completedStages:3,startedAt:new Date(Date.now()-12000).toISOString()}),f=await setup(t,{initialRun:current}),draft=structuredClone(f.collection.draft),field=f.surface.topic;
  f.surface.input('topic','Still writing');field.selectionStart=3;field.selectionEnd=7;f.error='status';await f.poll();
  const disconnected=f.ai.execution();assert.equal(disconnected.state,'disconnected');assert.equal(disconnected.active,true);assert.equal(disconnected.runId,current.id);assert.equal(disconnected.canCancel,false);assert.equal(disconnected.value,null);assert.equal(disconnected.max,null);assert.equal(disconnected.elapsedMs,null);assert.match(disconnected.detail,/Request could not be completed/);assert.equal(f.surface.generate.disabled,true);
  f.error='';f.data.activeRun={...current,completedStages:4};f.runs.set(current.id,f.data.activeRun);await f.poll();const resumed=f.ai.execution();assert.equal(resumed.state,'running');assert.equal(resumed.runId,current.id);assert.equal(resumed.value,4);assert.equal(resumed.max,6);assert.equal(resumed.canCancel,true);assert.equal(resumed.detail,'');assert.ok(resumed.elapsedMs>=12000);
  assert.deepEqual(f.collection.draft,draft);assert.equal(f.surface.topic,field);assert.equal(field.value,'Still writing');assert.equal(field.selectionStart,3);assert.equal(field.selectionEnd,7);f.surface.click('cancel',resumed.runId);await settle();assert.equal(f.calls.filter(call=>call.route.endsWith('/cancel')).length,1);assert.equal(f.calls.find(call=>call.route.endsWith('/cancel')).route,`runs/${current.id}/cancel`);assert.equal(f.ai.execution().active,false);
});

test('ordinary validation errors stay failures rather than disconnected and are retained across successful status checks',async t=>{
  const f=await setup(t);f.surface.click('generate');await settle();const invalid=f.ai.execution();assert.equal(invalid.state,'failed');assert.equal(invalid.active,false);assert.match(invalid.detail,/subject|idea/i);assert.equal(f.calls.some(call=>call.route==='runs'),false);
  await f.poll();assert.equal(f.ai.execution().state,'failed');assert.equal(f.ai.execution().detail,invalid.detail);assert.equal(f.surface.generate.disabled,false);
});

test('AI 후보 준비는 현재 편집을 바꾸지 않으며 선택 시 기존 초안 전체를 보관한다',async t=>{
  const f=await setup(t);
  f.collection.draft.variants.natural.positive=insertMaterial(f.collection.draft.variants.natural.positive,'Disabled detail.');
  f.collection.draft.variants.natural.positive.units.at(-1).enabled=false;
  f.surface.input('topic','비 오는 도시');f.surface.click('generate');await settle();
  assert.equal(f.calls.find(call=>call.route==='runs').body.topic,'비 오는 도시');
  assert.equal(f.collection.retainedDrafts.length,0);
  f.collection.draft.title='Edited while AI was running';
  const completed=run();f.runs.set(completed.id,completed);f.data.activeRun=null;f.data.runs=[completed];await f.poll();
  assert.equal(f.collection.draft.title,'Edited while AI was running');
  f.surface.click('apply','candidate-2');await settle();
  assert.equal(draftOutput(f.collection.draft).positive,'A traveller in a quiet city.');
  assert.equal(f.collection.retainedDrafts[0].draft.title,'Edited while AI was running');
  assert.equal(f.collection.retainedDrafts[0].draft.variants.natural.positive.units.at(-1).enabled,false);
  assert.equal(f.surface.dialogs.candidates.open,false);assert.equal(f.surface.focusCount,1);
  f.surface.click('show-results');await settle();
  assert.match(f.ai.render(),/Opened in Prompt/);
});

test('정리 요청은 현재 활성 출력만 읽고 결과를 자동 적용하지 않는다',async t=>{
  const f=await setup(t,{requestRun:run({kind:'refine',status:'running',phase:'refining',candidates:[]})});
  f.collection.draft.variants.natural.positive=insertMaterial(f.collection.draft.variants.natural.positive,'Disabled lighting.');
  f.collection.draft.variants.natural.positive.units.at(-1).enabled=false;
  f.collection.draft.authoring_format='tags';f.collection.draft.variants.tags=f.collection.draft.variants.natural;
  f.surface.input('requiredPhrases','trigger_word\nkeep this');f.surface.click('refine-setup');await settle();f.surface.click('refine');await settle();
  const sent=f.calls.find(call=>call.route==='runs').body;
  assert.equal(sent.kind,'refine');assert.equal(sent.outputFormat,'tags');assert.equal(sent.positive,'Existing scene.');assert.equal(sent.promptOnly,true);assert.equal(sent.negative,'');assert.equal(sent.operation,'cleanup');assert.deepEqual(sent.requiredPhrases,['trigger_word','keep this']);
  assert.equal(f.collection.draft.title,'My work');assert.equal(f.collection.retainedDrafts.length,0);
});

test('진행률 폴링은 주제 입력과 Compose DOM을 교체하지 않는다',async t=>{
  const f=await setup(t,{initialRun:run({status:'running',phase:'reviewing'})});
  f.surface.click('show-active');await settle();
  const node=f.surface.topic, initialMarkup=f.surface.innerHTML;
  f.surface.input('topic','Still typing');node.selectionStart=3;node.selectionEnd=8;
  f.runs.set('run-1',run());f.data.activeRun=null;await f.poll();
  assert.equal(f.surface.topic,node);assert.equal(node.value,'Still typing');assert.equal(node.selectionStart,3);assert.equal(node.selectionEnd,8);assert.equal(f.surface.innerHTML,initialMarkup);
  assert.match(f.surface.fragments.get('[data-p-ai-results]').innerHTML,/Ready to choose/);
});

test('화면을 떠나도 백엔드 작업 취소 없이 폴링만 정지한다',async t=>{
  const f=await setup(t,{initialRun:run({status:'running'})});
  f.ai.unmount();assert.equal(f.timers.size,0);assert.ok(!f.calls.some(call=>call.route.endsWith('/cancel')));
  f.ai.mount(f.surface);await settle();assert.ok(f.timers.size);
});

test('다운로드 진행과 취소는 실제 준비 API를 사용하고 준비 전 생성 버튼은 비활성이다',async t=>{
  const f=await setup(t,{runtime:{status:'not_ready',models:[{id:'writer',name:'Writer',sizeBytes:1024**3}]}});
  assert.equal(f.surface.generate.disabled,true);assert.match(f.ai.render(),/1.0 GiB/);
  f.surface.click('prepare');await settle();assert.match(f.ai.render(),/<progress max="100" value="20"/);assert.equal(f.surface.generate.disabled,true);
  f.surface.click('cancel-prepare');await settle();assert.ok(f.calls.some(call=>call.route==='runtime/cancel'));assert.doesNotMatch(f.ai.render(),/<progress/);
});

test('작업 취소·오류·결과 닫기는 기존 초안이나 완료 이력을 지우지 않는다',async t=>{
  const f=await setup(t,{initialRun:run({status:'running'})});
  f.surface.click('show-active');await settle();
  f.surface.click('cancel','run-1');await settle();assert.match(f.ai.render(),/Request canceled/);assert.equal(f.surface.generate.disabled,false);
  f.surface.click('dismiss');await settle();assert.doesNotMatch(f.surface.fragments.get('[data-p-ai-results]').innerHTML,/Quiet city/);assert.match(f.ai.render(),/Previous requests/);
  f.surface.change('history','run-1');await settle();assert.match(f.ai.render(),/Request canceled/);
  f.error='runs';f.surface.input('topic','A city');f.surface.click('generate');await settle();
  assert.match(f.ai.render(),/Local inference failed/);assert.equal(f.surface.generate.disabled,false);assert.equal(draftOutput(f.collection.draft).positive,'Existing scene.');
});

test('다른 후보와 특정 방향의 재생성은 이전 작업 ID를 전달하고 이력을 유지한다',async t=>{
  const f=await setup(t,{initialRun:run(),requestRun:run({id:'run-2',status:'running',candidates:[]})});
  f.surface.change('history','run-1');await settle();f.surface.input('feedback','More realistic');f.surface.click('direction','candidate-2');await settle();
  const sent=f.calls.find(call=>call.route==='runs').body;
  assert.equal(sent.previousRunId,'run-1');assert.equal(sent.selectedCandidateId,'candidate-2');assert.equal(sent.feedback,'More realistic');assert.equal(sent.topic,'여행자');assert.match(f.ai.render(),/value="run-1"/);
});

test('후보와 오류의 HTML은 이스케이프하고 한글 화면도 제공한다',async t=>{
  const unsafe=run({candidates:[candidate('candidate-1',{label:'<script>alert(1)</script>',positive:'<img src=x onerror=alert(1)>',review:{issues:[{message:'<b>missing</b>'}]}})]});
  const f=await setup(t,{initialRun:unsafe});f.surface.change('history','run-1');await settle();
  assert.doesNotMatch(f.ai.render(),/<script>|<img src=x/);assert.match(f.ai.render(),/&lt;img/);
  setLocale('ko');assert.match(f.ai.render(),/후보 3개 만들기/);assert.match(f.ai.render(),/작성 화면에서 열기/);
  const value=promptAiCandidateHandoff({...unsafe,input:{outputFormat:'tags'}},unsafe.candidates[0]);assert.equal(value.authoring_format,'tags');assert.equal(value.positive,unsafe.candidates[0].positive);
});

test('검토 내용에는 실제 작성·검토 모델을 표시하고 검토 실패를 통과로 표시하지 않는다',async t=>{
  const reviewed=run({candidates:[candidate('candidate-1',{status:'needs_attention',review:{status:'failed',modelId:'reviewer',error:'Reviewer could not finish.',issues:[]}})]});
  const f=await setup(t,{initialRun:reviewed,runtime:{ready:true,status:'ready',models:[{id:'writer',name:'Writer model'},{id:'reviewer',name:'Reviewer model'}]}});
  f.surface.change('history','run-1');await settle();
  assert.match(f.ai.render(),/Written by: Writer model/);assert.match(f.ai.render(),/Reviewed by: Reviewer model/);assert.match(f.ai.render(),/Reviewer could not finish/);assert.doesNotMatch(f.ai.render(),/The reviewer reported no changes needed/);
  assert.doesNotMatch(promptAiCandidateHandoff(reviewed,reviewed.candidates[0]).source,/run-1\/candidate/);
});

test('교차 검토 의견은 참고용으로 구분하고 형식 검사와 별도로 표시한다',async t=>{
  const reviewed=run({candidates:[candidate('candidate-1',{review:{status:'complete',modelId:'reviewer',summary:'Consider a wider composition.',issues:[{description:'A wider view may work.',suggestion:'Try showing more of the city.',actionable:false},{description:'Another opinion.',actionable:true}]},validation:{valid:false,issues:[{message:'Keep this exact phrase: trigger_word'}]}})]});
  const f=await setup(t,{initialRun:reviewed});f.surface.change('history','run-1');await settle();
  const html=f.ai.render();assert.match(html,/class="p-ai-review-note">Review note/);assert.match(html,/Unverified suggestion/);assert.match(html,/Scene changes are not applied automatically/);assert.match(html,/Format check/);assert.match(html,/Try showing more of the city/);
  assert.equal(f.collection.draft.title,'My work');
});

test('수정 후 오래된 검토는 이전 통과 요약 대신 재확인 안내를 표시한다',async t=>{
  const reviewed=run({kind:'refine',status:'partial',candidates:[candidate('candidate-1',{status:'needs_attention',review:{status:'stale',modelId:'reviewer',error:'Prompt changed after review; inspect this result again.',summary:'All requested details retained.',issues:[]}})]});
  const f=await setup(t,{initialRun:reviewed});f.surface.change('history','run-1');await settle();
  assert.match(f.ai.render(),/Prompt changed after review; inspect this result again/);
  assert.doesNotMatch(f.ai.render(),/All requested details retained/);
  assert.equal(f.refinementCalls.length,0);
});

test('모델 준비에는 공식 HTTPS 라이선스 링크를 표시하고 실행 가능한 URL은 거부한다',async t=>{
  const f=await setup(t,{runtime:{status:'ready',ready:true,models:[{id:'writer',name:'Writer',license:'Apache-2.0',licenseUrl:'https://huggingface.co/official/model/blob/main/LICENSE'},{id:'reviewer',name:'Reviewer',licenseUrl:'javascript:alert(1)'}]}});
  const html=f.ai.render();assert.match(html,/href="https:\/\/huggingface.co\/official\/model\/blob\/main\/LICENSE" target="_blank" rel="noopener noreferrer">Apache-2.0/);assert.doesNotMatch(html,/javascript:/);
});

test('같은 주제의 이전 작업도 화면 언어에 맞는 생성 날짜와 시각으로 구분한다',async t=>{
  const f=await setup(t,{initialRun:run()});
  f.data.runs=[run(),run({id:'run-2',createdAt:'2026-09-23T10:01:00Z'})];await f.poll();
  const labels=()=>[...f.ai.render().matchAll(/<option value="run-[12]"[^>]*>([^<]+)<\/option>/g)].map(match=>match[1]);
  const en=labels();assert.equal(en.length,2);assert.notEqual(en[0],en[1]);
  for(const label of en){assert.match(label,/Candidates · 09\/23\/2026/);assert.ok(label.indexOf('2026')<label.indexOf('여행자'));assert.ok(label.length<=150);}
  setLocale('ko');const ko=labels();assert.notEqual(ko[0],ko[1]);assert.match(ko[0],/후보 생성 · 2026\. 09\. 23\./);
});

test('진행 중 작업이 있어도 화면 진입 시 모달을 강제로 열지 않고 닫은 후에도 작업을 보존한다',async t=>{
  const f=await setup(t,{initialRun:run({status:'running',phase:'reviewing'})});
  assert.equal(f.surface.dialogs.candidates.open,false);assert.equal(f.surface.dialogs.settings.open,false);
  assert.match(f.ai.renderToolbar(),/data-p-ai-action="settings"/);assert.match(f.ai.renderToolbar(),/data-p-ai-action="show-results"/);
  const compact=f.ai.render().split('<dialog')[0];assert.doesNotMatch(compact,/p-ai-candidates|data-p-ai-runtime|Previous requests/);
  f.surface.click('show-results');await settle();assert.equal(f.surface.dialogs.candidates.open,true);
  f.surface.dialogs.candidates.cancel();await settle();assert.equal(f.surface.dialogs.candidates.open,false);
  await f.poll();assert.equal(f.surface.dialogs.candidates.open,false);assert.ok(!f.calls.some(call=>call.route.endsWith('/cancel')));
  f.surface.click('show-results');await settle();assert.equal(f.surface.dialogs.candidates.open,true);assert.match(f.ai.render(),/Quiet city/);
});

test('AI 정리는 지시 입력 화면을 먼저 열고 명시적인 실행 후 현재 작성 형식으로 요청한다',async t=>{
  const f=await setup(t);
  f.surface.click('refine-setup');await settle();
  assert.equal(f.surface.dialogs.candidates.open,true);assert.equal(f.calls.filter(call=>call.route==='runs').length,0);assert.match(f.ai.render(),/Existing scene/);
  f.surface.input('feedback','Keep the subject, shorten the background.');f.surface.click('refine');await settle();
  const sent=f.calls.find(call=>call.route==='runs').body;assert.equal(sent.kind,'refine');assert.equal(sent.feedback,'Keep the subject, shorten the background.');assert.equal(sent.outputFormat,'natural');
  assert.equal(f.collection.retainedDrafts.length,0);
});

test('다른 계열 모델 두 개만 서버에 저장하고 다음 생성 요청에서 저장한 조합을 사용한다',async t=>{
  const models=[{id:'a4',name:'A 4B',family:' A ',installed:true},{id:'a8',name:'A 8B',family:'a',installed:true},{id:'b3',name:'B 3B',family:'b',installed:true}];
  const f=await setup(t,{runtime:{ready:true,status:'ready',models,defaultModelIds:['a4','b3']}});
  f.surface.click('settings');await settle();assert.equal(f.surface.dialogs.settings.open,true);
  f.surface.change('model-1','a8');await settle();assert.equal(f.surface.saveSettings.disabled,true);assert.match(f.ai.render(),/Choose two different model families/);
  f.surface.click('save-settings');await settle();assert.ok(!f.calls.some(call=>call.route==='preferences'));
  f.surface.change('model-0','a8');f.surface.change('model-1','b3');await settle();assert.equal(f.surface.saveSettings.disabled,false);
  f.surface.click('save-settings');await settle();assert.deepEqual(f.calls.find(call=>call.route==='preferences').body.modelIds,['a8','b3']);assert.equal(f.surface.saveSettings.disabled,true);
  f.surface.click('close-dialog');f.surface.input('topic','A quiet town');f.surface.click('generate');await settle();
  assert.deepEqual(f.calls.find(call=>call.route==='runs').body.modelIds,['a8','b3']);assert.equal(f.surface.dialogs.settings.open,false);assert.equal(f.surface.dialogs.candidates.open,true);
});

test('manual AI model settings saves announce only confirmed success and explicit failures',async t=>{
  const models=[{id:'a4',family:'a',installed:true},{id:'a8',family:'a',installed:true},{id:'b3',family:'b',installed:true}],f=await setup(t,{runtime:{ready:true,status:'ready',models,defaultModelIds:['a4','b3']}});
  f.surface.click('settings');f.surface.change('model-0','a8');let release;f.preferencesGate=new Promise(resolve=>{release=resolve;});
  f.surface.click('save-settings');await settle();assert.deepEqual(f.feedback,[]);release();await settle();
  assert.deepEqual(f.feedback,[{message:'Model selection saved.',kind:'success'}]);
  f.surface.change('model-0','a4');f.error='preferences';f.surface.click('save-settings');await settle();
  assert.deepEqual(f.feedback[1],{message:'Local inference failed.',kind:'error'});assert.equal(f.surface.saveSettings.disabled,false);assert.match(f.ai.render(),/<option value="a4" selected>/);
});

test('AI model settings completion after remount cannot toast or overwrite the new selection',async t=>{
  const models=[{id:'a4',family:'a',installed:true},{id:'a8',family:'a',installed:true},{id:'b3',family:'b',installed:true},{id:'b8',family:'b',installed:true}],f=await setup(t,{runtime:{ready:true,status:'ready',models,defaultModelIds:['a4','b3']}});
  f.surface.click('settings');f.surface.change('model-0','a8');let release;f.preferencesGate=new Promise(resolve=>{release=resolve;});f.surface.click('save-settings');await settle();
  f.ai.unmount();f.ai.mount(f.surface);f.surface.click('settings');f.surface.change('model-1','b8');await settle();assert.equal(f.surface.saveSettings.disabled,false);
  release();await settle();assert.deepEqual(f.feedback,[]);assert.match(f.ai.render(),/<option value="b8" selected>/);assert.equal(f.surface.saveSettings.disabled,false);
});

test('모델 설정의 저장되지 않은 선택은 폴링 동안 유지되고 작업 중에는 설정을 저장하지 않는다',async t=>{
  const models=[{id:'a4',family:'a',installed:true},{id:'a8',family:'a',installed:true},{id:'b3',family:'b',installed:true}];
  const f=await setup(t,{runtime:{ready:true,status:'ready',models,defaultModelIds:['a4','b3']}});
  f.surface.click('settings');f.surface.change('model-0','a8');await settle();await f.poll();
  assert.match(f.ai.render(),/<option value="a8" selected>/);assert.equal(f.surface.saveSettings.disabled,false);
  f.data.activeRun=run({status:'running'});f.runs.set('run-1',f.data.activeRun);await f.poll();assert.equal(f.surface.saveSettings.disabled,true);
  f.surface.click('save-settings');await settle();assert.ok(!f.calls.some(call=>call.route==='preferences'));
});

test('준비 전 생성 비활성 이유와 설정 이동을 짧게 표시하고 준비 완료 시 안내를 제거한다',async t=>{
  const f=await setup(t,{runtime:{ready:false,status:'not-prepared',supported:true,models:[]}});
  const compact=()=>f.ai.render().split('<dialog')[0];
  assert.match(compact(),/Prepare local AI to start/);assert.match(compact(),/data-p-ai-action="settings"/);assert.doesNotMatch(compact(),/Models for writing and review/);
  f.surface.click('settings');await settle();assert.equal(f.surface.dialogs.settings.open,true);
  f.surface.click('close-dialog');f.data.runtime={ready:false,status:'preparing',supported:true,models:[]};await f.poll();
  assert.match(compact(),/Preparing local AI/);assert.equal(f.surface.dialogs.settings.open,false);assert.equal(f.surface.generate.disabled,true);
  f.data.runtime={ready:false,status:'unsupported',supported:false,models:[]};await f.poll();assert.match(compact(),/Automatic setup is not available on this platform/);
  f.data.runtime={ready:true,status:'ready',supported:true,models:[]};await f.poll();assert.doesNotMatch(compact(),/p-ai-readiness-note/);assert.equal(f.surface.fragments.get('[data-p-ai-readiness]').innerHTML,'');assert.equal(f.surface.generate.disabled,false);
});

test('AI 편집은 초안 도구에서 열며 목적과 결과 형식 변경만으로 추론하지 않는다',async t=>{
  const f=await setup(t);
  assert.doesNotMatch(f.ai.renderToolbar(),/refine-setup/);
  assert.match(f.ai.renderDraftTools(),/data-p-ai-action="refine-setup"[^>]*>AI edit/);
  f.surface.input('topic','Unrelated previous topic');
  f.surface.click('refine-setup');await settle();
  assert.match(f.ai.render(),/Convert format/);assert.match(f.ai.render(),/Enhance/);assert.match(f.ai.render(),/Clean up/);
  assert.doesNotMatch(f.ai.render(),/Existing exclusion|Positive prompt|Negative prompt/);
  f.surface.click('edit-operation','enhance');f.surface.change('refineOutputFormat','tags');await settle();
  assert.equal(f.calls.filter(call=>call.route==='runs').length,0);
  assert.match(f.ai.render(),/data-p-ai-value="enhance" aria-pressed="true"/);
  assert.match(f.ai.render(),/<option value="tags" selected>/);
  assert.equal(f.collection.draft.authoring_format,'natural');
  f.surface.click('refine');await settle();
  const sent=f.calls.find(call=>call.route==='runs').body;
  assert.equal(sent.operation,'enhance');assert.equal(sent.outputFormat,'tags');assert.equal(sent.topic,'My work');assert.equal(sent.promptOnly,true);assert.equal(sent.negative,'');assert.equal(sent.feedback,'');
  assert.equal(f.collection.draft.authoring_format,'natural');assert.equal(f.refinementCalls.length,0);
});

test('형식 변환 요청은 현재 조합과 명시적으로 고른 자연어 형식을 전달한다',async t=>{
  const f=await setup(t);
  f.collection.draft.authoring_format='tags';f.collection.draft.variants.tags=f.collection.draft.variants.natural;
  f.surface.click('refine-setup');await settle();
  f.surface.click('edit-operation','convert');f.surface.change('refineOutputFormat','natural');await settle();
  assert.equal(f.calls.filter(call=>call.route==='runs').length,0);
  f.surface.click('refine');await settle();
  const sent=f.calls.find(call=>call.route==='runs').body;
  assert.equal(sent.operation,'convert');assert.equal(sent.outputFormat,'natural');assert.equal(sent.positive,'Existing scene.');assert.equal(sent.negative,'');
});

test('새 후보 생성은 단일 프롬프트를 요청하고 이전 이력의 부정 프롬프트는 비표시 데이터로 보존한다',async t=>{
  const historical=run({candidates:[candidate('candidate-1',{negative:'Historical exclusion.'})]});
  const snapshot=structuredClone(historical),f=await setup(t,{initialRun:historical,requestRun:run({id:'run-2',status:'running',candidates:[]})});
  f.surface.change('history','run-1');await settle();
  assert.doesNotMatch(f.ai.render(),/Historical exclusion|Positive prompt|Negative prompt/);
  f.surface.click('apply','candidate-1');await settle();
  assert.equal(f.openCalls[0].negative,'Historical exclusion.');assert.equal(f.refinementCalls.length,0);assert.deepEqual(historical,snapshot);
  assert.equal(promptAiCandidateHandoff({...historical,input:{...historical.input,promptOnly:true}},historical.candidates[0]).negative,'');
  f.surface.input('topic','A city without cars');f.surface.click('generate');await settle();
  const sent=f.calls.find(call=>call.route==='runs').body;assert.equal(sent.promptOnly,true);assert.equal(sent.negative,'');
  assert.deepEqual(f.runs.get('run-1').candidates,snapshot.candidates);
});

test('AI 편집 결과 적용은 별도 콜백과 작업 문맥을 전달하고 거절·오류 시 결과를 유지한다',async t=>{
  const edited=run({kind:'refine',input:{positive:'Existing scene.',negative:'',promptOnly:true,operation:'cleanup',outputFormat:'tags'},candidates:[candidate('candidate-1',{label:'Refined prompt',positive:'traveller, quiet city',negative:'Legacy exclusion.'})]});
  const f=await setup(t,{initialRun:edited});f.surface.change('history','run-1');await settle();
  assert.match(f.ai.render(),/Use as Final/);assert.match(f.ai.render(),/Clean up · Comma-separated tags/);assert.match(f.ai.render(),/original style and selected materials remain editable in Draft/);
  f.rejectRefinement=true;f.surface.click('apply','candidate-1');await settle();
  assert.equal(f.surface.dialogs.candidates.open,true);assert.equal(f.collection.retainedDrafts.length,0);assert.equal(f.surface.focusCount,0);assert.equal(f.openCalls.length,0);
  const {value,context}=f.refinementCalls[0];assert.equal(value.positive,'traveller, quiet city');assert.equal(value.negative,'');assert.equal(value.authoring_format,'tags');assert.equal(context.run.id,'run-1');assert.equal(context.candidate.id,'candidate-1');assert.deepEqual(context.input,edited.input);
  f.rejectRefinement=false;f.applyError='Draft changed. Try again.';f.surface.click('apply','candidate-1');await settle();
  assert.equal(f.surface.dialogs.candidates.open,true);assert.match(f.ai.render(),/Draft changed\. Try again/);assert.equal(f.surface.focusCount,0);
  f.applyError='';f.surface.click('apply','candidate-1');await settle();
  assert.equal(f.surface.dialogs.candidates.open,false);assert.equal(f.collection.retainedDrafts.length,1);assert.equal(f.surface.focusCount,1);assert.equal(f.openCalls.length,0);
  assert.equal(draftOutput(f.collection.draft).positive,'traveller, quiet city');assert.equal(draftOutput(f.collection.retainedDrafts[0].draft).positive,'Existing scene.');
});
