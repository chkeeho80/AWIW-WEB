import assert from 'node:assert/strict';
import test from 'node:test';
import { videoDurationGuidance } from '../src/composer-video-guidance.js';

const GiB=1024**3;
const environmentId='execution-environment';
const hardware={fingerprint:'a'.repeat(64),gpuName:'Example GPU',deviceType:'cuda',deviceIndex:0,
  vramBytes:24*GiB,vramFreeBytes:18*GiB,ramBytes:64*GiB,ramFreeBytes:40*GiB};
const recipe={id:'ltx23',family:'ltx23',defaults:{width:640,height:384,frames:49,fps:24,
  models:{primary:'video-dev.safetensors',secondary:'',textEncoder:'encoder.safetensors',projection:'projection.safetensors',vae:'video-vae.safetensors',audioVae:'audio-vae.safetensors'}},
  limits:{frames:{min:9,max:241,step:8,offset:1},fps:{min:8,max:60}}};
const draft={recipeId:'ltx23',mode:'text',width:640,height:384,frames:49,fps:24,steps:20,cfg:3,
  memoryMode:'balanced',generateAudio:false,samplingProfileId:'base',models:structuredClone(recipe.defaults.models),loras:[],
  prompt:'The subject turns towards the window.',seed:123,sourceId:'',lastSourceId:''};
const h3Recipe={...recipe,id:'minimax-h3',family:'h3',defaults:{...recipe.defaults,frames:124},limits:{frames:{min:124,max:362,step:17,offset:5},fps:{min:24,max:24}}};
const h3Draft={...draft,recipeId:'minimax-h3',frames:124,cfg:1};
const observation=(settings=draft,overrides={})=>({promptId:'completed-take',recipeId:settings.recipeId,settings:structuredClone(settings),frames:241,seconds:241/settings.fps,
  finishedAt:'2026-10-17T01:00:00.000Z',hardwareMatch:true,hardware:structuredClone(hardware),...overrides});
const catalog=(observations=[],overrides={})=>({durationGuidance:{version:1,environmentId,checkedAt:'2026-10-17T01:01:00.000Z',hardware:structuredClone(hardware),observations,...overrides}});
const guidance=(overrides={})=>videoDurationGuidance({draft:structuredClone(draft),recipe:structuredClone(recipe),catalog:catalog(),environmentId,environmentName:'Running Comfy',...overrides});

test('the app and official model ranges do not invent an initial recommended length without completion evidence',()=>{
  const result=guidance();
  assert.equal(result.recommendation,null);
  assert.equal(result.appRange.maxFrames,241);assert.equal(result.appRange.maxSeconds,241/24);
  assert.equal(result.model.kind,'ltx-fast');assert.equal(result.model.maxSeconds,20);assert.equal(result.model.appliesToCurrentPath,false);
  assert.equal(result.verified.maxSeconds,null);assert.deepEqual(result.verified.matching,[]);assert.equal(result.status,'unverified');
  assert.equal(result.notes.includes('history-not-maximum'),false);
});

test('a larger canvas cannot fabricate a shorter supported recommendation from a pixel-frame budget',()=>{
  const current={...draft,width:1280,height:768,frames:161};
  const result=guidance({draft:current});
  assert.equal(result.recommendation,null);
  assert.equal(result.appRange.maxFrames,241);assert.equal(result.current.frames,161);assert.equal(result.current.seconds,161/24);
  assert.equal(result.status,'unverified');assert.ok(result.notes.includes('larger-resolution'));
  const h3=guidance({recipe:h3Recipe,draft:{...h3Draft,width:1344,height:768}});
  assert.equal(h3.recommendation,null,'The trained preset minimum is not evidence of a hardware-tested recommendation.');
});

test('VRAM size and temporary free memory do not become an invented duration ceiling',()=>{
  const totals=[8,16,24,32,80].map(vram=>guidance({catalog:catalog([],{hardware:{...hardware,vramBytes:vram*GiB,vramFreeBytes:0}})}));
  assert.deepEqual(totals.map(item=>item.recommendation),[null,null,null,null,null]);
  assert.deepEqual(totals.map(item=>item.appRange.maxFrames),[241,241,241,241,241]);
  assert.ok(totals.every(item=>item.notes.includes('free-memory-low')));
});

