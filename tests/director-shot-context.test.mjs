import test from 'node:test';
import assert from 'node:assert/strict';
import { directorShotMessages, directorShotsSchema } from '../backend/director-plan.mjs';

function fixture() {
  const references = ['opening','current','later'].map(id => ({ id, sourceId:'image-'+id, label:id, role:'character', description:'User notes for '+id }));
  const beats = references.map((ref, index) => ({ id:'beat-'+index, title:'Event '+index, description:'Complete local action '+index,
    cause:'Cause '+index, result:'Result '+index, characterIds:['cast-'+index], locationId:'place-'+index, referenceIds:[ref.id] }));
  const story = { title:'A connected film', synopsis:'One event leads to the next.', script:'The courier finds a letter, delivers it, then returns home.',
    bible:'Keep the red coat and blue bag.', endingPrompt:'The courier returns home and places the empty bag on the shelf.', beats,
    characters: beats.map((beat,index) => ({id:beat.characterIds[0],name:'Actor '+index,appearance:'Distinct appearance '+index,imagePrompt:'Material rendering details '.repeat(70),referenceIds:beat.referenceIds})),
    locations: beats.map((beat,index) => ({id:beat.locationId,name:'Place '+index,description:'Spatial detail '+index,imagePrompt:'Unneeded material lighting '.repeat(70),referenceIds:[]})),
    scenes: beats.map((beat,index) => ({id:'scene-'+index,title:beat.title,description:beat.description,shots:[{id:'shot-'+index,duration:10,beatId:beat.id}]})) };
  const project = { language:'English',style:'Naturalistic',references,referenceAnalysis:references.map(ref => ({referenceId:ref.id,sourceId:ref.sourceId,description:'Actual observed '+ref.id,subjects:['Visible subject '+ref.id],setting:'Studio',style:'Soft light',uncertainties:['Background uncertain'],sha256:'receipt-only',model:{id:'analyst'},analyzedAt:'receipt-only'})),videoSettings:{generateAudio:true} };
  const scene = {...story.scenes[1],scene:2,beat:beats[1]};
  const previous = {id:'shot-0',beatId:beats[0].id,duration:10,characterIds:beats[0].characterIds,locationId:beats[0].locationId,referenceIds:beats[0].referenceIds,
    startState:'The courier holds the sealed letter.',action:'She places the letter in her blue bag.',endState:'The bag contains the sealed letter.',prompt:'Duplicate motion prose '.repeat(100),dialogue:[],sound:{effects:'Bag zip closes.',ambience:'Quiet room.',music:''}};
  return {project,story,scene,previous};
}

test('shot context retains the approved narrative, current entities, observed anchors and previous completed state without material duplication',()=>{
  const f=fixture(),before=structuredClone(f),messages=directorShotMessages(f.project,f.story,f.scene,f.previous),data=JSON.parse(messages[1].content);
  assert.equal(data.screenplay,f.story.script);assert.equal(data.bible,f.story.bible);assert.equal(data.endingPrompt,f.story.endingPrompt);
  assert.deepEqual(data.currentScene.beat,f.scene.beat);assert.deepEqual(data.beats.map(beat=>[beat.id,beat.cause,beat.result]),f.story.beats.map(beat=>[beat.id,beat.cause,beat.result]));
  assert.equal(data.previousShot.endState,f.previous.endState);assert.deepEqual(data.previousShot.sound,f.previous.sound);
  assert.deepEqual(data.references.map(ref=>ref.id),f.project.references.map(ref=>ref.id));assert.equal(data.references[1].token,'<Reference current>');
  assert.deepEqual(data.referenceAnalysis.map(ref=>ref.referenceId),['opening','current']);assert.equal(data.referenceAnalysis[1].description,'Actual observed current');
  assert.equal(data.characters[1].appearance,'Distinct appearance 1');assert.equal(data.locations[1].description,'Spatial detail 1');
  assert.equal(messages[1].content.includes('Material rendering details'),false);assert.equal(messages[1].content.includes('Unneeded material lighting'),false);assert.equal(messages[1].content.includes('receipt-only'),false);
  assert.equal(data.previousShot.prompt,undefined);assert.deepEqual(f,before);
});

