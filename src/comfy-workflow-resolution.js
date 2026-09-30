// Image dimensions can describe an upscaled export rather than its first
// generation. Retain that evidence and recommend an editable base size.
export const isWorkflowDimension=value=>Number.isInteger(value)&&value>=512&&value<=2048&&value%64===0;
const sourceDimension=value=>Number.isSafeInteger(value)&&value>0&&value<=1_000_000;
const pair=(width,height)=>sourceDimension(width)&&sourceDimension(height);

export function recommendWorkflowResolution({sourceWidth,sourceHeight,width,height,dimensionsOrigin='generation',recipeId='',defaultWidth=1024,defaultHeight=1024}={}){
 const source=pair(sourceWidth,sourceHeight)?{sourceWidth,sourceHeight}:{};
 const provided=pair(width,height),image=pair(sourceWidth,sourceHeight);
 const origin=provided?(dimensionsOrigin==='image'?'image':'generation'):image?'image':'default';
 if(origin==='default')return{width:isWorkflowDimension(defaultWidth)?defaultWidth:1024,height:isWorkflowDimension(defaultHeight)?defaultHeight:1024,...source,exact:true,origin};
 const referenceWidth=provided?width:sourceWidth,referenceHeight=provided?height:sourceHeight;
 if(origin==='generation'&&isWorkflowDimension(referenceWidth)&&isWorkflowDimension(referenceHeight))return{width:referenceWidth,height:referenceHeight,...source,exact:true,origin};
 const ratio=referenceWidth/referenceHeight,sd15=recipeId==='sd15-checkpoint';
 const shortEdge=sd15?512:1024,maxEdge=sd15?768:1536;
 const preferredEdge=Math.max(512,Math.min(maxEdge,Math.max(referenceWidth,referenceHeight),shortEdge*Math.max(ratio,1/ratio)));
 // Search the allowed grid rather than rounding the two sides independently.
 // Keep aspect ratio close while favoring a practical size for this family.
 let best=null;
 for(let w=512;w<=maxEdge;w+=64)for(let h=512;h<=maxEdge;h+=64){
  const score=4*Math.abs(Math.log((w/h)/ratio))+Math.abs(Math.log(Math.max(w,h)/preferredEdge));
  if(!best||score<best.score)best={width:w,height:h,score};
 }
 return{width:best.width,height:best.height,...source,exact:best.width===referenceWidth&&best.height===referenceHeight,origin};
}

export function workflowUpscaleDimensions(width,height,target){
 const longEdge=target==='2k'?2048:target==='4k'?4096:0;
 if(!isWorkflowDimension(width)||!isWorkflowDimension(height)||!longEdge||longEdge<=Math.max(width,height))return null;
 const scale=longEdge/Math.max(width,height);
 if(scale>8)return null;
 return{width:Math.round(width*scale),height:Math.round(height*scale),longEdge,scale};
}