test('unknown, incomplete or CPU hardware never receives a numeric hardware suggestion',()=>{
  for(const value of [{},{vramBytes:24*GiB},{ramBytes:64*GiB},{...hardware,vramBytes:0},{...hardware,ramBytes:0},{...hardware,deviceType:'cpu'}]){
    const result=guidance({catalog:catalog([],{hardware:value})});
    assert.equal(result.status,'unknown-hardware');assert.equal(result.recommendation,null);
    assert.equal(result.appRange.maxFrames,241);assert.deepEqual(result.verified.matching,[]);
  }
});

test('a catalog owned by another execution environment cannot lend its hardware or successful takes',()=>{
  const result=guidance({catalog:catalog([observation()],{environmentId:'old-project-environment'})});
  assert.equal(result.environment.id,environmentId);assert.equal(result.environment.name,'Running Comfy');assert.equal(result.environment.hardware.vramBytes,null);
  assert.equal(result.recommendation,null);assert.equal(result.status,'unknown-hardware');assert.deepEqual(result.verified.matching,[]);assert.deepEqual(result.verified.historical,[]);
});

test('same-condition observations can vary length, story, seed and source identity while retaining the exact recorded evidence',()=>{
  const settings={...draft,frames:241,prompt:'A different story.',negativePrompt:'Different authoring text.',seed:999,sourceId:'different-start',lastSourceId:'different-end'};
  const longest=observation(settings),shorter=observation({...settings,frames:121},{promptId:'shorter-take',frames:121,seconds:121/24});
  const result=guidance({catalog:catalog([longest,shorter])});
  assert.equal(result.status,'unverified');assert.equal(result.verified.matching.length,2);assert.equal(result.verified.maxSeconds,241/24);
  assert.deepEqual(result.verified.historical,[]);assert.equal(result.recommendation.basis,'matching-run');assert.equal(result.recommendation.frames,241);
  assert.equal(result.current.frames,49);assert.equal(result.appRange.maxFrames,241);assert.ok(result.notes.includes('history-not-maximum'));
});

test('only an observation at the current exact frame count marks the requested duration as observed',()=>{
  const long=observation(draft,{promptId:'long-run',frames:241,seconds:241/24});
  const exact=guidance({draft:{...draft,frames:241},catalog:catalog([long])});
  assert.equal(exact.status,'observed');assert.equal(exact.verified.matching.length,1);
  const shorterRequest=guidance({draft:{...draft,frames:121},catalog:catalog([long])});
  assert.equal(shorterRequest.status,'unverified','Completing a longer video does not prove every shorter duration was actually generated.');
  assert.equal(shorterRequest.verified.matching.length,1);assert.equal(shorterRequest.verified.maxSeconds,241/24);
  assert.equal(shorterRequest.recommendation.basis,'matching-run');assert.equal(shorterRequest.recommendation.frames,241);
  const short=observation(draft,{promptId:'short-run',frames:121,seconds:121/24});
  const longerRequest=guidance({draft:{...draft,frames:241},catalog:catalog([short])});
  assert.equal(longerRequest.status,'unverified');assert.notEqual(longerRequest.status,'observed');
  assert.equal(longerRequest.verified.matching.length,1);assert.equal(longerRequest.recommendation.frames,121);
  const both=guidance({draft:{...draft,frames:121},catalog:catalog([long,short])});
  assert.equal(both.status,'observed');assert.equal(both.recommendation.frames,241,'The longest recorded option remains available without relabeling the current duration.');
});

test('matching completion history never replaces an explicitly selected memory mode',()=>{
  const settings={...draft,memoryMode:'balanced'},result=guidance({draft:settings,catalog:catalog([observation(settings)],{hardware:{...hardware,vramBytes:8*GiB}})});
  assert.equal(result.recommendation.basis,'matching-run');assert.equal(result.recommendation.memoryMode,'balanced');
  assert.equal(result.current.memoryMode,'balanced');
});

