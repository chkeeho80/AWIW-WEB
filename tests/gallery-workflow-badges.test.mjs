import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,readdir,stat} from 'node:fs/promises';
import {promises as filesystem} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {createGalleryService} from '../backend/gallery.mjs';
import {GALLERY_METADATA_REVISION,GALLERY_EXIF_METADATA_REVISION,normalizeGeneration} from '../backend/gallery-metadata.mjs';

const graph={'1':{class_type:'SaveImage',inputs:{filename_prefix:'sample'}}};
const workflow={nodes:[{id:1,type:'SaveImage'}]};
const flags=item=>[item.hasWorkflow,item.hasPromptGraph];

test('list workflow flags use legacy cached metadata and keep unread or invalid states unknown',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'awiw-workflow-flags-')),gallery=await createGalleryService({dataDir:dir,preparationDelayMs:60000}),db=new DatabaseSync(join(dir,'gallery.sqlite3'));
  t.after(async()=>{db.close();await gallery.close();await rm(dir,{recursive:true,force:true});});
  const missingOriginals=join(dir,'originals-do-not-exist');
  db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status,paused) VALUES('fixture',?,?,'Fixture','fixture','ready',1)").run(missingOriginals,missingOriginals);
  const insert=db.prepare("INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token,metadata,metadata_signature,metadata_revision,summary) VALUES(?,'fixture',?,?,?,'',?,100,'2026-01-01','current','',?,?,?,?)");
  const cases=[
    {id:'ui',metadata:normalizeGeneration({workflow:JSON.stringify(workflow)}),expected:[true,false]},
    {id:'api',metadata:normalizeGeneration({prompt:JSON.stringify(graph)}),expected:[false,true]},
    {id:'both',metadata:normalizeGeneration({workflow:JSON.stringify(workflow),prompt:JSON.stringify(graph)}),expected:[true,true]},
    {id:'a1111',metadata:normalizeGeneration({parameters:'a landscape\nSteps: 12, Seed: 4'}),expected:[false,false]},
    {id:'plain',metadata:normalizeGeneration({}),expected:[false,false]},
    {id:'unread',metadata:null,expected:[null,null]},
    {id:'invalid',metadata:{status:'invalid',workflow:null,promptGraph:null},expected:[null,null]},
    {id:'unsupported',metadata:{status:'unsupported',workflow:null,promptGraph:null},expected:[null,null]},
    {id:'stale',metadata:normalizeGeneration({workflow:JSON.stringify(workflow)}),signature:'previous',expected:[true,false]},
    {id:'compact',metadata:null,summary:{metadataStatus:'available',hasWorkflow:true,hasPromptGraph:false},expected:[true,false]},
    {id:'legacy-exif',format:'webp',metadata:normalizeGeneration({}),expected:[null,null]},
    {id:'legacy-exif-positive',format:'jpg',metadata:normalizeGeneration({workflow:JSON.stringify(workflow)}),expected:[true,null]},
    {id:'current-exif',format:'jpg',revision:GALLERY_EXIF_METADATA_REVISION,metadata:normalizeGeneration({}),expected:[false,false]}
  ];
  for(const item of cases){const format=item.format||'png',file=item.id+'.'+format;insert.run(item.id,file,file,file,format,item.metadata?JSON.stringify(item.metadata):null,item.signature||'current',item.revision||GALLERY_METADATA_REVISION,JSON.stringify(item.summary||{metadataStatus:item.metadata?.status||'not_read'}));}
  const before=db.prepare('SELECT id,metadata,summary FROM images ORDER BY id').all();
  const items=gallery.listImages().items;
  for(const sample of cases){const item=items.find(item=>item.id===sample.id);assert.deepEqual(flags(item),sample.expected,sample.id);assert.ok(!Object.hasOwn(item,'metadata')&&!Object.hasOwn(item,'workflow')&&!Object.hasOwn(item,'promptGraph'),'Only compact flags are returned');}
  assert.equal(items.find(item=>item.id==='stale').stale,true);
  assert.deepEqual(db.prepare('SELECT id,metadata,summary FROM images ORDER BY id').all(),before,'Reading badge flags does not rewrite cached metadata or enqueue a migration');
});

function pngText(key,value){
  const data=Buffer.from(key+'\0'+JSON.stringify(value)),type=Buffer.from('tEXt'),head=Buffer.alloc(4),tail=Buffer.alloc(4);
  head.writeUInt32BE(data.length);tail.writeUInt32BE(crc32(Buffer.concat([type,data])));
  return Buffer.concat([head,type,data,tail]);
}

