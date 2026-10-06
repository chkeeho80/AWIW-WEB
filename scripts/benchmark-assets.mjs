import {mkdir,writeFile,readFile,stat,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {createApp} from '../server.mjs';

// Explicit, disposable workspace fixtures. Never reads a user's asset folders.
const count=Number(process.argv.find(x=>x.startsWith('--count='))?.split('=')[1]||1000);
const port=Number(process.argv.find(x=>x.startsWith('--port='))?.split('=')[1]||0);
if(!Number.isInteger(count)||count<1||count>50000)throw new Error('Use --count=1 through --count=50000.');
if(!Number.isInteger(port)||port<0||port>65535)throw new Error('Invalid benchmark port.');
const workspace=resolve(import.meta.dirname,'..'),root=join(workspace,'.development','benchmarks','asset-benchmarks',Date.now()+'-'+count),source=join(root,'Unrelated collection 이름'),dataDir=join(root,'database');
await mkdir(source,{recursive:true});
const png=await sharp({create:{width:96,height:144,channels:3,background:'#719477'}}).png().toBuffer();
const paths=Array.from({length:count},(_,n)=>join(source,'set-'+Math.floor(n/250),'image-'+String(n).padStart(6,'0')+'.png'));
for(let n=0;n<Math.ceil(count/250);n++)await mkdir(join(source,'set-'+n));
let next=0;const generatedAt=performance.now();
await Promise.all(Array.from({length:16},async()=>{while(next<paths.length){const file=paths[next++];await writeFile(file,png);}}));
const report={count,root,fixture:{format:'PNG',width:96,height:144,bytes:png.length,generationMs:Math.round(performance.now()-generatedAt)},phases:[]};
let app,base,sourceId;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const stamp=()=>new Date().toISOString();
async function start(){app=await createApp({dataDir});await new Promise(resolve=>app.server.listen(port,'127.0.0.1',resolve));base='http://127.0.0.1:'+app.server.address().port;console.log(JSON.stringify({at:stamp(),url:base,fixtureRoot:root}));}
async function api(path,method='GET',body){const response=await fetch(base+path,{method,headers:method==='GET'?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:method==='GET'?undefined:JSON.stringify(body||{})});if(!response.ok)throw new Error(path+' '+response.status+' '+await response.text());return response.json();}
function statistics(values){const sorted=[...values].sort((a,b)=>a-b);return{samples:values.length,medianMs:Math.round(sorted[Math.floor(sorted.length*.5)]||0),p95Ms:Math.round(sorted[Math.floor(sorted.length*.95)]||0),maxMs:Math.round(sorted.at(-1)||0)};}
async function waitPrepared(label){
  const started=performance.now(),latencies=[],loop=monitorEventLoopDelay({resolution:20});loop.enable();let lastLog=-1,last=null;
  while(performance.now()-started<20*60*1000){
    const requestAt=performance.now();const listing=await api('/api/gallery/images?limit=60&sort=name');latencies.push(performance.now()-requestAt);
    const sources=await api('/api/gallery/sources');last=sources.items.find(s=>s.id===sourceId)?.progress;
    const bucket=Math.floor((performance.now()-started)/10000);
    if(bucket!==lastLog){lastLog=bucket;console.log(JSON.stringify({at:stamp(),phase:label,elapsedSeconds:Math.round((performance.now()-started)/1000),rows:listing.total,progress:last}));}
    if(last?.status==='error')throw new Error(label+': '+JSON.stringify(last));
    if(last?.status==='complete'&&last.metadata?.completed+last.metadata?.failed>=last.metadata?.total&&last.thumbnails?.completed+last.thumbnails?.failed>=last.thumbnails?.total){
      loop.disable();const result={name:label,durationMs:Math.round(performance.now()-started),listRequests:statistics(latencies),eventLoopP99Ms:Math.round(loop.percentile(99)/1e6),eventLoopMaxMs:Math.round(loop.max/1e6),rows:listing.total,progress:last};report.phases.push(result);return result;
    }
    await delay(200);
  }
  loop.disable();throw new Error(label+' timed out: '+JSON.stringify(last));
}
try{
  await start();
  if((await api('/api/gallery/sources')).items.length||(await api('/api/model-sources')).items.length)throw new Error('The fixture install was not empty.');
  const sourceResult=await api('/api/gallery/sources','POST',{path:source});sourceId=sourceResult.id;
  await waitPrepared('initial-preparation');
  const firstPage=await api('/api/gallery/images?limit=60&sort=name'),sample=firstPage.items[0];
  const initialThumb=await fetch(base+sample.thumbnailUrl),etag=initialThumb.headers.get('etag'),digest=createHash('sha256').update(Buffer.from(await initialThumb.arrayBuffer())).digest('hex');
  const oldFile=await stat(paths[0]);
  await api('/api/gallery/sources/'+sourceId+'/scan','POST');await waitPrepared('unchanged-reconciliation');
  const afterThumb=await fetch(base+sample.thumbnailUrl,{headers:{'If-None-Match':etag}});report.cacheRevalidationStatus=afterThumb.status;await afterThumb.arrayBuffer();
  if(afterThumb.status!==304)throw new Error('The unchanged thumbnail was not reused.');
  await app.close();app=null;
  const restartAt=performance.now();await start();const restartPage=await api('/api/gallery/images?limit=60&sort=name');report.warmRestartFirstPageMs=Math.round(performance.now()-restartAt);report.restartRows=restartPage.total;
  await waitPrepared('restart-reconciliation');
  const newPng=await sharp({create:{width:96,height:144,channels:3,background:'#b88565'}}).png().toBuffer();await writeFile(paths[0],newPng);await writeFile(join(source,'new arrival.png'),png);if(paths.length>1)await unlink(paths[1]);
  await api('/api/gallery/sources/'+sourceId+'/scan','POST');await waitPrepared('changed-added-removed');
  report.originalFixtureUnchangedBeforeMutation=oldFile.size===png.length;
  const final=await api('/api/gallery/images?limit=60&sort=name'),updated=final.items.find(i=>i.id===sample.id);report.stableImageId=!!updated;
  if(updated){const thumb=await fetch(base+updated.thumbnailUrl);report.changedThumbnail=createHash('sha256').update(Buffer.from(await thumb.arrayBuffer())).digest('hex')!==digest;}
  report.completedAt=stamp();
}catch(error){report.error=error.stack;process.exitCode=1;}
finally{await app?.close();await writeFile(join(workspace,'.development','benchmarks','asset-benchmark-'+count+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({report:'.development/benchmarks/asset-benchmark-'+count+'.json',error:report.error||null}));}
