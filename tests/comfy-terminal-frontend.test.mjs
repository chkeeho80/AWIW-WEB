import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyTerminal } from '../src/comfy-terminal.js';

const settle = async () => { for (let index = 0; index < 6; index++) await new Promise(resolve => setImmediate(resolve)); };
const deferred = () => { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; };
class Element {
  constructor(selector) { this.selector = selector; this.value = ''; this.dataset = {}; this.textContent = ''; this.innerHTML = ''; this.disabled = false; this.hidden = false; this.open = false; this.scrollTop = 0; this.scrollHeight = 500; this.clientHeight = 100; this.checked = true; }
  matches(selector) { return selector.split(',').some(part => { if (part.trim() === this.selector) return true; const match = part.trim().match(/^\[data-([a-z-]+)(?:="([^"]*)")?\]$/); if (!match) return false; const key = match[1].replace(/-([a-z])/g, (_, character) => character.toUpperCase()); return key in this.dataset && (match[2] === undefined || this.dataset[key] === match[2]); }); }
  closest(selector) { for (let node = this; node; node = node.parent) if (node.matches(selector)) return node; return null; }
  contains(target) { for (let node = target; node; node = node.parent) if (node === this) return true; return false; }
  setAttribute(name, value) { this[name] = value; }
  focus() { this.focused = true; if (globalThis.document) globalThis.document.activeElement = this; }
}
class Host {
  listeners = new Map(); nodes = new Map(); markup = '';
  set innerHTML(value) { this.markup = value; this.nodes.clear(); }
  get innerHTML() { return this.markup; }
  querySelector(selector) { if (!this.nodes.has(selector)) { const node = new Element(selector), attribute = selector.slice(1, -1), tag = this.markup.match(/<[^>]+>/g)?.find(value => value.includes(attribute)); if (tag) { node.hidden = /\shidden(?:\s|>)/.test(tag); const expanded = tag.match(/aria-expanded="([^"]+)"/); if (expanded) node.setAttribute('aria-expanded', expanded[1]); } this.nodes.set(selector, node); } return this.nodes.get(selector); }
  addEventListener(name, handler, { signal } = {}) { const handlers = this.listeners.get(name) || new Set(); handlers.add(handler); this.listeners.set(name, handlers); signal?.addEventListener('abort', () => handlers.delete(handler), { once: true }); }
  async fire(name, target, extras = {}) { await Promise.all([...(this.listeners.get(name) || [])].map(handler => handler({ target, preventDefault() {}, ...extras }))); }
  async click(action) { const target = this.querySelector(`[data-terminal-action="${action}"]`); target.dataset = { terminalAction: action }; await this.fire('click', target); }
  async change(selector, value) { const target = this.querySelector(selector); target.value = value; await this.fire('change', target); }
}
function data({ status = 'ready', output = 'initial\n', id = 'session-a', history = ['echo one', 'echo two'], delta = false, start = 0, end = start + output.length } = {}) {
  const session = { id, title: id, status, cwd: '/fixture/ComfyUI', history, canCommand: status === 'ready', canInput: status === 'running', canInterrupt: status === 'running', canEnd: status !== 'ended', output, outputStart: start, outputEnd: end, retainedFrom: 0, outputIsDelta: delta };
  return { session, sessions: [{ ...session, output: undefined }], removedSessions: [], savedCommands: [{ id: 'saved', name: 'Saved diagnostic', command: 'echo saved' }], capabilities: { shell: 'cmd.exe', transcriptLimit: 131072 } };
}
function fixture(t, handler) {
  const originalInterval = globalThis.setInterval, originalClear = globalThis.clearInterval, originalDocument = globalThis.document, originalNow = Date.now, calls = [], notifications = [], classes = new Set(), timers = [], events = new Map();let now=originalNow();
  const document = { hidden:false, addEventListener(name,handler,{signal}={}) { events.set(name,handler);signal?.addEventListener('abort',()=>events.delete(name),{once:true}); }, body: { classList: { add: (...names) => names.forEach(name => classes.add(name)), remove: (...names) => names.forEach(name => classes.delete(name)), contains: name => classes.has(name), toggle(name, force = !classes.has(name)) { force ? classes.add(name) : classes.delete(name); return force; } } } };
  globalThis.document = document;
  globalThis.setInterval = (callback,delay) => {timers.push({callback,delay});return timers.length;}; globalThis.clearInterval = () => {};Date.now=()=>now;
  const api = async (path, body) => { calls.push({ path, body }); return handler(path, body); };
  const ui = createComfyTerminal({ api,toast:(message,options)=>notifications.push({message,...options}) }), host = new Host();
  t.after(() => { ui.unmount(); globalThis.setInterval = originalInterval; globalThis.clearInterval = originalClear; Date.now=originalNow;if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument; });
  return { ui, host, calls, notifications, document, timers, advance:ms=>{now+=ms;}, visibility:hidden=>{document.hidden=hidden;events.get('visibilitychange')?.();} };
}

test('transcript copy waits for confirmed clipboard completion without issuing a terminal request', async t => {
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator'),pending=deferred();let copied;
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:value=>{copied=value;return pending.promise;}}}});
  t.after(()=>original?Object.defineProperty(globalThis,'navigator',original):delete globalThis.navigator);
  const f=fixture(t,()=>data());f.ui.mount(f.host,{environmentId:'a'});await settle();
  const count=f.calls.length,copy=f.host.click('copy');await settle();
  assert.equal(copied,'initial\n');assert.deepEqual(f.notifications,[]);
  pending.resolve();await copy;await settle();assert.deepEqual(f.notifications,[{message:'Transcript copied.',kind:'success'}]);assert.equal(f.calls.length,count);
});

test('transcript clipboard rejection preserves the output and its inline error with an error notification', async t => {
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async()=>{throw new Error('Clipboard permission denied');}}}});
  t.after(()=>original?Object.defineProperty(globalThis,'navigator',original):delete globalThis.navigator);
  const f=fixture(t,()=>data());f.ui.mount(f.host,{environmentId:'a'});await settle();
  await f.host.click('copy');await settle();
  assert.deepEqual(f.notifications,[{message:'Clipboard permission denied',kind:'error'}]);
  assert.equal(f.host.querySelector('[data-terminal-error]').textContent,'Clipboard permission denied');
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'initial\n');
});

