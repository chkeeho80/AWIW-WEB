import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {sanitizeActivityText} from './synavique-activity.mjs';
import {synaviqueAppApprovedTools} from './synavique-app-permissions.mjs';

/** Mandatory per-call boundary, independent of remembered native CLI grants. */
export async function createSynaviqueAcpApproval({profile,settings,onInteraction,signal}) {
  const approved=new Set(synaviqueAppApprovedTools(settings));
  const token=randomBytes(32).toString('hex'), controllers=new Set();
  const server=createServer(async(request,response)=>{
    const supplied=String(request.headers.authorization || '').replace(/^Bearer /,'');
    const authenticated=/^[a-f0-9]{64}$/.test(supplied) && timingSafeEqual(Buffer.from(supplied),Buffer.from(token));
    if(request.method!=='POST'||request.url!=='/approve'||request.headers.origin||!authenticated) {response.writeHead(403);response.end();return;}
    const controller=new AbortController();controllers.add(controller);
    const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
    response.once('close',abort);
    try {
      const chunks=[];let bytes=0;
      for await(const chunk of request){bytes+=chunk.length;if(bytes>2*1024*1024)throw new Error('Limit');chunks.push(chunk);}
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if(!profile.toolNames.includes(data.name)||!data.arguments||typeof data.arguments!=='object'||Array.isArray(data.arguments)||signal?.aborted)throw new Error('Invalid request');
      const decision=approved.has(data.name)?{decision:'allow'}:await onInteraction({kind:'permission',toolName:data.name,title:'AWIW · '+data.name,
        detail:sanitizeActivityText(JSON.stringify(data.arguments),2000)},{signal:controller.signal});
      response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      response.end(JSON.stringify({allowed:decision?.decision==='allow'&&!signal?.aborted&&!controller.signal.aborted}));
    }catch{if(!response.destroyed){response.writeHead(403);response.end();}}
    finally{controllers.delete(controller);signal?.removeEventListener('abort',abort);response.removeListener('close',abort);}
  });
  server.requestTimeout=0;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return {env:{AWIW_ACP_APPROVAL_URL:`http://127.0.0.1:${server.address().port}/approve`,AWIW_ACP_APPROVAL_TOKEN:token},
    async close(){for(const controller of controllers)controller.abort();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
