import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { analyzeVoiceAudio, normalizeVoiceAudio, publishVoiceAudio, readVoiceWave } from '../backend/voice-audio-level.mjs';

function wave({amplitude=0.005,seconds=3,rate=24000,channels=1}={}) {
  const frames=Math.round(rate*seconds),bytes=Buffer.alloc(44+frames*channels*2);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(channels,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*channels*2,28);bytes.writeUInt16LE(channels*2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(frames*channels*2,40);
  for(let frame=0;frame<frames;frame++)for(let channel=0;channel<channels;channel++){
    const envelope=0.8+0.2*Math.sin(frame/rate*2*Math.PI);
    const value=(0.8*Math.sin(frame/rate*440*2*Math.PI)+0.2*Math.sin(frame/rate*920*2*Math.PI))*amplitude*envelope;
    bytes.writeInt16LE(Math.round(value*32767),44+(frame*channels+channel)*2);
  }
  return bytes;
}
const hash = value => createHash('sha256').update(value).digest('hex');

async function fixture(t){
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-voice-level-'));
  t.after(async()=>{assert.equal(path.dirname(folder),path.resolve(os.tmpdir()));assert.ok(path.basename(folder).startsWith('awiw-voice-level-'));await fs.rm(folder,{recursive:true,force:true});});
  return {folder,async input(name,options){const filename=path.join(folder,name);await fs.writeFile(filename,wave(options));return filename;},output:name=>path.join(folder,name)};
}

test('two-pass speech level raises quiet audio and reduces loud audio while preserving timing and samples',async t=>{
  const f=await fixture(t);
  for(const [name,amplitude,channels,rate] of [['quiet',0.005,1,24000],['loud',0.8,2,48000]]){
    const input=await f.input(`${name}.wav`,{amplitude,channels,rate}),before=await fs.readFile(input),source=await readVoiceWave(input),output=f.output(`${name}-normalized.wav`);
    const result=await normalizeVoiceAudio(input,{outputPath:output});
    const final=await readVoiceWave(output),level=(await analyzeVoiceAudio(output)).measurements;
    assert.equal(result.status,'applied');assert.equal(result.passes,2);
    assert.equal(final.sampleRate,source.sampleRate);assert.equal(final.channels,source.channels);assert.equal(final.frames,source.frames);assert.equal(final.duration,source.duration);
    assert.ok(Math.abs(level.integratedLufs-(-18))<0.35,`${name}: actual final WAV must reach -18 LUFS, got ${level.integratedLufs}`);
    assert.ok(level.truePeakDbtp<=-0.8,`${name}: actual final WAV peak ceiling`);
    if(name==='quiet')assert.ok(final.rms>source.rms*10,'quiet input increases by more than 20dB');else assert.ok(final.rms<source.rms*0.5,'loud input is attenuated');
    assert.equal(hash(await fs.readFile(input)),hash(before),'source/reference must remain unchanged');
    assert.doesNotThrow(()=>JSON.parse(JSON.stringify(result)));
  }
});

test('silence remains silent, and a sub-EBU-window clip receives bounded finite peak gain',async t=>{
  const f=await fixture(t);
  const silence=await f.input('silence.wav',{amplitude:0,seconds:0.15}),silentOutput=f.output('silent-output.wav');
  const silent=await normalizeVoiceAudio(silence,{outputPath:silentOutput});
  assert.equal(silent.status,'silence-preserved');assert.equal(silent.output.integratedLufs,null);assert.equal(silent.output.truePeakDbtp,null);
  assert.deepEqual(await fs.readFile(silentOutput),await fs.readFile(silence),'no synthetic gain or noise for exact silence');
  const short=await f.input('short.wav',{seconds:0.15}),shortOutput=f.output('short-output.wav');
  const result=await normalizeVoiceAudio(short,{outputPath:shortOutput});
  assert.equal(result.status,'unmeasurable-peak-normalized');assert.ok(Number.isFinite(result.gainDb));assert.ok(result.gainDb<=36);
  const before=await readVoiceWave(short),after=await readVoiceWave(shortOutput);
  assert.equal(after.frames,before.frames);assert.equal(after.sampleRate,before.sampleRate);assert.ok(after.peak>before.peak);assert.ok(after.peak<=10**(-5.9/20));
  assert.equal(result.output.integratedLufs,null,'short clips are not advertised as having reached integrated LUFS');
});

test('cancellation between analysis and apply leaves no output or partial file',async t=>{
  const f=await fixture(t),input=await f.input('source.wav'),output=f.output('cancelled.wav'),controller=new AbortController();
  await assert.rejects(normalizeVoiceAudio(input,{outputPath:output,signal:controller.signal,onProgress:event=>{if(event.stage==='apply')controller.abort();}}),{name:'AbortError'});
  await assert.rejects(fs.stat(output),{code:'ENOENT'});
  assert.deepEqual(await fs.readdir(f.folder),['source.wav']);
  assert.ok((await readVoiceWave(input)).frames>0);
});

test('existing outputs are never replaced and atomic publication removes only its own staging file',async t=>{
  const f=await fixture(t),input=await f.input('source.wav'),output=f.output('existing.wav');
  await fs.writeFile(output,'existing asset');
  await assert.rejects(normalizeVoiceAudio(input,{outputPath:output}),/already exists/);
  await assert.rejects(publishVoiceAudio(input,output),{code:'EEXIST'});
  assert.equal(await fs.readFile(output,'utf8'),'existing asset');
  assert.deepEqual((await fs.readdir(f.folder)).sort(),['existing.wav','source.wav']);
  const controller=new AbortController();controller.abort();
  await assert.rejects(publishVoiceAudio(input,f.output('cancelled.wav'),{signal:controller.signal}),{name:'AbortError'});
  assert.deepEqual((await fs.readdir(f.folder)).sort(),['existing.wav','source.wav']);
});

test('malformed, truncated, or floating-point WAV data cannot produce a published speech result',async t=>{
  const f=await fixture(t);
  const malformed=f.output('bad.wav');await fs.writeFile(malformed,'invalid data');
  await assert.rejects(normalizeVoiceAudio(malformed,{outputPath:f.output('bad-output.wav')}),/WAV/);
  const truncated=f.output('truncated.wav');await fs.writeFile(truncated,wave().subarray(0,200));
  await assert.rejects(readVoiceWave(truncated),/truncated/);
  const float=f.output('nonfinite.wav'),data=wave({seconds:0.01});data.writeUInt16LE(3,20);data.writeUInt16LE(32,34);data.writeFloatLE(NaN,44);await fs.writeFile(float,data);
  await assert.rejects(normalizeVoiceAudio(float,{outputPath:f.output('nonfinite-output.wav')}),/finite PCM16/);
  assert.deepEqual((await fs.readdir(f.folder)).sort(),['bad.wav','nonfinite.wav','truncated.wav']);
});

test('hardlink-unsupported volumes use an exclusive copy without replacing existing output',async t=>{
  const f=await fixture(t),input=await f.input('source.wav'),output=f.output('portable.wav');
  const nativeCopy=fs.copyFile.bind(fs),flags=[];
  t.mock.method(fs,'link',async()=>{throw Object.assign(new Error('exFAT fixture'),{code:'ENOTSUP'});});
  t.mock.method(fs,'copyFile',async(source,destination,flag)=>{flags.push(flag);return nativeCopy(source,destination,flag);});
  await publishVoiceAudio(input,output);
  assert.deepEqual(await fs.readFile(output),await fs.readFile(input));
  assert.ok(flags.every(flag=>flag===constants.COPYFILE_EXCL));
  const before=await fs.readFile(output);
  await assert.rejects(publishVoiceAudio(input,output),{code:'EEXIST'});
  assert.deepEqual(await fs.readFile(output),before);
  assert.deepEqual((await fs.readdir(f.folder)).sort(),['portable.wav','source.wav']);
});

test('exclusive-copy fallback failures leave existing files and owned staging untouched by unsafe cleanup',async t=>{
  const f=await fixture(t),input=await f.input('source.wav'),output=f.output('failed.wav');
  const nativeCopy=fs.copyFile.bind(fs);
  t.mock.method(fs,'link',async()=>{throw Object.assign(new Error('unsupported links'),{code:'EPERM'});});
  t.mock.method(fs,'copyFile',async(source,destination,flag)=>{
    if(destination===output)return nativeCopy(path.join(f.folder,'missing-source.wav'),destination,flag);
    return nativeCopy(source,destination,flag);
  });
  await assert.rejects(publishVoiceAudio(input,output),{code:'ENOENT'});
  assert.deepEqual(await fs.readdir(f.folder),['source.wav']);
});

test('cancellation after portable exclusive copy removes only its own completed copy',async t=>{
  const f=await fixture(t),input=await f.input('source.wav'),output=f.output('cancelled.wav'),controller=new AbortController();
  const nativeCopy=fs.copyFile.bind(fs);
  t.mock.method(fs,'link',async()=>{throw Object.assign(new Error('unsupported links'),{code:'EXDEV'});});
  t.mock.method(fs,'copyFile',async(source,destination,flag)=>{
    await nativeCopy(source,destination,flag);
    if(destination===output)controller.abort();
  });
  await assert.rejects(publishVoiceAudio(input,output,{signal:controller.signal}),{name:'AbortError'});
  assert.deepEqual(await fs.readdir(f.folder),['source.wav']);
});

test('a failed staging copy cleans its own partial file without touching unrelated files',async t=>{
  const f=await fixture(t),input=await f.input('source.wav'),output=f.output('failed.wav'),unrelated=f.output('unrelated.wav');
  await fs.writeFile(unrelated,'existing unrelated asset');
  t.mock.method(fs,'copyFile',async(_source,destination,flag)=>{
    assert.equal(flag,constants.COPYFILE_EXCL);
    assert.ok(path.basename(destination).startsWith('.voice-publish-'));
    await fs.writeFile(destination,'partial staging data',{flag:'wx'});
    throw Object.assign(new Error('copy interruption fixture'),{code:'EIO'});
  });
  await assert.rejects(publishVoiceAudio(input,output),{code:'EIO'});
  assert.equal(await fs.readFile(unrelated,'utf8'),'existing unrelated asset');
  assert.deepEqual((await fs.readdir(f.folder)).sort(),['source.wav','unrelated.wav']);
});
