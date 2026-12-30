import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import headless from '@xterm/headless';

// cmd must receive console input, not UTF-8 bytes on redirected stdin. ConPTY
// also emits screen edits, so parse VT before exposing the existing text log API.
export async function spawnWindowsConsole({ executable, cwd, env, limit, startHost = startPtyHost }) {
  const token = randomUUID(), cols = 160, rows = 30;
  const terminal = new headless.Terminal({ cols, rows, scrollback: 3000, allowProposedApi: true, logLevel: 'off' });
  const child = new EventEmitter();
  child.exitCode = child.signalCode = null;
  const notes = [];
  let pendingPrompts = [], pendingCompletions = [], disposed = false, command = null;
  const inputs=[], key=token.replaceAll('-',''),escapeVariable='__AWIW_ESC_'+key,codeVariable='__AWIW_CODE_'+key;
  terminal.parser.registerOscHandler(633, data => {
    const completion=`AWIWCOMMAND;${token};`;
    if(data.startsWith(completion)){
      const [id,code]=data.slice(completion.length).split(';');
      if(command?.id===id&&/^-?\d{1,11}$/.test(code)&&Number.isSafeInteger(Number(code))){const marker=terminal.registerMarker(0);pendingCompletions.push({id,exitCode:Number(code),marker,column:terminal.buffer.active.cursorX});}
      return true;
    }
    const prefix = `AWIW;${token};`;
    if (!data.startsWith(prefix)) return false;
    pendingPrompts.push({path:data.slice(prefix.length),marker:terminal.registerMarker(0),column:terminal.buffer.active.cursorX});
    return true;
  });
  // The shell prints this signal whenever it actually returns to its prompt.
  // Unlike visible sentinels it survives wrapping and is never shown in the log.
  const environment = { ...env, [escapeVariable]:'\x1b', PROMPT: `$E]633;AWIW;${token};$P$E\\$P$G` };
  let process;
  try {
    process = await startHost(executable, {
      name: 'xterm', cols, rows, cwd, env: environment, useConpty: true, useConptyDll: false,
    });
  } catch (error) { terminal.dispose(); throw error; }
  child.pid = process.pid;
  child.stdin = {
    destroyed: false,
    write(text) {
      if (child.exitCode !== null || this.destroyed) throw new Error('This shell is no longer writable.');
      // Enter is CR in a terminal. CRLF would submit a second, empty command.
      process.write(text.replace(/\r\n|\n/g, '\r'));
    },
  };
  child.interrupt = () => process.write('\x03');
  child.runCommand=(text,id)=>{
    if(child.exitCode!==null||child.stdin.destroyed||command)throw new Error('This shell is not ready for another command.');
    if(typeof id!=='string'||! /^[a-f0-9-]{36}$/.test(id))throw new Error('A command record identifier is required.');
    const marker=terminal.registerMarker(0),entry={id,text,marker,cwd:currentCwd,output:'',truncated:false};
    command=entry;inputs.push(entry);while(inputs.length>3100)inputs.shift().marker?.dispose();
    // CALL delays expansion until the foreground command returns. Do not queue
    // a second input line: an interactive program would consume it as a reply.
    // Restore the actual errorlevel after emitting our private OSC receipt.
    // Preserve raw shell grammar for continuations, trailing operators, FOR
    // bodies and incomplete expansions. They still execute; a real prompt
    // closes their record without inventing an exit status.
    const raw=/[&|^]\s*$/.test(text)||/^\s*@?for\b/i.test(text)||(text.match(/"/g)?.length||0)%2===1||(text.match(/%/g)?.length||0)%2===1;
    let suffix=raw?'':`& call set ${codeVariable}=^%errorlevel^%& call echo %${escapeVariable}%]633;AWIWCOMMAND;${token};${id};^%${codeVariable}^%%${escapeVariable}%\\& call "${executable}" /d /c exit ^%${codeVariable}^%`;
    if(text.length+suffix.length>8000)suffix='';
    entry.suffix=suffix;
    try{child.stdin.write(text+suffix+'\r');}catch(error){command=null;inputs.splice(inputs.indexOf(entry),1);marker?.dispose();throw error;}
  };
  let currentCwd=cwd;
  function commandOutput(end){
    if(!command)return;
    const buffer=terminal.buffer.active,entry=command;
    let start=entry.marker?.isDisposed?0:(entry.marker?.line??0)+1;
    if(!entry.marker||entry.marker.isDisposed)entry.truncated=true;
    while(start<buffer.length&&buffer.getLine(start)?.isWrapped)start++;
    let last=end?.marker&&!end.marker.isDisposed?end.marker.line:buffer.length-1;
    if(!end)while(last>start&&!buffer.getLine(last)?.translateToString(true))last--;
    let text='';for(let row=start;row<=last;row++){const line=buffer.getLine(row);if(!line)continue;const part=end&&row===last?line.translateToString(true,0,end.column):line.translateToString(true);if(row>start&&!line.isWrapped)text+='\n';text+=part;}
    text=text.replace(/\n+$/,'');if(text.length>limit){text=text.slice(-limit);entry.truncated=true;}
    if(text!==entry.output||entry.truncated){entry.output=text;child.emit('command-output',{id:entry.id,output:text,truncated:entry.truncated});}
  }
  function render() {
    if (disposed) return;
    const buffer = terminal.buffer.active, cursor = buffer.baseY + buffer.cursorY;
    for(let index=inputs.length-1;index>=0;index--)if(inputs[index].marker?.isDisposed)inputs.splice(index,1);
    const inputRows=new Map(inputs.filter(entry=>entry.marker).map(entry=>[entry.marker.line,entry]));
    let last = buffer.length - 1;
    // Moving the cursor up does not erase lines below it (progress tables do
    // this routinely). Keep all occupied rows, not just rows above the cursor.
    while (last > cursor && !buffer.getLine(last)?.translateToString(true)) last--;
    const visibleNotes = new Map();
    for (let i = notes.length - 1; i >= 0; i--) {
      const note = notes[i];
      if (note.marker.isDisposed) { notes.splice(i, 1); continue; }
      visibleNotes.set(note.marker.line, [note.text, ...(visibleNotes.get(note.marker.line) || [])]);
    }
    let text = '', truncated = buffer.baseY >= 3000;
    for (let row = 0; row <= last; row++) {
      const line = buffer.getLine(row);
      if (!line) continue;
      if (row && !line.isWrapped) text += '\n';
      const input=inputRows.get(row);
      if(input){text+=`${input.cwd}> ${input.text}`;while(row+1<=last&&buffer.getLine(row+1)?.isWrapped)row++;}
      else text += line.translateToString(true);
      for (const note of visibleNotes.get(row) || []) text += `\n[AWIW] ${note}\n`;
      if (text.length > limit * 2) { text = text.slice(-limit); truncated = true; }
    }
    child.emit('snapshot', text.slice(-limit), truncated || text.length > limit);
    commandOutput(pendingCompletions.findLast(row=>row.id===command?.id)||command?.completion||pendingPrompts[0]);
  }
  child.notice = text => {
    const marker = terminal.registerMarker(0);
    if (marker) {
      notes.push({ marker, text });
      if (notes.length > 100) notes.shift().marker.dispose();
      render();
    }
  };
  // Writing out the whole scrollback takes longer than most pieces of output are apart: what comes close together is
  // written out once. A prompt or an ended command is not waited for.
  let drawn = 0, soon = null;
  function draw() { clearTimeout(soon); soon = null; render(); drawn = Date.now(); }
  process.onData(data => {
    terminal.write(data, () => {
      if (!pendingPrompts.length && !pendingCompletions.length && Date.now() - drawn < 80) { soon ??= setTimeout(draw, 80); return; }
      draw();
      const prompts = pendingPrompts; pendingPrompts = [];
      const completions=pendingCompletions;pendingCompletions=[];
      for(const receipt of completions){if(command?.id===receipt.id){command.completion?.marker?.dispose();command.completion=receipt;}else receipt.marker?.dispose();}
      for (const prompt of prompts){currentCwd=prompt.path||currentCwd;if(command){const entry=command;command=null;child.emit('command-complete',{id:entry.id,exitCode:entry.completion?.exitCode??null,cwd:currentCwd});entry.completion?.marker?.dispose();}child.emit('prompt',prompt.path);prompt.marker?.dispose();}
    });
  });
  // Terminal query responses (e.g. cursor position) go only to this owned PTY.
  terminal.onData(data => { if (child.exitCode === null) process.write(data); });
  process.onExit(({ exitCode, signal }) => {
    child.stdin.destroyed = true;
    // Drain pending VT parsing before closing/persisting the last snapshot.
    terminal.write('', () => {
      draw(); child.exitCode = exitCode; child.signalCode = signal || null;
      disposed = true; terminal.dispose(); child.emit('close', exitCode, signal);
    });
  });
  return child;
}

export function startPtyHost(executable, options, forkHost = fork) {
  return new Promise((resolve, reject) => {
    const host = forkHost(new URL('./comfy-windows-pty-host.mjs', import.meta.url), [], {
      windowsHide: true, execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    const events = new EventEmitter();
    let started = false, result, closed, stderr = '';
    const pendingData = [];
    const receiveData = text => {
      if (events.listenerCount('data')) events.emit('data', text);
      else pendingData.push(text);
    };
    const timeout = setTimeout(() => { host.send({ type: 'stop' }); reject(new Error('The Windows console did not start in time.')); }, 8000);
    host.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
    host.on('error', error => { clearTimeout(timeout); reject(error); });
    host.on('message', message => {
      if (message.type === 'started') {
        started = true; clearTimeout(timeout);
        resolve({ pid: message.pid,
          write: text => { if (!host.connected || result) throw new Error('This shell is no longer writable.'); host.send({ type: 'write', text }); },
          // IPC messages can share a nextTick batch. Preserve the first prompt
          // and a fast exit until the awaiting caller has installed listeners.
          onData: fn => { events.on('data', fn); for (const text of pendingData.splice(0)) fn(text); },
          onExit: fn => { events.on('exit', fn); if (closed) fn(closed); },
        });
      } else if (message.type === 'data') receiveData(message.data);
      else if (message.type === 'exit') result = message;
      else if (message.type === 'failure') { clearTimeout(timeout); reject(new Error(message.message)); }
      else if (message.type === 'input-error') receiveData(`\r\n[AWIW] Input is unavailable: ${message.message}\r\n`);
    });
    host.on('close', (code, signal) => {
      clearTimeout(timeout);
      if (!started) reject(new Error(`Windows console host ended before startup. ${stderr}`.trim()));
      else { closed = result || { exitCode: code, signal }; events.emit('exit', closed); }
    });
    host.send({ type: 'start', executable, options });
  });
}
