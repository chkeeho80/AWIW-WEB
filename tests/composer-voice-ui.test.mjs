import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createVoiceComposer, restoreVoiceDraft, safeVoiceMediaUrl } from '../src/composer-voice.js';
import { createVoiceTranscriptSaver } from '../backend/voice-assets.mjs';
import { setLocale } from '../src/i18n.js';

const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
const source={id:'source1',name:'Korean narration.wav',url:'/api/voice/sources/source1/file',assetId:'audio1'};
const catalog={tts:{ready:true,modelId:'qwen3-tts-custom-voice',languages:['Korean','English'],voices:['sohee','ryan']},stt:{ready:true,modelId:'qwen3-asr-0.6b',languages:['Korean','English']},setup:{status:'idle'}};
const initial=()=>({mode:'tts',draft:{text:'안녕하세요. 반가워요.',language:'Korean',speaker:'sohee',instruct:'따뜻하게 읽기',seed:13,model:'qwen3-tts-custom-voice',format:'wav',sttLanguage:'Auto'},jobIds:[]});
const reference={id:'reference1',name:'Reference voice.wav',url:'/api/voice/sources/reference1/file',assetId:'voice-reference-asset'};
const ttsCandidates=()=>{const tts06={ready:true,modelId:'qwen3-tts-0.6b-custom-voice',supportsInstruction:false,languages:['Korean','English'],voices:['sohee','ryan']},cosy={ready:true,modelId:'cosyvoice3-0.5b',supportsInstruction:false,requiresReference:true,languages:['Auto','Korean','English'],voices:[]};return {...catalog,tts06,cosy,ttsModels:[catalog.tts,tts06,cosy]};};
const cosyPresets=['ko-male','ko-female','en-male','en-female'].map(id=>({id,name:id,language:id.startsWith('ko')?'Korean':'English',gender:id.endsWith('female')?'female':'male',ready:true,referenceText:id.startsWith('ko')?'준비된 참조 녹음의 정확한 내용입니다.':'These are the exact words in the prepared recording.',attribution:{dataset:'Google FLEURS',creator:'Conneau et al. / Google',license:'CC-BY-4.0',sourceUrl:'https://example.org/recording',licenseUrl:'https://creativecommons.org/licenses/by/4.0/'}}));
const presetSource=id=>({...reference,id:'preset-'+id,revision:'preset-revision-'+id,url:'/api/voice/sources/preset-'+id+'/file',presetId:id,presetLabel:id,referenceText:cosyPresets.find(item=>item.id===id).referenceText,attribution:cosyPresets.find(item=>item.id===id).attribution});
const presetFetch=(url,options,body)=>url==='/api/voice/catalog'?json({...ttsCandidates(),voicePresets:cosyPresets}):url==='/api/voice/sources'&&body?.presetId?json({source:presetSource(body.presetId)}):url==='/api/voice/sources'&&body?json({source:reference}):undefined;
async function until(predicate){for(let index=0;index<180;index++){if(predicate())return;await pause(10);}assert.fail('Voice UI did not settle');}
async function fixture(t,{saved=initial(),empty=false,pollMs=100000,fetchOverride,workStore,settleBusy=false,microphoneFactory}={}) {
  setLocale('en');
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:4173',pretendToBeVisual:true}),original={};
  for(const key of ['document','window','AbortController','DOMException','CustomEvent']){original[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const store=new Map(!empty?[['awiw.composer.voice.v1',JSON.stringify(saved)]]:[]),calls=[],moves=[],toasts=[],promptHandoffs=[];let runs=[],referenceRuns=[],currentCatalog=structuredClone(catalog);
  const fetcher=async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined;calls.push({url,method:options.method||'GET',body});
    if(fetchOverride){const value=await fetchOverride(url,options,body);if(value)return value;}
    if(url==='/api/voice/catalog')return json(currentCatalog);
    if(url==='/api/voice/runs'&&body){const helper=body.purpose==='reference',target=helper?referenceRuns:runs,run={id:(helper?'reference-run':'run')+(target.length+1),kind:body.kind,...(helper?{purpose:'reference'}:{}),status:'queued',phase:'queued',settings:body.settings,...(body.sourceId?{source:helper?{...reference,id:body.sourceId}:source}:{}),createdAt:new Date().toISOString()};target.unshift(run);return json({run},202);}
    if(url==='/api/voice/runs')return json({items:[...runs,...referenceRuns]});
    if(url.match(/^\/api\/voice\/runs\/[^/]+$/)&&options.method==='DELETE'){const run=[...runs,...referenceRuns].find(item=>url.endsWith('/'+item.id));if(run)run.status='cancelled';return json({run});}
    if(url.match(/^\/api\/voice\/runs\/[^/]+$/))return json({run:[...runs,...referenceRuns].find(item=>url.endsWith('/'+item.id))});
    if(url==='/api/voice/sources'&&body)return json({source});
    if(url==='/api/voice/setup')return json({setup:{status:'running',kind:body.kind,phase:'preparing'}});
    if(url.startsWith('/api/gallery/images?'))return json({items:[{id:'audio1',mediaType:'audio',name:'Registered recording'}]});
    if(url.endsWith('/save')){const run=runs.find(item=>url.endsWith('/'+item.id+'/save'));run.saved=run.kind==='tts'?{assetId:'saved1',route:'#assets/music?asset=saved1'}:{type:'voice-work',workId:'saved-work1',route:'#composer/voice',text:body?.text,savedAt:new Date().toISOString()};return json({run,[run.kind==='tts'?'asset':'work']:run.saved});}
    throw Error('Unexpected Voice request '+url);
  };
  const root=dom.window.document.querySelector('#root'),client=createVoiceComposer({fetcher,storage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)},workStore,pollMs,...(microphoneFactory?{microphoneFactory}:{}),navigate:(...args)=>moves.push(args),toast:(...args)=>toasts.push(args),openPrompt:payload=>{promptHandoffs.push(payload);return true;}});
  client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(original))if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];setLocale('en');});
  const input=(selector,value)=>{const field=root.querySelector(selector);assert.ok(field,selector);field.value=value;field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));return field;};
  const click=(action,value)=>{const field=[...root.querySelectorAll('[data-voice-action="'+action+'"]')].find(item=>value===undefined||item.dataset.value===value);assert.ok(field,action);field.click();return field;};
  if(settleBusy)await until(()=>root.querySelector('[data-voice-body]').hidden===false&&root.querySelector('[data-voice-action=cancel]').hidden===false);
  else{await until(()=>!root.querySelector('[data-work-action=new]').disabled);if(!empty)await until(()=>!root.querySelector('[data-voice-action=refresh]').disabled);}
  return {root,dom,store,client,calls,moves,toasts,promptHandoffs,input,click,setRuns:value=>{runs=value;},setReferenceRuns:value=>{referenceRuns=value;},setCatalog:value=>{currentCatalog=value;},get runs(){return runs;},get referenceRuns(){return referenceRuns;}};
}

test('Voice opens with deliberate TTS and STT entry actions without creating placeholder work or using Comfy',async t=>{
  const f=await fixture(t,{empty:true});
  assert.equal(f.root.querySelector('[data-voice-start]').hidden,false);
  assert.ok(f.root.querySelector('[data-voice-action=new-tts]'));assert.ok(f.root.querySelector('[data-voice-action=new-stt]'));
  assert.equal(f.root.querySelector('[data-voice-body]').hidden,true);assert.equal(f.calls.length,0);
  f.click('new-stt');await until(()=>f.root.querySelector('[data-voice-body]').hidden===false&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-writing-heading]').textContent,'Transcript');
  assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);
  assert.equal(f.calls.some(call=>call.url.includes('/api/comfy/')),false);
});

test('TTS submits exactly the text and voice settings, polls a result, saves once and opens the saved asset',async t=>{
  const f=await fixture(t,{pollMs:20});
  const text=f.root.querySelector('[data-voice-field=text]');text.focus();f.input('[data-voice-field=text]','오늘도 좋은 하루 보내세요.');
  assert.equal(f.dom.window.document.activeElement,text,'authoring focus survives readiness paints');
  f.click('generate');await until(()=>f.runs.length===1);
  const request=f.calls.find(call=>call.url==='/api/voice/runs'&&call.body).body;
  assert.deepEqual(request,{kind:'tts',settings:{text:'오늘도 좋은 하루 보내세요.',language:'Korean',speaker:'sohee',instruct:'따뜻하게 읽기',seed:13,format:'wav',modelId:'qwen3-tts-custom-voice'}});
  await until(()=>f.root.querySelector('[data-voice-action=cancel]').hidden===false);
  assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);
  const run={...f.runs[0],status:'complete',phase:'complete',result:{url:'/api/voice/runs/run1/file',duration:3.25}};f.setRuns([run]);
  await until(()=>f.root.querySelector('[data-voice-result] audio'));
  const audio=f.root.querySelector('[data-voice-result] audio');assert.equal(audio.autoplay,false);
  await pause(65);assert.equal(f.root.querySelector('[data-voice-result] audio'),audio,'polling does not recreate the audio player');
  f.input('[data-voice-result-name]','따뜻한 인사');f.click('save-result');await until(()=>f.root.querySelector('[data-voice-action=show-asset]'));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/save')).body,{name:'따뜻한 인사'});
  f.click('show-asset');assert.deepEqual(f.moves.at(-1),['assets','music?asset=saved1']);
  assert.equal(f.root.querySelector('[data-voice-action=save-result]').disabled,true);
  assert.equal(f.store.has('awiw.composer.works.voice.v1'),true);
});

