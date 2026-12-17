import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {normalizeVideoColorTransform} from './comfy-video-color-transform.mjs';
import { fail as appFail } from './app-error.mjs';
const require=createRequire(import.meta.url);
const fail = (message,statusCode=400) => appFail(statusCode, message, 'video_color_match_invalid');
const median=values=>{const v=[...values].sort((a,b)=>a-b);return v.length?v[Math.floor(v.length/2)]:0;};
const bound=(x,a,b)=>Math.min(b,Math.max(a,x));
const at=(curve,x)=>{const p=bound(x,0,255)*16/255,i=Math.min(15,Math.floor(p));return curve[i]+(curve[i+1]-curve[i])*(p-i);};
const identity=()=>Array.from({length:17},(_,i)=>i*255/16);

// Corresponding pixels, not a semantic claim about lighting or character identity.
// One fixed, monotone transfer is applied to the entire shot to avoid per-frame
// histogram changes and their temporal flicker. The held-out report is advisory.
export function fitVideoColorMatch(source,reference,{strength=1}={}){
  if(!Buffer.isBuffer(source)||!Buffer.isBuffer(reference)||source.length!==reference.length||source.length<300||source.length%3||typeof strength!=='number'||!Number.isFinite(strength)||strength<0||strength>1)throw fail('Use matching bounded RGB samples and strength from zero to one.');
  const curves=[];let used=0;
  for(let c=0;c<3;c++){
    const bins=Array.from({length:17},()=>[]);
    for(let p=0;p<source.length/3;p+=2){
      const k=p*3;if(Math.max(...[0,1,2].map(n=>Math.abs(source[k+n]-reference[k+n])))>48)continue;
      const x=source[k+c];bins[Math.round(x*16/255)].push(reference[k+c]-x);
    }
    const residual=bins.map(b=>b.length>=24?median(b):null);used+=bins.reduce((s,b)=>s+b.length,0);
    for(let n=0;n<17;n++)if(residual[n]===null){let a=n-1,b=n+1;while(a>=0&&residual[a]===null)a--;while(b<17&&residual[b]===null)b++;residual[n]=a>=0&&b<17?residual[a]+(residual[b]-residual[a])*(n-a)/(b-a):a>=0?residual[a]:b<17?residual[b]:0;}
    const curve=identity().map((x,n)=>bound(x+strength*bound((residual[Math.max(0,n-1)]+2*residual[n]+residual[Math.min(16,n+1)])/4,-24,24),0,255));
    for(let n=1;n<17;n++)curve[n]=Math.max(curve[n],curve[n-1]);
    curves.push(curve.map(x=>Number(x.toFixed(5))));
  }
  function measure(active){let sum=0,bias=0,count=0;const cells=Array.from({length:9},()=>({error:0,count:0}));
    for(let p=1;p<source.length/3;p+=2){for(let c=0;c<3;c++){const d=(active?at(curves[c],source[p*3+c]):source[p*3+c])-reference[p*3+c];sum+=Math.abs(d);bias+=d;count++;const cell=cells[Math.min(8,Math.floor(p/(source.length/3)*9))];cell.error+=Math.abs(d);cell.count++;}}
    return {rgbMeanAbsoluteError:sum/count,meanChannelBias:bias/count,bands:cells.map(x=>x.error/Math.max(1,x.count))};}
  const before=measure(false),after=measure(true),improvement=before.rgbMeanAbsoluteError?1-after.rgbMeanAbsoluteError/before.rgbMeanAbsoluteError:0;
  const transform=normalizeVideoColorTransform({schemaVersion:1,gain:[1,1,1],offset:[0,0,0],curves});
  return {schemaVersion:1,method:'robust-corresponding-rgb-curves-v1',status:transform&&improvement>0.03?'proposal':'no-improvement',colorTransform:transform&&improvement>0.03?transform:null,
    metrics:{before,after,relativeImprovement:improvement,trainingSamples:Math.floor(used/3)},confidence:'limited',
    warnings:['This is a measured fixed RGB proposal, not a verified seamless match. Preview the encoded result and inspect skin, sky, clothing and the whole shot.','Use neighboring shots of the same scene and composition. Intentional lighting or different content can make pixel comparisons misleading.']};
}