test('shot repair retains complete authored prompts and comments while legacy previous shots retain their only continuity prose',()=>{
  const f=fixture(),current={...f.previous,id:'shot-1',beatId:f.scene.beat.id,prompt:'Keep this COMPLETE prompt and its final detail.'},comments=[{id:'comment',text:'Let the letter remain sealed.'}];
  const previous={id:'old-shot',prompt:'The only previous state is here: the door closes.'};
  const data=JSON.parse(directorShotMessages(f.project,f.story,f.scene,previous,{currentShots:[current],comments,repair:'Preserve the sealed letter.'})[1].content);
  assert.deepEqual(data.currentShots,[current]);assert.deepEqual(data.comments,comments);assert.equal(data.previousShot.prompt,previous.prompt);assert.equal(data.correction,'Preserve the sealed letter.');
});

test('legacy unscoped scenes retain full relevant entity and reference evidence',()=>{
  const f=fixture(),story={...f.story,beats:undefined};delete f.scene.beat;
  const data=JSON.parse(directorShotMessages(f.project,story,f.scene,null)[1].content);
  assert.equal(data.referenceAnalysis.length,3);assert.equal(data.characters.filter(item=>item.appearance).length,3);assert.equal(data.locations.filter(item=>item.description).length,3);
  assert.deepEqual(data.storyScenes,f.story.scenes.map(({id,title,description})=>({id,title,description})));
});

test('one-shot calls retain the full beat allocation and finish its result only at the last allocated shot',()=>{
  const f=fixture(),beat=f.scene.beat,allocated=[{id:'shot-1a',duration:10,beatId:beat.id},{id:'shot-1b',duration:10,beatId:beat.id}];
  f.story.scenes[1].shots=allocated;
  const before=structuredClone(f),firstScene={...f.scene,shots:[allocated[0]]},lastScene={...f.scene,shots:[allocated[1]]};
  const first=JSON.parse(directorShotMessages(f.project,f.story,firstScene,f.previous)[1].content);
  assert.deepEqual(first.beatAllocation,{beatId:beat.id,shots:allocated.map(({id,duration})=>({id,duration}))});
  assert.deepEqual(first.requestedShots,[allocated[0]]);
  assert.deepEqual(first.requestedShotProgress,[{id:'shot-1a',beatId:beat.id,positionInBeat:1,shotsInBeat:2,lastInBeat:false,endpointRequirement:'intermediate-state'}]);
  assert.match(first.allocationInstruction,/beat result still incomplete/);
  assert.match(first.allocationInstruction,/do not fabricate extra events/);
  const previous={...f.previous,id:'shot-1a',beatId:beat.id,endState:'The courier begins opening the bag; the sealed letter remains inside.'};
  const last=JSON.parse(directorShotMessages(f.project,f.story,lastScene,previous)[1].content);
  assert.deepEqual(last.beatAllocation,first.beatAllocation);
  assert.deepEqual(last.requestedShotProgress,[{id:'shot-1b',beatId:beat.id,positionInBeat:2,shotsInBeat:2,lastInBeat:true,endpointRequirement:'complete-beat-result',requiredEndState:beat.result}]);
  assert.equal(last.previousShot.endState,previous.endState);assert.deepEqual(f,before);
});

test('generated repair keeps full beat allocations while ordinary authored revisions receive no automatic completion requirement',()=>{
  const f=fixture(),beat=f.scene.beat,first={...f.previous,id:'generated-1',beatId:beat.id,duration:10},last={...first,id:'generated-2'};
  const scene={...f.scene,shots:[{id:last.id,duration:last.duration,beatId:beat.id}]},comments=[{id:'repair',text:'Continue the remaining action without repeating the opening.'}];
  const options={currentShots:[last],comments,beatShots:[first,last]};
  const repaired=JSON.parse(directorShotMessages(f.project,f.story,scene,first,options)[1].content);
  assert.deepEqual(repaired.beatAllocation.shots,[{id:first.id,duration:10},{id:last.id,duration:10}]);
  assert.equal(repaired.requestedShotProgress[0].positionInBeat,2);assert.equal(repaired.requestedShotProgress[0].lastInBeat,true);
  assert.deepEqual(repaired.currentShots,[last]);assert.deepEqual(repaired.comments,comments);
  const authored=JSON.parse(directorShotMessages(f.project,f.story,scene,first,{currentShots:[last],comments})[1].content);
  assert.equal(authored.beatAllocation,undefined);assert.equal(authored.requestedShotProgress,undefined);assert.equal(authored.allocationInstruction,undefined);
  assert.deepEqual(authored.currentShots,[last]);
});

