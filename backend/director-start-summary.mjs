const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const timestamp=row=>Math.max(0,...['updatedAt','savedAt','createdAt'].map(key=>Date.parse(row?.[key])||0));

// Browse cards need one exact saved asset receipt, not full Film projections,
// media probes, history hydration or a production-materials inventory scan.
export function directorStartThumbnailAssets(db,projects,{limit=24}={}){
  const result=new Map(),rows=projects.filter(row=>!row.deletedAt).slice().sort((a,b)=>timestamp(b)-timestamp(a)||a.id.localeCompare(b.id)).slice(0,limit);
  const exists=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='director_external_film_operations'").get();
  const latest=exists?db.prepare(`SELECT json_extract(payload,'$.result.assetId') AS asset_id
    FROM director_external_film_operations WHERE project_id=? AND status='succeeded'
    AND json_extract(payload,'$.projectId')=project_id
    AND json_extract(payload,'$.result.saveStatus')='saved'
    AND json_type(payload,'$.result.assetId')='text' ORDER BY rowid DESC LIMIT 1`):null;
  for(const project of rows){
    const retained=latest?.get(project.id)?.asset_id;
    const legacy=(project.execution?.exports||[]).filter(row=>row.status==='complete'&&!row.deletedAt&&row.fileAvailable!==false&&identifier(row.assetId)).at(-1)?.assetId;
    const assetId=identifier(retained)?retained:legacy;
    if(identifier(assetId))result.set(project.id,assetId);
  }
  return result;
}