test('STT reuses registered audio and preserves corrected transcript through polling, save and settings reuse',async t=>{
  const f=await fixture(t,{pollMs:20});f.click('mode','stt');f.click('pick');await until(()=>f.root.querySelector('[data-voice-action=use-source]'));
  f.click('use-source','audio1');await until(()=>f.root.querySelector('[data-voice-source] audio'));
  assert.deepEqual(f.calls.find(call=>call.url==='/api/voice/sources').body,{assetId:'audio1'});
  assert.equal(f.root.querySelector('[data-voice-source] audio').autoplay,false);
  f.input('[data-voice-field=sttLanguage]','Korean');f.click('generate');await until(()=>f.runs.length===1);
  assert.deepEqual(f.calls.find(call=>call.url==='/api/voice/runs'&&call.body).body,{kind:'stt',settings:{modelId:'qwen3-asr-0.6b',language:'Korean'},sourceId:'source1'});
  const run={...f.runs[0],status:'complete',phase:'complete',result:{text:'오늘의 기분은 어떤가요',language:'Korean',duration:3.2}};f.setRuns([run]);
  await until(()=>f.root.querySelector('[data-voice-transcript]').value===run.result.text);
  assert.equal(f.root.querySelector('[data-voice-action=use-video]'),null,'transcript-only results are not offered as video audio');
  f.input('[data-voice-transcript]','오늘 기분은 어떤가요?');await pause(65);
  assert.equal(f.root.querySelector('[data-voice-transcript]').value,'오늘 기분은 어떤가요?');
  f.click('save-result');await until(()=>f.root.querySelector('[data-voice-action=show-asset]'));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/save')).body,{text:'오늘 기분은 어떤가요?'});
  assert.equal(f.root.querySelector('[data-voice-action=show-asset]').getAttribute('aria-label'),'Open saved Voice work');
  assert.equal(f.root.querySelector('[data-voice-action=save-result]').disabled,true);
  assert.match(f.toasts.at(-1)[0],/saved in Voice/);
  assert.equal(f.moves.some(([category,route])=>category==='assets'&&route.startsWith('prompts')),false);
  f.click('mode','tts');f.click('reuse');assert.equal(f.root.querySelector('[data-voice-action=mode][data-value=stt]').getAttribute('aria-selected'),'true');
  assert.equal(f.root.querySelector('[data-voice-field=sttLanguage]').value,'Korean');
});

test('saved transcript reopens from Voice work and reads corrected words without replacing another draft',async t=>{
  let remote={revision:0,state:{items:[],openIds:[],activeId:''}},run;
  const workStore={load:async()=>structuredClone(remote),save:async(kind,value)=>{assert.equal(kind,'voice');assert.equal(value.revision,remote.revision);remote={revision:remote.revision+1,state:structuredClone(value.state)};return structuredClone(remote);}};
  const f=await fixture(t,{saved:{...initial(),mode:'stt',source},pollMs:20,workStore,fetchOverride:(url,options,body)=>{
    if(url==='/api/voice/runs')return body?undefined:json({items:run?[run]:[]});
    if(url.endsWith('/save')){
      const savedAt=new Date().toISOString();run.saved={type:'voice-work',workId:'transcript-work1',route:'#composer/voice',text:body.text,savedAt};
      const snapshot={...initial(),mode:'stt',source,transcript:body.text,transcriptEdited:true,transcripts:{run1:{text:body.text,edited:true}},jobIds:['run1'],selectedJobId:'run1'};
      remote={revision:remote.revision+1,state:{...remote.state,items:[...remote.state.items,{id:'transcript-work1',title:'Corrected transcript',snapshot,updatedAt:savedAt,saveKind:'manual',savedAt}]}};
      return json({run,work:run.saved});
    }
  }});
  f.click('generate');await until(()=>f.runs.length===1);
  run={...f.runs[0],status:'complete',phase:'complete',result:{text:'Original recognized words',language:'Korean'}};
  await until(()=>f.root.querySelector('[data-voice-transcript]').value===run.result.text);
  f.input('[data-voice-transcript]','다시 열어서 읽을 수정한 문장입니다.');f.click('save-result');
  await until(()=>f.root.querySelector('[data-voice-action=show-asset]'));
  f.input('[data-voice-transcript]','저장 후에도 보존할 현재 편집입니다.');
  f.click('show-asset');
  await until(()=>f.root.querySelector('[data-voice-transcript]').value==='다시 열어서 읽을 수정한 문장입니다.');
  assert.equal(f.root.querySelector('.composer-work-tab-button[aria-selected=true]').textContent,'Corrected transcript');
  assert.equal(f.root.querySelector('[data-voice-field=text]').value,initial().draft.text,'saved STT work retains a separate TTS draft');
  f.click('read-transcript');
  await until(()=>f.root.querySelector('[data-voice-action=mode][data-value=tts]').getAttribute('aria-selected')==='true');
  assert.equal(f.root.querySelector('[data-voice-field=text]').value,'다시 열어서 읽을 수정한 문장입니다.');
  assert.match(f.root.querySelector('[data-voice-text-origin]').textContent,/From transcript/);
  const works=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;
  assert.equal(works.items.length,3);
  assert.ok(works.items.some(item=>item.snapshot.transcript==='저장 후에도 보존할 현재 편집입니다.'),'later edits survive reopening the saved transcript');
  assert.equal(works.items.find(item=>item.id==='transcript-work1').snapshot.transcript,'다시 열어서 읽을 수정한 문장입니다.');
  assert.equal(f.calls.some(call=>call.url.includes('/api/prompts')),false);
  assert.equal(f.moves.some(([category])=>category==='assets'),false);
  await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled&&!f.root.querySelector('[data-work-action=open]').disabled);
  f.click('mode','stt');f.click('library');
  await until(()=>f.root.querySelector('[data-work-picker]').open);
  assert.match(f.root.querySelector('[data-voice-action=library]').getAttribute('aria-label'),/Open saved work/);
});

test('legacy saved transcription asset stays readable without creating or migrating a Prompt',async t=>{
  const run={id:'run1',kind:'stt',status:'complete',phase:'complete',settings:{modelId:'qwen3-asr-0.6b',language:'Korean'},source,result:{text:'Older saved transcript'},saved:{assetId:'legacy1',route:'#assets/prompts?asset=legacy1'}};
  const f=await fixture(t,{saved:{...initial(),mode:'stt',source,jobIds:['run1'],selectedJobId:'run1'},fetchOverride:url=>url==='/api/voice/runs'?json({items:[run]}):undefined});
  await until(()=>f.root.querySelector('[data-voice-action=show-asset]'));
  f.click('show-asset');assert.deepEqual(f.moves.at(-1),['assets','prompts?asset=legacy1']);
  f.click('save-result');assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);
});

test('opening an MCP-saved Voice transcript keeps its manual-save receipt after restoration and polling',async t=>{
  let remote={revision:1,state:{items:[],openIds:[],activeId:''}};
  const publicSource={...source,revision:'source-revision',mimeType:'audio/wav',size:1200,createdAt:'2026-10-20T00:00:00.000Z'};
  const saveTranscript=createVoiceTranscriptSaver({clock:()=>Date.parse('2026-10-20T01:00:00.000Z'),composerWorks:{saveVoiceTranscriptWork:async(item)=>{remote.state.items.push(structuredClone(item));return {workId:item.id};}}});
  const receipt=await saveTranscript({runId:'run1',title:'MCP saved transcription',text:'다시 열어도 저장한 글이 그대로입니다.',language:'Korean',settings:{modelId:'qwen3-asr-0.6b',language:'Korean'},source:publicSource});
  const original=structuredClone(remote.state.items[0]);
  const run={id:'run1',kind:'stt',status:'complete',phase:'complete',settings:{modelId:'qwen3-asr-0.6b',language:'Korean'},source:publicSource,result:{text:'인식한 최초 글',language:'Korean'},saved:{type:'voice-work',workId:receipt.workId,route:'#composer/voice',text:original.snapshot.transcript,savedAt:original.savedAt}};
  const workStore={load:async()=>structuredClone(remote),save:async(kind,value)=>{if(value.revision!==remote.revision)throw Object.assign(Error('Work changed'),{status:409});remote={revision:remote.revision+1,state:structuredClone(value.state)};return structuredClone(remote);}};
  const f=await fixture(t,{empty:true,pollMs:20,workStore,fetchOverride:url=>url==='/api/voice/runs'?json({items:[run]}):undefined});
  f.root.querySelector('[data-work-action=open]').click();
  await until(()=>f.root.querySelector(`[data-work-id="${receipt.workId}"][data-work-action=choose]`));
  f.root.querySelector(`[data-work-id="${receipt.workId}"][data-work-action=choose]`).click();
  await until(()=>f.root.querySelector('[data-voice-transcript]').value===original.snapshot.transcript&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  await until(()=>f.calls.filter(call=>call.url==='/api/voice/runs').length>=3);
  const current=()=>JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state.items.find(item=>item.id===receipt.workId);
  assert.equal(JSON.stringify(current().snapshot),JSON.stringify(original.snapshot),'restored authoring keeps the canonical saved representation');
  assert.equal(current().saveKind,'manual','restoring canonical authoring is not an edit');
  assert.equal(current().savedAt,original.savedAt);
  assert.deepEqual(current().snapshot,original.snapshot);
  f.root.querySelector('[data-work-action=open]').click();
  await until(()=>f.root.querySelector('[data-work-picker]').open);
  const row=f.root.querySelector(`[data-saved-work="${receipt.workId}"]`);
  assert.match(row.textContent,/Saved manually/);
  assert.doesNotMatch(row.textContent,/Autosaved/);
  assert.equal(current().saveKind,'manual');
  assert.equal(current().savedAt,original.savedAt);
});

test('asset reuse creates a new Voice work and imports a registered source without overwriting the current draft',async t=>{
  const f=await fixture(t);f.input('[data-voice-field=text]','Keep my current draft.');
  assert.equal(f.client.openAsset({kind:'stt',source:{assetId:'audio1',name:'Imported audio'},title:'Imported audio'}),true);
  await until(()=>f.root.querySelector('[data-voice-source] audio'));
  const works=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;
  assert.equal(works.items.length,2);assert.equal(works.items[0].snapshot.draft.text,'Keep my current draft.');
  assert.equal(works.items.find(item=>item.id===works.activeId).snapshot.source.assetId,'audio1');
  assert.deepEqual(f.moves.at(-1),['composer','voice']);
});

test('Voice work restores TTS options and edited STT text without changing generation provenance',async t=>{
  const saved={...initial(),mode:'stt',source,transcript:'수정한 글',transcriptEdited:true,jobIds:['run1'],selectedJobId:'run1',transcripts:{run1:{text:'수정한 글',edited:true}}};
  const run={id:'run1',kind:'stt',status:'complete',settings:{modelId:'qwen3-asr-0.6b',language:'Korean'},source,result:{text:'원래 글',language:'Korean'}};
  const f=await fixture(t,{saved,fetchOverride:url=>url==='/api/voice/runs'?json({items:[run]}):undefined});
  await until(()=>f.root.querySelector('[data-voice-action=save-result]'));
  assert.equal(f.root.querySelector('[data-voice-transcript]').value,'수정한 글');assert.match(f.root.querySelector('.cvoice-transcript-preview').textContent,/수정한 글/);
  assert.equal(f.root.querySelector('[data-voice-field=speaker]').value,'sohee');assert.equal(f.root.querySelector('[data-voice-field=seed]').value,'13');
  assert.equal(run.result.text,'원래 글');assert.equal(f.root.querySelector('[data-work-action=show-deleted]'),null);
});

test('readiness offers the matching Model Hub package and explicit setup with visible installation progress',async t=>{
  let installing=false;
  const f=await fixture(t,{pollMs:20,fetchOverride:(url,options,body)=>{
    if(url==='/api/voice/catalog')return json({...catalog,stt:{ready:false,reason:'Install transcription dependencies'},setup:installing?{status:'running',kind:'stt',message:'Installing Qwen ASR',progress:.4}:{status:'idle'}});
    if(url==='/api/voice/setup'){installing=true;assert.deepEqual(body,{kind:'stt'});return json({setup:{status:'running',kind:'stt'}});}
  }});
  f.click('mode','stt');f.click('hub');assert.match(f.moves.at(-1)[1],/bundle=qwen3-asr-06b/);
  f.click('setup');await until(()=>f.root.querySelector('[data-composer-detail]').textContent.includes('Installing Qwen ASR'));
  assert.match(f.root.querySelector('[data-composer-detail]').textContent,/Installing Qwen ASR/);
  assert.equal(f.root.querySelector('[data-composer-progress] progress').value,.4);
  assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);
});

