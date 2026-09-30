import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createPromptsService} from '../backend/prompts.mjs';
import {createDraft,addDraftMaterial,composeDraftOutput,draftAiInput,removeDraftMaterial,normalizeDraftMaterials,toggleDraftMaterial,draftOutput,finalizeDraft,finalIsStale} from '../src/prompts-core.js';
import {MATERIAL_CATEGORIES,MATERIAL_CATALOG,materialIdentity,normalizeRandomizer,randomMaterials} from '../src/prompts-materials.js';

const material=(category,id,text)=>({id:`instance-${id}`,sourceId:id,sourceType:category,name:id,text,enabled:true,authoring_format:'natural'});
function smallCatalog(){return Object.fromEntries(MATERIAL_CATEGORIES.map(category=>[category,Array.from({length:category==='styles'?2:1},(_,index)=>({id:`${category}-${index}`,name:`${category} ${index}`,natural:[`${category} ${index}`],tags:[`${category} ${index}`],strengths:{blend:{natural:['blue'],tags:['blue']}}}))]));}

test('one base pack replaces previous style without rewriting subject; legacy sources remain retained disabled',()=>{
  const draft=createDraft({positive:'A fox beside a tree.'});
  addDraftMaterial(draft,material('styles','oil','A textured oil painting.'));
  addDraftMaterial(draft,material('styles','ink','A monochrome ink drawing.'));
  assert.equal(draft.materials.length,1);assert.equal(draft.materials[0].sourceId,'ink');
  assert.equal(draftOutput(draft).positive,'A fox beside a tree.');
  const legacy=normalizeDraftMaterials([material('styles','oil','A textured oil painting.'),material('styles','ink','A monochrome ink drawing.')]);
  assert.deepEqual(legacy.map(item=>item.enabled),[true,false]);
  draft.materials=legacy;toggleDraftMaterial(draft,legacy[1].id,true);
  assert.deepEqual(draft.materials.map(item=>item.enabled),[false,true]);
});

test('category refinements replace known style attributes, preserve original pack, and undo removal restores it',()=>{
  const draft=createDraft({positive:'A fox.'}),base='A delicate ink illustration, soft frontal lighting, a melancholy atmosphere, full-body framing.';
  addDraftMaterial(draft,material('styles','ink',base));
  addDraftMaterial(draft,material('lighting','rim','Strong rim lighting.'));
  addDraftMaterial(draft,material('mood','joy','A joyful atmosphere.'));
  const output=composeDraftOutput(draft);
  assert.match(output.positive,/delicate ink/);assert.doesNotMatch(output.positive,/frontal|melancholy/);assert.match(output.positive,/full-body/);
  assert.equal(output.composition.style.text,base,'AI receives the untouched complete style');
  assert.equal(output.composition.subject,'A fox.');
  removeDraftMaterial(draft,'instance-rim');removeDraftMaterial(draft,'instance-joy');
  assert.equal(composeDraftOutput(draft).positive,'A fox.\n'+base);
});

test('reference recipe remains a base; explicit pack and matching materials override only enabled attributes',()=>{
  const draft=createDraft({reference:{sources:[],fields:{subject:'A red fox',style:'A watercolor scene.',lighting:'Soft daylight.',environment:'A forest.',camera:'Eye-level view.'},enabled:{camera:false}}});
  assert.match(composeDraftOutput(draft).positive,/red fox.*watercolor/s);
  addDraftMaterial(draft,material('styles','ink','An ink drawing.'));
  addDraftMaterial(draft,material('environment','beach','An open beach.'));
  const output=composeDraftOutput(draft);
  assert.match(output.positive,/ink drawing/);assert.match(output.positive,/Soft daylight/);assert.match(output.positive,/beach/);
  assert.doesNotMatch(output.positive,/watercolor|forest|Eye-level/);
  assert.equal(draft.reference.fields.environment,'A forest.');
  finalizeDraft(draft,{text:'AI interpretation.'});
  assert.equal(finalIsStale(draft),false);draft.reference.fields.subject='A blue fox';assert.equal(finalIsStale(draft),true);
});

