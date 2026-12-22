export const path='/api/comfy/model-notices/minimax-h3';
export const link=value=>{try{const url=new URL(value);return url.protocol==='https:'?url.href:'';}catch{return '';}};
export const valid=value=>value?.id==='minimax-h3'&&typeof value.version==='string'&&value.version.length>0&&value.version.length<120&&typeof value.acknowledged==='boolean'&&link(value.licenseUrl)&&link(value.requestUrl);
