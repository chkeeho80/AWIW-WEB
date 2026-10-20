import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createMusicWritingAi } from '../src/music-writing-ai.js';
import { setLocale, t as translate } from '../src/i18n.js';
import '../src/locales/composer-music.js';

const tr = key => translate(`composerMusic.${key}`);
const esc = value => String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const json = value => new Response(JSON.stringify(value));
const materials = changes => ({theme:'',keyphrase:'',mood:'',viewpoint:'',progression:'',repetition:'',language:'en',locks:{},...changes});
const idea = (id='idea-1',changes={}) => ({id,status:'ready',approachId:'scene',title:'A quiet platform',summary:'A goodbye in one vivid moment.',style:'Acoustic pop, warm vocals, gentle guitar',lyrics:'[Verse]\nThe last train leaves the light behind\n\n[Chorus]\nLeave a light for me',materials:materials({theme:'A farewell on the platform',keyphrase:'Leave a light for me',mood:'wistful',viewpoint:'second',progression:'scene',repetition:'hook'}),...changes});
async function until(check){for(let i=0;i<150;i++){if(check())return;await pause(10);}assert.fail('Music AI panel did not settle');}

async function setup(context,{draft={},runtime={ready:true},initialRun=null,authorSource=''}={}){
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:4173',pretendToBeVisual:true}),globals={};
  for(const key of ['document','window','AbortController','DOMException','CustomEvent']){globals[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  setLocale('en');
  const f={dom,root:dom.window.document.querySelector('#root'),draft:{style:'',lyrics:'',materials:materials(),styleLocked:false,...draft},authorSource,runtime,current:initialRun,runs:initialRun?[initialRun]:[],calls:[],applied:[],undo:[],toasts:[],moves:[]};
  f.ai=createMusicWritingAi({escapeHtml:esc,getDraft:()=>structuredClone(f.draft),getAuthorSource:()=>f.authorSource,applyDraft:value=>{f.undo.push(structuredClone(f.draft));f.applied.push(value);Object.assign(f.draft,structuredClone(value));},undoDraft:()=>{f.draft=f.undo.pop();},canUndo:()=>f.undo.length>0,navigate:(...args)=>f.moves.push(args),toast:value=>f.toasts.push(value),pollMs:20,fetcher:async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined;f.calls.push({url,body});
    if(url==='/api/music/ai/status'){if(f.statusGate)await f.statusGate;return json({runtime:f.runtime,runs:f.runs,activeRun:['queued','running'].includes(f.current?.status)?f.current:null});}
    if(url==='/api/prompts/ai/status')return json({runtime:f.runtime,runs:[],activeRun:null});
    if(url==='/api/music/ai/runs'){
      if(f.rejectRequest)throw new TypeError('Local writing interrupted');
      f.current={id:`run-${f.runs.length+1}`,kind:body.kind,status:'queued',createdAt:'2026-09-30T10:00:00Z',input:body,...(body.sourceIdea?{sourceIdea:body.sourceIdea,totalStages:1}:{}),candidates:[]};f.runs=[f.current,...f.runs];const created=f.current;if(f.createGate)await f.createGate;return json(created);
    }
    if(url.endsWith('/cancel')){f.current={...f.current,status:'canceled'};f.runs=f.runs.map(run=>run.id===f.current.id?f.current:run);return json(f.current);}
    if(url.startsWith('/api/music/ai/runs/'))return json(f.runs.find(run=>url.endsWith('/'+run.id)));
    throw new Error('Unexpected AI request '+url);
  }});
  f.ai.mount(f.root);
  context.after(()=>{f.ai.unmount();dom.window.close();for(const [key,descriptor] of Object.entries(globals))if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];setLocale('en');});
  f.click=(action,value)=>{const button=[...f.root.querySelectorAll(`[data-cm-ai-action="${action}"]`)].find(node=>value===undefined||node.dataset.value===value);assert.ok(button,action);button.click();};
  f.finish=(candidates,status='complete')=>{const count=f.current.sourceIdea||f.current.kind==='refine'?1:3;f.current={...f.current,status,completedStages:count,totalStages:count,candidates};f.runs=f.runs.map(run=>run.id===f.current.id?f.current:run);};
  f.selectHistory=async id=>{await until(()=>f.root.querySelector('[data-cm-ai-history-select]'));const history=f.root.querySelector('[data-cm-ai-history-select]');history.value=id;history.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea]'));};
  await until(()=>!f.root.querySelector('[data-cm-ai-action=ideas]').disabled||!f.runtime.ready);
  return f;
}

