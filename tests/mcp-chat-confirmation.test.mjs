import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';

const operationId = '8e369622-cb66-4dfc-997d-f9f53c5eec44';
const toolName = 'awiw_settings_civitai_update';
const data = result => result.structuredContent.data;

test('client confirmation cannot be selected outside the existing full App scope', () => {
  const http = { request() { throw Error('No execution while registering'); } };
  for (const options of [{}, {profile:'planning-readonly'}, {profile:'image-create'},
    {profile:'partner',capabilities:[]}, {profile:'partner',capabilities:['creative-use']}]) {
    assert.throws(() => createAwiwMcpServer({http,...options,executionConfirmation:'client'}));
  }
  for (const executionConfirmation of ['none', 'auto', false, null]) {
    assert.throws(() => createAwiwMcpServer({http,profile:'partner',capabilities:['app-use'],executionConfirmation}));
  }
});

for (const [era, mode] of [['legacy','legacy'], ['modern',{pin:'2026-07-28'}]]) {
  for (const presentation of ['direct','gateway']) {
    test(`${era} ${presentation}: chat confirmation uses the receipt owner and preserves protected routing`, async t => {
      const requests = [];
      const http = { async request(request) {
        requests.push(structuredClone(request));
        if (request.path === '/api/mcp/operations/host-request') return {
          id:request.body.operationId, toolName:request.body.toolName, status:'running', confirmationSource:'client',
        };
        if (request.path === '/api/mcp/operations/' + operationId) return {id:operationId,status:'completed',confirmationSource:'client',result:{saved:true}};
        throw Error('A protected operation must use its receipt owner: ' + request.path);
      } };
      const servers = [];
      const makeServer = () => {
        const server = createAwiwMcpServer({http,profile:'partner',capabilities:['app-use'],
          executionConfirmation:'client',toolPresentation:presentation,connectionLabel:'Chat host fixture'});
        servers.push(server); return server;
      };
      const client = new Client({name:'chat-confirmation-fixture',version:'1'},{versionNegotiation:{mode}});
      let handler;
      t.after(async () => { await client.close(); await handler?.close(); await Promise.allSettled(servers.map(server=>server.close())); });
      if (era === 'legacy') {
        const [a,b] = InMemoryTransport.createLinkedPair(); await makeServer().connect(b); await client.connect(a);
      } else {
        handler = createMcpHandler(makeServer,{legacy:'reject',responseMode:'json'});
        await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp-image'),{
          fetch:(url,init)=>handler.fetch(new Request(url,init)),
        }));
      }
      let catalog = (await client.listTools()).tools;
      if (presentation === 'direct') {
        const all = [...catalog];
        // This direct registry is paginated; the original protected tool is in
        // the first page today, but do not make its sort position a contract.
        let page = await client.listTools();
        while (page.nextCursor) { page=await client.listTools({cursor:page.nextCursor}); all.push(...page.tools); }
        catalog=all;
      } else {
        assert.deepEqual(new Set(catalog.map(tool=>tool.name)),new Set([...Object.values(APP_GATEWAY_NAMES),'awiw_show_media','awiw_media_chunk']));
        const described=data(await client.callTool({name:APP_GATEWAY_NAMES.describe,arguments:{toolName}}));
        assert.equal(described.invocation.executionConfirmation,'client');
        assert.equal(described.invocation.gatewayName,APP_GATEWAY_NAMES.ownerRequest);
        assert.match(described.invocation.approval,/without a local AWIW click/);
        assert.ok(described.invocation.gatewayArgumentsSchema.properties.mediaEnabled);
        assert.equal(requests.length,0);
        for (const gateway of [APP_GATEWAY_NAMES.read,APP_GATEWAY_NAMES.action]) {
          const blocked=await client.callTool({name:gateway,arguments:{toolName,argumentsJson:'{"mediaEnabled":true}'}});
          assert.equal(blocked.isError,true);
        }
        assert.equal(requests.length,0);
      }
      const name=presentation==='gateway'?APP_GATEWAY_NAMES.ownerRequest:toolName;
      const protectedTool=catalog.find(tool=>tool.name===name);
      assert.ok(protectedTool);
      assert.equal(protectedTool.annotations.readOnlyHint,false);
      assert.equal(protectedTool.annotations.destructiveHint,true);
      assert.equal(protectedTool.annotations.openWorldHint,true);
      assert.equal(protectedTool.annotations.idempotentHint,false);
      const args=presentation==='gateway'
        ? {toolName,approvalRequestId:operationId,argumentsJson:'{"mediaEnabled":true}'}
        : {approvalRequestId:operationId,arguments:{mediaEnabled:true}};
      const admitted=await client.callTool({name,arguments:args});
      assert.notEqual(admitted.isError,true,JSON.stringify(admitted));
      assert.equal(data(admitted).status,'running');
      assert.equal(data(admitted).confirmationSource,'client');
      assert.deepEqual(requests,[{method:'POST',path:'/api/mcp/operations/host-request',body:{
        operationId,toolName,input:{mediaEnabled:true},connectionLabel:'Chat host fixture',
      }}]);
      const invalid=await client.callTool({name,arguments:{...args,confirm:true}}).catch(()=>({isError:true}));
      assert.equal(invalid.isError,true); assert.equal(requests.length,1,'a model flag cannot select or replace confirmation');
      const receipt=await client.callTool(presentation==='gateway'
        ? {name:APP_GATEWAY_NAMES.read,arguments:{toolName:'awiw_operation_get',argumentsJson:JSON.stringify({operationId})}}
        : {name:'awiw_operation_get',arguments:{operationId}});
      assert.equal(data(receipt).status,'completed');
      assert.ok(!requests.some(request=>request.path==='/api/mcp/operations/request'||request.path==='/api/settings/civitai'));
      assert.ok(!catalog.some(tool=>/^awiw_operations?_(?:approve|deny|decide|execute)$/.test(tool.name)));
    });
  }
}
