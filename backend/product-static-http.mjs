import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {extname,basename} from 'node:path';

// Only the already-authorized product-file route calls this responder. API
// payloads, generated media and credential responses keep their native policy.
const revalidatedTypes=new Set(['.js','.mjs','.css','.woff','.woff2','.svg','.png','.ico']);
const weak=value=>value.trim().replace(/^W\//i,'');
export function serveProductFile(request,response,path,info,mime,{headers={}}={}){
  const cacheable=revalidatedTypes.has(extname(path).toLowerCase())||basename(path)==='index.html';
  const output={...headers,'Content-Type':mime};
  if(cacheable){
    // A weak metadata validator is refreshed after each realpath/stat check.
    // Include ctime as well as mtime so replacing a same-size release file while
    // retaining its source timestamp does not reuse the previous representation.
    const stamp=[path,info.size,info.mtimeMs,info.ctimeMs,info.ino].join('\0');
    output.ETag='W/"awiw-product-'+createHash('sha256').update(stamp).digest('hex').slice(0,32)+'"';
    output['Cache-Control']='private, no-cache';
    if(info.mtime instanceof Date)output['Last-Modified']=info.mtime.toUTCString();
    const match=request.headers['if-none-match'];
    if(typeof match==='string'&&match.split(',').some(value=>value.trim()==='*'||weak(value)===weak(output.ETag))){
      response.writeHead(304,output);response.end();return;
    }
  }
  response.writeHead(200,{...output,'Content-Length':info.size});
  if(request.method==='HEAD'){response.end();return;}
  const stream=createReadStream(path);
  stream.on('error',()=>response.destroy());
  response.on('close',()=>stream.destroy());
  stream.pipe(response);
}
