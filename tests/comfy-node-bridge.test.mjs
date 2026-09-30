import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeBridge } from '../src/comfy-node-bridge.js';

function transport(t, channel, options={}) {
  const eventTarget=options.eventTarget||new EventTarget(),posts=[];
  const frame=options.frame||{dataset:{source:'http://127.0.0.1:8188/'},contentWindow:{postMessage(value,origin){posts.push({value,origin});}}};
  const bridge=createNodeBridge({eventTarget,channel,timeoutMs:1000,...options});
  t.after(()=>bridge.disconnect());
  function emit(value){const event=new Event('message');Object.assign(event,{source:frame.contentWindow,origin:'http://127.0.0.1:8188',data:value});eventTarget.dispatchEvent(event);}
  bridge.connect(frame);
  return {bridge,eventTarget,frame,posts,emit};
}

test('LoRA and prompt transports share an iframe without accepting each other’s messages',async t=>{
  const lora=transport(t,'awiw-comfy-lora');
  const prompt=transport(t,'awiw-comfy-prompt',{eventTarget:lora.eventTarget,frame:lora.frame});
  const pendingLora=lora.bridge.request('discover'),pendingPrompt=prompt.bridge.request('discover',{channel:'forged',version:7});
  const [first,second]=lora.posts;
  assert.equal(second.value.channel,'awiw-comfy-prompt');
  assert.equal(second.value.version,1);
  let settled=false;pendingPrompt.then(()=>{settled=true;});
  lora.emit({channel:'awiw-comfy-lora',version:1,type:'result',requestId:second.value.requestId,ok:true,data:{wrong:true}});
  await Promise.resolve();assert.equal(settled,false);
  prompt.emit({channel:'awiw-comfy-prompt',version:1,type:'result',requestId:second.value.requestId,ok:true,data:{prompt:true}});
  lora.emit({channel:'awiw-comfy-lora',version:1,type:'result',requestId:first.value.requestId,ok:true,data:{lora:true}});
  assert.deepEqual(await pendingPrompt,{prompt:true});
  assert.deepEqual(await pendingLora,{lora:true});
  assert.equal(first.origin,'http://127.0.0.1:8188');
  assert.equal(second.origin,'http://127.0.0.1:8188');
});

test('bridge errors evaluate caller messages at failure time and preserve native failure details',async t=>{
  let locale='en';
  const h=transport(t,'awiw-comfy-prompt',{
    unavailableMessage:()=>`${locale}: unavailable`,failedMessage:()=>`${locale}: failed`,
  });
  const generic=h.bridge.request('apply');locale='ko';
  h.emit({channel:'awiw-comfy-prompt',version:1,type:'result',requestId:h.posts.at(-1).value.requestId,ok:false});
  await assert.rejects(generic,{message:'ko: failed',code:'failed'});
  const native=h.bridge.request('apply');
  h.emit({channel:'awiw-comfy-prompt',version:1,type:'result',requestId:h.posts.at(-1).value.requestId,ok:false,error:{message:'Text changed',code:'stale-target'}});
  await assert.rejects(native,{message:'Text changed',code:'stale-target'});
  h.bridge.disconnect();
  await assert.rejects(h.bridge.request('discover'),{message:'ko: unavailable',code:'bridge-unavailable'});
});

test('timeout uses the caller’s unavailable message and clears its pending request',async t=>{
  const h=transport(t,'awiw-comfy-prompt',{timeoutMs:5,unavailableMessage:'Prompt receiver unavailable'});
  await assert.rejects(h.bridge.request('discover'),{message:'Prompt receiver unavailable',code:'bridge-unavailable'});
  h.emit({channel:'awiw-comfy-prompt',version:1,type:'result',requestId:h.posts[0].value.requestId,ok:true,data:{late:true}});
});
