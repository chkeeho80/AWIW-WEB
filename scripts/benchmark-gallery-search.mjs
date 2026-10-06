import {mkdir,writeFile,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import {setImmediate as yieldTurn,setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {createGalleryService} from '../backend/gallery.mjs';

// Synthetic SQL documents: this measures search, not pixel decoding or WebP
// creation. It never registers or reads a user's originals.
const option=(name,fallback)=>Number(process.argv.find(v=>v.startsWith('--'+name+'='))?.split('=')[1]||fallback);
const count=option('count',3000),payloadKiB=option('payload-kib',64);
if(!Number.isInteger(count)||count<300||count>50000||!Number.isInteger(payloadKiB)||payloadKiB<1||payloadKiB>128||count*payloadKiB>3200000)throw new Error('Use 300..50000 rows and 1..128 KiB; total at most 3,200,000 KiB.');
const workspace=resolve(import.meta.dirname,'..'),root=join(workspace,'.development','benchmarks','search-benchmarks',Date.now()+'-'+count),dataDir=join(root,'database');
await mkdir(dataDir,{recursive:true});
const report={at:new Date().toISOString(),count,payloadKiB,root,fixture:'Synthetic stored metadata; no image originals and no network',condition:'Local development PC, warm OS cache; search latency is not full browser render time'};
const statistics=values=>{const a=[...values].sort((a,b)=>a-b);return{samples:values.length,firstMs:+values[0].toFixed(2),medianMs:+a[Math.floor(a.length/2)].toFixed(2),p95Ms:+a[Math.min(a.length-1,Math.floor(a.length*.95))].toFixed(2),maxMs:+a.at(-1).toFixed(2)};};
function measure(read,repeats=7){const times=[];let result;for(let i=0;i<repeats;i++){const at=performance.now();result=read();times.push(performance.now()-at);}return{...statistics(times),total:result.total??result.length,returned:result.items?.length??result.length};}
let gallery,db;
try{
 gallery=await createGalleryService({dataDir,preparationDelayMs:60000});
 if(typeof gallery.waitForSearch!=='function')throw new Error('Gallery search index is not installed.');
 db=new DatabaseSync(join(dataDir,'gallery.sqlite3'));
 const virtualRoot=join(root,'Unregistered originals 이름');
 db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status,paused) VALUES('bench',?,?,'Synthetic search documents','synthetic','ready',1)").run(virtualRoot,virtualRoot);
 const insert=db.prepare("INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token,metadata,metadata_revision,metadata_signature,thumbnail_signature,width,height,summary) VALUES(?,'bench',?,?,?,'Scenes','png',8388608,'2026-01-01','fixture','',?,2,'fixture','fixture',?,?,?)");
 const padding='raw-workflow-padding '.repeat(Math.ceil(payloadKiB*1024/21)).slice(0,payloadKiB*1024);
 db.exec('BEGIN');
 for(let i=0;i<count;i++){
   const id='bench-image-'+String(i).padStart(6,'0'),file='fixture-'+String(i).padStart(6,'0')+'.png';
   const metadata={source:'ComfyUI',status:'available',positive:i%100===0?'rare_search_token blue hair 하늘색 머리 야경 猫 50%_! literal "quoted"':'Quiet landscape with soft light',negative:'blurry',parameters:[{label:'Seed',value:String(900000+i)},{label:'Sampler',value:'Euler'}],references:[{kind:'checkpoint',name:i%100===0?'Landscape.safetensors':'Other.safetensors',hash:i%100===0?'A'.repeat(64):'B'.repeat(64),algorithm:'SHA256'}],raw:{workflow:padding}};
   insert.run(id,'Scenes/'+file,'Scenes/'+file,file,JSON.stringify(metadata),i%100===0?4096:1024,i%100===0?6144:1536,JSON.stringify({modelName:i%100===0?'Landscape':'Other',baseModel:i%100===0?'SDXL':'Pony',metadataStatus:'available'}));
   if(i%500===499){db.exec('COMMIT');await yieldTurn();db.exec('BEGIN');}
 }
 db.exec('COMMIT');
 console.log(JSON.stringify({phase:'indexing',count,payloadKiB,root}));
 report.before=gallery.listImages({q:'rare_search_token'}).searchIndex;
 const loop=monitorEventLoopDelay({resolution:10});loop.enable();const started=performance.now(),latencies=[];
 let indexing=true;const drain=gallery.waitForSearch({includePaused:true}).finally(()=>{indexing=false;});
 while(indexing){const at=performance.now();gallery.listImages({limit:60});latencies.push(performance.now()-at);await pause(200);}
 await drain;loop.disable();report.indexBuild={durationMs:Math.round(performance.now()-started),listDuringBuild:latencies.length?statistics(latencies):null,eventLoopP99Ms:+(loop.percentile(99)/1e6).toFixed(2),eventLoopMaxMs:+(loop.max/1e6).toFixed(2)};
 console.log(JSON.stringify({phase:'queries',indexBuild:report.indexBuild}));
 const expected=Math.ceil(count/100),queries=['fixture-000100','rare_search_token','not_found_search_token','하늘색','야경','猫','50%_!','"quoted"'];
 report.searches={};
 const legacy=q=>{const escaped='%'+q.replace(/[!%_]/g,c=>'!'+c)+'%',args=[escaped,escaped,escaped,escaped];const predicate="(file LIKE ? ESCAPE '!' OR folder LIKE ? ESCAPE '!' OR annotation LIKE ? ESCAPE '!' OR metadata LIKE ? ESCAPE '!')";return{total:db.prepare('SELECT COUNT(*) AS n FROM images WHERE '+predicate).get(...args).n,items:db.prepare('SELECT id FROM images WHERE '+predicate+' ORDER BY modified DESC,id LIMIT 60').all(...args)};};
 for(const q of queries){const indexed=gallery.listImages({q});assert.equal(indexed.total,q==='fixture-000100'?1:q==='not_found_search_token'?0:expected,q);report.searches[q]={indexed:measure(()=>gallery.listImages({q})),legacy:q==='"quoted"'?null:measure(()=>legacy(q),3)};}
 assert.equal(gallery.listImages({q:'raw-workflow-padding'}).total,0,'Raw workflow structures are retained for detail, not free-text search');
 assert.equal(gallery.listImages({baseModel:'SDXL',minWidth:2048,minHeight:2048}).total,expected);
 report.filtered=measure(()=>gallery.listImages({q:'blue hair',baseModel:'SDXL',minWidth:2048,minHeight:2048}));
 const changed='bench-image-000001';db.prepare('UPDATE images SET annotation=? WHERE id=?').run(JSON.stringify({positive:'edited_search_marker',notes:'reviewed locally'}),changed);
 report.queuedEdit=gallery.listImages({q:'edited_search_marker'}).searchIndex;
 await gallery.waitForSearch({includePaused:true});assert.equal(gallery.listImages({q:'edited_search_marker'}).total,1);assert.equal(gallery.listImages({q:'Quiet landscape'}).total,count-expected,'Original prompt remains searchable alongside its edited value');
 db.prepare("UPDATE images SET annotation='{}' WHERE id=?").run(changed);await gallery.waitForSearch({includePaused:true});assert.equal(gallery.listImages({q:'edited_search_marker'}).total,0);
 db.prepare("DELETE FROM images WHERE id='bench-image-000100'").run();await gallery.waitForSearch({includePaused:true});assert.equal(gallery.listImages({q:'fixture-000100'}).total,0);
 report.updatedAndDeleted=true;
 db.close();db=null;await gallery.close();gallery=null;
 const restart=performance.now();gallery=await createGalleryService({dataDir,preparationDelayMs:60000});const first=gallery.listImages({q:'rare_search_token'});report.restartFirstSearchMs=+(performance.now()-restart).toFixed(2);assert.equal(first.total,expected-1);report.afterRestart=first.searchIndex;
 report.databaseBytes=(await stat(join(dataDir,'gallery.sqlite3'))).size;report.completedAt=new Date().toISOString();
}catch(error){report.error=error.stack;process.exitCode=1;}
finally{db?.close();await gallery?.close();const filename=join(workspace,'.development','benchmarks',`gallery-search-benchmark-${count}-${payloadKiB}.json`);await writeFile(filename,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
