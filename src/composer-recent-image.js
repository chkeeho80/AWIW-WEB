// Shared read-only projection of saved image/edit work receipts.
const imageOutputFiles=job=>(job?.files||[]).filter(file=>/\.(?:png|jpe?g|webp|avif)$/i.test(file.filename)&&file.type==='output'&&typeof file.url==='string'&&file.url.startsWith('/api/comfy/'));
const recentImageId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
export function imageRecentWorkRequests(work) {
  const snapshot=work?.snapshot||{},ids=[snapshot.selectedId,...(Array.isArray(snapshot.jobIds)?snapshot.jobIds.slice().reverse():[])].filter(recentImageId);
  return [...new Set(ids)].slice(0,3).map(promptId=>({promptId,environmentId:snapshot.jobEnvironments?.[promptId]||snapshot.historyEnvironmentId||snapshot.environmentId})).filter(row=>recentImageId(row.environmentId));
}
export function imageRecentWorkItem(work,jobs,{unavailable=false}={}) {
  const snapshot=work?.snapshot||{},requests=imageRecentWorkRequests(work),image=(src,provenance='result',assetId)=>({...work,preview:{type:'image',src,provenance,...(assetId?{assetId}:{})},previewStatus:'ready'});
  if(snapshot.editorVisible){
    const saved=snapshot.characterEdit?.savedAsset?.assetId;
    if(recentImageId(saved))return image(`/api/gallery/images/${encodeURIComponent(saved)}/file`,'result',saved);
    const editor=snapshot.editor||{},ai=editor.workspaceVersion?editor.ai:editor,basic=editor.workspaceVersion?editor.basic:null;
    const basicResult=basic?.savedResult;
    if(basicResult&&recentImageId(basicResult.assetId)&&basicResult.sourceId===basic?.source?.id&&basicResult.url===`/api/gallery/images/${encodeURIComponent(basicResult.assetId)}/file`)return image(basicResult.url,'result',basicResult.assetId);
    if(editor.mode!=='basic'){
      const candidate=ai?.candidate||ai?.accepted?.at(-1),source=candidate||ai?.source,environmentId=source?.environmentId||ai?.environmentId;
      if(recentImageId(source?.id)&&recentImageId(environmentId))return image(`/api/comfy/environments/${encodeURIComponent(environmentId)}/image/edit/sources/${encodeURIComponent(source.id)}/file`,candidate?'result':'source');
    }
    if(basic?.source&&recentImageId(basic.source.id)){
      const source=basic.source,expected=`/api/image-postprocessing/sources/${encodeURIComponent(source.id)}/file`;
      if(source.url===expected)return image(expected,'source',recentImageId(source.originalAssetId)?source.originalAssetId:undefined);
    }
  }
  for(const request of requests){
    const job=(jobs||[]).find(row=>row?.promptId===request.promptId&&row.environmentId===request.environmentId);
    if(job?.status!=='complete')continue;
    const files=imageOutputFiles(job),file=job.promptId===snapshot.selectedId?files[snapshot.file]||files[0]:files[0];if(!file)continue;
    const index=Number.isInteger(file.index)?file.index:job.files.indexOf(file),expected=`/api/comfy/environments/${encodeURIComponent(request.environmentId)}/output?${new URLSearchParams({promptId:request.promptId,index:String(index)})}`;
    if(file.url!==expected)continue;
    const assetId=job.assetRegistrations?.[index]?.assetId;
    return image(expected,'result',recentImageId(assetId)?assetId:undefined);
  }
  const pending=(jobs||[]).some(row=>requests.some(request=>request.promptId===row?.promptId&&request.environmentId===row.environmentId)&&['queued','running','submitting','unknown'].includes(row.status));
  return {...work,preview:null,previewStatus:pending?'pending':unavailable?'unavailable':jobs===undefined&&requests.length?'loading':'no-result'};
}