test('song ideas work from a blank draft and only explicit application changes unlocked choices',async context=>{
  const f=await setup(context,{draft:{lyrics:'My manually written verse',style:'My piano sound',styleLocked:true,materials:materials({theme:'My fixed theme',locks:{theme:true}})}});
  f.click('ideas');await until(()=>f.calls.some(call=>call.body?.kind==='ideas'));
  const sent=f.calls.find(call=>call.body?.kind==='ideas').body;assert.equal(sent.styleLocked,true);assert.deepEqual(sent.materials.locks,{theme:true});
  assert.equal(f.root.querySelector('[data-cm-ai-action=ideas]').disabled,true);assert.equal(f.root.querySelector('[data-cm-ai-action=draft]').disabled,true);assert.equal(f.applied.length,0);
  f.finish([idea(),idea('idea-2',{approachId:'story'}),idea('idea-3',{approachId:'metaphor'})]);await until(()=>f.root.querySelectorAll('[data-cm-ai-action=apply-idea]').length===3);
  assert.equal(f.applied.length,0);assert.equal(f.root.querySelector('[data-cm-ai-action=apply-lyrics]'),null);assert.match(f.root.textContent,/My fixed theme|A farewell on the platform/);
  assert.equal(f.root.querySelectorAll('.cm-ai-approach').length,3);assert.match(f.root.textContent,/Leave a light for me/);
  f.click('apply-idea','idea-2');assert.equal(f.draft.lyrics,idea().lyrics);assert.equal(f.draft.style,'My piano sound');assert.equal(f.draft.materials.theme,'My fixed theme');assert.equal(f.draft.materials.keyphrase,'Leave a light for me');assert.deepEqual(f.draft.materials.locks,{theme:true});
  assert.equal(f.calls.filter(call=>call.body).length,1,'A complete idea applies without another writing request');assert.match(f.root.querySelector('[data-cm-ai-results]').textContent,/The last train leaves/);
  assert.ok(f.calls.every(call=>call.url.startsWith('/api/music/ai/')),'Ideas must not submit audio generation');
  f.click('undo');assert.equal(f.draft.materials.keyphrase,'');assert.equal(f.draft.lyrics,'My manually written verse');
});

test('blank ideas are enabled but unavailable local AI disables all AI generation actions',async context=>{
  const f=await setup(context);assert.equal(f.root.querySelector('[data-cm-ai-action=ideas]').disabled,false);assert.equal(f.root.querySelector('[data-cm-ai-action=refine]').disabled,true);
  assert.equal(f.root.querySelector('[data-cm-ai-action=setup]').disabled,false);
  f.runtime={ready:false};await until(()=>f.root.querySelector('[data-cm-ai-action=ideas]').disabled);assert.ok(f.root.querySelector('[data-cm-ai-action=setup]'));assert.equal(f.root.querySelector('[data-cm-ai-action=draft]').disabled,true);
  const direction=f.root.querySelector('[data-cm-ai-direction]');direction.value='Keep my song direction';direction.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.click('setup');await until(()=>f.dom.window.document.querySelector('[data-composer-ai-setup]'));
  assert.deepEqual(f.moves,[]);assert.equal(f.applied.length,0);assert.equal(f.root.querySelector('[data-cm-ai-direction]'),direction);assert.equal(direction.value,'Keep my song direction');
  assert.ok(f.dom.window.document.querySelector('[data-p-ai-dialog=settings]'));assert.equal(f.dom.window.document.querySelector('[data-p-ai-dialog=candidates]'),null);
});

