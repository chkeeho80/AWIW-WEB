import { appRequest } from '../shared/app-request.js';

const endpoint='/api/reminique/model-experience';

// The local id only connects two requests. The server still has to approve
// the control and verify the committed value. Never send values in headers.
export function markControl(entry,choice,{signal,request}={}){
  const gesture=globalThis.crypto?.randomUUID?.();
  if(gesture)entry.token='~'+gesture;
  const body={action:'control',...choice,gesture};
  const reply=request?request(endpoint,body):appRequest(endpoint,{body,signal});
  void reply.then(result=>{
    entry.token=result?.token;
  }).catch(()=>{ entry.token=undefined; });
}

export function controlHeaders(tokens){
  return tokens.length?{'X-AWIW-Work-Controls':tokens.slice(-12).join(',')}:{};
}
