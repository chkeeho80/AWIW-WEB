import * as z from 'zod/v4';
import {createHttpTool, readonlyHints} from './tool-support.mjs';

// My signature (Edit › Image › Signature): the same owner as the manual panel. Saved signatures are white shapes
// kept with two colours (light for dark places, dark for bright places); a stamp always makes a new copy and keeps
// the original picture and its generation metadata.
const base='/api/image-postprocessing/signatures',sigId=z.string().regex(/^sig_[a-f0-9-]{36}$/),colour=z.string().regex(/^#[0-9a-f]{6}$/i);
const enc=encodeURIComponent,write=(idempotent=false)=>({readOnlyHint:false,destructiveHint:false,idempotentHint:idempotent,openWorldHint:false});
const placement=z.strictObject({
  signatureId:sigId,
  anchor:z.number().int().min(0).max(8).optional().describe('0 top-left … 4 centre … 8 bottom-right, kept inside a small margin. Omit to place by x/y.'),
  x:z.number().finite().min(0).max(1).optional(),y:z.number().finite().min(0).max(1).optional(),
  width:z.number().finite().min(.02).max(1).describe('Signature width as a share of the picture width; 0.18 is the panel default.'),
  angle:z.number().finite().min(-180).max(180).optional(),opacity:z.number().finite().min(.1).max(1).optional(),
  tone:z.enum(['auto','light','dark']).optional().describe('auto reads the picture under the signature: brightness above 0.55 uses the dark colour.'),
  halo:z.boolean().optional().describe('A soft shadow in the opposite colour under the signature. Default on.'),
}).refine(value=>value.anchor!==undefined||(value.x!==undefined&&value.y!==undefined),'Give an anchor, or x and y.');

export function createAppSignatureTools(http){
  const tool=(name,title,description,shape,request,annotations,summary)=>createHttpTool(http,{name:'app_signature_'+name,title,description,inputSchema:z.strictObject(shape),request,annotations,appEffect:{domain:'image-edit',action:'signature-'+name,confirmation:'none',summary}});
  const tools=[
    tool('list','List my signatures','Read the saved signatures with their kind (shape or image), name and light/dark colours. Read before stamping.',{},()=>({path:base}),readonlyHints,'Read saved signatures'),
    tool('draw','Draw signature candidates','Draw handwritten signature candidates with the local ComfyUI image models. Looks: pen (fountain-pen autograph), penBold (bold-pen autograph), script (copperplate), callig (fine-brush calligraphy), brush (bold brush), logo (circle logo). Returns short-lived drafts (draftId and a file URL) that are not saved until app_signature_save. Each picture takes about 15–40 seconds.',
      {environmentId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),text:z.string().min(1).max(40).regex(/^[^"\u0000-\u001f]+$/),look:z.enum(['pen','penBold','script','callig','brush','logo']),models:z.array(z.enum(['flux3-image-klein','qwen-image-2.1'])).min(1).max(2).optional(),count:z.number().int().min(1).max(4).optional()},
      x=>({method:'POST',path:base+'/drafts',body:x}),write(),'Draw signature drafts'),
    tool('save','Save a drawn signature','Keep one drawn draft as a saved signature. Colours default to white and near-black; change them later with app_signature_update.',
      {draftId:z.string().regex(/^sigdraft_[a-f0-9-]{36}$/),name:z.string().min(1).max(60),light:colour.optional(),dark:colour.optional()},x=>({method:'POST',path:base,body:x}),write(),'Save a signature'),
    tool('update','Change a signature name or colours','Change the name, the light colour (used on dark places) or the dark colour (used on bright places). Pictures stamped earlier keep their colours.',
      {signatureId:sigId,name:z.string().min(1).max(60).optional(),light:colour.optional(),dark:colour.optional()},({signatureId,...body})=>({method:'PUT',path:base+'/'+enc(signatureId),body}),write(true),'Change a signature'),
    tool('stamp_image','Stamp a signature on a picture','Stamp a saved signature on one registered image asset and save the result as a NEW PNG asset next to it. The original and its generation metadata stay; the copy records the placement and the colour used (toneUsed, brightness). Call once per picture for a batch.',
      {assetId:z.string().regex(/^image_[a-f0-9-]{36}$/),signature:placement},x=>({method:'POST',path:base+'/stamp',body:x}),write(),'Stamp a signature on a copy'),
  ];
  // A video: the signature drawn alone in the chosen colour becomes the work's watermark picture.
  const markSchema=z.strictObject({signatureId:sigId,tone:z.enum(['light','dark']),angle:z.number().finite().min(-180).max(180).optional(),halo:z.boolean().optional()});
  tools.push({
    name:'awiw_app_signature_video_mark',title:'Use my signature as a video watermark',
    description:'Draw a saved signature in its light or dark colour and import it as the watermark picture of a video edit (Edit › Video › Watermark). Returns the image source id; then set settings.watermark {enabled:true,type:"image",imageSourceId,width,x,y,opacity} with awiw_app_video_edit_work_update. A video has one watermark colour for its whole length: choose light for dark footage, dark for bright footage.',
    inputSchema:markSchema,
    annotations:write(),appEffect:{domain:'video',action:'signature-mark',confirmation:'none',summary:'Prepare a signature watermark'},
    async execute(input,{signal,actor,operationExecution}={}){
      const parsed=markSchema.parse(input),options={signal,...(actor?{actor}:{}),...(operationExecution?{operationExecution}:{})};
      const {signatureId,...body}=parsed,drawn=await http.request({method:'POST',path:base+'/'+enc(signatureId)+'/layer',body},options);
      const imported=await http.request({method:'POST',path:'/api/edit-video/images',body:{name:String(drawn.name||'signature').slice(0,80)+'.png',dataUrl:drawn.dataUrl}},options);
      return {signatureId,tone:drawn.tone,width:drawn.width,height:drawn.height,source:imported?.source??imported};
    },
  });
  return tools;
}
