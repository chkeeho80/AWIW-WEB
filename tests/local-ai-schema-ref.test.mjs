import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {createLocalAiRuntime,validateLocalAiOutput} from '../backend/local-ai-runtime.mjs';
import {ensureDevelopmentDirectory,workspaceRoot} from '../tools/development-paths.mjs';

const record=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
const text={type:'string',minLength:1,maxLength:40,pattern:'^.*[A-Za-z]{3}.*$'};
const actor=({presence,cues,stationary=false,absent=false})=>record({
  presence:{type:'string',enum:presence},
  ...Object.fromEntries(['position','facing','travel','pose'].map(key=>[key,absent?{type:'string',enum:['']}:stationary&&key==='travel'?{type:'string',enum:['stationary']}:{...text}])),
  sourceCueId:{type:'string',enum:cues}
});
const initialActor={oneOf:[
  actor({presence:['in-scene','offscreen'],cues:['source-opening']}),
  actor({presence:['in-scene','offscreen'],cues:['source-later'],stationary:true}),
  actor({presence:['not-yet-entered'],cues:['source-opening','source-later','source-other-set'],absent:true})
]};
const opening={presence:'in-scene',position:'at the table',facing:'towards the door',travel:'stationary',pose:'standing',sourceCueId:'source-opening'};
const later={...opening,presence:'offscreen',sourceCueId:'source-later'};
const absent={presence:'not-yet-entered',position:'',facing:'',travel:'',pose:'',sourceCueId:'source-other-set'};
const castSchema=()=>({...record({initialActors:record(Object.fromEntries(Array.from({length:8},(_,i)=>['actor-'+i,{$ref:'#/$defs/initialActor'}])))}),$defs:{initialActor}});
const outputError=cause=>cause.code==='invalid-ai-output'&&cause.statusCode===422;
const schemaError=cause=>cause.code==='invalid-schema'&&cause.statusCode===400;
const deepFreeze=value=>{if(value&&typeof value==='object'){Object.freeze(value);for(const child of Object.values(value))deepFreeze(child);}return value;};

test('eight cast members share complete referenced oneOf records without expanding or mutating the schema',()=>{
  const schema=deepFreeze(castSchema()),value=deepFreeze({initialActors:Object.fromEntries(Array.from({length:8},(_,i)=>['actor-'+i,{...[opening,later,absent][i%3]}]))});
  const beforeSchema=JSON.stringify(schema),beforeValue=JSON.stringify(value);
  assert.strictEqual(validateLocalAiOutput(value,schema),value);
  assert.equal(JSON.stringify(schema),beforeSchema);assert.equal(JSON.stringify(value),beforeValue);
  assert.ok(JSON.stringify(schema).length<3500);
});

test('referenced actor branches enforce source enums, presence, all fields, length, pattern and unexpected keys',()=>{
  const schema=castSchema(),value={initialActors:Object.fromEntries(Array.from({length:8},(_,i)=>['actor-'+i,{...opening}]))};
  for(const change of [
    {sourceCueId:'unknown'}, {presence:'teleported'}, {sourceCueId:'source-later',travel:'walking'},
    {presence:'not-yet-entered',position:'at the table'}, {pose:'N/A'}, {position:'x'.repeat(41)}, {extra:true}
  ])assert.throws(()=>validateLocalAiOutput({...value,initialActors:{...value.initialActors,'actor-0':{...opening,...change}}},schema),outputError);
  const missing={...opening};delete missing.facing;
  assert.throws(()=>validateLocalAiOutput({...value,initialActors:{...value.initialActors,'actor-0':missing}},schema),outputError);
});

test('root definitions survive properties, arrays and oneOf recursion instead of using nested shadows',()=>{
  const schema={...record({checks:{type:'array',minItems:1,maxItems:3,items:{
    $defs:{entry:{type:'boolean'}},oneOf:[{$ref:'#/$defs/entry'},{type:'number',minimum:1,maximum:2}]
  }}}),$defs:{entry:{type:'string',minLength:2,maxLength:4,pattern:'^ok'}}};
  const value={checks:['okay',1.5]};assert.strictEqual(validateLocalAiOutput(value,schema),value);
  for(const checks of [['no'],[true],[3],[]])assert.throws(()=>validateLocalAiOutput({checks},schema),outputError);
});

test('referenced constraints intersect sibling constraints rather than overwriting either side',()=>{
  const textSchema={$defs:{short:{type:'string',minLength:2,maxLength:6,pattern:'^a',enum:['abc','abcd','abd']}},$ref:'#/$defs/short',maxLength:3,pattern:'c$',enum:['abc','abcd']};
  assert.equal(validateLocalAiOutput('abc',textSchema),'abc');
  for(const value of ['abcd','abd','bc',2])assert.throws(()=>validateLocalAiOutput(value,textSchema),outputError);
  const objectSchema={$defs:{row:record({first:{type:'string'},second:{type:'string',minLength:1}})},$ref:'#/$defs/row',
    type:'object',required:['second'],properties:{first:{type:'string',maxLength:2},second:{type:'string'}}};
  assert.deepEqual(validateLocalAiOutput({first:'ok',second:'yes'},objectSchema),{first:'ok',second:'yes'});
  for(const value of [{first:'long',second:'yes'},{first:'ok'},{first:'ok',second:''},{first:'ok',second:'yes',extra:1}])assert.throws(()=>validateLocalAiOutput(value,objectSchema),outputError);
  const arraySchema={$defs:{rows:{type:'array',minItems:1,items:{type:'integer',minimum:0}}},$ref:'#/$defs/rows',maxItems:2};
  assert.deepEqual(validateLocalAiOutput([1,2],arraySchema),[1,2]);
  for(const value of [[],[-1],[1,2,3]])assert.throws(()=>validateLocalAiOutput(value,arraySchema),outputError);
});