test('polling appends transcript deltas without replacing input; history navigation restores the unsent draft', async t => {
  let count = 0;
  const f = fixture(t, () => ++count === 1 ? data() : data({ output: 'more\n', delta: true, start: 8 }));
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  const input = f.host.querySelector('[data-terminal-command]'); input.value = 'unsent draft';
  await f.ui.refresh();
  assert.equal(input.value, 'unsent draft'); assert.equal(f.host.querySelector('[data-terminal-output]').textContent, 'initial\nmore\n');
  assert.match(f.calls[1].path, /after=8/);
  await f.host.fire('keydown', input, { key: 'ArrowUp' }); assert.equal(input.value, 'echo two');
  await f.host.fire('keydown', input, { key: 'ArrowUp' }); assert.equal(input.value, 'echo one');
  await f.host.fire('keydown', input, { key: 'ArrowDown' }); await f.host.fire('keydown', input, { key: 'ArrowDown' }); assert.equal(input.value, 'unsent draft');
  assert.doesNotMatch(f.host.querySelector('[data-terminal-notice]').textContent, /trimmed/, 'incremental cursor is not an indication that output was trimmed');
});

test('templates and saved commands only fill input; running commands receive stdin rather than a second command', async t => {
  let current = data();
  const f = fixture(t, (path, body) => body ? data() : current);
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  await f.host.change('[data-terminal-template]', 'python');
  const input = f.host.querySelector('[data-terminal-command]'); assert.equal(input.value, '"%AWIW_PYTHON%" --version');
  assert.equal(f.calls.filter(call => call.body).length, 0);
  const saved = new Element('saved'); saved.dataset = { terminalUse: 'saved' }; await f.host.fire('click', saved); assert.equal(input.value, 'echo saved');
  assert.equal(f.calls.filter(call => call.body).length, 0);
  current = data({ status: 'running' }); await f.ui.refresh(); input.value = 'interactive answer';
  await f.host.fire('submit', new Element('[data-terminal-form]'));
  assert.deepEqual(f.calls.at(-1).body, { action: 'input', sessionId: 'session-a', text: 'interactive answer' });
  assert.equal(input.value, '');
  assert.equal(f.host.querySelector('[data-terminal-input-label]').textContent, 'Command');
});