test('old records without hardware evidence and records from another machine remain historical',()=>{
  const legacy=observation(draft,{promptId:'legacy',hardwareMatch:false,hardware:null});
  const other=observation(draft,{promptId:'other-machine',hardwareMatch:false,hardware:{...hardware,fingerprint:'b'.repeat(64)}});
  const result=guidance({catalog:catalog([legacy,other])});
  assert.equal(result.verified.matching.length,0);assert.equal(result.verified.historical.length,2);assert.equal(result.verified.maxSeconds,null);
  assert.equal(result.recommendation,null);assert.notEqual(result.status,'observed');
});

test('observations without a current hardware fingerprint cannot certify a matching machine',()=>{
  const result=guidance({catalog:catalog([observation()],{hardware:{...hardware,fingerprint:null}})});
  assert.equal(result.verified.matching.length,0);assert.equal(result.verified.historical.length,1);assert.equal(result.verified.maxSeconds,null);
});

test('every used resource condition distinguishes completion evidence, including each model role',()=>{
  const variants=[
    ['recipe',value=>{value.recipeId='another-recipe';}],['mode',value=>{value.mode='image';}],
    ['width',value=>{value.width=672;}],['height',value=>{value.height=416;}],['fps',value=>{value.fps=25;}],
    ['audio',value=>{value.generateAudio=true;}],['steps',value=>{value.steps=8;}],['cfg',value=>{value.cfg=1;}],
    ['memory',value=>{value.memoryMode='conservative';}],['sampling',value=>{value.samplingProfileId='another-profile';}],
    ...['primary','secondary','textEncoder','projection','vae'].map(role=>[role,value=>{value.models[role]='different-'+role+'.safetensors';}]),
  ];
  for(const [name,change] of variants){
    const settings=structuredClone(draft);change(settings);
    const result=guidance({catalog:catalog([observation(settings)])});
    assert.equal(result.verified.matching.length,0,name);assert.equal(result.verified.historical.length,0,name);
  }
  const audible={...draft,generateAudio:true},otherAudio=structuredClone(audible);otherAudio.models.audioVae='different-audio-vae.safetensors';
  assert.equal(guidance({draft:audible,catalog:catalog([observation(otherAudio)])}).verified.matching.length,0);
  const unusedAudio=structuredClone(draft);unusedAudio.models.audioVae='unused-audio-selection.safetensors';
  assert.equal(guidance({catalog:catalog([observation(unusedAudio)])}).verified.matching.length,1,'Silent generation does not load the unused audio VAE.');
});

test('LightVAE completion evidence cannot certify standard or a different decoder, while legacy standard records still match',()=>{
  const lite={...h3Draft,decodingProfileId:'lightvae-lite-int8',models:{...h3Draft.models,videoDecoder:'LightVAE/lightvae-lite-h3-decoder-int8-convrot.safetensors'}};
  const observed=observation(lite,{frames:124,seconds:124/24});
  const check=current=>guidance({recipe:h3Recipe,draft:current,catalog:catalog([observed])});
  assert.equal(check(lite).status,'observed');
  assert.equal(check(h3Draft).verified.matching.length,0);
  assert.equal(check({...lite,models:{...lite.models,videoDecoder:'H3/other-decoder.safetensors'}}).verified.matching.length,0);
  assert.equal(check({...lite,models:{...lite.models,videoDecoder:''}}).notes.includes('model-components-missing'),true);
  const legacy=observation(h3Draft,{frames:124,seconds:124/24});
  const standard={...h3Draft,decodingProfileId:'standard',models:{...h3Draft.models,videoDecoder:'unused-lite.safetensors'}};
  assert.equal(guidance({recipe:h3Recipe,draft:standard,catalog:catalog([legacy])}).status,'observed');
});