test('referenced unions still require exactly one branch and enforce oneOf siblings',()=>{
  const schema={$defs:{overlap:{oneOf:[{type:'number',minimum:0},{type:'integer',maximum:10}]}},$ref:'#/$defs/overlap',maximum:2};
  assert.equal(validateLocalAiOutput(1.5,schema),1.5);
  for(const value of [1,2.5,-0.5])assert.throws(()=>validateLocalAiOutput(value,schema),outputError);
  const sibling={$defs:{text:{type:'string'}},$ref:'#/$defs/text',oneOf:[{enum:['allowed']},{type:'number'}]};
  assert.equal(validateLocalAiOutput('allowed',sibling),'allowed');
  assert.throws(()=>validateLocalAiOutput('other',sibling),outputError);
});

test('only own flat root-local references resolve; malformed, missing and remote schemas fail closed',()=>{
  for(const ref of [undefined,null,1,'','#','#/properties/item','#/$defs/','#/$defs/item/nested','#/$defs/a~1b','https://example.test/schema#/$defs/item','file:///schema.json#/$defs/item']){
    assert.throws(()=>validateLocalAiOutput('ok',{$ref:ref,$defs:{item:{type:'string'}}}),schemaError);
  }
  for(const schema of [{$ref:'#/$defs/item'},{$ref:'#/$defs/item',$defs:[]},{$ref:'#/$defs/item',$defs:{item:null}},{$ref:'#/$defs/item',$defs:{}}])assert.throws(()=>validateLocalAiOutput('ok',schema),schemaError);
  const inheritedDefs=Object.create({item:{type:'string'}});
  assert.throws(()=>validateLocalAiOutput('ok',{$ref:'#/$defs/item',$defs:inheritedDefs}),schemaError);
  const inheritedRoot=Object.assign(Object.create({$defs:{item:{type:'string'}}}),{$ref:'#/$defs/item'});
  assert.throws(()=>validateLocalAiOutput('ok',inheritedRoot),schemaError);
  assert.throws(()=>validateLocalAiOutput('ok',{$ref:'#/$defs/constructor',$defs:{}}),schemaError);
});

test('schema validation rejects hidden bad references, reference chains and object cycles before value matching',()=>{
  const invalids=[
    {...record({optional:{$ref:'#/$defs/missing'}}),required:[],$defs:{}},
    {type:'array',items:{$ref:'remote.json'},$defs:{}},
    {oneOf:[{type:'string'},{$ref:'#/$defs/missing'}],$defs:{}},
    {$ref:'#/$defs/a',$defs:{a:{$ref:'#/$defs/b'},b:{type:'string'}}},
    {$ref:'#/$defs/a',$defs:{a:record({nested:{$ref:'#/$defs/b'}}),b:{type:'string'}}},
    {$ref:'#/$defs/a',$defs:{a:{$ref:'#/$defs/a'}}},
    {type:'string',$defs:{unused:{$ref:'#/$defs/unused'}}}
  ];
  for(const schema of invalids)assert.throws(()=>validateLocalAiOutput(schema.type==='array'?[]:schema.properties?{}:'ok',schema),schemaError);
  const cyclic={type:'object',properties:{}};cyclic.properties.child=cyclic;
  assert.throws(()=>validateLocalAiOutput({},cyclic),schemaError);
});

test('reference validation retains the caller location for precise nested output errors',()=>{
  const schema={...record({name:{$ref:'#/$defs/name'}}),$defs:{name:{type:'string',minLength:3,maxLength:5}}};
  assert.throws(()=>validateLocalAiOutput({name:'x'},schema,'$.review'),cause=>outputError(cause)&&cause.message.includes('$.review.name'));
});

test('generation rejects invalid refs before queue, model preflight, process launch or transport',async t=>{
  const parent=await ensureDevelopmentDirectory(workspaceRoot,'runs'),root=await fs.mkdtemp(path.join(parent,'awiw-schema-ref-'));
  const calls=[],models=['one','two'].map(id=>({id,name:id,family:id,context:8192}));
  const runtime=await createLocalAiRuntime({dataDir:path.join(root,'data'),runtimeRoot:path.join(root,'runtime'),
    catalog:{defaultModelIds:['one','two'],runtimes:{},models},
    fetchImpl:async()=>{calls.push('fetch');throw new Error('No transport expected.');},
    spawnProcess:()=>{calls.push('spawn');throw new Error('No process expected.');}
  });
  t.after(async()=>{await runtime.close();assert.ok(path.relative(parent,root).startsWith('awiw-schema-ref-'));await fs.rm(root,{recursive:true,force:true});});
  const beforeLoad=()=>{calls.push('beforeLoad');};
  const input={modelId:'one',messages:[{role:'user',content:'A complete structured response.'}],beforeLoad};
  for(const schema of [{$ref:'https://example.test/schema'},{$ref:'#/$defs/missing',$defs:{}},
    {$ref:'#/$defs/item',$defs:{item:{$ref:'#/$defs/item'}}}])await assert.rejects(runtime.generate({...input,schema}),schemaError);
  assert.deepEqual(calls,[]);assert.equal((await runtime.status()).queued,0);
  // A valid shared schema passes exactly as authored into normal admission;
  // this isolated fixture intentionally has no engine or installed models.
  const schema=deepFreeze({...record({text:{$ref:'#/$defs/text'}}),$defs:{text:{type:'string',minLength:1}}}),before=JSON.stringify(schema);
  await assert.rejects(runtime.generate({...input,schema}),{code:'local-ai-not-installed'});
  assert.deepEqual(calls,['beforeLoad']);assert.equal(JSON.stringify(schema),before);
});