test('random exclusion visits every combination and reports actual exhaustion; locks preserve absent and disabled choices',()=>{
  const catalog=smallCatalog(),history=[];
  const first=randomMaterials({catalog,history,random:()=>0});history.push({materials:first,key:materialIdentity(first)});
  const second=randomMaterials({catalog,history,random:()=>0});history.push({materials:second,key:materialIdentity(second)});
  assert.notEqual(materialIdentity(first),materialIdentity(second));
  assert.throws(()=>randomMaterials({catalog,history,random:()=>0}),{code:'random_exhausted'});
  assert.doesNotThrow(()=>randomMaterials({catalog,history,excludePrevious:false,random:()=>0}));
  const off={...material('styles','local-style','User pack'),enabled:false};
  const locked=randomMaterials({catalog,current:[off],locks:['styles','action'],random:()=>0});
  assert.deepEqual(locked.find(item=>item.sourceType==='styles'),off);assert.equal(locked.some(item=>item.sourceType==='action'),false);
});

test('random identities ignore incidental instance IDs and order but include color strength',()=>{
  const one=material('styles','ink','Ink'),two={...material('colors','blue','Blue'),strength:'hint'};
  assert.equal(materialIdentity([one,two]),materialIdentity([{...two,id:'changed'},one]));
  assert.notEqual(materialIdentity([one,two]),materialIdentity([one,{...two,strength:'theme'}]));
});

test('random history validates full snapshots and survives restart and export/import',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'awiw-materials-'));let service=await createPromptsService({dataDir:dir});
  t.after(async()=>{service.close();await rm(dir,{recursive:true,force:true});});
  const call=async(method,route,body)=>(await service.handle({method,path:'/api/prompts/'+route,body})).data;
  const initial=await call('GET','state'),catalog=await call('GET','catalog');
  for(const category of MATERIAL_CATEGORIES)assert.ok(catalog[category].length);
  initial.state.draft=createDraft({positive:'My exact subject.'});
  const materials=randomMaterials({catalog,random:()=>0});
  initial.state.randomizer={locks:['styles'],excludePrevious:true,history:[{id:'combination-one',createdAt:new Date().toISOString(),materials,favorite:true}]};
  const saved=await call('PUT','state',initial);service.close();service=await createPromptsService({dataDir:dir});
  assert.deepEqual((await call('GET','state')).state.randomizer,saved.state.randomizer);
  const exported=await call('GET','export');assert.equal(exported.state.randomizer.history[0].favorite,true);
  assert.equal(draftOutput(saved.state.draft).positive,'My exact subject.');
  const invalid=await call('GET','state');invalid.state.randomizer.history[0].materials[0].text={};
  await assert.rejects(call('PUT','state',invalid),{statusCode:400});
  assert.deepEqual((await call('GET','state')).state.randomizer,saved.state.randomizer);
});

test('history ignores forged keys and rejects invalid dates, duplicate IDs and invalid categories',()=>{
  const entry={id:'one',createdAt:'2026-09-27T00:00:00.000Z',materials:[material('styles','ink','Ink')],key:'forged'};
  const result=normalizeRandomizer({history:[entry]},normalizeDraftMaterials);
  assert.equal(result.history[0].key,materialIdentity(entry.materials));
  assert.throws(()=>normalizeRandomizer({history:[entry,entry]},normalizeDraftMaterials),/history/);
  assert.throws(()=>normalizeRandomizer({history:[{...entry,createdAt:'no'}]},normalizeDraftMaterials),/history/);
  assert.throws(()=>normalizeRandomizer({history:[{...entry,materials:[material('unsupported','x','X')]}]},normalizeDraftMaterials),/material/);
});


