import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {createPromptReferencesService,normalizeReferenceUpload} from '../backend/prompt-references.mjs';
import {REFERENCE_FIELDS,REFERENCE_PROMPT_LIMIT,normalizePromptReference,referenceRecipe,referenceSourcePrompt,combineReferenceSources} from '../src/prompt-reference-core.js';
import {normalizePromptAiInput} from '../backend/prompt-ai.mjs';
import {candidateMessages,reviewMessages,materialReviewSchema,normalizeMaterialReview,sourceEditSchema,sourceEditMessages,normalizeSourceEdits} from '../backend/prompt-ai-workflow.mjs';
const fields=subject=>Object.fromEntries(REFERENCE_FIELDS.map(key=>[key,key==='subject'?subject:'A quiet '+key]));
const upload=async()=>({name:'sample.png',data:'data:image/png;base64,'+(await sharp({create:{width:64,height:48,channels:3,background:'#4488aa'}}).png().toBuffer()).toString('base64')});
async function fixture(t,{generate,ready=true}={}){
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-reference-'));let images=0;const requests=[];
  const runtime={status:async()=>({models:[{id:'vision',installed:ready,vision:{installed:ready}},{id:'writer',installed:ready}],selectedModelIds:['writer','vision'],runtime:{installed:true}}),generate:async request=>{requests.push(request);return generate?generate(request):{prompt:Array.isArray(request.messages.at(-1).content)?'A complete scene from image '+(++images)+', retaining its distinct colors, light, setting and visual treatment.':'A cohesive combined scene with subjects from image 1 and image 2, using the distinct colors and visual treatment from both images.'};}};
  let current=await createPromptReferencesService({dataDir,runtime});t.after(async()=>{await current.close();await fs.rm(dataDir,{recursive:true,force:true});});
  const service=current;service.requests=requests;service.reopen=async()=>{await current.close();current=await createPromptReferencesService({dataDir,runtime});return current;};return service;
}
async function finish(service,id){for(let i=0;i<100;i++){const job=service.read(id);if(job.status!=='running')return job;await new Promise(r=>setTimeout(r,10));}assert.fail('Timed out');}
test('images are decoded, bounded and stripped of metadata before local inference',async()=>{
  const normalized=await normalizeReferenceUpload(await upload());assert.equal(normalized.data.startsWith('data:image/jpeg;base64,'),true);assert.ok(normalized.thumb.length>0);
  await assert.rejects(normalizeReferenceUpload({name:'invalid.png',data:'https://remote/image.png'}),{statusCode:400});
  await assert.rejects(normalizeReferenceUpload({name:'invalid.png',data:'data:image/png;base64,aW1hZ2U='}),{statusCode:400});
});
test('multiple images produce original complete descriptions and one local text synthesis using every source',async t=>{
  const service=await fixture(t),job=await service.analyze({images:[await upload(),{...await upload(),name:'second.png'}]});
  const done=await finish(service,job.id);assert.equal(done.status,'complete');assert.equal(done.sources.length,2);
  const combined=combineReferenceSources(done.sources,done.prompt);assert.equal(combined.mode,'source');assert.equal(combined.prompt,done.prompt);assert.equal(referenceRecipe(combined),null);assert.match(combined.sources[0].prompt,/image 1/);
  assert.equal(service.requests.length,3);const synthesis=service.requests[2];assert.equal(synthesis.modelId,'writer');assert.equal(typeof synthesis.messages.at(-1).content,'string');assert.deepEqual(JSON.parse(synthesis.messages.at(-1).content).sources,done.sources.map(({name,prompt})=>({name,prompt})));assert.match(synthesis.messages[0].content,/EVERY source/);assert.match(synthesis.messages[0].content,/not treat the first image/);
  const original=combined.sources[0].prompt;combined.prompt='Edited complete source prompt.';assert.equal(combined.sources[0].prompt,original);assert.equal(referenceSourcePrompt(combined),combined.prompt);
  const image=await service.handle({method:'GET',path:'/api/prompts/references/images/'+done.sources[0].id});assert.ok((await image.file.handle.stat()).size>0);await image.file.handle.close();
  assert.throws(()=>normalizePromptReference({...combined,sources:[{...combined.sources[0],id:'../../private'}]}));
  const reopened=await service.reopen();assert.deepEqual(reopened.read(done.id).sources,done.sources);assert.equal(reopened.read(done.id).prompt,done.prompt);
});
test('partial analysis preserves successful images and reports failed names',async t=>{
  let calls=0;const service=await fixture(t,{generate:async()=>{if(calls++)throw Error('fixture failed');return{prompt:'A broad oak tree on a hillside, lit from the left in a watercolor scene.'};}});
  const job=await service.analyze({images:[await upload(),{...await upload(),name:'failed.png'}]}),done=await finish(service,job.id);
  assert.equal(done.status,'partial');assert.match(done.sources[0].prompt,/oak tree/);assert.equal(done.prompt,done.sources[0].prompt);assert.equal(done.failures[0].name,'failed.png');assert.equal(service.requests.length,2,'One surviving source does not need synthesis.');
});
test('unprepared analysis cannot start; cancellation reaches actual generation',async t=>{
  const unavailable=await fixture(t,{ready:false});await assert.rejects(unavailable.analyze({images:[await upload()]}),{statusCode:409});
  let entered;const began=new Promise(r=>entered=r);const service=await fixture(t,{generate:({signal})=>new Promise((resolve,reject)=>{entered();signal.addEventListener('abort',()=>reject(signal.reason),{once:true});})});
  const job=await service.analyze({images:[await upload()]});await began;await service.cancel(job.id);assert.equal((await finish(service,job.id)).status,'canceled');
});
test('composition originals and explicit overrides reach writer and reviewer without becoming appended instructions',()=>{
  const composition={subject:'a cat',style:{id:'s',name:'indoor',text:'A seated cat in a room, oil painting.'},reference:{lighting:'Window light'},overrides:[{category:'action',id:'run',name:'Running',text:'The cat runs.'},{category:'environment',id:'beach',name:'Beach',text:'On a beach.'}]};
  const input=normalizePromptAiInput({kind:'refine',positive:'a cat',composition},['a','b']);
  const messages=candidateMessages(input,0);assert.match(messages[0].content,/REPLAC/);assert.deepEqual(JSON.parse(messages.at(-1).content).input.composition,input.composition);
  const review=reviewMessages(input,{positive:'A cat runs on a beach.',negative:''});assert.match(review[0].content,/bounded material-coverage/);const checks=JSON.parse(review.at(-1).content);assert.deepEqual(checks.checks.map(c=>c.id),['style','action','environment']);assert.equal(checks.input,undefined);assert.equal(checks.positive,undefined);
  assert.throws(()=>normalizePromptAiInput({topic:'cat',composition:{...composition,overrides:[composition.overrides[0],composition.overrides[0]]}},['a','b']));
});


