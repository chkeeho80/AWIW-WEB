// Presentation consumes owner-issued records. It never splits transcript text
// or command history into guessed commands, and never sends terminal input.
export function updateTerminalCommandRecords(container,session,{tr,esc}){
  if(!container?.ownerDocument)return false;
  const records=session?.commandRecordsVersion===1&&Array.isArray(session.commands)?session.commands:[],structured=records.length>0;
  container.hidden=!structured;if(!structured){container.replaceChildren();return false;}
  const wanted=new Set(),existing=new Map([...container.children].map(node=>[node.dataset.commandRecord,node]));let position=0;
  function retain(key,make){wanted.add(key);let node=existing.get(key);if(!node){node=make();node.dataset.commandRecord=key;}if(container.children[position]!==node)container.insertBefore(node,container.children[position]||null);position++;return node;}
  if(session.commandsDropped){const note=retain('notice',()=>{const node=container.ownerDocument.createElement('p');node.className='ct-command-records-notice';return node;});note.textContent=tr('recordsDropped',{count:session.commandsDropped});}
  if(String(session.legacyOutput||'').trim()){
    const legacy=retain('legacy',()=>{const node=container.ownerDocument.createElement('details');node.className='ct-legacy-output';node.innerHTML=`<summary>${esc(tr('legacyOutput'))}</summary><pre></pre>`;return node;});const pre=legacy.querySelector('pre');if(pre.textContent!==session.legacyOutput)pre.textContent=session.legacyOutput;legacy.title=tr('legacyHelp');
  }
  for(const record of records){
    if(!record||typeof record.id!=='string'||typeof record.command!=='string')continue;
    const card=retain(record.id,()=>{const node=container.ownerDocument.createElement('article');node.className='ct-command-record';node.innerHTML='<header><span aria-hidden="true">&gt;</span><code data-command-text></code><span data-command-state></span></header><pre data-command-output></pre><footer><span data-command-exit></span><span data-command-duration></span><time data-command-time></time><span data-command-truncated></span></footer>';return node;});
    card.dataset.state=record.status;const text=card.querySelector('[data-command-text]');if(text.textContent!==record.command)text.textContent=record.command;text.title=[record.cwd,record.command].filter(Boolean).join('\n');
    const state=card.querySelector('[data-command-state]');state.textContent=tr('record_'+record.status);state.hidden=!['running','interrupted'].includes(record.status);
    const output=card.querySelector('[data-command-output]');if(output.textContent!==String(record.output||''))output.textContent=String(record.output||'');
    const exit=card.querySelector('[data-command-exit]');exit.textContent=record.status==='running'?'':Number.isSafeInteger(record.exitCode)?tr('commandExit',{code:record.exitCode}):tr('record_'+record.status);exit.dataset.code=Number.isSafeInteger(record.exitCode)?String(record.exitCode):'unknown';exit.title=record.status!=='running'&&record.exitCode==null?tr('unknownExit'):'';
    const duration=card.querySelector('[data-command-duration]');duration.textContent=Number.isFinite(record.durationMs)&&record.durationMs>=0?tr('commandDuration',{seconds:(record.durationMs/1000).toFixed(1)}):'';
    const time=card.querySelector('[data-command-time]'),date=typeof record.startedAt==='string'?new Date(record.startedAt):null;time.textContent=date&&Number.isFinite(date.getTime())?date.toLocaleTimeString(undefined,{hour12:false}):'';time.title=record.startedAt||'';
    card.querySelector('[data-command-truncated]').textContent=record.outputTruncated?tr('recordTruncated'):'';
  }
  for(const [key,node]of existing)if(!wanted.has(key))node.remove();return true;
}