test('LoRA sequence, weights and expert phase remain part of the observed execution conditions',()=>{
  const settings={...draft,loras:[{name:'first.safetensors',strengthModel:.8,strengthClip:.4,phase:'both'},{name:'second.safetensors',strengthModel:1,strengthClip:0,phase:'both'}]};
  assert.equal(guidance({draft:settings,catalog:catalog([observation(settings)])}).verified.matching.length,1);
  for(const change of [value=>value.loras.reverse(),value=>{value.loras[0].strengthModel=.6;},value=>{value.loras[0].strengthClip=.8;},value=>{value.loras[0].phase='high';},value=>{value.loras[0].name='third.safetensors';}]){
    const changed=structuredClone(settings);change(changed);
    assert.equal(guidance({draft:settings,catalog:catalog([observation(changed)])}).verified.matching.length,0);
  }
});

test('foreign, empty and inconsistent records cannot be advertised as same-condition observations',()=>{
  const rows=[observation(draft,{environmentId:'another-environment'}),observation(draft,{recipeId:'another-recipe'}),
    observation(draft,{settings:{}}),observation(draft,{settings:null}),observation(draft,{seconds:Infinity}),
    observation(draft,{seconds:0}),observation(draft,{frames:0}),observation(draft,{seconds:20,frames:241})];
  const result=guidance({catalog:catalog(rows)});
  assert.deepEqual(result.verified.matching,[]);assert.deepEqual(result.verified.historical,[]);assert.equal(result.verified.maxSeconds,null);
});

test('rounded custom input shows actual duration while invalid, clamped and stale frame requests remain outside the preset',()=>{
  const current={...h3Draft,frames:243};
  const rounded=guidance({draft:current,recipe:h3Recipe,requestedSeconds:10});
  assert.equal(rounded.current.requestedSeconds,10);assert.equal(rounded.current.seconds,10.125);assert.notEqual(rounded.status,'outside-preset');
  for(const requestedSeconds of [NaN,Infinity,-1,0,1,60]){
    const result=guidance({draft:current,recipe:h3Recipe,requestedSeconds});
    assert.equal(result.status,'outside-preset',String(requestedSeconds));assert.ok(result.notes.includes('input-outside-preset'));
  }
  for(const frames of [123,125,200,379]) assert.equal(guidance({recipe:h3Recipe,draft:{...h3Draft,frames}}).status,'outside-preset','frame '+frames);
  assert.equal(guidance({recipe:h3Recipe,draft:{...h3Draft,frames:124},requestedSeconds:10}).status,'outside-preset','The current frames must correspond to the requested duration.');
  assert.notEqual(guidance({recipe:h3Recipe,draft:{...h3Draft,frames:362},requestedSeconds:15.08}).status,'outside-preset','Two-decimal UI display rounding is allowed.');
});

test('official model information never widens app limits or turns unknown/custom checkpoints into verified variants',()=>{
  const h3=guidance({recipe:h3Recipe,draft:h3Draft});
  assert.equal(h3.model.kind,'h3-trained');assert.equal(h3.model.minSeconds,124/24);assert.equal(h3.model.maxSeconds,362/24);assert.equal(h3.model.appliesToCurrentPath,true);
  const custom={...h3Draft,models:{...h3Draft.models,primary:'arbitrary-fp8-distilled-turbo.safetensors'}};
  const changed=guidance({recipe:h3Recipe,draft:custom});
  assert.equal(changed.model.appliesToCurrentPath,false);assert.equal(changed.appRange.maxFrames,362);assert.equal(changed.recommendation,null);
  assert.equal(changed.verified.matching.length,0);assert.ok(changed.notes.includes('custom-model'));
  const future=guidance({recipe:{...recipe,id:'future-video',family:'future'},draft:{...draft,recipeId:'future-video'}});
  assert.equal(future.model.kind,'unknown');assert.equal(future.model.maxSeconds,null);assert.equal(future.appRange.maxFrames,241);
  const noRecipe=guidance({recipe:undefined});assert.equal(noRecipe.appRange,null);assert.equal(noRecipe.recommendation,null);assert.equal(noRecipe.status,'outside-preset');
});

test('observation bounds remain evidence rather than a measured maximum or permission to expand the app preset',()=>{
  const longer=observation(draft,{frames:481,seconds:481/24});
  const result=guidance({catalog:catalog([longer])});
  assert.equal(result.verified.maxSeconds,481/24);assert.equal(result.appRange.maxFrames,241);assert.equal(result.recommendation,null,'A 20-second observation must not be relabeled as a completed 10-second recommendation.');
  assert.ok(result.notes.includes('history-not-maximum'));
});

