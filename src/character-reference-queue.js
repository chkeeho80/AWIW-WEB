import { CHARACTER_REFERENCE_ROLES } from './character-studio-state.js';

const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const requestIdentifier=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const phases=new Set(['queued','running','paused','complete','failed']);
const batchPhases=new Set(['running','paused','complete','failed']);
const clone=value=>value===null?null:structuredClone(value);
const stamp=()=>new Date().toISOString();
const fail=(code,message)=>Object.assign(new Error(message),{code:'CHARACTER_REFERENCE_QUEUE_'+code});
const messageOf=value=>String(value?.message||value||'The reference could not be completed.').replaceAll('\0','').slice(0,1000);

/**
 * Sequential orchestration only. runRole owns generation, stable request IDs,
 * retained job lookup and waiting; completing a role never approves an image.
 * onChange receives a bounded, JSON-safe plan for the existing draft owner to
 * persist. Restoring a plan never starts work without an explicit start/resume.
 */
export function createCharacterReferenceQueue({roles=CHARACTER_REFERENCE_ROLES,runRole,canRun=()=>true,onChange=()=>{},createRequestId=()=>globalThis.crypto.randomUUID()}={}){
  if(typeof runRole!=='function'||typeof canRun!=='function'||typeof onChange!=='function'||typeof createRequestId!=='function')throw new TypeError('Use reference queue callbacks.');
  if(!Array.isArray(roles)||!roles.length||roles.length>32||new Set(roles).size!==roles.length||roles.some(role=>!identifier(role)))throw new TypeError('Use distinct allowed reference roles.');
  const allowed=new Set(roles);
  let plan=null,active=null,controller=null;
  const getStatus=()=>clone(plan);
  const isRunning=()=>Boolean(active);
  function publish(){try{onChange(getStatus(),{running:isRunning()})?.catch?.(()=>{});}catch{/* Observers cannot start, fail or approve a retained role. */}}
  function changed(){plan.updatedAt=stamp();publish();}
  function requireIdle(){if(active)throw fail('BUSY','Wait for the current reference queue to stop before starting another.');}
  function selectedRoles(value){
    if(!Array.isArray(value)||!value.length||value.length>allowed.size||new Set(value).size!==value.length||value.some(role=>!allowed.has(role)))throw fail('INVALID','Choose distinct supported reference roles.');
    return [...value];
  }
  function requestId(value){const id=value===undefined?createRequestId():value;if(!requestIdentifier(id))throw fail('INVALID','Use a stable lowercase UUID for each reference request.');return id;}
  function identity(characterId,canonicalId){if(!identifier(characterId)||!identifier(canonicalId))throw fail('INVALID','Choose a saved character and its reference portrait.');}
  function restore(value){
    requireIdle();
    if(value===null){plan=null;publish();return null;}
    if(!value||value.version!==1||!Array.isArray(value.roles)||!batchPhases.has(value.phase)||!Number.isFinite(Date.parse(value.createdAt))||!Number.isFinite(Date.parse(value.updatedAt)))throw fail('INVALID','The saved reference queue is invalid.');
    identity(value.characterId,value.canonicalId);selectedRoles(value.roles?.map(row=>row.role));
    const rows=value.roles.map(row=>{
      if(!requestIdentifier(row.requestId)||!phases.has(row.phase)||row.error!==undefined&&(typeof row.error!=='string'||row.error.length>1000))throw fail('INVALID','The saved reference queue role is invalid.');
      return {role:row.role,requestId:row.requestId,phase:row.phase==='running'?'paused':row.phase,...(row.error?{error:row.error}:{})};
    });
    if(new Set(rows.map(row=>row.requestId)).size!==rows.length)throw fail('INVALID','Retained reference requests must have distinct IDs.');
    const unfinished=rows.some(row=>['queued','paused'].includes(row.phase));
    plan={version:1,characterId:value.characterId,canonicalId:value.canonicalId,phase:unfinished?'paused':rows.some(row=>row.phase==='failed')?'failed':'complete',roles:rows,createdAt:value.createdAt,updatedAt:value.updatedAt,...(unfinished?{reason:value.reason==='stopped'?'stopped':'unavailable'}:{})};
    publish();return getStatus();
  }
  function pause(reason,row,error){
    plan.phase='paused';plan.reason=reason;
    if(row){row.phase='paused';if(error)row.error=messageOf(error);}
    changed();
  }
  async function drive(signal,selected){
    for(const row of plan.roles){
      if(selected&&!selected.has(row.role))continue;
      if(!['queued','paused'].includes(row.phase))continue;
      if(signal.aborted)return getStatus();
      const context={characterId:plan.characterId,canonicalId:plan.canonicalId,role:row.role,requestId:row.requestId,signal};
      let ready;
      try{ready=await canRun(context);}catch(error){if(!signal.aborted)pause('unavailable',row,error);return getStatus();}
      if(signal.aborted)return getStatus();
      if(ready===false||ready?.allowed===false){pause('unavailable',row,ready?.error||ready?.message);return getStatus();}
      row.phase='running';delete row.error;changed();
      if(signal.aborted)return getStatus();
      try{
        const result=await runRole(context);
        // Cancel stops waiting and further dispatch, not the owner's GPU job.
        // A late reply remains with that owner and can be read using this ID.
        if(signal.aborted)return getStatus();
        if(result?.status==='complete')row.phase='complete';
        else{row.phase='failed';row.error=messageOf(result?.error||result?.message);}
      }catch(error){
        if(signal.aborted)return getStatus();
        row.phase='failed';row.error=messageOf(error);
      }
      changed();
    }
    if(!signal.aborted){const unfinished=plan.roles.some(row=>['queued','paused'].includes(row.phase));plan.phase=unfinished?'paused':plan.roles.some(row=>row.phase==='failed')?'failed':'complete';if(unfinished)plan.reason='unavailable';else delete plan.reason;changed();}
    return getStatus();
  }
  function dispatch(selected){
    plan.phase='running';delete plan.reason;controller=new AbortController();
    const signal=controller.signal;
    const promise=Promise.resolve().then(()=>drive(signal,selected)).finally(()=>{if(active===promise){active=null;controller=null;publish();}});
    active=promise;changed();return promise;
  }
  function start({characterId,canonicalId,roles:requested,requests={},resume=false}={}){
    requireIdle();
    if(resume){
      if(!plan)throw fail('INVALID','Restore a reference queue before resuming it.');
      if(characterId!==undefined&&characterId!==plan.characterId||canonicalId!==undefined&&canonicalId!==plan.canonicalId)throw fail('MISMATCH','Resume the queue only for its original character and reference portrait.');
      if(!plan.roles.some(row=>['queued','paused'].includes(row.phase)))return Promise.resolve(getStatus());
    }else{
      identity(characterId,canonicalId);const chosen=selectedRoles(requested),createdAt=stamp();
      if(!requests||typeof requests!=='object'||Array.isArray(requests))throw fail('INVALID','Use retained request IDs by role.');
      const rows=chosen.map(role=>({role,requestId:requestId(requests[role]),phase:'queued'}));
      if(new Set(rows.map(row=>row.requestId)).size!==rows.length)throw fail('INVALID','Each selected reference needs a distinct retained request ID.');
      plan={version:1,characterId,canonicalId,phase:'running',roles:rows,createdAt,updatedAt:createdAt};
    }
    return dispatch();
  }
  function cancel(){
    if(!active||controller.signal.aborted||plan.phase!=='running')return getStatus();
    controller.abort();pause('stopped',plan.roles.find(row=>row.phase==='running'));return getStatus();
  }
  function retryFailed({roles:requested}={}){
    requireIdle();if(!plan)throw fail('INVALID','Open a retained reference queue before retrying it.');
    const failed=plan.roles.filter(row=>row.phase==='failed'),chosen=requested===undefined?failed.map(row=>row.role):selectedRoles(requested);
    if(!chosen.length)return Promise.resolve(getStatus());
    if(chosen.some(role=>!failed.some(row=>row.role===role)))throw fail('INVALID','Retry only failed roles from this reference queue.');
    const previousIds=new Set(plan.roles.map(row=>row.requestId));
    const next=plan.roles.map(row=>chosen.includes(row.role)?{role:row.role,requestId:requestId(),phase:'queued'}:{...row});
    if(next.some(row=>chosen.includes(row.role)&&previousIds.has(row.requestId)))throw fail('INVALID','Retry a failed reference with a new request ID.');
    if(new Set(next.map(row=>row.requestId)).size!==next.length)throw fail('INVALID','Retry requests must have distinct IDs.');
    plan.roles=next;return dispatch(new Set(chosen));
  }
  return {start,cancel,retryFailed,restore,getStatus,isRunning};
}