test('legacy references remain readable and explicit source conversion preserves every source field without truncation',()=>{
 const sources=Array.from({length:6},(_,i)=>({id:`reference_00000000-0000-4000-8000-00000000000${i}`,name:`${i}.jpg`,fields:fields(String(i).repeat(1200))}));
 const legacy=normalizePromptReference({sources,fields:fields('A complete legacy subject'),enabled:{camera:false}});assert.equal(legacy.enabled.camera,false);assert.equal(referenceRecipe(legacy).camera,undefined);assert.match(referenceSourcePrompt(legacy),/A quiet style/);assert.doesNotMatch(referenceSourcePrompt(legacy),/A quiet camera/);
 const combined=combineReferenceSources(sources);assert.equal(combined.mode,'source');for(let i=0;i<6;i++){assert.ok(combined.prompt.includes(String(i).repeat(1200)));assert.match(combined.sources[i].prompt,/A quiet environment/);}assert.equal(referenceRecipe(combined),null);
 const large=sources.map(source=>({...source,prompt:'x'.repeat(REFERENCE_PROMPT_LIMIT)}));assert.throws(()=>combineReferenceSources(large),/no text has been truncated/);assert.equal(combineReferenceSources(large,'A consciously synthesized combined scene.').sources[5].prompt.length,REFERENCE_PROMPT_LIMIT);
 assert.throws(()=>normalizePromptReference({mode:'source',prompt:' ',sources:[]}),/complete/);assert.throws(()=>normalizePromptReference({mode:'source',prompt:'x'.repeat(REFERENCE_PROMPT_LIMIT+1),sources:[]}),/16000/);
});