test('a 60-second authored request stays visible and unsupported instead of being described as a 10-second video',()=>{
  const current={...draft,frames:1441},result=guidance({draft:current,requestedSeconds:60});
  assert.equal(result.current.requestedSeconds,60);assert.equal(result.current.frames,1441);assert.equal(result.current.seconds,1441/24);
  assert.equal(result.appRange.maxFrames,241);assert.equal(result.status,'outside-preset');assert.equal(result.recommendation,null);
  const withRecorded=guidance({draft:current,requestedSeconds:60,catalog:catalog([observation()])});
  assert.equal(withRecorded.current.requestedSeconds,60);assert.equal(withRecorded.current.frames,1441);assert.equal(withRecorded.status,'outside-preset');
  assert.equal(withRecorded.recommendation.basis,'matching-run');assert.equal(withRecorded.recommendation.frames,241);
  assert.equal(withRecorded.recommendation.seconds,241/24,'Only the actual recorded option can be offered, without replacing the authored request.');
});

test('reading guidance is deterministic and never mutates drafts, catalog observations or recipe settings',()=>{
  const input={draft:structuredClone(draft),recipe:structuredClone(recipe),catalog:catalog([observation()]),environmentId,requestedSeconds:2};
  const before=structuredClone(input);
  const freeze=value=>{if(value&&typeof value==='object'){Object.freeze(value);for(const child of Object.values(value))freeze(child);}return value;};
  freeze(input);
  assert.deepEqual(videoDurationGuidance(input),videoDurationGuidance(input));assert.deepEqual(input,before);
});

test('native input acceptance beyond official family guidance remains an advisory rather than a fabricated duration ceiling',()=>{
  const native={...recipe,durationLimits:{scope:'technical-node-range'},limits:{...recipe.limits,frames:{min:1,max:16377,step:8,offset:1},framesWithAudio:{min:1,max:993,step:8,offset:1},fpsWithAudio:{min:8,max:60}}};
  const current={...draft,frames:1441},silent=guidance({recipe:native,draft:current,requestedSeconds:60});
  assert.equal(silent.status,'unverified');assert.equal(silent.appRange.kind,'node-input');assert.equal(silent.appRange.maxFrames,16377);
  assert.equal(silent.model.maxSeconds,20);assert.equal(silent.model.appliesToCurrentPath,false);assert.ok(silent.notes.includes('beyond-model-guidance'));
  assert.equal(silent.recommendation,null);assert.equal(silent.verified.maxSeconds,null);
  const audible=guidance({recipe:native,draft:{...current,generateAudio:true},requestedSeconds:60});
  assert.equal(audible.status,'outside-preset');assert.equal(audible.appRange.maxFrames,993);assert.equal(audible.appRange.audioLimited,true);
  assert.equal(audible.current.frames,1441);assert.equal(audible.current.requestedSeconds,60);
  const unavailable=guidance({recipe:{...native,limits:{...native.limits,framesWithAudio:null}},draft:{...current,generateAudio:true},requestedSeconds:60});
  assert.equal(unavailable.appRange,null);assert.equal(unavailable.status,'outside-preset');assert.ok(unavailable.notes.includes('audio-input-unavailable'));
});

test('official twenty-second guidance follows the frame grid across rounded remount values without warning at 481 frames',()=>{
  const native={...recipe,limits:{...recipe.limits,frames:{min:1,max:16377,step:8,offset:1}}};
  for(const requestedSeconds of [20,20.04,481/24]){
    const result=guidance({recipe:native,draft:{...draft,frames:481},requestedSeconds});
    assert.equal(result.status,'unverified');assert.equal(result.notes.includes('beyond-model-guidance'),false,String(requestedSeconds));
  }
  const next=guidance({recipe:native,draft:{...draft,frames:489},requestedSeconds:20.38});
  assert.equal(next.status,'unverified');assert.equal(next.notes.includes('beyond-model-guidance'),true);
  assert.equal(next.current.frames,489);assert.equal(next.recommendation,null);
});