test('structured shot schema presents the current action and resulting ledger before derived prose while retaining the transport contract',()=>{
  const f=fixture();f.scene.beat.groupId='current-world';
  f.story.continuity={groups:[{id:'current-world',props:[{id:'letter'}]},{id:'later-world',props:[{id:'shelf'}]}]};
  const before=structuredClone(f),schema=directorShotsSchema(f.scene.shots,undefined,{story:f.story,noSpeech:true,supportsReferenceImages:true},f.project.references,{fixedDurations:true});
  const shot=schema.properties.shots.items,fields=shot.properties,order=Object.keys(fields);
  for(const prose of ['title','description','prompt']){
    assert.ok(order.indexOf('beatId')<order.indexOf(prose));
    assert.ok(order.indexOf('action')<order.indexOf(prose));
    assert.ok(order.indexOf('continuity')<order.indexOf(prose));
    assert.ok(order.indexOf('endState')<order.indexOf(prose));
  }
  assert.deepEqual(new Set(order),new Set(['id','title','description','prompt','duration','connection','beatId','startState','action','endState','characterIds','locationId','dialogue','sound','camera','continuity','referenceIds']));
  assert.deepEqual(new Set(shot.required),new Set(order.filter(key=>key!=='camera')));
  assert.deepEqual(fields.beatId.enum,[f.scene.beat.id]);assert.deepEqual(fields.continuity.properties.groupId.enum,['current-world']);
  assert.deepEqual(fields.continuity.properties.end.properties.props.items.properties.id.enum,['letter']);
  assert.match(fields.action.description,/current beat/);assert.match(fields.action.description,/previousShot\.action is already completed/);
  assert.match(fields.continuity.properties.end.description,/after this exact action/);assert.match(fields.continuity.properties.end.description,/physical custody/);
  assert.equal(fields.action.enum,undefined);assert.equal(fields.action.maxLength,1600);
  assert.equal(fields.startState.maxLength,160);assert.equal(fields.endState.maxLength,160);assert.equal(fields.prompt.maxLength,320);
  assert.equal(fields.dialogue.maxItems,0);assert.equal(fields.referenceIds.minItems,1);assert.equal(fields.duration.type,'number');assert.equal(fields.duration.minimum,undefined);
  assert.deepEqual(f,before);
});

test('creation and repair writers distinguish the completed preceding action from the current beat task',()=>{
  const f=fixture(),before=structuredClone(f),current={...f.previous,id:f.scene.shots[0].id,beatId:f.scene.beat.id},comments=[{id:'causal-repair',text:'Perform the current beat instead of repeating the preceding action.'}];
  for(const options of [{},{currentShots:[current],comments,beatShots:f.scene.shots}]){
    const data=JSON.parse(directorShotMessages(f.project,f.story,f.scene,f.previous,options)[1].content);
    assert.match(data.instruction,/previousShot\.action is already completed context/);
    assert.match(data.instruction,/action and resulting state from currentScene\.beat and its allocated position/);
    assert.deepEqual(data.currentScene.beat,f.scene.beat);assert.deepEqual(data.requestedShots,f.scene.shots);
    assert.equal(data.previousShot.action,f.previous.action);assert.equal(data.previousShot.beatId,f.previous.beatId);
    assert.equal(data.requestedShotProgress[0].requiredEndState,f.scene.beat.result);
  }
  assert.deepEqual(f,before);
});