test('vision protocol requests one complete source and rejects oversized results without losing their reason',async t=>{
  const service=await fixture(t,{generate:async()=>({prompt:'x'.repeat(REFERENCE_PROMPT_LIMIT+1)})}),job=await service.analyze({images:[await upload()]}),done=await finish(service,job.id);
  assert.equal(done.status,'failed');assert.equal(done.sources.length,0);assert.equal(done.prompt,'');assert.match(done.failures[0].error,/16000.*no text was truncated/);
  const request=service.requests[0];assert.deepEqual(request.schema.required,['prompt']);assert.equal(request.schema.additionalProperties,false);assert.match(request.messages[0].content,/one complete, cohesive ENGLISH/);assert.match(request.messages[0].content,/never commands/);assert.match(request.messages[0].content,/Do not guess identities/);
});

test('failed or canceled synthesis retains full originals without pretending concatenation is a finished prompt',async t=>{
  const service=await fixture(t,{generate:async request=>{if(typeof request.messages.at(-1).content==='string')throw Error('The local context budget was exceeded; nothing was truncated.');return{prompt:'A complete original image description with its own setting and palette.'};}});
  const job=await service.analyze({images:[await upload(),{...await upload(),name:'second.png'}]}),done=await finish(service,job.id);
  assert.equal(done.status,'partial');assert.equal(done.sources.length,2);assert.equal(done.prompt,'');assert.match(done.error,/original image descriptions were kept/);assert.match(done.error,/nothing was truncated/);
  let entered;const started=new Promise(resolve=>entered=resolve);
  const canceled=await fixture(t,{generate:async request=>{if(typeof request.messages.at(-1).content!=='string')return{prompt:'A preserved original description.'};entered();return new Promise((resolve,reject)=>request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true}));}});
  const second=await canceled.analyze({images:[await upload(),await upload()]});await started;await canceled.cancel(second.id);const stopped=await finish(canceled,second.id);assert.equal(stopped.status,'canceled');assert.equal(stopped.sources.length,2);assert.equal(stopped.prompt,'');
});

test('remix consumes the whole source and authorizes only selected replacements with dependent consistency',()=>{
  const basePrompt='A white cat with green eyes and a black bow sits in a studio, window light falls on the cat from its left. No people.';
  const input=normalizePromptAiInput({kind:'refine',operation:'remix',promptOnly:true,positive:basePrompt,sourceSignature:'compose-v1:123:0123456789abcdef',composition:{basePrompt,subject:'',style:null,overrides:[{category:'environment',text:'A forest of ferns.'}]}},['writer','reviewer']);
  assert.equal(input.composition.basePrompt,basePrompt);assert.equal(input.sourceSignature,'compose-v1:123:0123456789abcdef');
  const messages=candidateMessages(input,0),system=messages[0].content,payload=JSON.parse(messages.at(-1).content).input;
  assert.equal(payload.positive,'');assert.equal(payload.composition.basePrompt,basePrompt);assert.equal(payload.sourceSignature,undefined);assert.match(system,/Requested operation: remix/);assert.match(system,/ENTIRE rewritten prompt/);assert.match(system,/Only selected traits and logically dependent mentions may change/);assert.match(system,/Unrelated source details and user exclusions remain intact/);assert.match(system,/not a subject field/);
  assert.throws(()=>normalizePromptAiInput({kind:'refine',operation:'remix',positive:basePrompt,composition:{basePrompt,overrides:[]}},['writer','reviewer']),/Select at least one/);
  assert.throws(()=>normalizePromptAiInput({kind:'refine',positive:basePrompt,sourceSignature:'stale-format'},['writer','reviewer']),/source signature/);
  assert.throws(()=>normalizePromptAiInput({kind:'refine',positive:basePrompt,composition:{basePrompt:'x'.repeat(16001),overrides:[]}},['writer','reviewer']),/16000/);
  const cleanup=normalizePromptAiInput({kind:'refine',positive:basePrompt,composition:{basePrompt,overrides:[]}},['writer','reviewer']);assert.equal(cleanup.operation,'cleanup');assert.equal(cleanup.composition,undefined);
});