test('old lyrics and default writing choices do not enable new lyric drafting without a current brief',async context=>{
  const f=await setup(context,{draft:{lyrics:'[Verse]\nAn old song',materials:materials({mood:'hopeful'})}});
  const draftButton=f.root.querySelector('[data-cm-ai-action=draft]');assert.equal(draftButton.disabled,true);assert.equal(draftButton.title,tr('aiNeedsBrief'));assert.equal(f.root.querySelector('[data-cm-ai-action=refine]').disabled,false);
  f.click('draft');assert.equal(f.calls.some(call=>call.body?.kind==='draft'),false);
  const direction=f.root.querySelector('[data-cm-ai-direction]');direction.value='A playful morning by the sea';direction.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));assert.equal(draftButton.disabled,false);
  f.click('draft');await until(()=>f.current);assert.equal(f.current.input.direction,'A playful morning by the sea');assert.equal(f.current.input.lyrics,'[Verse]\nAn old song','The retained source snapshot still protects later manual edits');
});

test('older ideas require confirmation and newly locked fields remain intact after confirmation',async context=>{
  const f=await setup(context,{draft:{style:'Old sound',lyrics:'Keep every word',materials:materials({theme:'Old theme'})}});f.click('ideas');await until(()=>f.current);
  f.finish([idea()]);await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea]'));
  f.draft.materials.keyphrase='My new hook';f.draft.materials.locks.keyphrase=true;f.draft.styleLocked=true;f.ai.syncDraft();
  f.click('apply-idea','idea-1');assert.equal(f.applied.length,0);assert.ok(f.root.querySelector('[data-cm-ai-action=confirm]'));assert.match(f.root.querySelector('.cm-ai-warning').textContent,new RegExp(tr('aiChangedIdea').replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  f.click('keep');assert.equal(f.applied.length,0);assert.equal(f.root.querySelector('[data-cm-ai-action=confirm]'),null);
  f.click('apply-idea','idea-1');f.click('confirm','idea-1');assert.equal(f.draft.materials.keyphrase,'My new hook');assert.equal(f.draft.style,'Old sound');assert.equal(f.draft.lyrics,idea().lyrics);assert.equal(f.draft.materials.theme,'A farewell on the platform');
});

test('lyric candidates show distinct directions and support lyrics-only use without changing style',async context=>{
  const f=await setup(context,{draft:{style:'Jazz',lyrics:'Old lyric'}});f.click('draft');await until(()=>f.current);
  f.finish(['scene','story','metaphor'].map((approachId,index)=>({...idea(`lyric-${index}`,{approachId}),lyrics:`[Verse]\nOriginal lyric ${index}`})));
  await until(()=>f.root.querySelectorAll('[data-cm-ai-action=apply]').length===3);
  assert.deepEqual([...f.root.querySelectorAll('.cm-ai-approach')].map(node=>node.textContent),['scene','story','metaphor'].map(id=>tr('aiApproach_'+id)));
  f.click('apply-lyrics','lyric-1');assert.equal(f.draft.lyrics,'[Verse]\nOriginal lyric 1');assert.equal(f.draft.style,'Jazz');
  f.click('undo');f.draft.styleLocked=true;f.ai.syncDraft();assert.equal(f.root.querySelector('[data-cm-ai-action=apply]'),null);f.click('apply-lyrics','lyric-0');assert.equal(f.applied.length,1);f.click('confirm','lyric-0');assert.equal(f.draft.style,'Jazz');assert.equal(f.draft.lyrics,'[Verse]\nOriginal lyric 0');
});

test('ideas history distinguishes request kind and polling preserves preview and direction editing',async context=>{
  const f=await setup(context);f.click('ideas');await until(()=>f.current);f.finish([idea(),idea('idea-2')]);await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea]'));
  const history=f.root.querySelector('[data-cm-ai-history-select]');assert.match(history.options[1].textContent,new RegExp(tr('aiIdeas')));
  const details=f.root.querySelector('details');details.open=true;const direction=f.root.querySelector('[data-cm-ai-direction]');direction.value='Keep it gentle';direction.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));direction.focus();direction.setSelectionRange(3,7);
  f.draft.materials.mood='hopeful';f.ai.syncDraft();assert.equal(f.root.querySelector('details').open,true);assert.equal(f.root.querySelector('[data-cm-ai-direction]'),direction);assert.equal(direction.selectionStart,3);assert.equal(direction.selectionEnd,7);assert.equal(f.root.ownerDocument.activeElement,direction);
});