test('background preparation persists compact flags and opening details preserves them',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'awiw-workflow-preparation-')),source=join(dir,'images'),dataDir=join(dir,'data');await mkdir(source);
  const png=await sharp({create:{width:16,height:24,channels:3,background:'#527d61'}}).png().toBuffer();
  await writeFile(join(source,'with-workflow.png'),Buffer.concat([png.subarray(0,-12),pngText('workflow',workflow),pngText('prompt',graph),png.subarray(-12)]));
  const gallery=await createGalleryService({dataDir,preparationDelayMs:60000});
  t.after(async()=>{await gallery.close();await rm(dir,{recursive:true,force:true});});
  await gallery.addSource(source,{watch:false});await gallery.waitForScans();
  assert.deepEqual(flags(gallery.listImages().items[0]),[null,null]);
  await gallery.waitForPreparation();const item=gallery.listImages().items[0];
  assert.deepEqual(flags(item),[true,true]);assert.deepEqual(flags(item.summary),[true,true]);
  const detail=await gallery.detail(item.id);assert.deepEqual(flags(detail),[true,true]);assert.deepEqual(flags(detail.summary),[true,true]);
  assert.deepEqual(flags(gallery.listImages().items[0]),[true,true]);
  assert.equal(gallery.listSources()[0].progress.thumbnails.failed,0);
});

test('restart refreshes old JPEG and WebP EXIF metadata without repeating PNG work or replacing thumbnails',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'awiw-exif-upgrade-')),source=join(dir,'images'),dataDir=join(dir,'data');await mkdir(source);
  const image=()=>sharp({create:{width:16,height:24,channels:3,background:'#527d61'}});
  const exif={IFD0:{Make:'workflow:'+JSON.stringify(workflow),Model:'prompt:'+JSON.stringify(graph)}};
  await writeFile(join(source,'plain.png'),await image().png().toBuffer());
  await writeFile(join(source,'workflow.webp'),await image().withExif(exif).webp().toBuffer());
  await writeFile(join(source,'workflow.jpg'),await image().withExif(exif).jpeg().toBuffer());
  let gallery=await createGalleryService({dataDir,preparationDelayMs:60000});
  t.after(async()=>{await gallery.close();await rm(dir,{recursive:true,force:true});});
  await gallery.addSource(source,{watch:false});await gallery.waitForPreparation();
  const oldItems=new Map(gallery.listImages().items.map(item=>[item.file,item]));
  const cache=join(dataDir,'gallery-thumbnails'),thumbStats=new Map(await Promise.all((await readdir(cache)).map(async name=>[name,await stat(join(cache,name),{bigint:true})])));
  await gallery.close();
  let db=new DatabaseSync(join(dataDir,'gallery.sqlite3'));
  const plain=db.prepare("SELECT metadata,metadata_revision,summary FROM images WHERE format='png'").get();
  const downgrade=db.prepare("UPDATE images SET metadata=?,metadata_revision=?,summary=? WHERE format IN('webp','jpg')");
  downgrade.run(JSON.stringify(normalizeGeneration({})),GALLERY_METADATA_REVISION,JSON.stringify({metadataStatus:'not_found',hasWorkflow:false,hasPromptGraph:false}));db.close();
  gallery=await createGalleryService({dataDir,preparationDelayMs:60000});await gallery.waitForScans();
  const pending=gallery.listImages();assert.equal(pending.searchIndex.metadataPending,2);
  for(const item of pending.items){assert.equal(item.thumbnailUrl,oldItems.get(item.file).thumbnailUrl);assert.equal(item.cacheState,'ready');assert.equal(item.preparationStatus,item.format==='png'?'ready':'pending');assert.deepEqual(flags(item),item.format==='png'?[false,false]:[null,null]);}
  const originalOpen=filesystem.open,opened=[];
  filesystem.open=async(file,...args)=>{if(String(file).startsWith(source))opened.push(String(file));return originalOpen(file,...args);};
  try{await gallery.waitForPreparation();}finally{filesystem.open=originalOpen;}
  assert.ok(!opened.includes(join(source,'plain.png')),'The PNG metadata and original thumbnail are not read again');
  assert.ok(opened.includes(join(source,'workflow.webp'))&&opened.includes(join(source,'workflow.jpg')));
  const ready=gallery.listImages();assert.equal(ready.searchIndex.metadataPending,0);
  for(const item of ready.items){assert.equal(item.preparationStatus,'ready');assert.deepEqual(flags(item),item.format==='png'?[false,false]:[true,true]);}
  for(const [name,before]of thumbStats){const after=await stat(join(cache,name),{bigint:true});assert.equal(after.ino,before.ino);assert.equal(after.mtimeNs,before.mtimeNs);}
  db=new DatabaseSync(join(dataDir,'gallery.sqlite3'));
  try{
    assert.deepEqual(db.prepare("SELECT metadata,metadata_revision,summary FROM images WHERE format='png'").get(),plain);
    assert.deepEqual(db.prepare("SELECT DISTINCT metadata_revision FROM images WHERE format IN('webp','jpg')").all().map(row=>row.metadata_revision),[GALLERY_EXIF_METADATA_REVISION]);
    db.prepare("UPDATE images SET metadata=?,metadata_revision=?,summary=? WHERE format='webp'").run(JSON.stringify(normalizeGeneration({})),GALLERY_METADATA_REVISION,JSON.stringify({metadataStatus:'not_found',hasWorkflow:false,hasPromptGraph:false}));
    const detail=await gallery.detail(oldItems.get('workflow.webp').id);
    assert.deepEqual(flags(detail),[true,true],'Opening one old EXIF detail refreshes it without waiting for the background queue');
    assert.equal(detail.preparationStatus,'ready');
  }finally{db.close();}
});
