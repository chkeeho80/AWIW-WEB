/** Report exactly one currently visible detail to the app, across the shadow root. */
export function reportDetail(host:HTMLElement,id?:string){
  if(host.dataset.assetId===id)return;
  if(id){host.dataset.assetDetail='';host.dataset.assetId=id;}
  else{delete host.dataset.assetDetail;delete host.dataset.assetId;}
}