test('errors and cancellation retain the manual draft and return actions to a usable state',async context=>{
  const f=await setup(context,{draft:{style:'My sound',lyrics:'My words'}});f.rejectRequest=true;f.click('ideas');await until(()=>f.root.querySelector('[data-cm-ai-error]').textContent.includes('Local writing interrupted'));
  await until(()=>!f.ai.isBusy());
  assert.equal(f.root.querySelector('[data-cm-ai-action=ideas]').disabled,false);assert.equal(f.draft.lyrics,'My words');assert.equal(f.applied.length,0);
  f.rejectRequest=false;f.click('ideas');await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));f.click('cancel',f.current.id);await until(()=>!f.root.querySelector('[data-cm-ai-action=ideas]').disabled);assert.equal(f.current.status,'canceled');assert.equal(f.draft.style,'My sound');assert.equal(f.draft.lyrics,'My words');
});

test('idea previews escape materials, style and lyrics and apply the full bundle through one action',async context=>{
  const draft={style:'',lyrics:'',materials:materials()},run={id:'old-ideas',kind:'ideas',status:'complete',createdAt:'2026-09-29T10:00:00Z',input:draft,candidates:[idea('unsafe',{title:'<script>bad</script>',style:'<img src=x>',lyrics:'[Verse]\n<svg onload=bad>',materials:materials({theme:'<b>unsafe</b>',keyphrase:'<svg onload=bad>'})})]};
  const f=await setup(context,{initialRun:run});const history=f.root.querySelector('[data-cm-ai-history-select]');history.value=run.id;history.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea]'));
  assert.equal(f.root.querySelector('script,img,svg'),null);assert.match(f.root.querySelector('[data-cm-ai-results]').innerHTML,/&lt;script&gt;/);assert.match(f.root.textContent,/<b>unsafe<\/b>/);assert.equal(f.root.querySelector('[data-cm-ai-action=apply-lyrics]'),null);
});

const legacyRun = draft => ({id:'legacy-ideas',kind:'ideas',status:'complete',createdAt:'2026-09-29T10:00:00Z',input:structuredClone(draft),candidates:[idea('legacy-idea',{lyrics:'',materials:materials({theme:'An old Korean idea',keyphrase:'A distant light',language:'ko'})})]});
const legacyDraft = () => ({style:'My piano arrangement',lyrics:'[Verse]\nMy manual writing',materials:materials({theme:'Keep my theme',language:'en',locks:{theme:true}}),styleLocked:true});
const completedLegacy = () => idea('written-idea',{lyrics:'[Verse]\nA distant light across the bay\n\n[Chorus]\nI leave my lantern here',materials:materials({theme:'Keep my theme',keyphrase:'A distant light',mood:'hopeful',viewpoint:'first',progression:'journey',repetition:'hook',language:'en'})});

test('a legacy idea writes once from the current snapshot and applies lyrics and effective materials atomically',async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');
  assert.match(f.root.textContent,/This older idea has no lyrics/);f.click('apply-idea','legacy-idea');f.click('apply-idea','legacy-idea');
  await until(()=>f.calls.some(call=>call.body?.sourceIdea));const submissions=f.calls.filter(call=>call.body?.sourceIdea);
  assert.equal(submissions.length,1);assert.equal(submissions[0].body.kind,'draft');assert.deepEqual(submissions[0].body.sourceIdea,{runId:'legacy-ideas',candidateId:'legacy-idea'});assert.equal(submissions[0].body.lyrics,draft.lyrics);assert.equal(submissions[0].body.materials.language,'en');assert.equal(submissions[0].body.styleLocked,true);
  assert.deepEqual(f.draft,draft);await until(()=>f.root.textContent.includes('Writing the selected idea'));await until(()=>f.root.querySelector('[data-cm-ai-history-select]').textContent.includes('Lyrics for selected idea'));
  f.finish([completedLegacy()]);await until(()=>f.applied.length===1);
  assert.equal(f.draft.lyrics,completedLegacy().lyrics);assert.equal(f.draft.materials.language,'en','Apply the effective writing language, not the original historical idea language');assert.equal(f.draft.materials.keyphrase,'A distant light');assert.equal(f.draft.materials.theme,'Keep my theme');assert.equal(f.draft.style,draft.style);
  assert.equal(f.calls.filter(call=>call.body?.sourceIdea).length,1);f.click('undo');assert.deepEqual(f.draft,draft);
});

