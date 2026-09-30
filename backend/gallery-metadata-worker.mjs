import {parentPort} from 'node:worker_threads';
import {read} from 'node:fs';
import {readImageMetadata} from './gallery-metadata.mjs';

// The parent owns this already-authorized descriptor for the whole request.
// This worker never resolves a path, opens another file, or closes the handle.
parentPort.on('message',async({id,fd,size,options})=>{
  try{
    if(!Number.isInteger(fd)||fd<0||!Number.isSafeInteger(size)||size<0)throw new Error('Invalid metadata reader input.');
    const handle={read:(buffer,offset,length,position)=>new Promise((resolve,reject)=>read(fd,buffer,offset,length,position,(error,bytesRead)=>error?reject(error):resolve({bytesRead,buffer})))};
    parentPort.postMessage({id,result:await readImageMetadata(handle,size,options)});
  }catch(error){parentPort.postMessage({id,error:{message:error.message,code:error.code}});}
});