test('draft and media restoration rejects external URLs, bad identifiers and out-of-range settings',()=>{
  assert.equal(safeVoiceMediaUrl('https://example.com/audio.wav'),'');assert.equal(safeVoiceMediaUrl('//evil.test/api/voice/runs/a/file'),'');
  assert.equal(safeVoiceMediaUrl('/api/voice/runs/run1/file'),'/api/voice/runs/run1/file');assert.equal(safeVoiceMediaUrl('/api/voice/runs/run1/file\\wrong'),'');
  const draft=restoreVoiceDraft({seed:2147483648,text:'a'.repeat(4000),instruction:'b'.repeat(700),voice:'ryan',model:'unknown'});
  assert.equal(draft.seed,0);assert.equal(draft.text.length,4000,'imported writing is preserved and generation is blocked rather than truncated');assert.equal(draft.instruct.length,500);assert.equal(draft.speaker,'ryan');assert.equal(draft.model,'qwen3-tts-custom-voice');
});

test('imported transcript text beyond a single TTS request remains editable and saved without silent truncation',async t=>{
  const text='가'.repeat(3500),f=await fixture(t);
  f.client.openAsset({kind:'tts',text,title:'Long transcript'});
  await until(()=>f.root.querySelector('[data-voice-field=text]').value===text);
  await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);
  assert.match(f.root.querySelector('[data-composer-title]').textContent,/3,?000/);
  const works=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;
  assert.equal(works.items.find(item=>item.id===works.activeId).snapshot.draft.text,text);
});

test('Whisper selection restores and reuses its exact engine while both STT engines use the same cached audio source',async t=>{
  const saved={...initial(),mode:'stt',source,draft:{...initial().draft,sttLanguage:'Korean',sttModel:'whisper-large-v3-turbo'}};
  const f=await fixture(t,{saved,pollMs:20,fetchOverride:url=>url==='/api/voice/catalog'?json({...catalog,whisper:{ready:true,modelId:'whisper-large-v3-turbo',languages:['Korean','English']}}):undefined});
  assert.equal(f.root.querySelector('[data-voice-field=sttModel]').value,'whisper-large-v3-turbo');
  assert.match(f.root.querySelector('[data-voice-model]').textContent,/Whisper/);
  f.click('generate');await until(()=>f.runs.length===1);
  const first=f.calls.find(call=>call.url==='/api/voice/runs'&&call.body).body;
  assert.deepEqual(first,{kind:'stt',settings:{modelId:'whisper-large-v3-turbo',language:'Korean'},sourceId:'source1'});
  const run={...f.runs[0],status:'complete',phase:'complete',result:{text:'같은 음원으로 비교합니다.',language:'Korean'}};f.setRuns([run]);
  await until(()=>f.root.querySelector('[data-voice-action=generate]').disabled===false);
  f.input('[data-voice-field=sttModel]','qwen3-asr-0.6b');f.click('reuse');
  assert.equal(f.root.querySelector('[data-voice-field=sttModel]').value,'whisper-large-v3-turbo','reuse restores the actual recorded engine');
  f.input('[data-voice-field=sttModel]','qwen3-asr-0.6b');f.click('generate');await until(()=>f.runs.length===2);
  const submitted=f.calls.filter(call=>call.url==='/api/voice/runs'&&call.body);
  assert.equal(submitted[1].body.settings.modelId,'qwen3-asr-0.6b');assert.equal(submitted[1].body.sourceId,first.sourceId);
  assert.equal(f.calls.filter(call=>call.url==='/api/voice/sources').length,0,'switching engines does not reimport or replace the input');
  assert.equal(run.settings.modelId,'whisper-large-v3-turbo');
  const works=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;
  assert.equal(works.items.find(item=>item.id===works.activeId).snapshot.draft.sttModel,'qwen3-asr-0.6b');
});

test('missing Whisper uses its own readiness and package without falling back to ready Qwen',async t=>{
  const f=await fixture(t,{saved:{...initial(),mode:'stt',source},fetchOverride:url=>url==='/api/voice/catalog'?json({...catalog,whisper:{ready:false,reason:'Whisper weights are missing'}}):undefined});
  assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,false);
  f.input('[data-voice-field=sttModel]','whisper-large-v3-turbo');
  assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);
  assert.match(f.root.querySelector('[data-composer-title]').textContent,/Whisper weights are missing/);
  f.click('hub');assert.match(f.moves.at(-1)[1],/bundle=whisper-large-v3-turbo/);
  f.click('generate');assert.equal(f.calls.some(call=>call.url==='/api/voice/runs'&&call.body),false);
});

test('active TTS shows model loading and measured progress with cancellation available',async t=>{
  const run={id:'run1',kind:'tts',status:'running',phase:'loading',progress:.25,settings:initial().draft,createdAt:new Date().toISOString()};
  const f=await fixture(t,{saved:{...initial(),jobIds:['run1'],selectedJobId:'run1'},settleBusy:true,fetchOverride:url=>url==='/api/voice/runs'?json({items:[run]}):undefined});
  await until(()=>f.root.querySelector('[data-composer-title]').textContent==='Loading model');
  assert.equal(f.root.querySelector('[data-composer-progress]').hidden,false);assert.equal(f.root.querySelector('[data-composer-progress] progress').value,.25);
  assert.equal(f.root.querySelector('[data-voice-action=cancel]').hidden,false);assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);
});

test('returning to Voice on the same instance paints retained source, transcript, result and history into the new DOM',async t=>{
  const saved={...initial(),mode:'stt',source,transcript:'교정한 받아쓰기',transcriptEdited:true,transcripts:{run1:{text:'교정한 받아쓰기',edited:true}},jobIds:['run1'],selectedJobId:'run1'};
  const run={id:'run1',kind:'stt',status:'complete',phase:'complete',settings:{modelId:'qwen3-asr-0.6b',language:'Korean'},source,result:{text:'최초 받아쓰기',language:'Korean'}};
  const f=await fixture(t,{saved,fetchOverride:url=>url==='/api/voice/runs'?json({items:[run]}):undefined});
  await until(()=>f.root.querySelector('[data-voice-action=save-result]'));
  const previousSource=f.root.querySelector('[data-voice-source] audio');assert.ok(previousSource);
  f.client.unmount();f.client.mount(f.root);
  await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.ok(f.root.querySelector('[data-voice-source] audio'),'source is painted again even though the saved source did not change');
  assert.notEqual(f.root.querySelector('[data-voice-source] audio'),previousSource,'new workspace has its own player');
  assert.equal(f.root.querySelector('[data-voice-transcript]').value,'교정한 받아쓰기');
  assert.equal(f.root.querySelector('[data-voice-transcript-preview]').textContent,'교정한 받아쓰기');
  assert.ok(f.root.querySelector('[data-voice-action=save-result]'));assert.equal(f.root.querySelectorAll('[data-voice-history] button').length,1);
  assert.match(f.root.querySelector('[data-voice-model]').textContent,/Qwen3-ASR/);
  assert.equal(f.calls.filter(call=>call.url==='/api/voice/sources').length,0,'returning to the page does not import or replace the retained source');
});