test('ordinary drafts and disabled ingredients omit the remix envelope so cleanup stays strict',()=>{
  const draft=createDraft({positive:'A red fox jumps at dawn.'});
  assert.equal(Object.hasOwn(composeDraftOutput(draft),'composition'),false);
  addDraftMaterial(draft,material('styles','ink','An ink drawing.'));
  assert.ok(composeDraftOutput(draft).composition);
  toggleDraftMaterial(draft,'instance-ink',false);
  assert.equal(Object.hasOwn(composeDraftOutput(draft),'composition'),false);
  draft.reference={sources:[],fields:{subject:'ignored'},enabled:{subject:false}};
  assert.equal(Object.hasOwn(composeDraftOutput(draft),'composition'),false);
});

test('every catalogue choice produces a valid category override without replacing the source or other categories',()=>{
  const ids=new Set();
  for(const [category,items] of Object.entries(MATERIAL_CATALOG)){
    const draft=createDraft({positive:'A ceramic teapot.'});
    addDraftMaterial(draft,material('styles','retained-style','A hand-painted gouache illustration.'));
    for(const item of items){
      assert.ok(!ids.has(item.id),`Duplicate stable catalogue identity: ${item.id}`);ids.add(item.id);
      assert.equal(item.category,category);assert.ok(item.name.trim());assert.match(item.nameKo,/[가-힣]/);
      for(const format of ['natural','tags']){
        assert.ok(item[format].every(part=>typeof part==='string' && part.trim()));
        const choice={...material(category,item.id,item[format].join(format==='tags'?', ':'\n')),authoring_format:format};
        assert.equal(normalizeDraftMaterials([choice])[0].sourceId,item.id);
      }
      addDraftMaterial(draft,{...material(category,item.id,item.text),name:item.name});
      assert.equal(draft.materials.filter(value=>value.sourceType===category && value.enabled).length,1);
      assert.equal(draft.materials.find(value=>value.sourceType==='styles').sourceId,'retained-style');
      assert.equal(draftOutput(draft).positive,'A ceramic teapot.');
      const override=draftAiInput(draft).composition.overrides.find(value=>value.category===category);
      assert.deepEqual(override,{category,id:item.id,name:item.name,text:item.text});
    }
  }
});

test('expanded random pools visit each unlocked choice while preserving legacy locked snapshots and history',()=>{
  const catalog={...smallCatalog(),...MATERIAL_CATALOG},current=randomMaterials({catalog,random:()=>0});
  const forest=current.find(value=>value.sourceType==='environment');Object.assign(forest,{sourceId:'environment_forest',name:'My saved forest',text:'My edited woodland description.',enabled:false});
  const before=structuredClone(current),history=[];
  // Only camera changes: the other seven categories retain their exact saved
  // values, including disabled entries and user-edited text from older recipes.
  const locks=MATERIAL_CATEGORIES.filter(category=>category!=='camera'),seen=new Set();
  for(const ignored of catalog.camera){
    const choice=randomMaterials({catalog,current,locks,history,random:()=>0});
    const camera=choice.find(value=>value.sourceType==='camera');assert.ok(!seen.has(camera.sourceId));seen.add(camera.sourceId);
    assert.deepEqual(choice.filter(value=>value.sourceType!=='camera'),before.filter(value=>value.sourceType!=='camera'));
    history.push({id:`camera-${history.length}`,createdAt:'2026-09-27T00:00:00.000Z',materials:choice});
  }
  assert.deepEqual(seen,new Set(catalog.camera.map(item=>item.id)));
  assert.throws(()=>randomMaterials({catalog,current,locks,history,random:()=>0}),{code:'random_exhausted'});
  const restored=normalizeRandomizer({locks,history},normalizeDraftMaterials);
  assert.equal(restored.history[0].materials.find(value=>value.sourceType==='environment').text,'My edited woodland description.');
  assert.deepEqual(current,before,'Random selection must not rewrite the working snapshot');
});
