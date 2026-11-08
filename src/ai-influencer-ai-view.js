const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// AI authoring shows production receipts. The manual scene form keeps its own
// existing renderer and remains the sole editor for the same saved draft.
export function renderInfluencerAiWorkspace({tr,esc=escape}={}){
  return `<div class="aiic-workspace"><section class="aiic-materials"><p class="aiic-recovery" data-ai-recovery role="status" hidden></p><div data-ai-material-map></div><div data-ai-joined></div><div class="aiic-status" data-ai-status role="status" aria-live="polite" hidden></div></section><aside class="aiic-inspector"><header><h2>${esc(tr('details'))}</h2></header><div data-ai-material-detail></div><p class="aiic-manual-hint">${esc(tr('manualHint'))}</p></aside></div>`;
}

export function renderInfluencerJoinedShort({tr,esc=escape,cuts=[],assembly={}}={}){
  const duration=row=>Math.max(0,(row.trim?.end??Number(row.draft?.duration||0))-(row.trim?.start||0)),total=assembly.totalDuration??cuts.reduce((sum,row)=>sum+duration(row),0),ready=assembly.readyDuration??cuts.filter(row=>row.production?.selectedAssetId).reduce((sum,row)=>sum+duration(row),0);
  return `<section class="aiic-joined" aria-label="${esc(tr('joinPreview'))}"><strong>${esc(tr('joinPreview'))}</strong><div class="aiic-joined-segments">${cuts.map((row,index)=>`<button type="button" data-ai-action="cut-select" data-id="${esc(row.id)}" class="${row.production?.selectedAssetId?'is-ready':''}" style="flex-grow:${duration(row)||1}" title="${esc(tr('cutNumber',{number:index+1})+' · '+duration(row)+'s')}">${index+1}</button>`).join('')}</div><span>${esc(tr('readyDuration',{ready:Number(ready).toFixed(1),total:Number(total).toFixed(1)}))}</span><button type="button" class="button" data-ai-action="play-assembly"${(assembly.canPreview??(assembly.ready&&!assembly.dirty))?'':' disabled'}>${esc(tr('preview'))}</button></section>`;
}