test('late environment and pre-action polling responses cannot replace the current session or revive an ended one', async t => {
  const oldEnvironment = deferred(), latePoll = deferred(); let requestsA = 0;
  const f = fixture(t, (path, body) => {
    if (path.includes('/a/')) return oldEnvironment.promise;
    if (body?.action === 'end') return data({ id: 'session-b', status: 'ended', output: 'ended transcript' });
    requestsA++; return requestsA === 1 ? data({ id: 'session-b', output: 'current transcript' }) : latePoll.promise;
  });
  f.ui.mount(f.host, { environmentId: 'a' });
  f.ui.mount(f.host, { environmentId: 'b' }); await settle();
  oldEnvironment.resolve(data({ output: 'stale environment' })); await settle();
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent, 'current transcript');
  const poll = f.ui.refresh(); await f.host.click('end');
  latePoll.resolve(data({ id: 'session-b', status: 'running', output: 'stale running' })); await poll;
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent, 'ended transcript');
  assert.equal(f.host.querySelector('[data-terminal-status]').textContent, 'Ended');
  f.ui.unmount(); assert.equal(f.calls.filter(call => call.body?.action === 'end').length, 1, 'leaving the page must not terminate an owned shell');
});

test('failed command submissions preserve typed text and show the error without replacing the transcript', async t => {
  const f = fixture(t, (path, body) => { if (body) throw new Error('An installation update is running.'); return data(); });
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  const input = f.host.querySelector('[data-terminal-command]'); input.value = 'echo keep me';
  await f.host.fire('submit', new Element('[data-terminal-form]'));
  assert.equal(input.value, 'echo keep me');
  assert.equal(f.host.querySelector('[data-terminal-error]').textContent, 'An installation update is running.');
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent, 'initial\n');
});

test('saved commands can open and close during polling without losing the draft or transcript', async t => {
  let count = 0;
  const f = fixture(t, () => ++count === 1 ? data() : data({ output: 'more\n', delta: true, start: 8 }));
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  const input = f.host.querySelector('[data-terminal-command]'), transcript = f.host.querySelector('[data-terminal-output]'), drawer = f.host.querySelector('[data-terminal-reuse]'), opener = f.host.querySelector('[data-terminal-action="reuse"]'), template = f.host.querySelector('[data-terminal-template]');
  template.parent = drawer;
  input.value = 'unsent command';
  assert.equal(drawer.hidden, true);
  assert.equal(opener['aria-expanded'], 'false');
  await f.host.click('reuse');
  assert.equal(drawer.hidden, false); assert.equal(opener['aria-expanded'], 'true');
  assert.equal(f.document.activeElement, template);
  await f.ui.refresh();
  assert.equal(f.host.querySelector('[data-terminal-output]'), transcript);
  assert.equal(transcript.textContent, 'initial\nmore\n'); assert.equal(input.value, 'unsent command');
  assert.equal(drawer.hidden, false);
  await f.host.click('close-reuse');
  assert.equal(drawer.hidden, true); assert.equal(opener['aria-expanded'], 'false');
  assert.equal(f.document.activeElement, opener);
  await f.host.click('reuse');
  await f.host.fire('keydown', input, { key: 'Escape' });
  assert.equal(drawer.hidden, false, 'Escape outside the saved commands panel leaves it open');
  await f.host.fire('keydown', template, { key: 'Escape' });
  assert.equal(drawer.hidden, true); assert.equal(f.document.activeElement, opener);
  assert.equal(input.value, 'unsent command'); assert.equal(transcript.textContent, 'initial\nmore\n');
  assert.equal(f.calls.filter(call => call.body).length, 0, 'showing saved commands never runs a command or changes the session');
});

