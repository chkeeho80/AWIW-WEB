import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

// Fixed application-owned relay. Credentials never enter tool schemas/results.
const target=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'stdio.mjs');
const [requested,...args]=process.argv.slice(2);
const endpoint=process.env.AWIW_ACP_APPROVAL_URL,token=process.env.AWIW_ACP_APPROVAL_TOKEN;
let valid=false;
try {const url=new URL(endpoint);valid=url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.pathname==='/approve'&&url.port&&!url.username&&!url.password&&!url.search&&!url.hash;}catch{}
if(path.resolve(requested || '')!==target||!valid||!/^[a-f0-9]{64}$/.test(token || ''))process.exit(1);
const env={...process.env};delete env.AWIW_ACP_APPROVAL_URL;delete env.AWIW_ACP_APPROVAL_TOKEN;
const child=spawn(process.execPath,[target,...args],{env,stdio:['pipe','pipe','inherit'],shell:false,windowsHide:true});
const pending=new Map();let closed=false;
const send=value=>{if(!closed&&child.stdin.writable)child.stdin.write(JSON.stringify(value)+'\n');};
const reject=id=>{if(!closed)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result:{isError:true,content:[{type:'text',text:'This AWIW call was not approved. No tool was executed.'}]}})+'\n');};
const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
lines.on('line',async line=>{
  if(line.length>4*1024*1024){child.kill();process.exitCode=1;lines.close();return;}
  let message;try{message=JSON.parse(line);}catch{child.kill();lines.close();return;}
  if(message.method==='notifications/cancelled')pending.get(message.params?.requestId)?.abort();
  if(message.method!=='tools/call'){send(message);return;}
  if(message.id===undefined||pending.has(message.id)||pending.size>=8){reject(message.id??null);return;}
  const controller=new AbortController();pending.set(message.id,controller);
  try {
    const result=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({name:message.params?.name,arguments:message.params?.arguments||{}}),signal:controller.signal,redirect:'error'});
    const decision=result.ok?await result.json():null;
    if(decision?.allowed===true&&!controller.signal.aborted&&!closed)send(message);else reject(message.id);
  }catch{reject(message.id);}finally{pending.delete(message.id);}
});
child.stdout.pipe(process.stdout);
child.stdin.on('error',()=>{});
const close=()=>{closed=true;for(const controller of pending.values())controller.abort();child.stdin.end();};
lines.once('close',close);
child.once('error',()=>{close();process.exitCode=1;lines.close();});
child.once('close',code=>{close();lines.close();process.exitCode=code||0;});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{close();child.kill();});
