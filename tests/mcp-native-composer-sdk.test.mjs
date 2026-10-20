import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAppNativeComposerTools } from '../mcp/app-native-composer-tools.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { selectMcpProfileTools } from '../mcp/profiles.mjs';

const requestId='11111111-1111-4111-8111-111111111111',operationId='22222222-2222-4222-8222-222222222222';
for(const [era,mode] of [['legacy','legacy'],['modern',{pin:'2026-07-28'}]])test(`${era} SDK exposes full native Composer tools only through App scope and retains owner install gate`,async t=>{
  const requests=[],http={async request(request){requests.push(structuredClone(request));
    if(request.path==='/api/voice/runs')return {items:[{id:requestId,kind:'stt',status:'complete',outputPath:'PRIVATE',settings:{text:'PRIVATE'}}],total:1,offset:0,limit:30};
    if(request.path.endsWith('/mcp-image-advanced/generate'))return {promptId:'native_image',status:'queued',settings:request.body.settings,graph:{private:'PRIVATE'}};
    if(request.path==='/api/mcp/operations/request')return {operationId,status:'pending',executed:false};
    throw Error('Unexpected route '+request.path);
  }};
  const options={profile:'partner',capabilities:['app-use']},servers=[],createServer=()=>{const server=createAwiwMcpServer({http,...options,connectionLabel:'Native SDK fixture'});servers.push(server);return server;};
  const client=new Client({name:'native-composer-fixture',version:'1'},{versionNegotiation:{mode}});let handler;
  t.after(async()=>{await client.close();await handler?.close();await Promise.allSettled(servers.map(server=>server.close()));});
  if(era==='legacy'){const [a,b]=InMemoryTransport.createLinkedPair();await createServer().connect(b);await client.connect(a);}
  else{handler=createMcpHandler(createServer,{legacy:'reject',responseMode:'json'});await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp-image'),{fetch:async(url,init)=>handler.fetch(new Request(url,init))}));}
  const tools=[];let cursor;
  do{const page=await client.listTools(cursor?{cursor}:{});tools.push(...page.tools);cursor=page.nextCursor;}while(cursor);
  const native=createAppNativeComposerTools({});
  for(const tool of native){const found=tools.find(row=>row.name===tool.name);assert.ok(found,tool.name);assert.deepEqual(found.annotations,tool.annotations);assert.equal(found.inputSchema.type,'object');}
  const summaries=await client.callTool({name:'awiw_voice_runs_list',arguments:{}});assert.notEqual(summaries.isError,true);assert.equal(summaries.structuredContent.data.items[0].id,requestId);assert.doesNotMatch(JSON.stringify(summaries),/PRIVATE|outputPath/);
  const generated=await client.callTool({name:'awiw_image_advanced_generate',arguments:{environmentId:'env',requestId,settings:{recipeId:'sdxl-checkpoint',prompt:'A forest',loras:[{name:'watercolor.safetensors',strengthModel:.5}],includeRefiner:true}}});assert.notEqual(generated.isError,true);assert.equal(generated.structuredContent.data.settings.loras[0].strengthModel,.5);assert.doesNotMatch(JSON.stringify(generated),/PRIVATE|"graph"/);
  const install=tools.find(tool=>tool.name==='awiw_voice_setup_start');assert.ok(install.inputSchema.properties.approvalRequestId);assert.ok(install.inputSchema.properties.arguments);
  const pending=await client.callTool({name:install.name,arguments:{approvalRequestId:operationId,arguments:{kind:'tts',modelId:'cosyvoice3-0.5b'}}});assert.notEqual(pending.isError,true);assert.equal(pending.structuredContent.data.status,'pending');
  assert.deepEqual(requests.at(-1),{method:'POST',path:'/api/mcp/operations/request',body:{operationId,toolName:'awiw_voice_setup_start',input:{kind:'tts',modelId:'cosyvoice3-0.5b'},connectionLabel:'Native SDK fixture'}});assert.ok(!requests.some(request=>request.path==='/api/voice/setup'));
  const creative=selectMcpProfileTools(createAwiwTools({}, {profile:'partner',capabilities:['creative-use']}),'partner',['creative-use']);assert.equal(creative.length,31);assert.ok(native.every(tool=>!creative.some(row=>row.name===tool.name)));
});
