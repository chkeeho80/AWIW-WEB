import {composerJobEnvironment,composerJobEnvironmentGroups} from '../../shared/composer-job-environments.js';
import {withoutDeletedOutputs} from '../../shared/create-library-check.js';

type Identity={environmentId:string;jobIds:string[];jobEnvironments:Record<string,string>};
// A missing or unreadable receipt is not proof that the server refused the job.
export function requestRefused(error:unknown){
  const status=(error as {statusCode?:number}).statusCode;
  return !!status&&status>=400&&status<500;
}

type Result={promptId:string;status:string};
type Page<T>={items?:T[];jobs?:T[];connectionError?:string;error?:string|{message?:string}};

// A prompt ID is only meaningful in the environment that accepted it. The server lists its newest results; `own` asks for
// the ones of this work, however old they are.
export async function creationJobs<T extends Result>(work:Identity,read:(env:string,own:string)=>Promise<Page<T>>,
  message:string,current:()=>boolean){
  const list=new Map<string,T>(),deleted=new Set<string>();
  const owned=new Set(work.jobIds);
  for(const env of composerJobEnvironmentGroups(work)){
    const ids=work.jobIds.filter(id=>composerJobEnvironment(work,id)===env).slice(-200);
    const value=await read(env,ids.length?'?own='+ids.map(encodeURIComponent).join(','):'');
    if(!current())return;
    const items=value?.items??value?.jobs;
    if(value?.error||value?.connectionError||!Array.isArray(items)){
      throw Error((typeof value?.error==='string'?value.error:value?.error?.message)||value?.connectionError||message);
    }
    const removed=new Set<string>();
    for(const job of withoutDeletedOutputs(items,removed) as T[]){
      if(owned.has(job.promptId)&&composerJobEnvironment(work,job.promptId)===env)list.set(job.promptId,job);
    }
    for(const id of removed)if(owned.has(id)&&composerJobEnvironment(work,id)===env)deleted.add(id);
  }
  return {list,deleted};
}
