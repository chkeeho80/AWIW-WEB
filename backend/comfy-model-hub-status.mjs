// File availability describes published catalog files, not runtime support for a
// model family. A size or filename match cannot establish model identity.
export function describeHubVariant({spec,found,destinations,issues=[],remote}){
  const verified=found.filter(file=>file.match==='sha256'),configured=verified.filter(file=>file.configured);
  const named=found.filter(file=>file.match==='filename'&&file.configured),mismatch=found.filter(file=>file.match==='mismatch');
  const candidates=found.filter(file=>file.match==='candidate'||file.match==='filename'&&!file.configured);
  const status=configured.length?'verified':verified.length?'outside-paths':named.length?'present':mismatch.length?'conflict':candidates.length?'candidates':issues.length||!destinations.length?'unknown':'missing';
  const localReason=[...issues,
    ...(mismatch.length?['Files with this name differ from the published file. They will not be overwritten.']:[]),
    ...(status==='outside-paths'?['The exact published file was found, but its folder is not configured for this model category in ComfyUI. Check the required loader and Launcher model paths before using it.']:[]),
    ...(status==='candidates'?['Possible local files were found. Check existing files to compare their full SHA256 before deciding whether this published file is installed.']:[]),
    ...(!destinations.length?['This model category has no known path in the selected ComfyUI installation.']:[])
  ].filter(Boolean).filter((value,index,all)=>all.indexOf(value)===index).join('\n');
  const visible=found.filter(file=>file.named||file.match==='sha256');
  return {...spec,provider:'huggingface',author:spec.repo.split('/')[0],remoteStatus:remote?.remoteStatus||'unchecked',remoteReason:remote?.error||'',status,
    installedPaths:visible.map(file=>file.path),verifiedPaths:verified.map(file=>file.path),
    matches:visible.map(({path,sizeBytes,sha256,match,configured,source})=>({path,sizeBytes,sha256,match,configured,source})),
    candidateCount:candidates.length,destinations,destinationId:destinations[0]?.id||null,localReason,reason:localReason};
}

export function describeHubComponent(component){
  const variants=component.variants||[],original=variants.find(item=>item.id===component.defaultVariantId)||variants[0];
  const verified=variants.filter(item=>item.status==='verified'),present=variants.filter(item=>item.status==='present');
  const preferred=original?.status==='verified'?original:verified.find(item=>item.presetCompatible!==false)||original;
  const availabilityStatus=verified.length?'verified':present.length?'present':variants.some(item=>item.status==='outside-paths')?'outside-paths':variants.some(item=>item.status==='conflict')?'conflict':variants.some(item=>item.status==='candidates')?'candidates':variants.some(item=>item.status==='unknown')||!variants.length?'unknown':'missing';
  return {...component,availabilityStatus,preferredVariantId:preferred?.id||null,availableVariantIds:[...verified,...present].map(item=>item.id)};
}

export function describeHubBundle(bundle){
  const components=(bundle.components||[]).map(describeHubComponent),required=components.filter(item=>item.required!==false),statuses=required.map(item=>item.availabilityStatus);
  const found=statuses.filter(status=>status==='verified'||status==='present').length;
  const availabilityStatus=!required.length?'unknown':statuses.every(status=>status==='verified')?'verified':found===required.length?'present':statuses.includes('outside-paths')?'outside-paths':statuses.includes('conflict')?'conflict':found?'partial':statuses.includes('candidates')?'candidates':statuses.includes('unknown')?'unknown':'missing';
  return {...bundle,components,availabilityStatus,availability:{requiredCount:required.length,verifiedCount:statuses.filter(status=>status==='verified').length,foundCount:found,missingComponentIds:required.filter(item=>item.availabilityStatus==='missing').map(item=>item.id),uncheckedComponentIds:required.filter(item=>['present','candidates','unknown'].includes(item.availabilityStatus)).map(item=>item.id)}};
}