test('editing during legacy writing requires explicit replacement even if the user restores the original words',async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');f.click('apply-idea','legacy-idea');await until(()=>f.current.sourceIdea);
  f.draft.lyrics='A newer manual line';f.ai.syncDraft();f.draft.lyrics=draft.lyrics;f.ai.syncDraft();f.finish([completedLegacy()]);
  await until(()=>f.root.querySelector('[data-cm-ai-action=confirm]'));assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);
  f.click('confirm','written-idea');assert.equal(f.applied.length,1);assert.equal(f.draft.lyrics,completedLegacy().lyrics);assert.equal(f.calls.filter(call=>call.body?.sourceIdea).length,1);
});

for(const status of ['failed','canceled','interrupted'])test(`a ${status} legacy run keeps the current draft even when it contains a ready candidate`,async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');f.click('apply-idea','legacy-idea');await until(()=>f.current.sourceIdea);
  f.finish([completedLegacy()],status);await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea][data-value=written-idea]'));
  assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);assert.equal(f.root.querySelector('[data-cm-ai-action=confirm]'),null);
});

test('canceling a legacy follow-up leaves the draft intact and ends automatic application',async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');f.click('apply-idea','legacy-idea');await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));
  f.current={...f.current,candidates:[completedLegacy()]};f.runs=f.runs.map(run=>run.id===f.current.id?f.current:run);f.click('cancel',f.current.id);
  await until(()=>!f.root.querySelector('[data-cm-ai-action=ideas]').disabled);assert.equal(f.current.status,'canceled');assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);
});

test('a historical legacy idea cannot start writing while local AI is unavailable',async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,runtime:{ready:false},initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');
  assert.equal(f.root.querySelector('[data-cm-ai-action=apply-idea]').disabled,true);f.click('apply-idea','legacy-idea');assert.equal(f.calls.some(call=>call.body?.sourceIdea),false);assert.deepEqual(f.draft,draft);
});

test('history selection while the legacy POST is pending revokes automatic apply; its saved result remains manually usable',async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');let release;f.createGate=new Promise(resolve=>{release=resolve;});
  f.click('apply-idea','legacy-idea');await until(()=>f.current.sourceIdea);const followupId=f.current.id;
  await f.selectHistory('legacy-ideas');release();await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));f.finish([completedLegacy()]);await until(()=>!f.root.querySelector('[data-cm-ai-action=cancel]'));
  assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);
  await f.selectHistory(followupId);await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea][data-value=written-idea]'));f.click('apply-idea','written-idea');assert.equal(f.draft.lyrics,completedLegacy().lyrics);assert.equal(f.draft.materials.language,'en');assert.equal(f.calls.filter(call=>call.body?.sourceIdea).length,1);
});

test('editing then reverting before the legacy POST resolves still requires explicit application',async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');let release;f.createGate=new Promise(resolve=>{release=resolve;});
  f.click('apply-idea','legacy-idea');await until(()=>f.current.sourceIdea);f.draft.lyrics='Writing during submission';f.ai.syncDraft();f.draft.lyrics=draft.lyrics;f.ai.syncDraft();release();await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));f.finish([completedLegacy()]);
  await until(()=>f.root.querySelector('[data-cm-ai-action=confirm]'));assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);f.click('keep');assert.equal(f.applied.length,0);
});

test('undo while the legacy POST is pending revokes automatic apply even when it restores equal draft content',async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');let release;f.createGate=new Promise(resolve=>{release=resolve;});
  f.undo.push(structuredClone(draft));f.ai.syncDraft();f.click('apply-idea','legacy-idea');await until(()=>f.current.sourceIdea);f.click('undo');release();await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));f.finish([completedLegacy()]);await until(()=>!f.root.querySelector('[data-cm-ai-action=cancel]'));
  assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);
});

