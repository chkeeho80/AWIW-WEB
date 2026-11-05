import * as z from 'zod/v4';
import {createHttpTool} from './tool-support.mjs';
const maxPixels=40_000_000,cropDimension=z.number().int().positive().max(maxPixels),dimension=z.number().int().positive().max(8192),color=z.string().regex(/^#[0-9a-f]{6}$/i);
const pixelArea=value=>value.width*value.height<=maxPixels;
const operations=z.array(z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('crop'),left:z.number().int().nonnegative().max(maxPixels),top:z.number().int().nonnegative().max(maxPixels),width:cropDimension,height:cropDimension}).refine(pixelArea,'Use up to 40 megapixels.'),
  z.strictObject({type:z.literal('resize'),width:dimension,height:dimension,fit:z.enum(['contain','cover','fill']).optional(),background:color.optional()}).refine(pixelArea,'Use up to 40 megapixels.'),
  z.strictObject({type:z.literal('rotate'),degrees:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)])}),
  z.strictObject({type:z.literal('flip'),horizontal:z.boolean().optional(),vertical:z.boolean().optional()}).refine(value=>value.horizontal!==undefined||value.vertical!==undefined,'Choose horizontal or vertical flipping.'),
  z.strictObject({type:z.literal('adjust'),brightness:z.number().finite().min(0).max(2).optional(),contrast:z.number().finite().min(0).max(2).optional(),saturation:z.number().finite().min(0).max(2).optional()}).refine(value=>['brightness','contrast','saturation'].some(key=>value[key]!==undefined),'Choose a brightness, contrast or saturation adjustment.'),
])).min(1).max(16);
export function createAppImageTransformTools(http){
  const shape={sourceId:z.string().regex(/^post_[a-f0-9-]{36}$/),operations,lutId:z.string().regex(/^lut_[a-f0-9]{64}$/).optional(),lutStrength:z.number().finite().min(0).max(1).optional(),name:z.string().max(200).regex(/^[^\u0000-\u001f]*$/).optional(),requestId:z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i).optional()};
  return ['preview','save'].map(action=>createHttpTool(http,{name:'app_postprocess_transform_'+action,title:action==='preview'?'Preview an image transform':'Save an image transform',
    description:'Use the Edit/Image common source and transform owner for ordered crop, resize, rotate, flip and basic color adjustments. Prepare a postprocess source first. Crop coordinates are pixels in the CURRENT intermediate image; rotation uses 0/90/180/270 degrees. Resize supports up to 8192 pixels per edge; crop and resize are limited to 40 megapixels. Flip accepts horizontal and/or vertical booleans. Specify at least one adjustment; other brightness/contrast/saturation values default to 1. Original media and generation metadata are preserved. No arbitrary path, URL, filter, browser-rendered bytes or freehand vendor state is accepted. '+(action==='preview'?'Returns actual transformed pixels as a bounded native image preview; a transport receipt is not quality verification.':'Creates a new PNG asset. Use a stable requestId to recover the same retained save after a lost reply. Read/show the returned assetId for actual output.'),
    inputSchema:z.strictObject(shape),request:input=>({method:'POST',path:'/api/image-postprocessing/transform-'+action,body:input}),
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:action==='preview',openWorldHint:false},appEffect:{domain:'image-edit',action:'transform-'+action,confirmation:'none',summary:'Apply bounded image transforms while preserving the original.'}}));
}
