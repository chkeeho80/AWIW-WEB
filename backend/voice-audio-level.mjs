import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import ffmpegPath from 'ffmpeg-static';

export const VOICE_AUDIO_TARGET = Object.freeze({integratedLufs:-18,truePeakDbtp:-1,loudnessRangeLu:11});
const error = message => Object.assign(new Error(message),{statusCode:502});
const cancelled = () => Object.assign(new Error('Voice request cancelled.'),{name:'AbortError'});
const checkSignal = signal => {if(signal?.aborted)throw cancelled();};

function ffmpeg(args,{signal,timeoutMs=120000}={}) {
  checkSignal(signal);
  return new Promise((resolve,reject)=>{
    const child=spawn(ffmpegPath,['-nostdin','-hide_banner','-nostats',...args],{windowsHide:true,stdio:['ignore','ignore','pipe']});
    let stderr='',stopped=null,settled=false;
    const stop=reason=>{stopped??=reason;child.kill();};
    const abort=()=>stop(cancelled());
    const timer=setTimeout(()=>stop(error('Speech volume processing timed out.')),timeoutMs);
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
    child.stderr.setEncoding('utf8');
    child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-65536);});
    const finish=reason=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);reason?reject(reason):resolve(stderr);};
    child.on('error',finish);
    child.on('close',code=>finish(stopped??(code===0?null:error(`Speech volume processing failed: ${stderr.slice(-3000).trim()||`exit ${code}`}`))));
  });
}

// All speech workers write PCM16 WAV. Validate and count exact samples without
// relying on rounded container durations or loading another AI/audio library.
export async function readVoiceWave(filename) {
  const stat=await fs.stat(filename);
  if(!stat.isFile()||stat.size<44||stat.size>128*1024*1024)throw error('Speech output is not a bounded WAV file.');
  const bytes=await fs.readFile(filename);
  if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')throw error('Speech output must be an uncompressed PCM WAV.');
  let format,data;
  for(let offset=12;offset+8<=bytes.length;){
    const name=bytes.toString('ascii',offset,offset+4),length=bytes.readUInt32LE(offset+4),start=offset+8;
    if(start+length>bytes.length)throw error('Speech WAV contains a truncated audio chunk.');
    if(name==='fmt '){
      if(length<16)throw error('Speech WAV has an incomplete format header.');
      format={code:bytes.readUInt16LE(start),channels:bytes.readUInt16LE(start+2),sampleRate:bytes.readUInt32LE(start+4),blockAlign:bytes.readUInt16LE(start+12),bits:bytes.readUInt16LE(start+14)};
    }
    if(name==='data'){if(data)throw error('Speech WAV contains multiple audio data chunks.');data={start,length};}
    offset=start+length+(length%2);
  }
  if(!format||!data||format.code!==1||format.bits!==16||![1,2].includes(format.channels)||format.blockAlign!==format.channels*2||format.sampleRate<8000||format.sampleRate>192000||!data.length||data.length%format.blockAlign)throw error('Speech WAV must contain valid finite PCM16 audio.');
  const frames=data.length/format.blockAlign,duration=frames/format.sampleRate;
  if(!Number.isFinite(duration)||duration<=0||duration>600)throw error('Speech WAV duration is invalid.');
  let peak=0,sum=0;
  for(let offset=data.start;offset<data.start+data.length;offset+=2){const value=bytes.readInt16LE(offset)/32768;peak=Math.max(peak,Math.abs(value));sum+=value*value;}
  return {sampleRate:format.sampleRate,channels:format.channels,frames,duration,peak,rms:Math.sqrt(sum/(data.length/2))};
}

function number(value) {const parsed=Number(value);return Number.isFinite(parsed)?parsed:null;}
function loudnessJson(stderr) {
  const matches=[...stderr.matchAll(/\{[^{}]*"input_i"[^{}]*\}/g)];
  let result;try{result=JSON.parse(matches.at(-1)?.[0]??'');}catch{throw error('FFmpeg did not return a loudness analysis.');}
  return result;
}
function measurements(values,prefix='input') {
  return {integratedLufs:number(values[`${prefix}_i`]),truePeakDbtp:number(values[`${prefix}_tp`]),loudnessRangeLu:number(values[`${prefix}_lra`]),thresholdLufs:number(values[`${prefix}_thresh`])};
}
const baseFilter=`loudnorm=I=${VOICE_AUDIO_TARGET.integratedLufs}:TP=${VOICE_AUDIO_TARGET.truePeakDbtp}:LRA=${VOICE_AUDIO_TARGET.loudnessRangeLu}`;

export async function analyzeVoiceAudio(filename,{signal}={}) {
  const log=await ffmpeg(['-v','info','-i',filename,'-map','0:a:0','-af',`${baseFilter}:print_format=json`,'-f','null','-'],{signal});
  const raw=loudnessJson(log);
  return {measurements:measurements(raw),raw};
}

