import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { createAppToolGateway, APP_GATEWAY_NAMES, APP_GATEWAY_ARGUMENT_BYTES } from '../mcp/app-tool-gateway.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { appOperationEffect } from '../mcp/app-operation-policy.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';

const uuid='11111111-1111-4111-8111-111111111111';
const readonly={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
const action={...readonly,readOnlyHint:false,idempotentHint:false};
const effect=(confirmation='none',domain='image')=>({domain,action:'test',confirmation,summary:'Exact existing test operation'});
const ordinary=()=>({name:'awiw_existing_create',title:'Existing create',description:'Create using the existing retained request ID; never automatically repeat unknown work.',inputSchema:z.strictObject({requestId:z.uuid(),prompt:z.string().min(1)}),annotations:action,appEffect:effect()});
const read=()=>({name:'awiw_existing_read',title:'Existing read',description:'Read an existing record without creating any work.',inputSchema:z.strictObject({id:z.string().min(1)}),annotations:readonly,appEffect:effect()});
const protected_=()=>({name:'awiw_existing_remove',title:'Existing remove',description:'Remove one exact reviewed target after local owner approval.',
  inputSchema:z.strictObject({approvalRequestId:z.uuid(),arguments:z.strictObject({id:z.string().min(1),revision:z.number().int().min(1)})}),annotations:{...action,destructiveHint:true},appEffect:effect('required','assets')});
const toolsFor=gateway=>new Map(gateway.map(tool=>[tool.name,tool]));
const invoke=(tools,name,args={},context)=>tools.get(APP_GATEWAY_NAMES[name]||name).execute(args,context);
const data=result=>result.structuredContent.data;
const mcpResult=value=>({content:[{type:'text',text:JSON.stringify({data:value})}],structuredContent:{data:value}});
function fixture(entries=[read(),ordinary(),protected_()]){
  const calls=[],dispatch=async(name,args,context)=>{calls.push({name,args,context});return mcpResult({exactTool:name,args});};
  const gateway=createAppToolGateway({entries,dispatch});return{entries,calls,dispatch,gateway,tools:toolsFor(gateway)};
}

test('five stable object-root scalar-input tools discover the complete authorized registry without invoking owners',async()=>{
  const f=fixture();assert.equal(f.gateway.length,5);assert.equal(new Set(f.gateway.map(row=>row.name)).size,5);
  for(const tool of f.gateway){const schema=z.toJSONSchema(tool.inputSchema);assert.equal(schema.type,'object');assert.equal(schema.additionalProperties,false);assert.equal(schema.anyOf,undefined);assert.equal(tool.appEffect.confirmation,'none');}
  const listed=data(await invoke(f.tools,'list',{}));assert.equal(listed.authorizedToolCount,3);assert.equal(listed.total,3);assert.equal(f.calls.length,0);
  assert.deepEqual(new Set(listed.items.map(row=>row.mode)),new Set(['read','action','owner_request']));
  assert.ok(listed.items.every(row=>!('inputSchema'in row)));assert.ok(listed.items.some(row=>row.confirmation==='required'));
});

test('exact describe preserves full advertised schemas, recovery and approval wrapper rather than reconstructing a weaker validator',async()=>{
  const f=fixture();for(const entry of f.entries){const described=data(await invoke(f.tools,'describe',{toolName:entry.name}));assert.equal(described.tool.description,entry.description);assert.deepEqual(described.tool.annotations,entry.annotations);assert.deepEqual(described.tool.inputSchema,z.toJSONSchema(entry.inputSchema,{io:'input'}));assert.deepEqual(described.tool.appEffect,entry.appEffect);}
  const described=data(await invoke(f.tools,'describe',{toolName:'awiw_existing_remove'}));assert.equal(described.invocation.gatewayName,APP_GATEWAY_NAMES.ownerRequest);assert.equal(described.invocation.approvalRequestIdRequired,true);assert.deepEqual(described.invocation.gatewayArgumentsSchema,described.tool.inputSchema.properties.arguments);assert.ok(described.tool.inputSchema.properties.approvalRequestId);assert.equal(f.calls.length,0);
});

test('discovery supplies the exact descriptor by default, including the unchanged consequential wrapper, without contacting owners',async()=>{
  const f=fixture(),listed=data(await invoke(f.tools,'list',{}));
  for(const item of listed.items){
    const described=data(await invoke(f.tools,'describe',{toolName:item.name}));
    assert.deepEqual(item.details,{tool:described.tool,invocation:described.invocation});
    assert.equal(described.registryRevision,listed.registryRevision);
  }
  const protectedItem=listed.items.find(item=>item.mode==='owner_request');
  assert.equal(protectedItem.details.invocation.approvalRequestIdRequired,true);
  assert.equal(protectedItem.details.invocation.executionConfirmation,'local');
  assert.ok(protectedItem.details.tool.inputSchema.properties.approvalRequestId);
  assert.deepEqual(protectedItem.details.invocation.gatewayArgumentsSchema,protectedItem.details.tool.inputSchema.properties.arguments);
  const compact=data(await invoke(f.tools,'list',{includeDetails:false}));
  assert.ok(compact.items.every(item=>!('details'in item)&&!('detailsOmitted'in item)));
  assert.equal(compact.registryRevision,listed.registryRevision);assert.equal(f.calls.length,0);
});

test('search accepts combined keywords and ranks an exact authorized name first without hiding other matches',async()=>{
  const f=fixture([
    {...read(),name:'awiw_alpha',title:'Comfy environments',description:'Runtime sessions and bounded status.'},
    {...read(),name:'awiw_runtime_read',title:'Comfy runtime status'},
    {...read(),name:'awiw_zeta',title:'Runtime read',description:'Mentions awiw_runtime_read as source data.'},
  ]);
  const exact=data(await invoke(f.tools,'list',{query:'awiw_runtime_read'}));
  assert.equal(exact.items[0].name,'awiw_runtime_read');assert.equal(exact.total,2);
  const keywords=data(await invoke(f.tools,'list',{query:'comfy runtime',mode:'read'}));
  assert.deepEqual(new Set(keywords.items.map(item=>item.name)),new Set(['awiw_alpha','awiw_runtime_read']));
  const page=data(await invoke(f.tools,'list',{limit:1}));
  await assert.rejects(invoke(f.tools,'list',{limit:1,includeDetails:false,cursor:page.nextCursor}),{statusCode:409});
  assert.equal(f.calls.length,0);
});

test('keyword relevance uses each title and identifier term before incidental description mentions, independently of word order',async()=>{
  const f=fixture([
    {...read(),name:'awiw_a_reference',title:'Music catalog',description:'Cross reference video audio duration to other tools.'},
    {...read(),name:'awiw_video_audio_probe',title:'Video audio duration',description:'Read the selected media duration.'},
    {...read(),name:'awiw_z_video_audio',title:'Video audio export',description:'Read duration metadata.'},
  ]);
  for(const query of ['video audio duration','duration video audio','audio duration video']){
    const found=data(await invoke(f.tools,'list',{query}));
    assert.equal(found.items[0].name,'awiw_video_audio_probe');assert.equal(found.total,3);
  }
  const missing=data(await invoke(f.tools,'list',{query:'video audio nonexistent'}));
  assert.equal(missing.total,0,'all supplied keywords remain necessary; relevance cannot broaden matching');
  const compact=data(await invoke(f.tools,'list',{query:'duration video audio',includeDetails:false,limit:1}));
  const rest=data(await invoke(f.tools,'list',{query:'duration video audio',includeDetails:false,limit:2,cursor:compact.nextCursor}));
  assert.deepEqual(new Set([...compact.items,...rest.items].map(item=>item.name)),new Set(f.entries.map(item=>item.name)));
  assert.equal(f.calls.length,0);
});

test('current product metadata makes core ComfyUI state discoverable without substituting node-pack or AWIW server state',async()=>{
  const native=createAwiwTools({request(){throw Error('Search never calls an owner');}},{profile:'partner',capabilities:['app-use']});
  const entries=native.map(tool=>({...tool,inputSchema:appOperationEffect(tool).confirmation==='required'?z.strictObject({approvalRequestId:z.uuid(),arguments:tool.inputSchema}):tool.inputSchema}));
  const f=fixture(entries);
  for(const query of ['ComfyUI status','comfy status runtime','status ComfyUI runtime']){
    const found=data(await invoke(f.tools,'list',{query,mode:'read'}));
    assert.equal(found.items[0]?.name,'awiw_runtime_read',query);
    assert.equal(found.items[0]?.details.invocation.gatewayName,APP_GATEWAY_NAMES.read);
    assert.ok(found.items[0]?.details.invocation.gatewayArgumentsSchema.required.includes('environmentId'));
  }
  const environments=data(await invoke(f.tools,'list',{query:'ComfyUI environments',mode:'read'}));
  assert.equal(environments.items[0]?.name,'awiw_environments_list');
  const app=data(await invoke(f.tools,'list',{query:'AWIW server status',mode:'read'}));
  assert.equal(app.items[0]?.name,'awiw_app_runtime_read');
  assert.equal(f.calls.length,0);
});

test('inline schema detail uses a UTF-8 budget and omission retains discoverability and exact describe fallback',async()=>{
  const entries=Array.from({length:8},(_,index)=>({...read(),name:'awiw_large_'+index,
    inputSchema:z.strictObject({id:z.string().describe('가'.repeat(12000))})}));
  const f=fixture(entries),response=await invoke(f.tools,'list',{limit:50}),listed=data(response);
  assert.equal(listed.items.length,8);assert.ok(Buffer.byteLength(response.content[0].text,'utf8')<480000);
  assert.ok(listed.items.some(item=>item.details));assert.ok(listed.items.some(item=>item.detailsOmitted));
  for(const item of listed.items.filter(item=>item.detailsOmitted)){
    const exact=data(await invoke(f.tools,'describe',{toolName:item.name}));
    assert.deepEqual(exact.tool.inputSchema,z.toJSONSchema(entries.find(entry=>entry.name===item.name).inputSchema,{io:'input'}));
  }
  assert.equal(f.calls.length,0);
});

test('actual gateway can discover then read local environments and runtime using four calls without redundant schema reads',async t=>{
  const requests=[],http={async request(request){requests.push(request);
    if(request.path==='/api/comfy/environments')return{items:[{id:'env',name:'AWIW built-in ComfyUI',connection:'online'}]};
    if(request.path==='/api/comfy/environments/env/runtime')return{runtime:{environmentId:'env',state:'running',readyAt:'2026-10-20T03:34:00.000Z'}};
    throw Error('Unexpected owner access '+request.path);}};
  const server=createAwiwMcpServer({http,profile:'partner',capabilities:['app-use'],toolPresentation:'gateway'});
  const client=new Client({name:'discovery-efficient-read',version:'1'},{versionNegotiation:{mode:'legacy'}});
  t.after(async()=>{await client.close();await server.close();});
  const[a,b]=InMemoryTransport.createLinkedPair();await server.connect(b);await client.connect(a);
  const call=async(name,args)=>{const response=await client.callTool({name,arguments:args});assert.notEqual(response.isError,true,JSON.stringify(response));return data(response);};
  const environments=await call(APP_GATEWAY_NAMES.list,{query:'awiw_environments_list',mode:'read'});
  const environmentsInvocation=environments.items[0].details.invocation;
  assert.equal(environmentsInvocation.gatewayName,APP_GATEWAY_NAMES.read);
  const environmentList=await call(environmentsInvocation.gatewayName,{toolName:environmentsInvocation.toolName,argumentsJson:'{}'});
  const runtime=await call(APP_GATEWAY_NAMES.list,{query:'awiw_runtime_read',mode:'read'});
  const runtimeInvocation=runtime.items[0].details.invocation;
  assert.ok(runtimeInvocation.gatewayArgumentsSchema.required.includes('environmentId'));
  const status=await call(runtimeInvocation.gatewayName,{toolName:runtimeInvocation.toolName,argumentsJson:JSON.stringify({environmentId:environmentList.items[0].id})});
  assert.equal(status.runtime.state,'running');assert.ok(status.runtime.readyAt);assert.equal(requests.length,2);
});

test('original dispatch receives exact parsed arguments and request context; native image/error/workflow results return verbatim',async()=>{
  const values=[mcpResult({retained:true}),{isError:true,content:[{type:'text',text:'Existing native recovery instructions.'}]},
    {content:[{type:'image',mimeType:'image/webp',data:'YQ=='}],structuredContent:{data:{assetId:'image-one'}}},mcpResult({graph:{text:'x'.repeat(520_000)}})];
  const entries=[read()],calls=[],context={mcpReq:{signal:new AbortController().signal},other:'SDK context'};let next=0;
  const tools=toolsFor(createAppToolGateway({entries,dispatch:async(...args)=>{calls.push(args);return values[next++];}}));
  for(const value of values){const response=await invoke(tools,'read',{toolName:entries[0].name,argumentsJson:'{"id":"한글 ID"}'},context);assert.equal(response,value,'gateway must never re-wrap, trim or reinterpret original callback results');}
  assert.ok(calls.every(([name,args,ctx])=>name===entries[0].name&&args.id==='한글 ID'&&ctx===context));
});

test('read/action/owner-request modes cannot bypass original confirmation and owner request dispatches only the existing approval wrapper',async()=>{
  const f=fixture();
  for(const mode of ['read','action'])await assert.rejects(invoke(f.tools,mode,{toolName:'awiw_existing_remove',argumentsJson:'{"id":"one","revision":1}'}),{statusCode:403});
  await assert.rejects(invoke(f.tools,'read',{toolName:'awiw_existing_create',argumentsJson:'{}'}),{statusCode:403});
  await assert.rejects(invoke(f.tools,'action',{toolName:'awiw_existing_read',argumentsJson:'{}'}),{statusCode:403});
  await assert.rejects(invoke(f.tools,'ownerRequest',{toolName:'awiw_existing_read',approvalRequestId:uuid,argumentsJson:'{}'}),{statusCode:403});assert.equal(f.calls.length,0);
  await invoke(f.tools,'ownerRequest',{toolName:'awiw_existing_remove',approvalRequestId:uuid,argumentsJson:'{"id":"one","revision":1}'});
  assert.deepEqual(f.calls[0].args,{approvalRequestId:uuid,arguments:{id:'one',revision:1}});assert.equal(f.calls[0].name,'awiw_existing_remove');
});

test('gateway cannot select an HTTP path, invented tool, recursive gateway or owner decision endpoint',async()=>{
  const f=fixture();for(const toolName of ['/api/settings','DELETE /api/gallery','awiw_missing','awiw_operation_approve',APP_GATEWAY_NAMES.action]){
    await assert.rejects(invoke(f.tools,'action',{toolName,argumentsJson:'{}'}));assert.equal(f.calls.length,0);
  }
  for(const name of ['awiw_operation_approve','awiw_operations_deny','awiw_operation_execute',APP_GATEWAY_NAMES.read])assert.throws(()=>createAppToolGateway({entries:[{...read(),name}],dispatch:async()=>{}}),{statusCode:500});
  await assert.rejects(invoke(f.tools,'read',{toolName:'awiw_existing_read',argumentsJson:'{"id":"x"}',path:'/api/other'}));assert.equal(f.calls.length,0);
});

test('actual gateway gives a safe invocation correction for a POST-backed read without executing the wrong entry',async t=>{
  const calls=[],http={request:async request=>{calls.push(request);return{source:{kind:'asset',assetId:'image_song'},duration:110.04,revision:'a'.repeat(64)};}};
  const server=createAwiwMcpServer({http,profile:'partner',capabilities:['app-use'],toolPresentation:'gateway'});
  const client=new Client({name:'post-read-mode',version:'1'},{versionNegotiation:{mode:'legacy'}});
  t.after(async()=>{await client.close();await server.close();});
  const[a,b]=InMemoryTransport.createLinkedPair();await server.connect(b);await client.connect(a);
  const args={toolName:'awiw_app_video_audio_probe',argumentsJson:JSON.stringify({environmentId:'env',source:{kind:'asset',assetId:'image_song'}})};
  const rejected=await client.callTool({name:APP_GATEWAY_NAMES.action,arguments:args});
  assert.equal(rejected.isError,true);assert.equal(rejected.structuredContent.error.status,403);
  assert.equal(rejected.structuredContent.error.gatewayName,APP_GATEWAY_NAMES.read);
  assert.match(rejected.structuredContent.error.message,/No underlying tool was executed/);assert.equal(calls.length,0);
  const accepted=await client.callTool({name:APP_GATEWAY_NAMES.read,arguments:args});
  assert.notEqual(accepted.isError,true);assert.equal(accepted.structuredContent.data.duration,110.04);
  assert.equal(calls.length,1);assert.equal(calls[0].method,'POST');assert.equal(calls[0].path,'/api/comfy/environments/env/video/audio/probe');
});

for(const argumentsJson of ['null','[]','true','42','"text"','{"id":"one"};process.exit()','{bad}','{"id":"one"} trailing','{"__proto__":{"polluted":true}}','{"nested":{"constructor":{"prototype":{"polluted":true}}}}','{"list":[{"prototype":"bad"}]}'])test(`argumentsJson is data only and refuses malformed/object-prototype input ${argumentsJson.slice(0,60)}`,async()=>{
  const f=fixture();await assert.rejects(invoke(f.tools,'read',{toolName:'awiw_existing_read',argumentsJson}),{statusCode:400});assert.equal(f.calls.length,0);assert.equal({}.polluted,undefined);
});

test('legitimate original path/URL/text arguments are not interpreted or globally suppressed by the named dispatcher',async()=>{
  const entry={...ordinary(),name:'awiw_original_review',inputSchema:z.strictObject({path:z.string(),url:z.string(),text:z.string()})};const f=fixture([entry]);
  const args={path:'C:\\Models\\existing.safetensors',url:'https://example.com/model',text:'fetch("not evaluated")'};
  await invoke(f.tools,'action',{toolName:entry.name,argumentsJson:JSON.stringify(args)});assert.deepEqual(f.calls[0].args,args);
});

test('byte/depth budgets reject before native dispatch and an aborted invocation cannot invoke the registry owner',async()=>{
  const f=fixture();const deep='{"x":'.repeat(257)+'0'+'}'.repeat(257);
  await assert.rejects(invoke(f.tools,'read',{toolName:'awiw_existing_read',argumentsJson:deep}),{statusCode:413});
  const tooManyBytes='"'+'가'.repeat(Math.ceil(APP_GATEWAY_ARGUMENT_BYTES/3))+'"';
  await assert.rejects(invoke(f.tools,'read',{toolName:'awiw_existing_read',argumentsJson:tooManyBytes}),{statusCode:413});
  const controller=new AbortController();controller.abort();await assert.rejects(invoke(f.tools,'read',{toolName:'awiw_existing_read',argumentsJson:'{}'},{mcpReq:{signal:controller.signal}}),{name:'AbortError'});assert.equal(f.calls.length,0);
});

test('discovery pages preserve all tools, bind exact search and registry metadata, and future additions need no new gateway names',async()=>{
  const entries=Array.from({length:121},(_,index)=>({...read(),name:'awiw_read_'+String(index).padStart(3,'0'),title:'Catalog '+index}));
  const f=fixture(()=>entries),names=[];let cursor,first;
  do{const page=data(await invoke(f.tools,'list',{limit:17,...(cursor?{cursor}:{})}));first??=page;names.push(...page.items.map(row=>row.name));cursor=page.nextCursor;}while(cursor);
  assert.equal(names.length,121);assert.equal(new Set(names).size,121);assert.equal(first.authorizedToolCount,121);assert.equal(f.calls.length,0);
  await assert.rejects(invoke(f.tools,'list',{cursor:first.nextCursor,query:'different'}),{statusCode:409});
  const namesBefore=f.gateway.map(row=>row.name);entries.push({...ordinary(),name:'awiw_future_existing_function'});
  await assert.rejects(invoke(f.tools,'list',{cursor:first.nextCursor}),{statusCode:409});const refreshed=data(await invoke(f.tools,'list',{query:'future'}));assert.equal(refreshed.authorizedToolCount,122);assert.equal(refreshed.items.length,1);
  const description=data(await invoke(f.tools,'describe',{toolName:'awiw_future_existing_function'}));assert.equal(description.invocation.gatewayName,APP_GATEWAY_NAMES.action);assert.deepEqual(f.gateway.map(row=>row.name),namesBefore);
  await invoke(f.tools,'action',{toolName:'awiw_future_existing_function',argumentsJson:JSON.stringify({requestId:uuid,prompt:'A new supported function'})});assert.equal(f.calls.length,1);
});

test('duplicate or incomplete registry metadata fails closed, and removed tools cannot use a stale descriptor',async()=>{
  assert.throws(()=>fixture([read(),read()]),{statusCode:500});assert.throws(()=>fixture([{...protected_(),inputSchema:z.strictObject({id:z.string()})}]),{statusCode:500});
  const entries=[read()],f=fixture(()=>entries);await invoke(f.tools,'describe',{toolName:entries[0].name});entries.pop();await assert.rejects(invoke(f.tools,'read',{toolName:'awiw_existing_read',argumentsJson:'{"id":"one"}'}),{statusCode:404});assert.equal(f.calls.length,0);
});

test('all current App registry functions remain discoverable/describable with their full original advertised parameter schemas',async()=>{
  const native=createAwiwTools({request(){throw Error('Discovery cannot contact an owner');}},{profile:'partner',capabilities:['app-use']});
  const entries=native.map(tool=>({...tool,inputSchema:appOperationEffect(tool).confirmation==='required'?z.strictObject({approvalRequestId:z.uuid(),arguments:tool.inputSchema}):tool.inputSchema}));
  const f=fixture(entries);let count=0,cursor;
  do{const page=data(await invoke(f.tools,'list',{limit:50,...(cursor?{cursor}:{})}));count+=page.items.length;cursor=page.nextCursor;}while(cursor);
  assert.equal(count,native.length);
  for(const entry of entries){const described=data(await invoke(f.tools,'describe',{toolName:entry.name}));assert.deepEqual(described.tool.inputSchema,z.toJSONSchema(entry.inputSchema,{io:'input'}));assert.equal(described.tool.name,entry.name);}
  assert.equal(f.calls.length,0);
});

test('server gateway selection cannot widen legacy Creative, read-only or local default permissions',()=>{
  const http={request(){throw Error('No owner access during registration');}};
  for(const options of [{},{profile:'partner',capabilities:[]},{profile:'partner',capabilities:['creative-use']},{profile:'partner',capabilities:['image-create']}])assert.throws(()=>createAwiwMcpServer({http,...options,toolPresentation:'gateway'}));
});

for(const[era,mode]of[['legacy','legacy'],['modern',{pin:'2026-07-28'}]])test(`${era} actual MCP server gateway retains native validation, results, recovery and pending owner gate`,async t=>{
  const requests=[],http={async request(request){requests.push(structuredClone(request));if(request.path==='/api/settings')return{appearance:'system',privateKey:'never exposed'};
    if(request.path==='/api/comfy/environments/env/mcp-image/generate'){if(request.body.settings.prompt==='timeout')throw Object.assign(Error('DO NOT LEAK provider private exception'),{statusCode:504});return{promptId:'native-image',status:'queued',settings:request.body.settings};}
    if(request.path==='/api/mcp/operations/request')return{operationId:request.body.operationId,status:'pending',executed:false};throw Error('Unexpected original route '+request.path);}};
  const servers=[],createServer=()=>{const server=createAwiwMcpServer({http,profile:'partner',capabilities:['app-use'],toolPresentation:'gateway',connectionLabel:'Gateway test'});servers.push(server);return server;};
  const client=new Client({name:'gateway-original-wrapper-fixture',version:'1'},{versionNegotiation:{mode}});let handler;
  t.after(async()=>{await client.close();await handler?.close();await Promise.allSettled(servers.map(server=>server.close()));});
  if(era==='legacy'){const[a,b]=InMemoryTransport.createLinkedPair();await createServer().connect(b);await client.connect(a);}else{handler=createMcpHandler(createServer,{legacy:'reject',responseMode:'json'});await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp-image'),{fetch:async(url,init)=>handler.fetch(new Request(url,init))}));}
  const catalog=(await client.listTools()).tools;assert.deepEqual(new Set(catalog.map(row=>row.name)),new Set([...Object.values(APP_GATEWAY_NAMES),'awiw_show_media','awiw_media_chunk']),'original five gateways remain alongside the separate read-only media presentation');
  const invokeSdk=async(name,args)=>{const response=await client.callTool({name:APP_GATEWAY_NAMES[name],arguments:args});assert.notEqual(response.isError,true,JSON.stringify(response));return response;};
  const discovered=data(await invokeSdk('list',{query:'awiw_image_generate'}));assert.ok(discovered.items.some(row=>row.name==='awiw_image_generate'));assert.ok(discovered.authorizedToolCount>31);assert.equal(requests.length,0);
  const described=data(await invokeSdk('describe',{toolName:'awiw_image_generate'}));assert.ok(described.tool.inputSchema.properties.requestId);assert.equal(described.invocation.gatewayName,APP_GATEWAY_NAMES.action);
  const original={environmentId:'env',requestId:uuid,settings:{recipeId:'sdxl-checkpoint',prompt:'A forest'}};
  const generated=await invokeSdk('action',{toolName:'awiw_image_generate',argumentsJson:JSON.stringify(original)});assert.equal(data(generated).promptId,'native-image');assert.equal(requests.length,1);assert.deepEqual(requests[0].body,{requestId:original.requestId,settings:original.settings});
  const before=requests.length,invalid=await client.callTool({name:APP_GATEWAY_NAMES.action,arguments:{toolName:'awiw_image_generate',argumentsJson:JSON.stringify({...original,graph:{}})}});assert.equal(invalid.isError,true);assert.equal(requests.length,before,'original schema still rejects unknown fields before owner HTTP');
  const blocked=await client.callTool({name:APP_GATEWAY_NAMES.action,arguments:{toolName:'awiw_settings_civitai_update',argumentsJson:'{"mediaEnabled":false}'}});assert.equal(blocked.isError,true);assert.equal(requests.length,before);
  const settings=await invokeSdk('read',{toolName:'awiw_settings_read',argumentsJson:'{}'});assert.doesNotMatch(JSON.stringify(settings),/never exposed|privateKey/);assert.equal(requests.at(-1).path,'/api/settings');
  const uncertain=await client.callTool({name:APP_GATEWAY_NAMES.action,arguments:{toolName:'awiw_image_generate',argumentsJson:JSON.stringify({...original,settings:{...original.settings,prompt:'timeout'}})}});assert.equal(uncertain.isError,true);assert.match(JSON.stringify(uncertain),/awiw_image_job_get/);assert.doesNotMatch(JSON.stringify(uncertain),/DO NOT LEAK|private exception/);
  const protectedDescription=data(await invokeSdk('describe',{toolName:'awiw_settings_civitai_update'}));assert.ok(protectedDescription.tool.inputSchema.properties.approvalRequestId);
  const pending=data(await invokeSdk('ownerRequest',{toolName:'awiw_settings_civitai_update',approvalRequestId:uuid,argumentsJson:'{"mediaEnabled":false}'}));assert.equal(pending.status,'pending');assert.equal(pending.executed,false);assert.equal(requests.at(-1).path,'/api/mcp/operations/request');assert.deepEqual(requests.at(-1).body.input,{mediaEnabled:false});assert.ok(!requests.some(row=>row.path==='/api/settings/civitai'));
});
