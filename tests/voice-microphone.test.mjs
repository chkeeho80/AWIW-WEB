import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceMicrophone} from '../src/voice-microphone.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function decoded({seconds=1,rate=16000,channels=[0.5]}={}){
  const length=Math.round(seconds*rate);
  return {numberOfChannels:channels.length,length,sampleRate:rate,getChannelData:index=>new Float32Array(length).fill(channels[index])};
}
class FakeTrack extends EventTarget{
  constructor(label='Test microphone'){super();this.label=label;this.readyState='live';this.stops=0;}
  stop(){this.stops++;this.readyState='ended';}
  end(){this.readyState='ended';this.dispatchEvent(new Event('ended'));}
}
function stream(tracks=[new FakeTrack()]){return {getTracks:()=>tracks,getAudioTracks:()=>tracks};}
function fixture(t,options={}){
  let now=0,timerIndex=0;
  const requests=[],recorders=[],contexts=[],states=[],timers=new Map(),source=options.stream||stream();
  class Recorder{
    static isTypeSupported(type){return (options.supportedTypes||['audio/webm;codecs=opus']).includes(type);}
    constructor(input,settings){
      if(options.constructorError)throw new Error('constructor detail');
      this.input=input;this.settings=settings;this.mimeType=settings?.mimeType||'audio/browser-default';this.state='inactive';recorders.push(this);
    }
    start(slice){if(options.startError)throw new Error('start detail');this.timeslice=slice;this.state='recording';}
    stop(){
      this.stops=(this.stops||0)+1;this.state='inactive';
      queueMicrotask(()=>{this.ondataavailable?.({data:new Blob(options.empty?[]:['browser audio'],{type:this.mimeType})});this.onstop?.();});
    }
  }
  class Context{
    constructor(){this.closed=0;contexts.push(this);}
    async decodeAudioData(bytes){
      this.input=bytes;if(options.decodeError)throw new Error('decoder detail');
      return options.decodeDeferred?options.decodeDeferred.promise:options.decoded||decoded();
    }
    close(){this.closed++;return Promise.resolve();}
  }
  const Window={
    isSecureContext:true,MediaRecorder:Recorder,AudioContext:Context,Blob,File,
    navigator:{mediaDevices:{getUserMedia:constraints=>{requests.push(constraints);return options.getMedia?options.getMedia():Promise.resolve(source);}}},
    performance:{now:()=>now},setInterval:callback=>{const id=++timerIndex;timers.set(id,callback);return id;},clearInterval:id=>timers.delete(id)
  };
  if(options.patch)options.patch(Window);
  const mic=createVoiceMicrophone({getWindow:()=>Window,maxSeconds:options.maxSeconds,onState:value=>{states.push(value);options.onState?.(value);}});
  t.after(()=>mic.dispose());
  return {mic,Window,requests,recorders,contexts,states,source,timers,advance(ms){now+=ms;for(const callback of [...timers.values()])callback();}};
}

test('construction and state inspection never request microphone permission',t=>{
  const f=fixture(t);
  assert.equal(f.requests.length,0);assert.equal(f.mic.getState().status,'idle');assert.equal(f.mic.getState().supported,true);
});

test('explicit start requests audio only, deduplicates permission, and stop produces mono PCM16 WAV',async t=>{
  const tracks=[new FakeTrack('Selected microphone'),new FakeTrack('Second track')],f=fixture(t,{stream:stream(tracks),decoded:decoded({rate:24000,channels:[0.75,-0.25]})});
  const first=f.mic.start({deviceId:'selected-device'}),duplicate=f.mic.start();assert.equal(first,duplicate);
  assert.equal(await first,true);assert.deepEqual(f.requests,[{audio:{deviceId:{exact:'selected-device'}},video:false}]);
  assert.equal(f.mic.getState().status,'recording');assert.equal(f.mic.getState().deviceLabel,'Selected microphone');
  assert.equal(f.recorders[0].settings.mimeType,'audio/webm;codecs=opus');assert.equal(f.recorders[0].timeslice,1000);
  f.advance(900);
  const stopping=f.mic.stop();assert.equal(stopping,f.mic.stop(),'two stop actions must share the same conversion');
  const result=await stopping,bytes=Buffer.from(await result.file.arrayBuffer());
  assert.equal(result.file.name,'microphone.wav');assert.equal(result.file.type,'audio/wav');assert.equal(result.duration,1);
  assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WAVE');
  assert.equal(bytes.readUInt16LE(20),1);assert.equal(bytes.readUInt16LE(22),1);assert.equal(bytes.readUInt32LE(24),24000);assert.equal(bytes.readUInt16LE(34),16);
  assert.equal(bytes.readInt16LE(44),8192,'stereo channels are averaged before PCM16 encoding');assert.equal(bytes.length,44+24000*2);
  assert.ok(tracks.every(track=>track.stops===1));assert.equal(f.contexts[0].closed,1);assert.equal(f.timers.size,0);
  assert.equal(f.mic.getState().status,'idle');assert.equal(f.mic.getState().stopReason,undefined,'manual stop must not look like automatic completion');
  assert.equal(await f.mic.stop(),result,'finished capture remains retrievable without a new microphone request');
});

