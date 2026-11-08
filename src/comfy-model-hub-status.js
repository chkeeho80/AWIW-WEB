const statuses=new Set(['verified','present','outside-paths','candidates','conflict','unknown','missing','partial']);

export function modelHubVariantStatus(variant){
  return variant?.status||'unknown';
}

// Finding an alternative does not replace a choice the user made deliberately.
export function modelHubDefaultVariant(component,selectedId){
  const variants=component.variants||[],selected=variants.find(item=>item.id===selectedId);
  if(selected)return selected;
  const original=variants.find(item=>item.id===component.defaultVariantId)||variants[0];
  if(original?.status==='verified')return original;
  const preferred=variants.find(item=>item.id===component.preferredVariantId);
  if(preferred?.status==='verified'&&preferred.presetCompatible!==false)return preferred;
  return variants.find(item=>item.status==='verified'&&item.presetCompatible!==false)||original;
}

// The catalogue covers published files, not all custom models in a family.
export function modelHubBundleStatus(bundle){
  return statuses.has(bundle.availabilityStatus)?bundle.availabilityStatus:'unknown';
}

// Count required components, not alternative quantizations or runtime support.
// A partly installed bundle can still have genuinely missing files; it must not
// look like a bundle whose existing files are merely awaiting identity checks.
export function modelHubBundleFileSummary(bundle){
  const status=modelHubBundleStatus(bundle),required=(bundle.components||[]).filter(component=>component.required!==false);
  const counts={required:required.length,verified:0,missing:0,unverified:0,unknown:0,outside:0,conflict:0};
  const complete=required.length>0&&required.every(component=>statuses.has(component.availabilityStatus)&&component.availabilityStatus!=='partial');
  for(const component of required){
    const state=component.availabilityStatus;
    if(state==='verified')counts.verified++;
    else if(state==='missing')counts.missing++;
    else if(state==='present'||state==='candidates')counts.unverified++;
    else if(state==='outside-paths')counts.outside++;
    else if(state==='conflict')counts.conflict++;
    else counts.unknown++;
  }
  if(!complete)return {status:'unknown',sourceStatus:status,label:'fileStatusMetadataIncomplete',count:null,counts,complete:false};
  let label='fileStatusUnchecked',count=counts.unknown;
  if(status==='verified'){label='fileStatusVerified';count=counts.verified;}
  else if(status==='outside-paths'){label='fileStatusOutside';count=counts.outside;}
  else if(status==='conflict'){label='fileStatusConflict';count=counts.conflict;}
  else if(status==='missing'||status==='partial'&&counts.missing){label='fileStatusMissing';count=counts.missing;}
  else if(status==='present'||status==='candidates'||status==='partial'&&counts.unverified){label='fileStatusUnverified';count=counts.unverified;}
  else if(status==='partial'&&!counts.unknown){label='fileStatusIncomplete';count=0;}
  return {status,label,count,counts,complete:true};
}