test('Voice uses common studio regions and collapse keeps the edited text, source, result and focus recoverable',async t=>{
  const run={id:'run1',kind:'stt',status:'complete',settings:{modelId:'qwen3-asr-0.6b',language:'Korean'},source,result:{text:'원본 받아쓰기',language:'Korean'}};
  const f=await fixture(t,{saved:{...initial(),mode:'stt',source,jobIds:['run1'],selectedJobId:'run1'},fetchOverride:url=>url==='/api/voice/runs'?json({items:[run]}):undefined});
  await until(()=>f.root.querySelector('[data-voice-action=save-result]'));
  assert.equal(f.root.querySelectorAll('.studio-workarea-kicker').length,3);assert.ok(f.root.querySelector('.studio-heading h1'));
  const columns=f.root.querySelector('.cvoice-body'),sourceAudio=f.root.querySelector('[data-voice-source] audio'),transcript=f.input('[data-voice-transcript]','직접 수정한 받아쓰기'),result=f.root.querySelector('[data-voice-result]');
  const setup=f.root.querySelector('.panel-header-toggle[data-value=setup]');setup.focus();setup.click();
  assert.equal(columns.dataset.voiceSetupCollapsed,'true');assert.equal(setup.getAttribute('aria-expanded'),'false');
  assert.match(setup.style.getPropertyValue('--composer-control-icon'),/chevron-right/);
  assert.equal(f.dom.window.document.activeElement,f.root.querySelector('.composer-region-rail[data-value=setup]'));
  f.root.querySelector('.panel-header-toggle[data-value=result]').click();assert.equal(columns.dataset.voiceResultCollapsed,'true');
  assert.equal(f.root.querySelector('[data-voice-source] audio'),sourceAudio);assert.equal(f.root.querySelector('[data-voice-transcript]'),transcript);assert.equal(transcript.value,'직접 수정한 받아쓰기');assert.equal(f.root.querySelector('[data-voice-result]'),result);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.voice.regions.v1')),{setupCollapsed:true,resultCollapsed:true});
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('.cvoice-body').dataset.voiceSetupCollapsed,'true');assert.equal(f.root.querySelector('.cvoice-body').dataset.voiceResultCollapsed,'true');
  f.root.querySelector('.composer-region-rail[data-value=setup]').click();assert.equal(f.root.querySelector('.cvoice-body').dataset.voiceSetupCollapsed,'false');
  assert.match(f.root.querySelector('.panel-header-toggle[data-value=setup]').style.getPropertyValue('--composer-control-icon'),/chevron-left/);
  assert.equal(f.root.querySelector('[data-voice-transcript]').value,'직접 수정한 받아쓰기');
});

test('Voice side-region keyboard resizing uses the shared splitter contract without replacing authoring controls',async t=>{
  const f=await fixture(t),columns=f.root.querySelector('.cvoice-body'),setup=f.root.querySelector('.cvoice-setup'),output=f.root.querySelector('.cvoice-output'),field=f.root.querySelector('[data-voice-field=text]');
  const rect=width=>({x:0,y:0,left:0,top:0,right:width,bottom:600,width,height:600});
  columns.getBoundingClientRect=()=>rect(1752);
  setup.getBoundingClientRect=()=>rect(parseFloat(columns.style.getPropertyValue('--cvoice-setup-width'))||420);
  output.getBoundingClientRect=()=>rect(parseFloat(columns.style.getPropertyValue('--cvoice-result-width'))||320);
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  const handle=f.root.querySelector('[data-voice-region-resize=setup]');assert.equal(handle.getAttribute('aria-disabled'),'false');
  handle.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(columns.style.getPropertyValue('--cvoice-setup-width'),'436px');assert.equal(handle.getAttribute('aria-valuenow'),'436');
  assert.equal(f.store.get('awiw.composer.voice.regions.--cvoice-setup-width'),'436');assert.equal(f.root.querySelector('[data-voice-field=text]'),field);
  f.root.querySelector('.panel-header-toggle[data-value=setup]').click();assert.equal(handle.getAttribute('aria-disabled'),'true');
});

test('Voice shows actual runtime details compactly and blocks Hub navigation while readiness is checking',async t=>{
  let hold=false,finish;
  const runtime={...catalog.tts,environmentName:'Registered Comfy environment',modelPath:'D:\\Models\\Qwen3-TTS',pythonPath:'C:\\AWIW\\runtimes\\voice\\python.exe'};
  const f=await fixture(t,{fetchOverride:url=>url==='/api/voice/catalog'?(hold?new Promise(resolve=>{finish=()=>resolve(json({...catalog,tts:runtime}));}):json({...catalog,tts:runtime})):undefined});
  const details=f.root.querySelector('[data-voice-runtime-details]');assert.equal(details.open,false);
  assert.match(f.root.querySelector('[data-voice-environment]').textContent,/Registered Comfy environment/);assert.match(details.textContent,/D:\\Models\\Qwen3-TTS/);
  details.open=true;hold=true;f.click('refresh');
  assert.equal(f.root.querySelector('[data-voice-action=hub]').disabled,true);f.click('hub');assert.equal(f.moves.length,0);
  await until(()=>typeof finish==='function');finish();await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-action=hub]').disabled,false);assert.equal(f.root.querySelector('[data-voice-runtime-details]').open,true);
});

test('Voice card headers and closed-region rails keep their scoped styles when shared Composer CSS loads later',async t=>{
  const f=await fixture(t);f.dom.window.document.body.classList.add('composer-page');
  // Keep the real index.html order: Voice first, shared controls/workbench later.
  for(const filename of ['composer-voice.css','composer-controls.css','composer-workbench.css']) {
    const style=f.dom.window.document.createElement('style');style.textContent=await readFile(new URL('../src/'+filename,import.meta.url),'utf8');f.dom.window.document.head.append(style);
  }
  const computed=element=>f.dom.window.getComputedStyle(element),rail=f.root.querySelector('.cvoice-setup > .composer-region-rail'),header=f.root.querySelector('.cvoice-setup-card > .composer-panel-header');
  assert.equal(computed(rail).display,'none','the generic icon-button display must not expose an open region rail');
  assert.equal(computed(header).height,'auto');assert.equal(computed(header).minHeight,'28px');assert.equal(computed(header).paddingLeft,'0px');assert.equal(computed(header).borderBottomWidth,'0px');
  f.root.querySelector('.panel-header-toggle[data-value=setup]').click();assert.equal(computed(rail).display,'flex','the retained rail appears only after collapse');
  rail.click();assert.equal(computed(rail).display,'none');
});

test('Qwen 0.6B submits the selected engine without unsupported direction and preserves authored 1.7B direction',async t=>{
  const f=await fixture(t,{fetchOverride:url=>url==='/api/voice/catalog'?json(ttsCandidates()):undefined});
  assert.equal(f.root.querySelector('[data-voice-field=model]').value,'qwen3-tts-custom-voice');
  f.input('[data-voice-field=model]','qwen3-tts-0.6b-custom-voice');
  assert.equal(f.root.querySelector('[data-voice-instruction]').hidden,true);assert.equal(f.root.querySelector('[data-voice-field=instruct]').disabled,true);
  f.input('[data-voice-field=model]','qwen3-tts-custom-voice');assert.equal(f.root.querySelector('[data-voice-field=instruct]').value,'따뜻하게 읽기');
  f.input('[data-voice-field=model]','qwen3-tts-0.6b-custom-voice');f.click('generate');await until(()=>f.runs.length===1);
  const request=f.calls.find(call=>call.url==='/api/voice/runs'&&call.body).body;
  assert.equal(request.settings.modelId,'qwen3-tts-0.6b-custom-voice');assert.equal(request.settings.instruct,'');assert.equal(request.settings.speaker,'sohee');assert.equal(Object.hasOwn(request,'referenceSourceId'),false);
  const saved=JSON.parse(f.store.get('awiw.composer.voice.v1'));assert.equal(saved.draft.model,'qwen3-tts-0.6b-custom-voice');assert.equal(saved.draft.instruct,'따뜻하게 읽기');
});

test('uninstalled TTS candidates keep their own readiness, Hub package and setup model without falling back to 1.7B',async t=>{
  const candidates=ttsCandidates();candidates.tts06.ready=false;candidates.tts06.reason='Install Qwen 0.6B files';
  const f=await fixture(t,{fetchOverride:url=>url==='/api/voice/catalog'?json(candidates):undefined});
  f.input('[data-voice-field=model]','qwen3-tts-0.6b-custom-voice');
  assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-composer-title]').textContent,/Install Qwen 0.6B files/);
  f.click('hub');assert.match(f.moves.at(-1)[1],/bundle=qwen3-tts-0.6b-custom-voice/);
  f.click('setup');await until(()=>f.calls.some(call=>call.url==='/api/voice/setup'));
  assert.deepEqual(f.calls.find(call=>call.url==='/api/voice/setup').body,{kind:'tts',modelId:'qwen3-tts-0.6b-custom-voice'});
  assert.equal(f.calls.some(call=>call.url==='/api/voice/runs'&&call.body),false);
});

test('Cosy reference and exact reference text are required and stay separate from the transcription source',async t=>{
  const f=await fixture(t,{saved:{...initial(),source},fetchOverride:(url,options,body)=>url==='/api/voice/catalog'?json(ttsCandidates()):url==='/api/voice/sources'&&body?json({source:reference}):undefined});
  const originalSource=f.root.querySelector('[data-voice-source] audio');
  f.input('[data-voice-field=model]','cosyvoice3-0.5b');
  assert.equal(f.root.querySelector('[data-voice-reference]').hidden,false);assert.equal(f.root.querySelector('[data-voice-preset]').hidden,true);assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);
  assert.match(f.root.querySelector('[data-composer-title]').textContent,/Choose a reference voice recording/);
  f.click('reference-pick');await until(()=>f.root.querySelector('[data-voice-action=use-source]'));f.click('use-source','audio1');
  await until(()=>f.root.querySelector('[data-voice-reference-preview] audio'));
  assert.equal(f.root.querySelector('[data-voice-source] audio'),originalSource,'importing a reference does not recreate or replace the STT player');
  assert.equal(f.root.querySelector('[data-voice-reference-preview] audio').autoplay,false);assert.match(f.root.querySelector('[data-composer-title]').textContent,/Transcribing the reference/);
  f.input('[data-voice-field=referenceText]','참조 녹음에서 말한 정확한 문장입니다.');assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.runs.length===1);
  const request=f.calls.find(call=>call.url==='/api/voice/runs'&&call.body?.kind==='tts').body;
  assert.equal(request.kind,'tts');assert.equal(request.settings.modelId,'cosyvoice3-0.5b');assert.equal(request.referenceSourceId,'reference1');assert.equal(request.settings.referenceText,'참조 녹음에서 말한 정확한 문장입니다.');
  assert.equal(request.settings.instruct,'');assert.equal(Object.hasOwn(request.settings,'speaker'),false);assert.equal(Object.hasOwn(request,'sourceId'),false);
  const saved=JSON.parse(f.store.get('awiw.composer.voice.v1'));assert.equal(saved.source.id,'source1');assert.equal(saved.reference.id,'reference1');
});