test('supported MIME negotiation chooses Ogg or browser default without requiring WebM',async t=>{
  for(const supportedTypes of [['audio/ogg;codecs=opus'],[]]){
    const f=fixture(t,{supportedTypes});await f.mic.start();await f.mic.stop();
    assert.equal(f.recorders[0].settings?.mimeType,supportedTypes[0]);assert.equal(f.contexts[0].closed,1);
  }
});

test('permission and device failures expose stable safe codes without leaking browser error details',async t=>{
  for(const [name,code] of [['NotAllowedError','PERMISSION_DENIED'],['NotFoundError','DEVICE_NOT_FOUND'],['OverconstrainedError','DEVICE_NOT_FOUND'],['NotReadableError','DEVICE_UNAVAILABLE'],['AbortError','DEVICE_UNAVAILABLE'],['UnexpectedError','RECORDING_FAILED']]){
    const f=fixture(t,{getMedia:()=>Promise.reject(Object.assign(new Error('private device information'),{name}))});
    await assert.rejects(f.mic.start(),{code});assert.equal(f.mic.getState().status,'error');assert.equal(f.mic.getState().error.code,code);
    assert.doesNotMatch(f.mic.getState().error.message,/private/);assert.equal(f.recorders.length,0);
  }
});

test('unsupported and insecure contexts fail before requesting a device',async t=>{
  for(const [patch,code] of [[Window=>{Window.MediaRecorder=undefined;},'UNSUPPORTED'],[Window=>{Window.AudioContext=undefined;},'UNSUPPORTED'],[Window=>{Window.isSecureContext=false;},'INSECURE_CONTEXT']]){
    const f=fixture(t,{patch});assert.equal(f.mic.getState().supported,false);await assert.rejects(f.mic.start(),{code});assert.equal(f.requests.length,0);
  }
});

test('cancel settles an ignored permission request and releases the stream if permission resolves later',async t=>{
  const permission=deferred(),old=stream(),f=fixture(t,{getMedia:()=>permission.promise});
  const starting=f.mic.start();await flush();assert.equal(f.mic.getState().status,'requesting');
  f.mic.cancel();assert.equal(await starting,false);assert.equal(f.mic.getState().status,'idle');assert.equal(await f.mic.stop(),null);
  permission.resolve(old);await flush();assert.equal(old.getTracks()[0].stops,1);assert.equal(f.recorders.length,0);assert.equal(f.mic.getState().status,'idle');
});

test('an old permission response cannot interfere with a newer capture',async t=>{
  const firstPermission=deferred(),firstStream=stream(),secondStream=stream();let calls=0;
  const f=fixture(t,{getMedia:()=>++calls===1?firstPermission.promise:Promise.resolve(secondStream)});
  const first=f.mic.start();await flush();f.mic.cancel();assert.equal(await first,false);
  await f.mic.start();firstPermission.resolve(firstStream);await flush();
  assert.equal(firstStream.getTracks()[0].stops,1);assert.equal(secondStream.getTracks()[0].stops,0);assert.equal(f.mic.getState().status,'recording');
  assert.ok((await f.mic.stop()).file);assert.equal(secondStream.getTracks()[0].stops,1);
});

