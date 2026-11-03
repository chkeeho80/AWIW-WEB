// A landing page reads recorded receipts only. It must never recover history,
// poll ComfyUI, start asset registration, or rewrite the job it is displaying.
export function composerRecentJob(job,{environmentId,promptId,kind}={}){
  if(!['image','music','radio'].includes(kind)||!job||job.environmentId!==environmentId||job.promptId!==promptId||job.origin!=='composer-'+kind)return null;
  return {promptId,environmentId,status:job.status,createdAt:job.submittedAt,outputsFinalized:job.outputsFinalized===true,readOnly:true,
    files:(job.files||[]).slice(0,64).map((file,index)=>({filename:file.filename,format:file.format,type:file.type,index,url:'/api/comfy/environments/'+encodeURIComponent(environmentId)+'/output?promptId='+encodeURIComponent(promptId)+'&index='+index})),
    ...(job.assetRegistrations?{assetRegistrations:structuredClone(job.assetRegistrations)}:{})};
}
