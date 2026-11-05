import sharp from 'sharp';
export async function imageTransformPreviewResult(value){
  const match=typeof value?.dataUrl==='string'&&/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value.dataUrl);
  if(!match||match[1].length>90*1024**2||!Number.isInteger(value.width)||!Number.isInteger(value.height)||value.width<1||value.height<1)throw Object.assign(new Error('The image transform preview is unavailable.'),{statusCode:502});
  const input=Buffer.from(match[1],'base64');if(input.toString('base64')!==match[1])throw Object.assign(new Error('The image preview encoding is invalid.'),{statusCode:502});
  const result=await sharp(input,{limitInputPixels:100000000}).resize({width:768,height:768,fit:'inside',withoutEnlargement:true}).webp({quality:88}).toBuffer({resolveWithObject:true});
  const data={width:value.width,height:value.height,preview:{width:result.info.width,height:result.info.height,mimeType:'image/webp'},perceptionVerified:false};
  return {structuredContent:{data},content:[{type:'text',text:JSON.stringify({data})},{type:'image',mimeType:'image/webp',data:result.data.toString('base64')}]};
}