test('stop while permission is pending cancels rather than leaving a device recording later',async t=>{
  const permission=deferred(),f=fixture(t,{getMedia:()=>permission.promise});
  const starting=f.mic.start();await flush();assert.equal(await f.mic.stop(),null);assert.equal(await starting,false);
  permission.resolve(f.source);await flush();assert.equal(f.source.getTracks()[0].stops,1);assert.equal(f.recorders.length,0);
});

test('cancel drops an in-progress recording and ignores its late recorder events',async t=>{
  const f=fixture(t);await f.mic.start();const recorder=f.recorders[0],lateData=recorder.ondataavailable,lateStop=recorder.onstop;
  f.mic.cancel();lateData({data:new Blob(['late'])});lateStop();await flush();
  assert.equal(f.source.getTracks()[0].stops,1);assert.equal(f.contexts.length,0);assert.equal(f.timers.size,0);assert.equal(await f.mic.stop(),null);assert.equal(f.mic.getState().status,'idle');
});

test('cancel during WAV conversion closes the audio context and suppresses stale results',async t=>{
  const decoding=deferred(),f=fixture(t,{decodeDeferred:decoding});await f.mic.start();const stopping=f.mic.stop();await flush();
  assert.equal(f.mic.getState().status,'processing');assert.equal(f.contexts.length,1);f.mic.cancel();assert.equal(await stopping,null);
  assert.equal(f.contexts[0].closed,1);decoding.resolve(decoded());await flush();assert.equal(await f.mic.stop(),null);assert.equal(f.mic.getState().status,'idle');
});

test('duration limit stops and releases the device, with a retrievable automatic result',async t=>{
  const f=fixture(t,{maxSeconds:2,decoded:decoded({seconds:2})});await f.mic.start();f.advance(1000);assert.equal(f.mic.getState().elapsedSeconds,1);
  f.advance(1000);await flush();assert.equal(f.source.getTracks()[0].stops,1);assert.equal(f.timers.size,0);
  assert.equal(f.mic.getState().status,'idle');assert.equal(f.mic.getState().stopReason,'limit');assert.equal((await f.mic.stop()).duration,2);
});

test('device termination returns the partial recording and is distinguished from manual stop',async t=>{
  const f=fixture(t);await f.mic.start();f.source.getTracks()[0].end();await flush();
  assert.equal(f.mic.getState().status,'idle');assert.equal(f.mic.getState().stopReason,'device-ended');assert.ok((await f.mic.stop()).file);
});

test('empty, too-short and undecodable recordings release all resources and return useful errors',async t=>{
  for(const [options,code] of [[{empty:true},'EMPTY_AUDIO'],[{decoded:decoded({seconds:0.15})},'EMPTY_AUDIO'],[{decodeError:true},'DECODE_FAILED']]){
    const f=fixture(t,options);await f.mic.start();await assert.rejects(f.mic.stop(),{code});
    assert.equal(f.mic.getState().status,'error');assert.equal(f.mic.getState().error.code,code);assert.equal(f.source.getTracks()[0].stops,1);assert.equal(f.timers.size,0);
    assert.ok(f.contexts.every(context=>context.closed===1));
  }
});

test('recorder construction/start/errors release the granted microphone',async t=>{
  for(const options of [{constructorError:true},{startError:true},{}]){
    const f=fixture(t,options);
    if(options.constructorError||options.startError)await assert.rejects(f.mic.start(),{code:'RECORDING_FAILED'});
    else{await f.mic.start();f.recorders[0].onerror({error:new Error('private recorder detail')});}
    assert.equal(f.mic.getState().status,'error');assert.equal(f.mic.getState().error.code,'RECORDING_FAILED');assert.equal(f.source.getTracks()[0].stops,1);assert.equal(f.timers.size,0);
  }
});

test('a new start cannot replace audio while its WAV is still being prepared',async t=>{
  const decoding=deferred(),f=fixture(t,{decodeDeferred:decoding});await f.mic.start();const stopping=f.mic.stop();await flush();
  await assert.rejects(f.mic.start(),{code:'BUSY'});assert.equal(f.requests.length,1);decoding.resolve(decoded());assert.ok((await stopping).file);
});

test('a throwing view callback cannot interrupt cleanup or leak a microphone',async t=>{
  const f=fixture(t,{onState:()=>{throw new Error('view failed');}});await f.mic.start();await f.mic.stop();assert.equal(f.source.getTracks()[0].stops,1);assert.equal(f.contexts[0].closed,1);
});