test('Cosy reference file upload uses the audio source API and retains the unmodified reference transcript',async t=>{
  const f=await fixture(t,{saved:{...initial(),draft:{...initial().draft,model:'cosyvoice3-0.5b'}},fetchOverride:(url,options,body)=>url==='/api/voice/catalog'?json(ttsCandidates()):url==='/api/voice/sources'&&body?json({source:reference}):undefined});
  f.input('[data-voice-field=referenceText]','정확한 참조 문장.');
  const file=new f.dom.window.File(['RIFF test audio bytes'],'voice.wav',{type:'audio/wav'}),input=f.root.querySelector('[data-voice-reference-file]');
  Object.defineProperty(input,'files',{configurable:true,value:[file]});input.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await until(()=>f.root.querySelector('[data-voice-reference-preview] audio'));
  const request=f.calls.find(call=>call.url==='/api/voice/sources').body;assert.equal(request.name,'voice.wav');assert.match(request.dataUrl,/^data:audio\/wav;base64,/);
  assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'정확한 참조 문장.');assert.equal(f.root.querySelector('[data-voice-action=mode][data-value=tts]').getAttribute('aria-selected'),'true');
});

test('Cosy saved work and asset reuse restore engine, reference identity and exact transcript without overwriting another draft',async t=>{
  const settings={modelId:'cosyvoice3-0.5b',text:'새로 읽을 문장입니다.',language:'Korean',referenceSourceId:'reference1',referenceText:'원본 참조 음성의 말입니다.',seed:47,format:'wav',instruction:''};
  const f=await fixture(t,{fetchOverride:url=>url==='/api/voice/catalog'?json(ttsCandidates()):undefined});f.input('[data-voice-field=text]','이전 작성 내용을 유지하세요.');
  f.client.openAsset({kind:'tts',settings,referenceSource:reference,source:reference,title:'Saved Cosy voice'});
  await until(()=>f.root.querySelector('[data-voice-field=model]').value==='cosyvoice3-0.5b'&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,settings.referenceText);assert.match(f.root.querySelector('[data-voice-reference-preview] audio').getAttribute('src'),/reference1/);
  assert.equal(f.root.querySelector('[data-voice-source] audio'),null,'the reference source alias is not imported as STT audio');
  let works=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;assert.equal(works.items[0].snapshot.draft.text,'이전 작성 내용을 유지하세요.');assert.equal(works.items.find(item=>item.id===works.activeId).snapshot.reference.id,'reference1');
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-field=model]').value,'cosyvoice3-0.5b');assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,settings.referenceText);assert.ok(f.root.querySelector('[data-voice-reference-preview] audio'));
  assert.equal(f.calls.some(call=>call.url==='/api/voice/sources'),false,'a known immutable reference is reused without reupload');
  assert.equal(f.calls.some(call=>call.body?.purpose==='reference'),false,'saved reference words are not retranscribed on asset reuse or remount');
});

async function pickReference(f) {
  f.click('reference-pick');await until(()=>f.root.querySelector('[data-voice-action=use-source]'));f.click('use-source','audio1');
  await until(()=>f.root.querySelector('[data-voice-reference-preview] audio'));
}
const cosyInitial=()=>({...initial(),draft:{...initial().draft,model:'cosyvoice3-0.5b'},source,transcript:'Keep my corrected STT text.',transcriptEdited:true});
const referenceFetch=(url,options,body)=>url==='/api/voice/catalog'?json(ttsCandidates()):url==='/api/voice/sources'&&body?json({source:reference}):undefined;

test('a new reference automatically transcribes with Auto language without changing main text, STT source, transcript or history',async t=>{
  const f=await fixture(t,{saved:cosyInitial(),pollMs:20,fetchOverride:referenceFetch});await pickReference(f);await until(()=>f.referenceRuns.length===1);
  assert.deepEqual(f.calls.find(call=>call.body?.purpose==='reference').body,{kind:'stt',purpose:'reference',settings:{modelId:'qwen3-asr-0.6b',language:'Auto'},sourceId:'reference1'});
  assert.match(f.root.querySelector('[data-voice-reference-asr]').textContent,/Transcribing the reference/);
  f.setReferenceRuns([{...f.referenceRuns[0],status:'complete',phase:'complete',result:{text:'참조에서 읽은 문장입니다.'}}]);
  await until(()=>f.root.querySelector('[data-voice-field=referenceText]').value==='참조에서 읽은 문장입니다.');
  const saved=JSON.parse(f.store.get('awiw.composer.voice.v1'));
  assert.equal(saved.draft.text,initial().draft.text);assert.equal(saved.source.id,'source1');assert.equal(saved.transcript,'Keep my corrected STT text.');assert.equal(saved.mode,'tts');assert.deepEqual(saved.jobIds,[]);
  assert.equal(saved.referenceAsr.applied,true);assert.equal(saved.referenceAsr.runId,'reference-run1');assert.equal(f.root.querySelector('[data-voice-history] [data-voice-action=select]'),null);
  f.input('[data-voice-field=referenceText]','자동 입력 후 직접 교정한 문장.');
  assert.equal(f.root.querySelector('[data-voice-reference-recognized]'),null,'ordinary correction after applying does not open a duplicate candidate editor');
});

test('manual reference edits survive late ASR completion and recognized text is available for explicit application',async t=>{
  const f=await fixture(t,{saved:cosyInitial(),pollMs:20,fetchOverride:referenceFetch});await pickReference(f);await until(()=>f.referenceRuns.length===1);
  f.input('[data-voice-field=referenceText]','제가 직접 수정한 문장입니다.');
  f.setReferenceRuns([{...f.referenceRuns[0],status:'complete',phase:'complete',result:{text:'자동으로 인식한 문장입니다.'}}]);
  await until(()=>f.root.querySelector('[data-voice-reference-recognized]'));
  assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'제가 직접 수정한 문장입니다.');
  assert.equal(f.root.querySelector('[data-voice-reference-recognized]').value,'자동으로 인식한 문장입니다.');
  f.click('reference-asr-apply');assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'자동으로 인식한 문장입니다.');
});

test('a changed source revision cannot fill reference words and a failed helper can be retried explicitly',async t=>{
  const f=await fixture(t,{saved:cosyInitial(),pollMs:20,fetchOverride:referenceFetch});await pickReference(f);await until(()=>f.referenceRuns.length===1);
  f.setReferenceRuns([{...f.referenceRuns[0],source:{...reference,revision:'different'},status:'complete',result:{text:'Do not apply these words.'}}]);
  await until(()=>f.root.querySelector('[data-voice-reference-asr]').textContent.includes('The reference source changed'));
  assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'');assert.equal(f.referenceRuns.length,1);
  f.click('reference-asr-retry');await until(()=>f.referenceRuns.length===2);assert.equal(f.runs.length,0);
});

test('removing a reference during its POST cancels the late helper and never applies its completed text',async t=>{
  let release,posted=false;
  const f=await fixture(t,{saved:cosyInitial(),pollMs:20,fetchOverride:(url,options,body)=>{
    if(body?.purpose==='reference'){posted=true;return new Promise(resolve=>{release=()=>resolve(json({run:{id:'late-reference',kind:'stt',purpose:'reference',status:'complete',source:reference,settings:body.settings,result:{text:'Must not return.'}}}));});}
    return referenceFetch(url,options,body);
  }});
  await pickReference(f);await until(()=>posted);f.click('remove-reference');release();
  await until(()=>f.calls.some(call=>call.url==='/api/voice/runs/late-reference'&&call.method==='DELETE'));
  assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'');assert.equal(f.root.querySelector('[data-voice-reference-preview] audio'),null);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.voice.v1')).jobIds,[]);
});

test('restored reference helpers can be polled but are not implicitly cancelled by another browser instance',async t=>{
  const tracker={runId:'restored-reference',sourceId:'reference1',sourceRevision:'',modelId:'qwen3-asr-0.6b',status:'running',initialText:'',textVersion:0};
  const run={id:'restored-reference',kind:'stt',purpose:'reference',status:'running',phase:'transcribing',source:reference};
  const f=await fixture(t,{saved:{...cosyInitial(),reference,referenceAsr:tracker},pollMs:20,fetchOverride:(url,options,body)=>url==='/api/voice/runs/restored-reference'?json({run}):referenceFetch(url,options,body)});
  await until(()=>f.calls.some(call=>call.url.endsWith('/restored-reference')));f.client.unmount();
  assert.equal(f.calls.some(call=>call.method==='DELETE'),false);assert.equal(f.calls.some(call=>call.body?.purpose==='reference'),false);
  f.client.mount(f.root);await until(()=>f.root.querySelector('[data-voice-action=reference-asr-cancel]'));f.click('reference-asr-cancel');
  await until(()=>f.calls.some(call=>call.method==='DELETE'&&call.url.endsWith('/restored-reference')));
  assert.match(f.root.querySelector('[data-voice-reference-asr]').textContent,/cancelled/);
});

