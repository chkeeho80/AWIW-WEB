import { appRequest } from '../shared/app-request.js';
export function createComposerWorkStore({fetcher=(...args)=>fetch(...args)}={}) {
  async function request(kind, body, controls) {
    return appRequest('/api/composer/works/'+encodeURIComponent(kind),{method:body?'PUT':'GET',body:body||undefined,headers:body?controls:undefined,fetcher});
  }
  return {load:kind=>request(kind),save:(kind,body,controls)=>request(kind,body,controls)};
}