test('console viewport layout is removed on unmount without ending the shell', async t => {
  const f = fixture(t, () => data());
  f.document.body.classList.add('unrelated-page-state');
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  assert.equal(f.document.body.classList.contains('comfy-console-page'), true);
  f.ui.mount(f.host, { environmentId: 'a' });
  assert.equal(f.document.body.classList.contains('comfy-console-page'), true);
  f.ui.unmount();
  assert.equal(f.document.body.classList.contains('comfy-console-page'), false);
  assert.equal(f.document.body.classList.contains('unrelated-page-state'), true);
  assert.equal(f.calls.filter(call => call.body?.action === 'end').length, 0);
  assert.equal([...f.host.listeners.values()].every(handlers => handlers.size === 0), true);
});

const sessions = (options, records, removed = []) => ({ ...data(options), sessions:records.map(item => data(item).sessions[0]), removedSessions:removed });
const restoreButton = id => { const button=new Element('[data-terminal-restore]');button.dataset.terminalRestore=id;return button; };

test('one session uses a plain title and only ended sessions can be removed',async t=>{
  let current=data();const f=fixture(t,()=>current);f.ui.mount(f.host,{environmentId:'a'});await settle();
  assert.equal(f.host.querySelector('[data-terminal-session]').hidden,true);
  assert.equal(f.host.querySelector('[data-terminal-single-session]').textContent,'session-a');
  const remove=f.host.querySelector('[data-terminal-action="delete-session"]');assert.equal(remove.disabled,true);
  assert.match(f.host.querySelector('[data-terminal-notice]').textContent,/End a session before removing/);
  remove.disabled=false;await f.host.click('delete-session');assert.equal(f.calls.filter(call=>call.body).length,0,'the handler also rejects removal of a live session');
  current=sessions({status:'ended'},[{id:'session-a',status:'ended'},{id:'session-b',status:'ended'}]);await f.ui.refresh();
  assert.equal(f.host.querySelector('[data-terminal-session]').hidden,false);
  assert.equal(f.host.querySelector('[data-terminal-single-session]').hidden,true);
  assert.equal(remove.disabled,false);
});

test('remove and restore retain the original ended transcript and per-session command drafts',async t=>{
  let ended=false,removed=false;
  const a=()=>({id:'session-a',status:ended?'ended':'ready',output:'A transcript'}),b={id:'session-b',status:'ended',output:'B transcript'};
  const f=fixture(t,(path,body)=>{
    if(body?.action==='end')ended=true;
    if(body?.action==='delete-session'){assert.equal(body.sessionId,'session-a');removed=true;}
    if(body?.action==='restore-session'){assert.equal(body.sessionId,'session-a');removed=false;}
    const selected=body?.action==='restore-session'?'session-a':removed?'session-b':new URL(path,'http://fixture').searchParams.get('sessionId')||'session-a';
    return sessions(selected==='session-a'?a():b,removed?[b]:[a(),b],removed?[{id:'session-a',title:'session-a',status:'ended',removedAt:'2026-10-01T00:00:00Z'}]:[]);
  });
  f.ui.mount(f.host,{environmentId:'a'});await settle();const input=f.host.querySelector('[data-terminal-command]');input.value='A unsent draft';
  await f.host.click('end');await f.host.click('delete-session');
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'B transcript');assert.equal(input.value,'');
  const removedPanel=f.host.querySelector('[data-terminal-removed]');assert.equal(removedPanel.hidden,false);assert.equal(removedPanel.open,false);
  assert.equal(f.host.querySelector('[data-terminal-removed-summary]').textContent,'Removed sessions (1)');
  assert.match(f.host.querySelector('[data-terminal-removed-list]').innerHTML,/data-terminal-restore="session-a"/);
  await f.host.fire('click',restoreButton('session-a'));
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'A transcript');assert.equal(input.value,'A unsent draft');
  assert.equal(f.host.querySelector('[data-terminal-status]').textContent,'Ended');assert.equal(input.disabled,true);assert.equal(removedPanel.hidden,true);
  assert.deepEqual(f.calls.filter(call=>call.body).map(call=>call.body.action),['end','delete-session','restore-session']);
});

