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
