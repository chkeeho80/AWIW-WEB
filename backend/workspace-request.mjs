import { AsyncLocalStorage } from 'node:async_hooks';

// Whether a request comes from the app's own window. MCP calls, background jobs and other programs on this PC do not count as that.
const scope=new AsyncLocalStorage();
export const isWorkspaceRequest=()=>scope.getStore()===true;
export const inWorkspace=(headers,work)=>scope.run(!!headers.origin && headers.origin==='http://'+headers.host && headers['x-awiw-request']==='1' && !headers['x-awiw-mcp-actor'],work);