const unsupportedLink = new Set(['ENOTSUP','ENOSYS','EOPNOTSUPP','EPERM','EXDEV']);
async function publishCompletedFile(source,destination,{signal}={}) {
  checkSignal(signal);
  try{await fs.link(source,destination);return;}catch(reason){if(!unsupportedLink.has(reason.code))throw reason;}
  checkSignal(signal);
  // Portable volumes such as exFAT have no hardlinks. Node's exclusive copy
  // never overwrites an existing destination and removes a newly opened partial
  // destination on copy errors. Do not unlink an arbitrary failed destination:
  // EEXIST or another process's file must always survive.
  await fs.copyFile(source,destination,constants.COPYFILE_EXCL);
  const created=await fs.stat(destination,{bigint:true});
  if(signal?.aborted){
    // A completed copy cancelled before publication is ours. Guard its identity
    // so a subsequent replacement cannot be removed by this cleanup.
    const current=await fs.stat(destination,{bigint:true}).catch(()=>null);
    if(current&&current.dev===created.dev&&current.ino===created.ino&&current.birthtimeNs===created.birthtimeNs)await fs.unlink(destination);
    throw cancelled();
  }
}

// NTFS supports atomic exclusive publication. Other local volumes use an
// exclusive copy; the service exposes the WAV only after this function returns.
export async function publishVoiceAudio(source,destination,{signal}={}) {
  checkSignal(signal);
  await fs.mkdir(path.dirname(destination),{recursive:true});
  const staged=path.join(path.dirname(destination),`.voice-publish-${randomUUID()}.wav`);
  try{
    await fs.copyFile(source,staged,constants.COPYFILE_EXCL);
    checkSignal(signal);
    await publishCompletedFile(staged,destination,{signal});
  }finally{await fs.unlink(staged).catch(()=>{});}
}

export async function normalizeVoiceAudio(inputPath,{outputPath,signal,onProgress}={}) {
  checkSignal(signal);
  if(typeof inputPath!=='string'||typeof outputPath!=='string'||!path.isAbsolute(inputPath)||!path.isAbsolute(outputPath)||path.resolve(inputPath)===path.resolve(outputPath))throw error('Use separate absolute speech input and output paths.');
  try{await fs.stat(outputPath);throw error('Speech normalization output already exists.');}catch(reason){if(reason.code!=='ENOENT')throw reason;}
  const input=await readVoiceWave(inputPath);
  onProgress?.({phase:'normalizing',stage:'analysis',message:'Measuring speech volume',progress:0.96});
  checkSignal(signal);
  const analysis=await analyzeVoiceAudio(inputPath,{signal});
  const metadata={type:'loudness-normalization',version:1,target:{...VOICE_AUDIO_TARGET},input:analysis.measurements,sampleRate:input.sampleRate,channels:input.channels,duration:input.duration,samples:input.frames};
  if(input.peak===0){
    await publishVoiceAudio(inputPath,outputPath,{signal});
    return {...metadata,status:'silence-preserved',passes:1,output:{...analysis.measurements},gainDb:0};
  }
  const a=analysis.raw,required=['input_i','input_tp','input_lra','input_thresh','target_offset'];
  const measured=required.every(key=>number(a[key])!==null);
  let filter,status='applied',gainDb=null;
  if(measured){
    filter=`${baseFilter}:measured_I=${a.input_i}:measured_TP=${a.input_tp}:measured_LRA=${a.input_lra}:measured_thresh=${a.input_thresh}:offset=${a.target_offset}:linear=true:print_format=json`;
  }else{
    // EBU integrated loudness is undefined below its gate or for very short
    // clips. Use bounded constant gain with ample peak headroom, not -inf in a
    // filter expression and never amplify exact silence.
    gainDb=Math.min(36,-6-20*Math.log10(input.peak));
    filter=`volume=${gainDb.toFixed(8)}dB`;
    status='unmeasurable-peak-normalized';
  }
  await fs.mkdir(path.dirname(outputPath),{recursive:true});
  const staged=path.join(path.dirname(outputPath),`.voice-normalize-${randomUUID()}.wav`);
  try{
    onProgress?.({phase:'normalizing',stage:'apply',message:'Balancing speech volume',progress:0.98});
    checkSignal(signal);
    // loudnorm can upsample internally. Restore the original sample rate and
    // exact frame count so generation duration and audio metadata stay valid.
    const exact=`${filter},aresample=${input.sampleRate},apad=whole_len=${input.frames},atrim=end_sample=${input.frames}`;
    const log=await ffmpeg(['-v','info','-n','-i',inputPath,'-map','0:a:0','-af',exact,'-ar',String(input.sampleRate),'-ac',String(input.channels),'-c:a','pcm_s16le',staged],{signal});
    const output=await readVoiceWave(staged);
    if(output.sampleRate!==input.sampleRate||output.channels!==input.channels||output.frames!==input.frames)throw error('Speech volume processing changed the audio timing.');
    const outputLevel=measured?measurements(loudnessJson(log),'output'):(await analyzeVoiceAudio(staged,{signal})).measurements;
    if(outputLevel.truePeakDbtp!==null&&outputLevel.truePeakDbtp>VOICE_AUDIO_TARGET.truePeakDbtp+0.2)throw error('Speech volume processing exceeded its peak ceiling.');
    checkSignal(signal);
    await publishCompletedFile(staged,outputPath,{signal});
    return {...metadata,status,passes:2,output:outputLevel,normalizationMode:measured?loudnessJson(log).normalization_type:'constant-gain',...(gainDb!==null?{gainDb,fallbackPeakDbfs:-6,maxFallbackGainDb:36}:{})};
  }finally{await fs.unlink(staged).catch(()=>{});}
}
