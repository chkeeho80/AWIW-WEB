export function createComposerWorkStore({fetcher=(...args)=>fetch(...args)}={}) {
  async function request(kind, body, controls) {
    const response=await fetcher('/api/composer/works/'+encodeURIComponent(kind),{method:body?'PUT':'GET',headers:body?{'Content-Type':'application/json','X-AWIW-Request':'1',...controls}:{},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json();
    if(!response.ok)throw Object.assign(new Error(data.error?.message || data.message || response.statusText),{status:response.status});
    return data;
  }
  return {load:kind=>request(kind),save:(kind,body,controls)=>request(kind,body,controls)};
}
