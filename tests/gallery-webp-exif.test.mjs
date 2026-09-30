import test from 'node:test';
import assert from 'node:assert/strict';
import {readImageMetadata,galleryMetadataRevision} from '../backend/gallery-metadata.mjs';

// Same EXIF fields used by ComfyUI / GenerationArchive, independent of PNG
// text chunks. Read from an in-memory file descriptor; no user files involved.
function exif(entries,{little=true,header=false}={}){
 const u16=(b,v,p)=>little?b.writeUInt16LE(v,p):b.writeUInt16BE(v,p);
 const u32=(b,v,p)=>little?b.writeUInt32LE(v,p):b.writeUInt32BE(v,p);
 const values=entries.map(([tag,text])=>[tag,Buffer.from(text+'\0')]);
 let offset=8+2+12*entries.length+4;
 const buf=Buffer.alloc(offset+values.reduce((n,[,v])=>n+v.length,0));
 buf.write(little?'II':'MM');u16(buf,42,2);u32(buf,8,4);u16(buf,entries.length,8);
 values.forEach(([tag,value],index)=>{const p=10+12*index;u16(buf,tag,p);u16(buf,2,p+2);u32(buf,value.length,p+4);u32(buf,offset,p+8);value.copy(buf,offset);offset+=value.length;});
 return header?Buffer.concat([Buffer.from('Exif\0\0'),buf]):buf;
}
function chunk(type,data){const head=Buffer.alloc(8);head.write(type);head.writeUInt32LE(data.length,4);return Buffer.concat([head,data,Buffer.alloc(data.length%2)]);}
function webp(data){
 const dimensions=Buffer.alloc(10);dimensions.writeUIntLE(1023,4,3);dimensions.writeUIntLE(1535,7,3);
 const body=Buffer.concat([Buffer.from('WEBP'),chunk('VP8X',dimensions),chunk('XMP ',Buffer.from('odd')),chunk('EXIF',data)]);
 const head=Buffer.alloc(8);head.write('RIFF');head.writeUInt32LE(body.length,4);return Buffer.concat([head,body]);
}
const inspect=bytes=>readImageMetadata({async read(buffer,offset,length,position){bytes.copy(buffer,offset,position,position+length);return{bytesRead:length};}},bytes.length);
const workflow={nodes:[{id:1,type:'SaveImage',title:'워크플로'}],extra:{notes:'long workflow '.repeat(3500)}};
const graph={'1':{class_type:'SaveImage',inputs:{filename_prefix:'output'}}};

test('WebP Make/Model prefixes preserve real workflows over 32 KiB and API graphs in both TIFF byte orders',async()=>{
 for(const little of [true,false])for(const header of [true,false]){
  const result=await inspect(webp(exif([[0x010f,'workflow:'+JSON.stringify(workflow)],[0x0110,'prompt:'+JSON.stringify(graph)],[0x9286,'a lake\nSteps: 10, Seed: 88']],{little,header})));
  assert.equal(result.status,'available');assert.equal(result.format,'WebP');assert.equal(result.width,1024);assert.equal(result.height,1536);
  assert.deepEqual(result.workflow,workflow);assert.deepEqual(result.promptGraph,graph);assert.equal(result.positive,'a lake');
 }
});

test('camera Make/Model are not workflows, and prompt-only EXIF stays a separate API graph',async()=>{
 const camera=await inspect(webp(exif([[0x010f,'Camera vendor'],[0x0110,'Camera model']])));
 assert.equal(camera.status,'not_found');assert.equal(camera.workflow,null);assert.equal(camera.promptGraph,null);
 const api=await inspect(webp(exif([[0x0110,'prompt:'+JSON.stringify(graph)]])));
 assert.equal(api.workflow,null);assert.deepEqual(api.promptGraph,graph);
 const broken=await inspect(webp(exif([[0x010f,'workflow:{broken']])));
 assert.equal(broken.workflow,null);assert.equal(broken.status,'invalid');
 const oversized=await inspect(webp(exif([[0x010f,'workflow:'+JSON.stringify({nodes:[],notes:'x'.repeat(1024*1024)})]])));
 assert.equal(oversized.status,'invalid');assert.match(oversized.error,/limit/);
});

test('JPEG reads the same tagged workflow without treating its extension as absence',async()=>{
 const tiff=exif([[0x010f,'workflow:'+JSON.stringify(workflow)]],{header:true}),length=Buffer.alloc(2);length.writeUInt16BE(tiff.length+2);
 const result=await inspect(Buffer.concat([Buffer.from([255,216,255,225]),length,tiff,Buffer.from([255,217])]));
 assert.equal(result.format,'JPEG');assert.deepEqual(result.workflow,workflow);
 assert.equal(galleryMetadataRevision('png'),2);assert.equal(galleryMetadataRevision('webp'),3);assert.equal(galleryMetadataRevision('jpg'),3);
});

test('Comfy Python nonfinite cache values do not discard an otherwise valid API graph or alter quoted prompt text',async()=>{
 const prompt='{"1":{"class_type":"SaveImage","inputs":{"filename_prefix":"NaN, Infinity, -Infinity, \\\"quoted\\\""},"is_changed":[NaN,Infinity,-Infinity]}}';
 const result=await inspect(webp(exif([[0x010f,'workflow:'+JSON.stringify(workflow)],[0x0110,'prompt:'+prompt]])));
 assert.deepEqual(result.workflow,workflow);assert.equal(result.promptGraph['1'].class_type,'SaveImage');
 assert.deepEqual(result.promptGraph['1'].is_changed,[null,null,null]);
 assert.equal(result.promptGraph['1'].inputs.filename_prefix,'NaN, Infinity, -Infinity, "quoted"');
 assert.equal(result.raw.prompt,prompt,'Original embedded text is retained unchanged');
});