test('reference ASR uses a ready installed fallback transparently without changing the configured STT model',async t=>{
  const f=await fixture(t,{saved:cosyInitial(),fetchOverride:(url,options,body)=>url==='/api/voice/catalog'?json({...ttsCandidates(),stt:{ready:false},whisper:{ready:true,modelId:'whisper-large-v3-turbo'}}):referenceFetch(url,options,body)});
  await pickReference(f);await until(()=>f.referenceRuns.length===1);
  assert.equal(f.referenceRuns[0].settings.modelId,'whisper-large-v3-turbo');assert.match(f.root.querySelector('[data-voice-reference-asr]').textContent,/Using the ready Whisper/);
  assert.equal(f.root.querySelector('[data-voice-field=sttModel]').value,'qwen3-asr-0.6b');
});

test('reference auto transcription waits for pending readiness instead of declaring installed ASR missing',async t=>{
  let reads=0,release;
  const f=await fixture(t,{saved:cosyInitial(),fetchOverride:(url,options,body)=>{
    if(url==='/api/voice/catalog'){if(++reads>1)return new Promise(resolve=>{release=()=>resolve(json(ttsCandidates()));});return json(ttsCandidates());}
    return referenceFetch(url,options,body);
  }});
  f.click('refresh');await until(()=>release);await pickReference(f);
  assert.equal(f.calls.some(call=>call.body?.purpose==='reference'),false);
  release();await until(()=>f.referenceRuns.length===1);assert.equal(f.referenceRuns[0].settings.modelId,'qwen3-asr-0.6b');
  assert.equal(f.root.querySelector('[data-voice-action=reference-asr-hub]'),null);
});

test('missing ASR leaves reference words editable and offers exact setup or Model Hub without auto installation',async t=>{
  const f=await fixture(t,{saved:cosyInitial(),fetchOverride:(url,options,body)=>url==='/api/voice/catalog'?json({...ttsCandidates(),stt:{ready:false},whisper:{ready:false}}):referenceFetch(url,options,body)});
  await pickReference(f);await until(()=>f.root.querySelector('[data-voice-action=reference-asr-hub]'));
  assert.equal(f.calls.some(call=>call.body?.purpose==='reference'||call.url==='/api/voice/setup'),false);
  f.input('[data-voice-field=referenceText]','수동으로 입력한 정확한 문장.');assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,false);
  f.click('reference-asr-hub');assert.match(f.moves.at(-1)[1],/bundle=qwen3-asr-06b/);
});

test('official preset gender and native language labels expose male Korean-reading choices without inventing a Korean-native male',async t=>{
  const voices=[{id:'sohee',label:'Sohee',gender:'female',nativeLanguage:'Korean'},{id:'ryan',label:'Ryan',gender:'male',nativeLanguage:'English'},{id:'aiden',label:'Aiden',gender:'male',nativeLanguage:'English'}];
  const f=await fixture(t,{fetchOverride:url=>url==='/api/voice/catalog'?json({...catalog,tts:{...catalog.tts,voices}}):undefined});
  const select=f.root.querySelector('[data-voice-field=speaker]');assert.match(select.querySelector('optgroup[label=Male]').textContent,/Ryan · Male · English native/);assert.match(select.querySelector('optgroup[label=Female]').textContent,/Sohee · Female · Korean native/);
  f.input('[data-voice-field=speaker]','ryan');assert.equal(f.root.querySelector('[data-voice-field=language]').value,'Korean');assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.runs.length===1);assert.equal(f.runs[0].settings.speaker,'ryan');assert.equal(f.runs[0].settings.language,'Korean');
});

test('first Cosy selection prepares a language-matched bundled voice and exact transcript without running ASR',async t=>{
  const f=await fixture(t,{fetchOverride:presetFetch});f.input('[data-voice-field=model]','cosyvoice3-0.5b');
  await until(()=>f.root.querySelector('[data-voice-reference-preview] audio')&&!f.root.querySelector('[data-voice-reference-preset]').disabled);
  assert.equal(f.root.querySelector('[data-voice-reference-preset]').value,'ko-female');
  assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,cosyPresets[1].referenceText);
  assert.equal(f.root.querySelector('[data-voice-reference-custom]').hidden,true);assert.equal(f.root.querySelector('[data-voice-reference-asr]').children.length,0);
  const script=f.root.querySelector('[data-voice-reference-script]');assert.equal(script.open,false,'bundled transcript starts collapsed');assert.equal(script.querySelector('summary').hidden,false);
  script.open=true;f.input('[data-voice-field=referenceText]','직접 수정한 기본 목소리 참조 대본.');assert.equal(script.open,true,'typing does not collapse or recreate the expanded script');
  assert.equal(f.calls.filter(call=>call.url==='/api/voice/sources').length,1);assert.deepEqual(f.calls.find(call=>call.url==='/api/voice/sources').body,{presetId:'ko-female'});
  assert.equal(f.calls.some(call=>call.body?.purpose==='reference'),false);assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,false);
  assert.equal(f.root.querySelector('[data-voice-reference-preview] audio').autoplay,false);assert.match(f.root.querySelector('.cvoice-preset-attribution').textContent,/Google FLEURS.*CC-BY-4.0/);
  assert.equal(f.root.querySelector('.cvoice-preset-attribution').open,false);
  assert.equal(f.root.querySelector('[data-voice-reference-preset]').options.length,5);
  f.input('[data-voice-reference-preset]','en-male');await until(()=>JSON.parse(f.store.get('awiw.composer.voice.v1')).reference.presetId==='en-male'&&!f.root.querySelector('[data-voice-reference-preset]').disabled);
  f.click('generate');await until(()=>f.runs.length===1);
  assert.equal(f.runs[0].settings.referenceText,cosyPresets[2].referenceText);assert.equal(f.calls.find(call=>call.body?.kind==='tts').body.referenceSourceId,'preset-en-male');
  assert.equal(f.runs[0].settings.language,'Korean','English reference and Korean output stay independently usable');
});

test('a new English Cosy work defaults to the current male voice category and custom saved references are never replaced',async t=>{
  const f=await fixture(t,{saved:{...cosyInitial(),draft:{...cosyInitial().draft,language:'English',speaker:'ryan'}},fetchOverride:presetFetch});
  await until(()=>f.root.querySelector('[data-voice-reference-preset]').value==='en-male'&&f.root.querySelector('[data-voice-reference-preview] audio'));
  f.client.openAsset({kind:'tts',settings:{modelId:'cosyvoice3-0.5b',text:'Saved custom recording.',language:'Korean',referenceText:'Keep these corrected reference words.'},referenceSource:reference});
  await until(()=>f.root.querySelector('[data-voice-field=text]').value==='Saved custom recording.'&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-reference-preset]').value,'custom');assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'Keep these corrected reference words.');
  assert.match(f.root.querySelector('[data-voice-reference-preview] audio').src,/reference1/);
  assert.equal(f.calls.filter(call=>call.body?.presetId).length,1);assert.equal(f.calls.some(call=>call.body?.purpose==='reference'),false);
});

test('bundled voice identity and user-corrected reference words survive work remount and asset reuse without redownloading',async t=>{
  const ref=presetSource('ko-male'),draft={...cosyInitial().draft,referenceText:'수정하여 보존할 참조 대본.'};
  const f=await fixture(t,{saved:{...cosyInitial(),draft,reference:ref,referenceChoice:'ko-male'},fetchOverride:presetFetch});
  assert.equal(f.root.querySelector('[data-voice-reference-preset]').value,'ko-male');assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,draft.referenceText);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-reference-preset]').value,'ko-male');assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,draft.referenceText);
  f.client.openAsset({kind:'tts',settings:{modelId:'cosyvoice3-0.5b',language:'Korean',text:'Reuse the prepared male voice.',referenceSourceId:ref.id,referenceText:draft.referenceText},referenceSource:ref});
  await until(()=>f.root.querySelector('[data-voice-field=text]').value==='Reuse the prepared male voice.'&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  const saved=JSON.parse(f.store.get('awiw.composer.voice.v1'));assert.equal(saved.reference.presetId,'ko-male');assert.equal(saved.reference.attribution.license,'CC-BY-4.0');assert.equal(saved.draft.referenceText,draft.referenceText);
  assert.equal(f.root.querySelector('[data-voice-reference-preset]').value,'ko-male');assert.equal(f.calls.some(call=>call.url==='/api/voice/sources'||call.body?.purpose==='reference'),false);
});

test('a saved pending preset preparation resumes its exact selection while preserving authored words',async t=>{
  const f=await fixture(t,{saved:{...cosyInitial(),draft:{...cosyInitial().draft,referenceText:'Preserve an edit made before navigation.'},referenceChoice:'en-male'},fetchOverride:presetFetch});
  await until(()=>f.root.querySelector('[data-voice-reference-preview] audio')&&!f.root.querySelector('[data-voice-reference-preset]').disabled);
  assert.equal(f.root.querySelector('[data-voice-reference-preset]').value,'en-male');assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'Preserve an edit made before navigation.');
  assert.deepEqual(f.calls.find(call=>call.body?.presetId).body,{presetId:'en-male'});assert.equal(f.calls.some(call=>call.body?.purpose==='reference'),false);
});

test('switching from a custom reference to a bundled voice cancels its helper and late ASR cannot replace confirmed words',async t=>{
  const f=await fixture(t,{saved:{...cosyInitial(),referenceChoice:'custom'},pollMs:20,fetchOverride:presetFetch});await pickReference(f);await until(()=>f.referenceRuns.length===1);
  f.input('[data-voice-reference-preset]','ko-male');await until(()=>f.root.querySelector('[data-voice-reference-preset]').value==='ko-male'&&!f.root.querySelector('[data-voice-reference-preset]').disabled);
  assert.equal(f.calls.some(call=>call.method==='DELETE'&&call.url.endsWith('/reference-run1')),true);
  f.setReferenceRuns([{...f.referenceRuns[0],status:'complete',result:{text:'Never replace preset words.'}}]);await pause(60);
  assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,cosyPresets[0].referenceText);
  f.input('[data-voice-reference-preset]','custom');assert.equal(f.root.querySelector('[data-voice-reference-custom]').hidden,false);assert.equal(f.root.querySelector('[data-voice-reference-preview] audio'),null);
  assert.equal(f.root.querySelector('[data-voice-reference-script]').open,true);assert.equal(f.root.querySelector('[data-voice-reference-script] summary').hidden,true);
  assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'');assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);
});