test('a legacy follow-up request failure preserves the complete manual draft and allows trying again',async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');
  let releaseStatus;f.statusGate=new Promise(resolve=>{releaseStatus=resolve;});context.after(()=>releaseStatus());
  const previousStatusReads=f.calls.filter(call=>call.url==='/api/music/ai/status').length;
  f.rejectRequest=true;f.click('apply-idea','legacy-idea');
  await until(()=>f.root.querySelector('[data-cm-ai-error]').textContent.includes('Local writing interrupted'));
  await until(()=>f.calls.filter(call=>call.url==='/api/music/ai/status').length>previousStatusReads);
  assert.equal(f.ai.snapshot().uncertain,true,'A transport failure must be reconciled before retrying a possibly accepted POST.');
  assert.equal(f.root.querySelector('[data-cm-ai-action=apply-idea]').disabled,true);
  assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);
  f.statusGate=null;releaseStatus();await until(()=>!f.ai.isBusy());
  assert.equal(f.ai.snapshot().uncertain,false);assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);assert.equal(f.root.querySelector('[data-cm-ai-action=apply-idea]').disabled,false);
  f.rejectRequest=false;f.click('apply-idea','legacy-idea');await until(()=>f.current.sourceIdea);f.finish([completedLegacy()]);await until(()=>f.applied.length===1);
});

test('unmounting during a legacy follow-up leaves completion for manual application after remount',async context=>{
  const draft=legacyDraft(),f=await setup(context,{draft,initialRun:legacyRun(draft)});await f.selectHistory('legacy-ideas');f.click('apply-idea','legacy-idea');await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));
  f.ai.unmount();f.finish([completedLegacy()]);f.ai.mount(f.root);await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea][data-value=written-idea]'));
  assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);f.click('apply-idea','written-idea');assert.equal(f.draft.lyrics,completedLegacy().lyrics);f.click('undo');assert.deepEqual(f.draft,draft);
});

for(const kind of ['ideas','draft','refine'])test(`a current ${kind} result protects raw author edits even when its effective source is unchanged`,async context=>{
  const draft={style:'Jazz with female lead vocals',lyrics:'[Verse]\nManual words'},f=await setup(context,{draft,authorSource:'Jazz with male lead vocals'});
  f.click(kind);await until(()=>f.current);f.finish([idea()]);await until(()=>f.root.querySelector(`[data-cm-ai-action=${kind==='ideas'?'apply-idea':'apply'}]`));
  const sent=f.calls.find(call=>call.body?.kind===kind).body;
  assert.deepEqual(Object.keys(sent).sort(),['direction','kind','lyrics','materials','style','styleLocked'].sort(),'Raw editor content is local, never added to the service request');
  f.authorSource='Jazz with female lead vocals';f.ai.syncDraft();assert.equal(f.draft.style,draft.style);assert.ok(f.root.textContent.includes(tr('aiOlderSource')));
  f.click(kind==='ideas'?'apply-idea':'apply','idea-1');assert.equal(f.applied.length,0);assert.ok(f.root.querySelector('[data-cm-ai-action=confirm]'));
  f.click('confirm','idea-1');assert.equal(f.applied.length,1);assert.equal(f.draft.lyrics,idea().lyrics);
});

test('a locally created source treats newline representation changes as equal',async context=>{
  const f=await setup(context,{draft:{style:'Jazz'},authorSource:'Jazz\r\nwith female vocals'});f.click('ideas');await until(()=>f.current);f.finish([idea()]);await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea]'));
  f.authorSource='Jazz\nwith female vocals';f.ai.syncDraft();assert.equal(f.root.textContent.includes(tr('aiOlderSource')),false);f.click('apply-idea','idea-1');assert.equal(f.applied.length,1);assert.equal(f.root.querySelector('[data-cm-ai-action=confirm]'),null);
});

test('older stored requests have no inferred raw editor baseline',async context=>{
  const draft={style:'Jazz with female vocals',lyrics:'',materials:materials(),styleLocked:false},run={id:'stored-request',kind:'ideas',status:'complete',createdAt:'2026-09-29T10:00:00Z',input:structuredClone(draft),candidates:[idea()]};
  const f=await setup(context,{draft,initialRun:run,authorSource:'Jazz with male vocals'});await f.selectHistory(run.id);f.authorSource='Jazz with female vocals';f.ai.syncDraft();
  assert.equal(f.root.textContent.includes(tr('aiOlderSource')),false);f.click('apply-idea','idea-1');assert.equal(f.applied.length,1);assert.equal(f.root.querySelector('[data-cm-ai-action=confirm]'),null);
});