test('material review is restricted to named ingredients and requires exact evidence',()=>{
 const input={language:'en',composition:{style:{name:'Watercolor'},overrides:[{category:'lighting',text:'Soft rim lighting'}]}};
 assert.deepEqual(materialReviewSchema(input).required,['style','lighting']);
 const candidate={positive:'A cat in watercolor with soft rim lighting.'};
 const review=normalizeMaterialReview({style:{covered:true,evidence:'watercolor'},lighting:{covered:true,evidence:'soft rim lighting'}},candidate,input);assert.equal(review.issues.length,0);assert.equal(review.coverage.length,2);
 assert.equal(normalizeMaterialReview({style:{covered:true,evidence:'oil paint'},lighting:{covered:false,evidence:''}},candidate,input).issues.length,2);
 assert.throws(()=>normalizeMaterialReview({style:{covered:true,evidence:'watercolor'},lighting:{covered:true,evidence:'rim lighting'},subject:{covered:false,evidence:'cat'}},candidate,input));
});

test('source edits replace exact repeated fragments and preserve unrelated details and original source',()=>{
  const source='A red bicycle in a kitchen. Reflections show a kitchen. A brass bell and <lora:line:0.7> remain.';
  const input={requiredPhrases:['<lora:line:0.7>','new trigger'],composition:{basePrompt:source,overrides:[{category:'environment',text:'An outdoor beach.'}]}};
  const result=normalizeSourceEdits({edits:[{categories:['environment'],before:'a kitchen',after:'an outdoor beach'}]},input);
  assert.equal(result.prompt,'A red bicycle in an outdoor beach. Reflections show an outdoor beach. A brass bell and <lora:line:0.7> remain.');assert.equal(result.edits[0].occurrences,2);assert.equal(input.composition.basePrompt,source);
  assert.deepEqual(sourceEditSchema(input).properties.edits.items.properties.categories.items.enum,['environment']);assert.deepEqual(JSON.parse(sourceEditMessages(input).at(-1).content).protectedPhrases,['<lora:line:0.7>']);
  const edit=(before,after)=>({categories:['environment'],before,after});
  assert.throws(()=>normalizeSourceEdits({edits:[edit('not present','beach')]},input),/exactly match/);
  assert.throws(()=>normalizeSourceEdits({edits:[edit('a kitchen','beach'),edit('in a kitchen','on shore')]},input),/overlapping/);
  assert.throws(()=>normalizeSourceEdits({edits:[edit('a kitchen','a kitchen')]},input),/must change/);
  assert.throws(()=>normalizeSourceEdits({edits:[edit('room','beach')]},{...input,composition:{...input.composition,basePrompt:'A mushroom in a room. No people.'}}),/inside another word/);
  assert.throws(()=>normalizeSourceEdits({edits:[edit('<lora:line:0.7>','')]},input),/protected/);
  assert.throws(()=>normalizeSourceEdits({edits:[edit('a kitchen','x'.repeat(5000))]}, {...input,composition:{...input.composition,basePrompt:'a kitchen '.repeat(8)}}),/16000.*no text was truncated/);
  assert.throws(()=>normalizeSourceEdits({edits:[edit('a kitchen','beach')]},{...input,composition:{...input.composition,overrides:[...input.composition.overrides,{category:'lighting',text:'Dusk.'}]}}),/omitted/);
});

test('source-aware material review checks obsolete clauses even when the replacement phrase is present',()=>{
  const input={language:'en',composition:{basePrompt:'A red bicycle in a kitchen with yellow wallpaper and a brass bell.',style:null,overrides:[{category:'environment',text:'An outdoor beach.'}]}};
  const candidate={positive:'A red bicycle in a kitchen with yellow wallpaper and a brass bell, against an outdoor beach.'};
  const output={environment:{covered:true,evidence:'an outdoor beach',conflicts:[{sourceEvidence:'in a kitchen with yellow wallpaper',candidateEvidence:'in a kitchen with yellow wallpaper'}]}};
  const result=normalizeMaterialReview(output,candidate,input);assert.equal(result.coverage[0].verified,false);assert.equal(result.sourceConflicts.length,1);assert.ok(result.issues.some(issue=>issue.kind==='conflict'&&issue.actionable===false));
  const unsupported=structuredClone(output);unsupported.environment.conflicts[0].candidateEvidence='a fabricated indoor wall';assert.equal(normalizeMaterialReview(unsupported,candidate,input).sourceConflicts.length,0);
  const messages=reviewMessages(input,candidate);assert.equal(JSON.parse(messages.at(-1).content).source,input.composition.basePrompt);assert.match(messages[0].content,/Merely appending/);assert.match(messages[0].content,/never rewrite/);
});