test('late bundled voice preparation preserves reference edits and a failed preset switch restores the actual voice selection',async t=>{
  let release;
  const f=await fixture(t,{saved:{...cosyInitial(),referenceChoice:'custom'},fetchOverride:(url,options,body)=>{
    if(body?.presetId==='ko-male')return new Promise(resolve=>{release=()=>resolve(json({source:presetSource('ko-male')}));});
    if(body?.presetId==='en-female')return json({error:{message:'Bundled voice file missing'}},409);
    return presetFetch(url,options,body);
  }});
  f.input('[data-voice-reference-preset]','ko-male');await until(()=>release);f.input('[data-voice-field=referenceText]','입력 중인 참조 대본을 보존하세요.');release();
  await until(()=>!f.root.querySelector('[data-voice-reference-preset]').disabled);
  assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'입력 중인 참조 대본을 보존하세요.');
  f.input('[data-voice-reference-preset]','en-female');await until(()=>f.root.querySelector('[data-voice-error]').textContent.includes('Bundled voice file missing'));
  assert.equal(f.root.querySelector('[data-voice-reference-preset]').value,'ko-male');assert.match(f.root.querySelector('[data-voice-reference-preview] audio').src,/preset-ko-male/);
});

test('volume balancing status is shown accurately without claiming loudness matching for silence or fallback',async t=>{
  const run={id:'volume-run',kind:'tts',status:'complete',phase:'complete',settings:{modelId:'qwen3-tts-custom-voice'},result:{url:'/api/voice/runs/volume-run/file',duration:2,audioProcessing:{type:'loudness-normalization',status:'applied'}}};
  const f=await fixture(t,{saved:{...initial(),jobIds:[run.id],selectedJobId:run.id},pollMs:20,fetchOverride:url=>url==='/api/voice/runs'?json({items:[run]}):undefined});
  await until(()=>f.root.querySelector('[data-voice-volume]'));assert.equal(f.root.querySelector('[data-voice-volume]').textContent,'Playback volume balanced');
  run.result.audioProcessing.status='silence-preserved';await until(()=>f.root.querySelector('[data-voice-volume]').textContent==='Silent sections preserved');
  run.result.audioProcessing.status='unmeasurable-peak-normalized';await until(()=>f.root.querySelector('[data-voice-volume]').textContent.includes('loudness could not be measured'));
});

test('corrected STT text stays editable in Voice without exposing Prompt navigation',async t=>{
  const saved={...initial(),mode:'stt',source,transcript:'최종 교정한 받아쓰기입니다.',transcriptEdited:true};
  const f=await fixture(t,{saved});const before=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;
  assert.equal(f.root.querySelector('[data-voice-action=open-prompt]'),null);f.input('[data-voice-transcript]','한 번 더 수정한 받아쓰기입니다.');
  assert.equal(f.promptHandoffs.length,0);assert.equal(f.root.querySelector('[data-voice-action=read-transcript]').disabled,false);
  const after=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;assert.equal(after.items.length,before.items.length);assert.equal(after.activeId,before.activeId);assert.equal(after.items.find(item=>item.id===after.activeId).snapshot.transcript,'한 번 더 수정한 받아쓰기입니다.');
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-voice-transcript]').value,'한 번 더 수정한 받아쓰기입니다.');assert.equal(f.root.querySelector('[data-voice-action=open-prompt]'),null);
  assert.equal(f.root.querySelector('[data-voice-field=text]').value,initial().draft.text);assert.equal(f.calls.some(call=>call.body?.kind==='tts'),false);
});

test('STT to speech creates a separate work retaining Cosy preset settings and repeated handoff reopens the edited TTS work',async t=>{
  const ref=presetSource('ko-male'),draft={...cosyInitial().draft,language:'Korean',seed:71,referenceText:'프리셋 참조의 교정 대본.'};
  const f=await fixture(t,{saved:{...cosyInitial(),mode:'stt',draft,reference:ref,referenceChoice:'ko-male'},fetchOverride:presetFetch});
  const original=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state.activeId;
  f.input('[data-voice-transcript]','수정한 원고를 새 음성으로 읽습니다.');f.click('read-transcript');
  await until(()=>f.root.querySelector('[data-voice-field=text]').value==='수정한 원고를 새 음성으로 읽습니다.'&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  let works=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;const ttsWork=works.activeId;assert.notEqual(ttsWork,original);assert.equal(works.items.length,2);
  assert.equal(works.items.find(item=>item.id===original).snapshot.draft.text,initial().draft.text);assert.equal(works.items.find(item=>item.id===original).snapshot.transcript,'수정한 원고를 새 음성으로 읽습니다.');
  const imported=works.items.find(item=>item.id===ttsWork).snapshot;assert.equal(imported.draft.model,'cosyvoice3-0.5b');assert.equal(imported.draft.seed,71);assert.equal(imported.reference.presetId,'ko-male');assert.equal(imported.draft.referenceText,draft.referenceText);assert.equal(imported.source,null,'original STT audio is not silently used for voice cloning');assert.equal(imported.textSource.type,'transcript');
  f.input('[data-voice-field=text]','TTS 작업에서 별도로 고친 읽을 글.');
  f.root.querySelector(`[data-work-action=activate][data-work-id="${original}"]`).click();await until(()=>f.root.querySelector('[data-voice-action=mode][data-value=stt]').getAttribute('aria-selected')==='true'&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  f.click('read-transcript');await until(()=>f.root.querySelector('[data-voice-field=text]').value==='TTS 작업에서 별도로 고친 읽을 글.'&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  works=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;assert.equal(works.items.length,2);assert.equal(works.activeId,ttsWork);assert.match(f.root.querySelector('[data-voice-text-origin]').textContent,/From transcript/);
  assert.equal(f.calls.some(call=>call.body?.kind==='tts'||call.body?.purpose==='reference'),false);
});

test('transcript text handoffs preserve selected voice settings, source edits and long input without truncation or automatic generation',async t=>{
  const f=await fixture(t,{saved:{...initial(),draft:{...initial().draft,model:'qwen3-tts-0.6b-custom-voice',speaker:'ryan',seed:99}},fetchOverride:(url)=>url==='/api/voice/catalog'?json(ttsCandidates()):undefined});
  const payload={kind:'tts',text:'A corrected transcript to read.',title:'Transcript title',textSource:{type:'transcript',id:'transcript-work-1',view:'transcript',title:'Transcript title'}};
  f.client.openAsset(payload);await until(()=>f.root.querySelector('[data-voice-field=text]').value===payload.text&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  let works=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;assert.equal(works.items.length,2);assert.equal(f.root.querySelector('[data-voice-field=model]').value,'qwen3-tts-0.6b-custom-voice');assert.equal(f.root.querySelector('[data-voice-field=speaker]').value,'ryan');assert.equal(f.root.querySelector('[data-voice-field=seed]').value,'99');
  f.input('[data-voice-field=text]','An independently corrected speech version.');f.client.openAsset(payload);await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-field=text]').value,'An independently corrected speech version.');assert.equal(JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state.items.length,2);
  const long='가'.repeat(100000);f.client.openAsset({...payload,text:long});await until(()=>f.root.querySelector('[data-voice-field=text]').value.length===long.length&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-composer-title]').textContent,/3,?000 characters/);
  assert.equal(JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state.items.length,3,'changed source content opens separately instead of overwriting its prior speech version');
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-voice-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-voice-field=text]').value,long);
  assert.equal(f.calls.some(call=>call.body?.kind==='tts'),false);
});

test('Cosy generation settings reuse restores reference and engine and does not enable an unsupported language',async t=>{
  const settings={modelId:'cosyvoice3-0.5b',text:'결과에 사용했던 글.',language:'Korean',referenceSourceId:'reference1',referenceText:'참조에 쓰인 말.',seed:3,format:'wav',instruction:''};
  const run={id:'run1',kind:'tts',status:'complete',phase:'complete',settings,referenceSource:reference,result:{url:'/api/voice/runs/run1/file',duration:3}};
  const f=await fixture(t,{saved:{...initial(),source,jobIds:['run1'],selectedJobId:'run1'},fetchOverride:url=>url==='/api/voice/catalog'?json(ttsCandidates()):url==='/api/voice/runs'?json({items:[run]}):undefined});
  await until(()=>f.root.querySelector('[data-voice-action=reuse]'));f.click('reuse');
  assert.equal(f.root.querySelector('[data-voice-field=model]').value,'cosyvoice3-0.5b');assert.equal(f.root.querySelector('[data-voice-field=referenceText]').value,'참조에 쓰인 말.');assert.equal(f.root.querySelector('[data-voice-field=instruct]').value,'따뜻하게 읽기');
  f.input('[data-voice-field=language]','English');assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,false);
  const draft=restoreVoiceDraft({modelId:'cosyvoice3-0.5b',language:'Portuguese',referenceText:'ref'});assert.equal(draft.model,'cosyvoice3-0.5b');
  f.client.openAsset({kind:'tts',settings:{...settings,language:'Portuguese'},referenceSource:reference});await until(()=>f.root.querySelector('[data-voice-field=language]').value==='Portuguese'&&!f.root.querySelector('[data-voice-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-voice-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-composer-title]').textContent,/Choose a language supported/);
});

function microphoneStub({permission,conversion,startError}={}){
  const instances=[];
  const factory=options=>{
    let state={status:'idle',supported:true,elapsedSeconds:0},generation=0,ready=null;
    const emit=value=>{state={supported:true,elapsedSeconds:0,...value};options.onState({...state});};
    const captured=()=>{
      const data=new ArrayBuffer(16044),view=new DataView(data),write=(offset,text)=>{for(let index=0;index<text.length;index++)view.setUint8(offset+index,text.charCodeAt(index));};
      write(0,'RIFF');view.setUint32(4,data.byteLength-8,true);write(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);write(36,'data');view.setUint32(40,16000,true);
      return {file:new (options.getWindow().File)([data],'microphone.wav',{type:'audio/wav'}),duration:0.5};
    };
    const api={options,starts:0,stops:0,cancels:0,getState:()=>({...state}),emit,
      async start(){
        api.starts++;const own=++generation;ready=null;emit({status:'requesting'});
        if(startError){emit({status:'error',error:{code:startError,message:'Private browser error details'}});throw Object.assign(new Error('Private browser error details'),{code:startError});}
        if(permission)await permission.promise;if(own!==generation)return false;
        emit({status:'recording',elapsedSeconds:0,deviceLabel:'Selected test microphone'});return true;
      },
      async stop(){
        api.stops++;if(ready)return ready;
        const own=generation;emit({status:'processing',elapsedSeconds:0.5});const result=conversion?await conversion.promise:captured();
        if(own===generation)emit({status:'idle',elapsedSeconds:result.duration});return result;
      },
      cancel(){api.cancels++;generation++;ready=null;emit({status:'idle'});},
      capture:captured,
      automatic(reason='limit'){ready=captured();emit({status:'idle',elapsedSeconds:ready.duration,stopReason:reason});}
    };
    instances.push(api);return api;
  };
  return {factory,instances,get current(){return instances.at(-1);}};
}
const deferredMicrophone=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return {promise,resolve};};

