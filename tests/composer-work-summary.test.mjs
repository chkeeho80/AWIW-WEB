import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { describeSavedWork, savedWorkMatches } from '../src/composer-work-summary.js';
import { renderSavedWorkRow } from '../src/composer-workbar.js';
import { setLocale } from '../src/i18n.js';

test('saved descriptions use each saved snapshot and search beyond the visible excerpt',()=>{
  const image={title:'Untitled',snapshot:{draft:{recipeId:'flux3',width:1024,height:1024,prompt:'A ceramic studio in Seoul'}}};
  assert.match(describeSavedWork('image',image).summary,/ceramic studio/);
  assert.match(describeSavedWork('image',image).metadata,/1024 × 1024/);
  const edit={title:'Untitled',snapshot:{editorVisible:true,editor:{engine:'union',replacementPrompt:'소매를 파란색으로 바꿔줘'},draft:{prompt:'Old generation'}}};
  assert.equal(describeSavedWork('image',edit).summary,'소매를 파란색으로 바꿔줘');
  assert.ok(savedWorkMatches('image',edit,'파란색'));
  assert.ok(!savedWorkMatches('image',edit,'Old generation'));
  const song={title:'Song',snapshot:{draft:{recipeId:'ace-step-1.5',lyrics:'First line '.repeat(50)+'마지막 가사',maxDuration:120}}};
  assert.ok(describeSavedWork('music',song).summary.length<=150);
  assert.ok(savedWorkMatches('music',song,'마지막 가사'));
  assert.ok(savedWorkMatches('music',song,'ACE-Step'));
  assert.match(describeSavedWork('music',song).metadata,/120 s/);
});

test('radio and video descriptions retain authored content without inventing output state',()=>{
  const radio={snapshot:{premise:'',targetSeconds:45,draft:{model:'folder/tts.safetensors',lines:[{text:'문을 열어볼까?'},{text:'누가 있어요.'}]}}};
  assert.match(describeSavedWork('radio',radio).summary,/문을 열어볼까\? 누가 있어요/);
  const video={snapshot:{draft:{recipeId:'ltx23',prompt:'Walk across the bridge',frames:361,fps:24,width:768,height:512}}};
  assert.match(describeSavedWork('video',video).metadata,/LTX 2.3/);
  assert.match(describeSavedWork('video',video).metadata,/15 s/);
  assert.doesNotMatch(describeSavedWork('video',video).metadata,/Complete|Ready/);
});

test('wrapped and legacy image editors describe their actual editing engine and source, not the generation draft',()=>{
  for(const editor of [{engine:'native-inpaint',replacementPrompt:'파란 소매',source:{width:1024,height:1536}},{workspaceVersion:1,mode:'ai',ai:{engine:'native-inpaint',replacementPrompt:'파란 소매',source:{width:1024,height:1536}}}]){
    const description=describeSavedWork('image',{snapshot:{editorVisible:true,editor,draft:{recipeId:'krea2-turbo',width:1024,height:1024}}});
    assert.match(description.metadata,/Fun Union · 1024 × 1536/);assert.doesNotMatch(description.metadata,/krea2/);
    assert.equal(description.summary,'파란 소매');
  }
  const basic=describeSavedWork('image',{snapshot:{editorVisible:true,editor:{workspaceVersion:1,mode:'basic',basic:{source:{name:'Original photo'}}},draft:{recipeId:'krea2-turbo',width:1024,height:1024}}});
  assert.match(basic.metadata,/Basic editing/);assert.doesNotMatch(basic.metadata,/krea2|1024/);
});

test('localized saved row descriptions escape authored text and preserve existing open/delete actions',()=>{
  setLocale('ko');
  try{
    const description=describeSavedWork('prompt',{text:'<img src=x onerror=alert(1)>',authoring_format:'tags',savedView:'final'});
    assert.match(description.metadata,/태그 · 최종본/);
    const dom=new JSDOM(renderSavedWorkRow({id:'a',title:'제목',description,openAttributes:'data-open="a"',deleteAttributes:'data-delete="a"'}));
    assert.equal(dom.window.document.querySelector('[onerror]'),null);
    assert.match(dom.window.document.querySelector('[data-open]').textContent,/<img src=x/);
    assert.equal(dom.window.document.querySelector('[data-delete]').getAttribute('aria-label'),'제목 삭제');
    dom.window.close();
  }finally{setLocale('en');}
});