for(const duringSubmission of [false,true])test(`raw author editing during legacy ${duringSubmission?'submission':'generation'} prevents automatic application without changing the compiled style`,async context=>{
  const draft=legacyDraft(),originalSource='Piano with male vocals',f=await setup(context,{draft,initialRun:legacyRun(draft),authorSource:originalSource});await f.selectHistory('legacy-ideas');let release;
  if(duringSubmission)f.createGate=new Promise(resolve=>{release=resolve;});
  f.click('apply-idea','legacy-idea');await until(()=>f.current.sourceIdea);f.authorSource='Piano with female vocals';f.ai.syncDraft();
  if(duringSubmission){f.authorSource=originalSource;f.ai.syncDraft();release();}
  await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));f.finish([completedLegacy()]);await until(()=>f.root.querySelector('[data-cm-ai-action=confirm]'));
  assert.equal(f.applied.length,0);assert.deepEqual(f.draft,draft);assert.equal(f.calls.filter(call=>call.body?.sourceIdea).length,1);f.click('confirm','written-idea');assert.equal(f.applied.length,1);assert.equal(f.draft.lyrics,completedLegacy().lyrics);
});

test('a result observed before its creation POST resolves cannot replace changed raw writing',async context=>{
  const f=await setup(context,{draft:{style:'Jazz with female vocals'},authorSource:'Jazz with male vocals'});let release;f.createGate=new Promise(resolve=>{release=resolve;});
  f.click('ideas');await until(()=>f.current);await until(()=>f.root.querySelector('[data-cm-ai-action=cancel]'));
  f.authorSource='Jazz with female vocals';f.ai.syncDraft();f.finish([idea()]);await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea]'));
  assert.equal(f.root.querySelector('[data-cm-ai-action=apply-idea]').disabled,true);f.click('apply-idea','idea-1');assert.equal(f.applied.length,0);release();await until(()=>!f.root.querySelector('[data-cm-ai-action=ideas]').disabled);
  f.click('apply-idea','idea-1');assert.equal(f.applied.length,0);assert.ok(f.root.querySelector('[data-cm-ai-action=confirm]'));f.click('confirm','idea-1');assert.equal(f.applied.length,1);
});

test('restoring another Music work clears candidates and ignores globally active requests until its own request IDs are restored',async context=>{
  const f=await setup(context,{draft:{style:'Piano song'}});f.click('ideas');await until(()=>f.current);assert.equal(f.ai.isBusy(),true);f.finish([idea()]);await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea]'));const previous=f.ai.snapshot();assert.deepEqual(previous.runIds,['run-1']);
  const direction=f.root.querySelector('[data-cm-ai-direction]');direction.value='The second song';direction.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));const settings=f.ai.snapshot();assert.equal(settings.direction,'The second song');
  f.ai.restore({direction:'A clean work',runIds:[],selectedRunId:''});await until(()=>!f.root.querySelector('[data-cm-ai-action=ideas]').disabled);assert.equal(f.root.querySelector('[data-cm-ai-action=apply-idea]'),null);assert.equal(f.root.querySelector('[data-cm-ai-history-select]'),null);assert.equal(f.root.querySelector('[data-cm-ai-direction]').value,'A clean work');
  f.current={id:'other-work',kind:'ideas',status:'running',input:{style:'A different song'},candidates:[]};f.runs=[f.current,...f.runs];await pause(50);assert.equal(f.ai.isBusy(),false);assert.equal(f.root.querySelector('[data-cm-ai-action=cancel]'),null);assert.equal(f.ai.snapshot().runIds.length,0);
  f.ai.restore(previous);await until(()=>f.root.querySelector('[data-cm-ai-action=apply-idea]'));assert.equal(f.root.querySelector('[data-cm-ai-history-select]').value,'run-1');assert.equal(f.root.querySelector('[data-cm-ai-direction]').value,previous.direction);assert.equal(f.applied.length,0);
});
