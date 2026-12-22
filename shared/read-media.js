/** @param {Blob} file @param {AbortSignal} [signal] @returns {Promise<string>} */
export function readMedia(file,signal){
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    const abort=()=>reader.abort();
    reader.onloadend=()=>signal?.removeEventListener('abort',abort);
    reader.onabort=()=>reject(new DOMException('Canceled','AbortError'));
    reader.onerror=()=>reject(reader.error);
    reader.onload=()=>resolve(String(reader.result));
    signal?.addEventListener('abort',abort,{once:true});
    reader.readAsDataURL(file);
  });
}