function decodedFrame(filename,time,width,height,{ffmpegPath,signal}){
  return new Promise((resolve,reject)=>{const args=['-hide_banner','-loglevel','error','-nostdin','-protocol_whitelist','file,pipe','-ss',String(time),'-i',filename,'-map','0:v:0','-frames:v','1','-vf',`scale=${width}:${height}:flags=area`,'-f','rawvideo','-pix_fmt','rgb24','pipe:1'];
    const child=spawn(ffmpegPath,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});let chunks=[],length=0,err='',done=false;
    const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};
    const abort=()=>{child.kill();finish(Object.assign(new Error('Color matching canceled.'),{name:'AbortError'}));};
    const timer=setTimeout(()=>{child.kill();finish(fail('The color sample took too long.',504));},30000);
    child.stdout.on('data',b=>{length+=b.length;if(length>width*height*3){child.kill();finish(fail('Unexpected color sample size.'));}else chunks.push(b);});child.stderr.on('data',b=>{err=(err+b.toString()).slice(-2048);});child.on('error',e=>finish(e));
    child.on('close',code=>code===0&&length===width*height*3?finish(null,Buffer.concat(chunks)):finish(fail('Could not decode the selected color sample'+(err?' ('+err.slice(-300)+')':''),422)));
    if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  });
}

export async function matchVideoColor(body,{resolveSource,signal,ffmpegPath=require('ffmpeg-static')}={}){
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['sourceId','referenceSourceId','sourceTime','referenceTime','strength'].includes(k))||typeof resolveSource!=='function')throw fail('Choose two existing editor video sources.');
  if(typeof body.sourceId!=='string'||typeof body.referenceSourceId!=='string')throw fail('Choose two existing editor video sources.');
  const [src,ref]=await Promise.all([resolveSource(body.sourceId),resolveSource(body.referenceSourceId)]);
  for(const item of [src,ref])if(!item.path||!(item.duration>0)||!(item.width>0)||!(item.height>0)||item.hdr||['smpte2084','arib-std-b67'].includes(item.colorTransfer))throw fail('Use two decoded SDR video sources with known duration and dimensions.');
  const time=(x,fallback,max)=>{const v=x===undefined?fallback:x;if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>=max)throw fail('Choose sample times inside each video.');return v;};
  const st=time(body.sourceTime,0,src.duration),rt=time(body.referenceTime,Math.max(0,ref.duration-1/(ref.fps||24)),ref.duration);
  if(Math.abs(src.width/src.height-ref.width/ref.height)>0.025)throw fail('Use the same frame aspect ratio for corresponding-pixel color matching.');
  const width=192,height=Math.max(16,Math.round(width*src.height/src.width));if(height>1024)throw fail('Use a supported frame aspect ratio.');
  await src.assertCurrent?.();await ref.assertCurrent?.();
  const sourceFrames=[],referenceFrames=[];
  // Three neighbouring frames of each, one frame apart at each video's own rate (24 only when the file did not say).
  for(let n=0;n<3;n++){const s=bound(st+n/(src.fps||24),0,Math.max(0,src.duration-1/(src.fps||24))),r=bound(rt+(n-2)/(ref.fps||24),0,Math.max(0,ref.duration-1/(ref.fps||24)));
    sourceFrames.push(await decodedFrame(src.path,s,width,height,{ffmpegPath,signal}));referenceFrames.push(await decodedFrame(ref.path,r,width,height,{ffmpegPath,signal}));}
  await src.assertCurrent?.();await ref.assertCurrent?.();
  return {...fitVideoColorMatch(Buffer.concat(sourceFrames),Buffer.concat(referenceFrames),{strength:body.strength??1}),source:{id:body.sourceId,revision:src.revision,time:st},reference:{id:body.referenceSourceId,revision:ref.revision,time:rt},sample:{width,height,frames:3,measurement:'decoded-source-rgb-not-encoded-preview'}};
}
