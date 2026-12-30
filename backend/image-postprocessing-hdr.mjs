import { promises as fs } from 'node:fs';
import { resolve,join } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { embedPostprocessingMetadata } from './image-postprocessing.mjs';
import { POSTPROCESS_MAX_BYTES } from './image-postprocessing-source.mjs';
import { managedOutputDirectory, verifiedCharacterOutput } from './generation-output-folders.mjs';
import { fail } from './app-error.mjs';
import { caseKey as key } from './file-paths.mjs';

async function anchor(directory){
  const path=resolve(directory);await fs.mkdir(path,{recursive:true});const initial=await fs.lstat(path),real=await fs.realpath(path);
  if(!initial.isDirectory()||initial.isSymbolicLink()||key(real)!==key(path))throw fail(409,'The HDR output folder cannot be redirected.');
  return {path,async check(){const current=await fs.lstat(path);if(!current.isDirectory()||current.isSymbolicLink()||current.dev!==initial.dev||current.ino!==initial.ino||key(await fs.realpath(path))!==key(real))throw fail(409,'The HDR output folder changed. Restore it before saving.');}};
}
export async function createImagePostprocessingHdr({postprocessing,hdr,outputDirectory,managedOutputRoot,indexImageAsset}={}){
  const output=await anchor(outputDirectory),previews=await anchor(join(output.path,'.awiw-image-previews'));
  let closed=false;const pending=new Set();
  async function save(body,signal){
    if(closed)throw fail(503,'Image editing is closed.');
    if(typeof body.environmentId!=='string'||!body.environmentId)throw fail(400,'Choose a ComfyUI execution environment for HDR export.');
    const rendered=await postprocessing.render(body);
    const characterOutput=rendered.source.characterOutput?verifiedCharacterOutput(rendered.source.characterOutput):null;
    if(characterOutput&&!managedOutputRoot)throw fail(503,'The managed Character output root is unavailable.');
    const target=characterOutput?await anchor(await managedOutputDirectory(managedOutputRoot,characterOutput.folder)):output;
    const hdrBackground=body.hdrBackground??'#ffffff';
    if(typeof hdrBackground!=='string'||!/^#[0-9a-f]{6}$/i.test(hdrBackground))throw fail(400,'Choose a valid HDR background color.');
    // AVIF's native SVT-AV1 writer accepts RGB only. Composite explicitly using
    // the chosen background; this also handles fractional crop edge alpha.
    const hdrInput=await sharp(rendered.buffer).flatten({background:hdrBackground}).removeAlpha().png().toBuffer();
    const converted=await hdr.convert(body.environmentId,{buffer:hdrInput,targetNits:body.targetNits??650,executionBinding:body.executionBinding,signal});
    signal?.throwIfAborted();if(closed)throw fail(503,'Image editing is closed.');
    const [original,preview]=await Promise.all([sharp(converted.buffer,{limitInputPixels:40_000_000}).metadata(),sharp(converted.preview,{limitInputPixels:40_000_000}).metadata()]);
    if(!(['heif','avif'].includes(original.format))||original.bitsPerSample!==10||original.width!==rendered.width||original.height!==rendered.height||preview.format!=='png'||preview.width!==rendered.width||preview.height!==rendered.height)throw fail(502,'The HDR file and its SDR preview do not match the edited image.');
    const provenance={...rendered.postprocessing,type:'hdr',operation:'sdr-to-hdr',engine:'Filerobot + ComfyUI ImageSDRToHDR',colorSpace:'Rec.2020 HLG',bitDepth:10,format:'avif',targetNits:converted.targetNits,hdrBackground,environmentId:converted.environmentId,promptId:converted.promptId};
    const previewBuffer=embedPostprocessingMetadata(converted.preview,{...rendered.source.generationText,awiw_postprocessing:provenance});
    if(previewBuffer.length>POSTPROCESS_MAX_BYTES)throw fail(413,'The HDR preview and preserved metadata exceed 64 MiB. Reduce its dimensions before saving.');
    const id=randomUUID(),stem=String(body.name||rendered.source.name||'Image').split(/[\\/]/).at(-1).replace(/\.[^.]*$/,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').slice(0,100)||'Image';
    const filename=join(target.path,stem+'-HDR-'+id+'.avif'),previewPath=join(previews.path,id+'.png');
    await target.check();await previews.check();await fs.writeFile(previewPath,previewBuffer,{flag:'wx'});await fs.writeFile(filename,converted.buffer,{flag:'wx'});await target.check();await previews.check();
    const {path:_file,...indexed}=await indexImageAsset(filename,{outputRoot:target.path,previewPath,postprocessing:provenance})||{};
    if(!indexed.assetId)throw fail(503,'The HDR image was saved but could not be added to Assets.');
    return {...indexed,width:rendered.width,height:rendered.height,url:`/api/gallery/images/${encodeURIComponent(indexed.assetId)}/file`,previewUrl:`/api/gallery/images/${encodeURIComponent(indexed.assetId)}/thumbnail`,postprocessing:provenance};
  }
  async function handle({path,method,body,query,signal}){
    if(path==='/api/image-postprocessing/hdr-capabilities'&&method==='GET')return {data:await hdr.capabilities(query.get('environmentId')||'')};
    if(path!=='/api/image-postprocessing/hdr'||method!=='POST')return null;
    const task=save(body||{},signal);pending.add(task);try{return {status:201,data:await task};}finally{pending.delete(task);}
  }
  return {handle,async close(){closed=true;await Promise.allSettled([...pending]);}};
}
