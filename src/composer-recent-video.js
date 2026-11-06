// Shared read-only projection of recorded video exports.
export function videoRecentWorkItem(project) {
  if(project?.preview?.type==='video'&&typeof project.preview.src==='string')return {...project,preview:project.preview};
  const records=(project?.exports||[]).filter(row=>row?.status==='complete'&&!row.deletedAt).slice().reverse();
  for(const row of records){
    const assetId=row.saveStatus==='saved'&&row.outputAvailable!==false&&typeof row.assetId==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(row.assetId)?row.assetId:'';
    if(assetId)return {...project,preview:{type:'video',src:`/api/gallery/images/${encodeURIComponent(assetId)}/file`,poster:`/api/gallery/images/${encodeURIComponent(assetId)}/thumbnail`,assetId,provenance:'result'}};
    const prefix=`/api/comfy/environments/${encodeURIComponent(project.environmentId||'')}/video/project-exports/${encodeURIComponent(row.id||'')}`;
    const src=row.fileAvailable===false?'':row.previewUrl===prefix+'/preview'?row.previewUrl:row.url===prefix+'/file'?row.url:'';
    if(src)return {...project,preview:{type:'video',src,provenance:'result'}};
  }
  return {...project,preview:null,previewStatus:project?.previewStatus||(['running','stopping'].includes(project?.run?.status)?'pending':records.length?'unavailable':'no-result')};
}