test('microphone UI mounts without opening a device and only records after the explicit STT action',async t=>{
  const microphone=microphoneStub(),f=await fixture(t,{microphoneFactory:microphone.factory});
  assert.equal(microphone.current.starts,0);assert.equal(microphone.current.options.maxSeconds,120);assert.equal(f.calls.some(call=>call.url==='/api/voice/sources'),false);
  f.click('mode','stt');assert.equal(microphone.current.starts,0);assert.equal(f.root.querySelector('[data-voice-action=microphone-record]').disabled,false);
  assert.match(f.root.querySelector('[data-voice-microphone]').textContent,/2 minutes.*not live translation/s);
  f.click('microphone-record');await until(()=>f.root.querySelector('[data-voice-microphone]').dataset.recording==='true');
  assert.equal(microphone.current.starts,1);assert.match(f.root.querySelector('[data-voice-mic-status]').textContent,/Selected test microphone/);
  assert.equal(f.calls.some(call=>call.url==='/api/voice/sources'||call.url==='/api/voice/runs'&&call.body),false,'recording itself does not upload or transcribe');
});

test('record-stop uploads one WAV and automatically transcribes with the selected ASR model and language',async t=>{
  const microphone=microphoneStub(),microphoneSource={...source,id:'microphone-source',name:'microphone.wav',url:'/api/voice/sources/microphone-source/file',assetId:undefined};
  const f=await fixture(t,{saved:{...initial(),mode:'stt'},microphoneFactory:microphone.factory,fetchOverride:(url,options,body)=>url==='/api/voice/catalog'?json({...catalog,whisper:{ready:true,modelId:'whisper-large-v3-turbo',languages:['Korean','English']}}):url==='/api/voice/sources'&&body?json({source:microphoneSource}):undefined});
  f.input('[data-voice-field=sttModel]','whisper-large-v3-turbo');f.input('[data-voice-field=sttLanguage]','Korean');f.click('microphone-record');
  await until(()=>f.root.querySelector('[data-voice-action=microphone-stop]').hidden===false);f.click('microphone-stop');
  await until(()=>f.runs.length===1);
  const uploads=f.calls.filter(call=>call.url==='/api/voice/sources'&&call.body),requests=f.calls.filter(call=>call.url==='/api/voice/runs'&&call.body);
  assert.equal(uploads.length,1);assert.equal(uploads[0].body.name,'microphone.wav');assert.match(uploads[0].body.dataUrl,/^data:audio\/wav;base64,UklGR/);
  assert.equal(microphone.current.stops,1);assert.equal(requests.length,1);assert.deepEqual(requests[0].body,{kind:'stt',settings:{modelId:'whisper-large-v3-turbo',language:'Korean'},sourceId:'microphone-source'});
  assert.match(f.root.querySelector('[data-voice-source] audio').src,/microphone-source\/file/);assert.equal(f.root.querySelector('[data-voice-source] audio').autoplay,false);
});

test('pending permission and recording lock work changes and conflicting source actions while keeping cancel available',async t=>{
  const permission=deferredMicrophone(),microphone=microphoneStub({permission}),f=await fixture(t,{saved:{...initial(),mode:'stt',source},microphoneFactory:microphone.factory});
  const before=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;f.click('microphone-record');
  const assertLocked=()=>{
    for(const action of ['new','duplicate','rename'])assert.equal(f.root.querySelector(`[data-work-action=${action}]`).disabled,true,action+' must be locked');
    for(const action of ['upload','pick','remove-source','generate'])assert.equal(f.root.querySelector(`[data-voice-action=${action}]`).disabled,true,action+' must be locked');
    assert.equal(f.root.querySelector('[data-voice-field=sttModel]').disabled,true);assert.equal(f.root.querySelector('[data-voice-action=mode][data-value=tts]').disabled,true);
    assert.equal(f.root.querySelector('[data-voice-action=microphone-cancel]').hidden,false);assert.equal(f.root.querySelector('[data-voice-action=microphone-cancel]').disabled,false);
    assert.equal(f.client.openAsset({kind:'tts',text:'Must not replace the recording work.'}),false);
  };
  assertLocked();assert.match(f.root.querySelector('[data-voice-mic-status]').textContent,/Allow microphone/);
  permission.resolve();await until(()=>f.root.querySelector('[data-voice-microphone]').dataset.recording==='true');assertLocked();
  const works=JSON.parse(f.store.get('awiw.composer.works.voice.v1')).state;assert.equal(works.items.length,before.items.length);assert.equal(works.activeId,before.activeId);
  f.click('microphone-cancel');assert.equal(f.root.querySelector('[data-work-action=new]').disabled,false);assert.equal(f.calls.some(call=>call.url==='/api/voice/sources'),false);
});

test('cancel or leaving Voice drops late capture conversion and file reads without uploading a discarded recording',async t=>{
  for(const leave of ['cancel','unmount','cancel-file-read']){
    const conversion=deferredMicrophone(),microphone=microphoneStub({conversion}),f=await fixture(t,{saved:{...initial(),mode:'stt',source,transcript:'보존할 기존 받아쓰기',transcriptEdited:true},microphoneFactory:microphone.factory});
    let finishRead;
    if(leave==='cancel-file-read')f.dom.window.FileReader=class{readAsDataURL(){finishRead=()=>{this.result='data:audio/wav;base64,UklGRg==';this.onload();};}};
    f.click('microphone-record');await until(()=>f.root.querySelector('[data-voice-action=microphone-stop]').hidden===false);const captured=microphone.current.capture();f.click('microphone-stop');
    if(leave==='cancel-file-read'){conversion.resolve(captured);await until(()=>finishRead);}
    if(leave==='unmount')f.client.unmount();else f.click('microphone-cancel');
    if(leave==='cancel-file-read')finishRead();else conversion.resolve(captured);
    await pause(35);
    assert.equal(f.calls.some(call=>call.url==='/api/voice/sources'||call.url==='/api/voice/runs'&&call.body),false,leave+' must never upload or transcribe discarded capture');
    const saved=JSON.parse(f.store.get('awiw.composer.voice.v1'));assert.equal(saved.source.id,source.id);assert.equal(saved.transcript,'보존할 기존 받아쓰기');
  }
});

test('automatic recording limit completion uploads and transcribes once even when the completion paint repeats',async t=>{
  const microphone=microphoneStub(),f=await fixture(t,{saved:{...initial(),mode:'stt'},microphoneFactory:microphone.factory});f.click('microphone-record');
  await until(()=>f.root.querySelector('[data-voice-action=microphone-stop]').hidden===false);microphone.current.automatic('limit');microphone.current.emit({status:'idle',elapsedSeconds:0.5,stopReason:'limit'});
  await until(()=>f.runs.length===1);await pause(25);
  assert.equal(microphone.current.stops,1);assert.equal(f.calls.filter(call=>call.url==='/api/voice/sources'&&call.body).length,1);assert.equal(f.calls.filter(call=>call.url==='/api/voice/runs'&&call.body).length,1);
});

test('microphone permission errors are localized and preserve the previous source and edited transcript',async t=>{
  const microphone=microphoneStub({startError:'PERMISSION_DENIED'}),f=await fixture(t,{saved:{...initial(),mode:'stt',source,transcript:'직접 고쳐둔 이전 받아쓰기',transcriptEdited:true},microphoneFactory:microphone.factory});
  const player=f.root.querySelector('[data-voice-source] audio');setLocale('ko');f.click('microphone-record');
  await until(()=>f.root.querySelector('[data-voice-mic-error]').textContent.includes('마이크 사용이 허용되지 않았어요'));
  assert.doesNotMatch(f.root.querySelector('[data-voice-mic-error]').textContent,/Private browser error/);assert.equal(f.root.querySelector('[data-voice-source] audio'),player);assert.equal(f.root.querySelector('[data-voice-transcript]').value,'직접 고쳐둔 이전 받아쓰기');
  const saved=JSON.parse(f.store.get('awiw.composer.voice.v1'));assert.equal(saved.source.id,source.id);assert.equal(saved.transcript,'직접 고쳐둔 이전 받아쓰기');
  assert.equal(f.calls.some(call=>call.url==='/api/voice/sources'||call.url==='/api/voice/runs'&&call.body),false);assert.equal(f.root.querySelector('[data-work-action=new]').disabled,false);
});
