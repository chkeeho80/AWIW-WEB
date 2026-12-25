import {levelShare} from '../shared/image-crop.js';
import sharp from 'sharp';
import {applyPhotoAdjustments,photoAdjustmentKeys} from '../shared/image-postprocessing-photo.js';
import { fail as appFail } from './app-error.mjs';
import { isObject as object } from './plain-values.mjs';

const fail = message => appFail(400, message);
const exact=(value,keys)=>object(value)&&Object.keys(value).every(key=>keys.includes(key));
const integer=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
const multiplier=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=2;
const MAX_PIXELS=40_000_000;

export function normalizeImageTransformOperations(value){
  if(!Array.isArray(value)||!value.length||value.length>16)throw fail('Choose from 1 to 16 image operations.');
  return value.map(command=>{
    if(!object(command))throw fail('Each image operation must be an object.');
    if(command.type==='crop'){
      if(!exact(command,['type','left','top','width','height'])||!integer(command.left,0,MAX_PIXELS)||!integer(command.top,0,MAX_PIXELS)||!integer(command.width,1,MAX_PIXELS)||!integer(command.height,1,MAX_PIXELS)||command.width*command.height>MAX_PIXELS)throw fail('Use an integer crop inside the image, up to 40 megapixels.');
      return {type:'crop',left:command.left,top:command.top,width:command.width,height:command.height};
    }
    if(command.type==='resize'){
      if(!exact(command,['type','width','height','fit','background'])||!integer(command.width,1,8192)||!integer(command.height,1,8192)||command.width*command.height>MAX_PIXELS||command.fit!==undefined&&!['contain','cover','fill'].includes(command.fit)||command.background!==undefined&&!/^#[a-f\d]{6}$/i.test(command.background))throw fail('Choose an output size up to 8192 pixels per edge and 40 megapixels.');
      return {type:'resize',width:command.width,height:command.height,fit:command.fit||'contain',background:command.background||'#000000'};
    }
    if(command.type==='rotate'){
      if(!exact(command,['type','degrees'])||![0,90,180,270].includes(command.degrees))throw fail('Rotate by 0, 90, 180 or 270 degrees.');
      return {type:'rotate',degrees:command.degrees};
    }
    if(command.type==='straighten'){
      if(!exact(command,['type','degrees'])||typeof command.degrees!=='number'||!(command.degrees>=-45&&command.degrees<=45))throw fail('Straighten by -45 to 45 degrees.');
      return {type:'straighten',degrees:command.degrees};
    }
    if(command.type==='flip'){
      if(!exact(command,['type','horizontal','vertical'])||!['horizontal','vertical'].some(key=>typeof command[key]==='boolean')||['horizontal','vertical'].some(key=>command[key]!==undefined&&typeof command[key]!=='boolean'))throw fail('Choose horizontal or vertical image flipping.');
      return {type:'flip',horizontal:command.horizontal===true,vertical:command.vertical===true};
    }
    if(command.type==='adjust'){
      const keys=['brightness','contrast','saturation'];
      if(!exact(command,['type',...keys])||!keys.some(key=>command[key]!==undefined)||keys.some(key=>command[key]!==undefined&&!multiplier(command[key])))throw fail('Brightness, contrast and saturation must be multipliers from 0 to 2.');
      return {type:'adjust',...Object.fromEntries(keys.map(key=>[key,command[key]??1]))};
    }
    // The Color panel of Edit/Image: the same eleven controls and the same pixel math as the screen, each -100..100 with 0 unchanged.
    if(command.type==='photo'){
      if(!exact(command,['type',...photoAdjustmentKeys])||!photoAdjustmentKeys.some(key=>command[key]!==undefined)||photoAdjustmentKeys.some(key=>command[key]!==undefined&&!(typeof command[key]==='number'&&Number.isFinite(command[key])&&command[key]>=-100&&command[key]<=100)))throw fail('Color adjustments must be numbers from -100 to 100.');
      return {type:'photo',...Object.fromEntries(photoAdjustmentKeys.map(key=>[key,command[key]??0]))};
    }
    throw fail('This image operation is unavailable.');
  });
}

// Execute separately to preserve the authored order: libvips normally hoists
// rotations before extraction when every operation shares a single pipeline.
export async function renderImageTransforms(buffer,operations){
  let pixels=buffer;
  for(const command of normalizeImageTransformOperations(operations)){
    let pipeline=sharp(pixels,{limitInputPixels:MAX_PIXELS,failOn:'error'});
    if(command.type==='crop'){
      const metadata=await pipeline.metadata();
      if(command.left+command.width>metadata.width||command.top+command.height>metadata.height)throw fail('The crop extends outside the current image.');
      pipeline=pipeline.extract({left:command.left,top:command.top,width:command.width,height:command.height});
    }else if(command.type==='resize')pipeline=pipeline.resize(command.width,command.height,{fit:command.fit,background:command.background,kernel:'lanczos3'});
    else if(command.type==='rotate')pipeline=pipeline.rotate(command.degrees);
    else if(command.type==='straighten'){
      // As on the screen: turned a little, then cut to the part with no empty corner, in the same proportions.
      const {width,height}=await pipeline.metadata(),share=levelShare({straighten:command.degrees,quarter:0,rect:{width,height}});
      if(share){
        const {data,info}=await pipeline.rotate(command.degrees,{background:'#00000000'}).png().toBuffer({resolveWithObject:true});
        const wide=Math.max(1,Math.floor(info.width*share.width)),tall=Math.max(1,Math.floor(info.height*share.height));
        pipeline=sharp(data).extract({left:Math.floor((info.width-wide)/2),top:Math.floor((info.height-tall)/2),width:wide,height:tall});
      }
    }
    else if(command.type==='flip'){if(command.horizontal)pipeline=pipeline.flop();if(command.vertical)pipeline=pipeline.flip();}
    else if(command.type==='photo'){
      const {data,info}=await pipeline.ensureAlpha().raw().toBuffer({resolveWithObject:true});
      applyPhotoAdjustments({data:new Uint8ClampedArray(data.buffer,data.byteOffset,data.length),width:info.width,height:info.height},command);
      pipeline=sharp(data,{raw:{width:info.width,height:info.height,channels:4}});
    }
    else if(command.type==='adjust'){
      pipeline=pipeline.modulate({brightness:command.brightness,saturation:command.saturation});
      if(command.contrast!==1)pipeline=pipeline.linear(command.contrast,128*(1-command.contrast));
    }
    pixels=await pipeline.png().toBuffer();
  }
  const metadata=await sharp(pixels).metadata();
  return {buffer:pixels,width:metadata.width,height:metadata.height};
}

export function normalizeImageTransformRequest(body){
  if(!exact(body,['sourceId','operations','lutId','lutStrength','name','requestId','signature','format'])||typeof body.sourceId!=='string'||!/^post_[a-f0-9-]{36}$/.test(body.sourceId))throw fail('Choose one existing local image editing source.');
  if(body.name!==undefined&&(typeof body.name!=='string'||body.name.length>200||/[\u0000-\u001f]/.test(body.name)))throw fail('Use a short output image name.');
  if(body.lutId!==undefined&&(typeof body.lutId!=='string'||!/^lut_[a-f0-9]{64}$/.test(body.lutId)))throw fail('Choose a registered local LUT.');
  if(body.lutStrength!==undefined&&(typeof body.lutStrength!=='number'||!Number.isFinite(body.lutStrength)||body.lutStrength<0||body.lutStrength>1))throw fail('LUT strength must be from 0 to 1.');
  if(body.requestId!==undefined&&(typeof body.requestId!=='string'||! /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(body.requestId)))throw fail('Use one UUID request identity.');
  return {sourceId:body.sourceId,operations:normalizeImageTransformOperations(body.operations),...Object.fromEntries(['lutId','lutStrength','name','requestId','signature','format'].filter(key=>body[key]!==undefined).map(key=>[key,body[key]]))};
}
