import {randomUUID} from 'node:crypto';

export const TERMINAL_COMMAND_LIMIT=100,TERMINAL_COMMAND_OUTPUT_LIMIT=128*1024;
const tail=value=>String(value||'').slice(-TERMINAL_COMMAND_OUTPUT_LIMIT);
function bound(session){
  let remaining=TERMINAL_COMMAND_OUTPUT_LIMIT;
  for(const record of [...session.commands].reverse()){
    const output=String(record.output||'');if(output.length>remaining)record.outputTruncated=true;
    record.output=remaining?output.slice(-remaining):'';remaining-=record.output.length;
  }
}
export function beginTerminalCommand(session,command,now=Date.now()){
  const previous={version:session.commandRecordsVersion,commands:session.commands,legacyOutput:session.legacyOutput,legacyOutputTruncated:session.legacyOutputTruncated,dropped:session.commandsDropped};
  if(session.commandRecordsVersion!==1||!Array.isArray(session.commands)){
    session.commandRecordsVersion=1;session.commands=[];session.commandsDropped=0;
    // This checkpoint is taken by command admission, never inferred from old
    // command-looking text, history entries, output offsets or prompts.
    session.legacyOutput=tail(session.output);session.legacyOutputTruncated=Boolean(session.outputTruncated);
  }
  const record={id:randomUUID(),command,cwd:session.cwd||session.root||'',startedAt:new Date(now).toISOString(),endedAt:null,durationMs:null,status:'running',exitCode:null,output:'',outputTruncated:false};
  const before=[...session.commands];session.commands.push(record);
  if(session.commands.length>TERMINAL_COMMAND_LIMIT){const excess=session.commands.length-TERMINAL_COMMAND_LIMIT;session.commands.splice(0,excess);session.commandsDropped=(session.commandsDropped||0)+excess;}
  return {record,rollback(){if(previous.version!==1){for(const [key,value]of [['commandRecordsVersion',previous.version],['commands',previous.commands],['legacyOutput',previous.legacyOutput],['legacyOutputTruncated',previous.legacyOutputTruncated],['commandsDropped',previous.dropped]]){if(value===undefined)delete session[key];else session[key]=value;}}else{session.commands=before;session.commandsDropped=previous.dropped;}}};
}
export function terminalCommandOutput(session,record,text,{append=false,truncated=false}={}){
  if(!record||record.status!=='running')return;
  record.output=(append?String(record.output||''):'')+String(text||'');record.outputTruncated=Boolean(record.outputTruncated||truncated);bound(session);
}
export function finishTerminalCommand(record,{exitCode=null,status,reason}={},now=Date.now()){
  if(!record||record.status!=='running')return false;
  record.endedAt=new Date(now).toISOString();record.durationMs=Math.max(0,now-Date.parse(record.startedAt));
  record.exitCode=Number.isSafeInteger(exitCode)?exitCode:null;
  record.status=status||(record.exitCode!==null&&record.exitCode!==0?'failed':'completed');
  if(reason)record.endReason=reason;return true;
}
export function restoreTerminalCommands(session,now=Date.now()){
  if(session.commandRecordsVersion!==1||!Array.isArray(session.commands))return;
  if(session.commands.length>TERMINAL_COMMAND_LIMIT){const excess=session.commands.length-TERMINAL_COMMAND_LIMIT;session.commands=session.commands.slice(-TERMINAL_COMMAND_LIMIT);session.commandsDropped=(session.commandsDropped||0)+excess;}
  for(const record of session.commands){record.output=tail(record.output);if(record.status==='running'){record.status='unknown';record.endReason='server-restarted';record.observedAt=new Date(now).toISOString();record.endedAt=null;record.durationMs=null;record.exitCode=null;}}
  session.legacyOutput=tail(session.legacyOutput);bound(session);
}