test('removing the last session leaves a compact recovery list and permits a new session',async t=>{
  const f=fixture(t,(path,body)=>body?{...data(),session:null,sessions:[],removedSessions:[{id:'session-a',title:'<img src=x>',status:'ended'}]}:data({status:'ended'}));
  f.ui.mount(f.host,{environmentId:'a'});await settle();await f.host.click('delete-session');
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'');assert.equal(f.host.querySelector('[data-terminal-command]').disabled,true);
  assert.equal(f.host.querySelector('[data-terminal-action="create"]').disabled,false);
  assert.match(f.host.querySelector('[data-terminal-removed-list]').innerHTML,/&lt;img src=x&gt;/);assert.doesNotMatch(f.host.querySelector('[data-terminal-removed-list]').innerHTML,/<img/);
});

test('failed removal preserves the selected transcript, draft and retry action',async t=>{
  const f=fixture(t,(path,body)=>{if(body)throw new Error('Could not save removal');return data({status:'ended'});});
  f.ui.mount(f.host,{environmentId:'a'});await settle();const input=f.host.querySelector('[data-terminal-command]');input.value='retained draft';
  await f.host.click('delete-session');
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'initial\n');assert.equal(input.value,'retained draft');
  assert.equal(f.host.querySelector('[data-terminal-action="delete-session"]').disabled,false);assert.equal(f.host.querySelector('[data-terminal-removed]').hidden,true);
  assert.match(f.host.querySelector('[data-terminal-error]').textContent,/Could not save removal/);
});

test('selection during a pending read clears old controls immediately and reads the newest selection next',async t=>{
  const pending=deferred(),records=[{id:'session-a'},{id:'session-b',status:'ended'},{id:'session-c',status:'ended'}];let reads=0;
  const f=fixture(t,(path,body)=>{
    assert.equal(body,undefined);
    if(++reads===2)return pending.promise;
    const id=new URL(path,'http://fixture').searchParams.get('sessionId')||'session-a';return sessions({...records.find(item=>item.id===id),output:id+' output'},records);
  });
  f.ui.mount(f.host,{environmentId:'a'});await settle();const input=f.host.querySelector('[data-terminal-command]');input.value='A draft';const oldRead=f.ui.refresh();
  await f.host.change('[data-terminal-session]','session-b');await f.host.change('[data-terminal-session]','session-c');
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'');assert.equal(input.value,'');assert.equal(input.disabled,true);
  assert.equal(f.host.querySelector('[data-terminal-action="end"]').disabled,true);
  await f.host.fire('submit',new Element('[data-terminal-form]'));assert.equal(f.calls.filter(call=>call.body).length,0);
  pending.reject(new Error('Old session failed'));await oldRead;await settle();
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'session-c output');assert.equal(f.host.querySelector('[data-terminal-status]').textContent,'Ended');
  assert.equal(f.host.querySelector('[data-terminal-error]').hidden,true);
  assert.match(f.calls.at(-1).path,/sessionId=session-c/);assert.doesNotMatch(f.calls.at(-1).path,/after=/);
  assert.equal(f.calls.length,3,'rapid selections coalesce into one latest read');
  await f.host.change('[data-terminal-session]','session-a');await settle();assert.equal(input.value,'A draft');
});

test('late pre-removal polling cannot restore a removed session or its stale error',async t=>{
  const pending=deferred();let reads=0;
  const empty={...data(),session:null,sessions:[],removedSessions:[{id:'session-a',title:'session-a',status:'ended'}]};
  const f=fixture(t,(path,body)=>body?empty:++reads===1?data({status:'ended'}):pending.promise);
  f.ui.mount(f.host,{environmentId:'a'});await settle();const oldRead=f.ui.refresh();await f.host.click('delete-session');
  pending.reject(new Error('Old transcript error'));await oldRead;await settle();
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'');assert.equal(f.host.querySelector('[data-terminal-removed]').hidden,false);
  assert.equal(f.host.querySelector('[data-terminal-error]').hidden,true);
});

test('late pre-restore polling cannot replace the restored ended session',async t=>{
  const pending=deferred();let reads=0;
  const old=sessions({id:'session-b',status:'ended',output:'B output'},[{id:'session-b',status:'ended'}],[{id:'session-a',title:'session-a',status:'ended'}]);
  const restored=sessions({status:'ended',output:'Restored original'},[{id:'session-a',status:'ended'},{id:'session-b',status:'ended'}]);
  const f=fixture(t,(path,body)=>body?restored:++reads===1?old:pending.promise);
  f.ui.mount(f.host,{environmentId:'a'});await settle();const oldRead=f.ui.refresh();await f.host.fire('click',restoreButton('session-a'));
  pending.resolve(old);await oldRead;await settle();
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'Restored original');assert.equal(f.host.querySelector('[data-terminal-removed]').hidden,true);
  assert.equal(f.host.querySelector('[data-terminal-status]').textContent,'Ended');
});

test('returning to the console restores its selected session and unsent draft without running anything',async t=>{
  const records=[{id:'session-a'},{id:'session-b',status:'ended'}];
  const f=fixture(t,path=>{const id=new URL(path,'http://fixture').searchParams.get('sessionId')||'session-a';return sessions({...records.find(item=>item.id===id),output:id},records);});
  f.ui.mount(f.host,{environmentId:'a'});await settle();const input=f.host.querySelector('[data-terminal-command]');input.value='keep A draft';
  await f.host.change('[data-terminal-session]','session-b');await settle();f.ui.unmount();
  f.ui.mount(f.host,{environmentId:'a'});await settle();assert.match(f.calls.at(-1).path,/sessionId=session-b/);assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'session-b');
  await f.host.change('[data-terminal-session]','session-a');await settle();assert.equal(f.host.querySelector('[data-terminal-command]').value,'keep A draft');
  assert.equal(f.calls.filter(call=>call.body).length,0);
});

test('a selected session removed elsewhere falls back once to the current normal session',async t=>{
  let removed=false;const f=fixture(t,path=>{
    if(removed&&new URL(path,'http://fixture').searchParams.get('sessionId'))throw Object.assign(new Error('Removed session'),{statusCode:404});
    return removed?{...data(),session:null,sessions:[],removedSessions:[{id:'session-a',title:'session-a',status:'ended'}]}:data({status:'ended'});
  });
  f.ui.mount(f.host,{environmentId:'a'});await settle();removed=true;await f.ui.refresh();
  assert.equal(f.calls.length,3);assert.doesNotMatch(f.calls.at(-1).path,/sessionId=/);
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'');assert.equal(f.host.querySelector('[data-terminal-removed]').hidden,false);
  assert.equal(f.host.querySelector('[data-terminal-error]').hidden,true);
});

test('connection failure retains the transcript and a successful retry clears only its read error',async t=>{
  let fail=false;const f=fixture(t,()=>{if(fail)throw new Error('Server unavailable');return data();});
  f.ui.mount(f.host,{environmentId:'a'});await settle();const input=f.host.querySelector('[data-terminal-command]');input.value='keep draft';fail=true;await f.ui.refresh();
  assert.match(f.host.querySelector('[data-terminal-error]').textContent,/Server unavailable/);assert.equal(f.host.querySelector('[data-terminal-output]').textContent,'initial\n');
  fail=false;await f.ui.refresh();assert.equal(f.host.querySelector('[data-terminal-error]').hidden,true);assert.equal(input.value,'keep draft');
});

test('background polling pauses while hidden, slows idle sessions and keeps running deltas at 650ms',async t=>{
  let current=data({status:'ended'});const f=fixture(t,()=>current);f.ui.mount(f.host,{environmentId:'a'});await settle();
  const timer=f.timers[0];assert.equal(timer.delay,650);
  for(let i=0;i<4;i++){f.advance(650);timer.callback();await settle();}assert.equal(f.calls.length,1);
  f.advance(650);timer.callback();await settle();assert.equal(f.calls.length,2);
  f.visibility(true);f.advance(10000);timer.callback();await settle();assert.equal(f.calls.length,2);
  current=data({status:'running'});f.visibility(false);await settle();assert.equal(f.calls.length,3);
  f.advance(650);timer.callback();await settle();assert.equal(f.calls.length,4);
  f.advance(650);timer.callback();await settle();assert.equal(f.calls.length,5);
});
