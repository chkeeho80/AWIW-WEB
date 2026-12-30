import { createStudioDraftLibrary } from './civitai-studio-library.mjs';
import { createStudioMedia } from './civitai-studio-media.mjs';
import { createStudioSubmission } from './civitai-studio-submission.mjs';
import { createStudioPublished } from './civitai-studio-published.mjs';
import { createStudioResourceLibrary } from './studio-resource-library.mjs';
import { studioDraftReferenceEvidence } from './civitai-studio-reference-evidence.mjs';
import { createStudioHttpHandler } from './civitai-studio-http.mjs';
import { fail,json,categoryItems,parsedTrpc } from './civitai-studio-validation.mjs';
import { validateStudioPortableDocument } from './civitai-studio-portable.mjs';
import { studioEditingFields } from './civitai-studio-editing-input.mjs';
import { isPlainObject as plainObject } from './plain-values.mjs';

export { validateStudioUploadUrl } from './civitai-studio-validation.mjs';

const assertActive=signal=>{if(signal?.aborted)throw fail(499,'The Studio operation was cancelled.');};

export async function createCivitaiStudioService({dataDir,client,civitai,tokenProvider=()=>'',galleryProvider=()=>null,fetchImpl=fetch,onActivity=()=>{},referenceMutation=task=>task()}={}){
 if(typeof referenceMutation!=='function')throw new TypeError('Use the shared reference mutation guard.');
 const active=new Set(),locks=new Set(),lifecycle=new AbortController();
 let closing=false,closePromise,resourceStopPromise,submission,resourceLibrary;
 let categoriesRefreshing = false;
 const library=await createStudioDraftLibrary({dataDir,galleryProvider,onActivity,isBusy:draftId=>Boolean(submission?.busy(draftId))});
 const {db}=library;
 try{
  resourceLibrary=createStudioResourceLibrary({db,civitai,tokenProvider,draftResources:()=>db.prepare('SELECT payload FROM drafts ORDER BY updated DESC').all().flatMap(row=>(json(row.payload).images||[]).flatMap(image=>image.resources||[]))});
  const media=createStudioMedia({mediaDir:library.mediaDir,galleryProvider,client,fetchImpl,save:library.save,signal:lifecycle.signal});
  submission=createStudioSubmission({library,media,client,tokenProvider});

  // HTTP and future tool callers enter the same validation, ownership and
  // persistence boundary. Accepted local edits finish despite disconnection.
  function operation(work,{lock=false,file=false,cancellable=false,replay,validate,referenceWrite=true}={}){
   return (value={},options={})=>{
    if(closing)return Promise.reject(fail(503,'The Studio service is stopping.'));
    let input,signal;
    try{
     if(!plainObject(value)||!plainObject(options)||options.signal!==undefined&&!(options.signal instanceof AbortSignal))throw fail(400,'Provide a Studio action object and valid cancellation options.');
     if (Reflect.ownKeys(value).some(key => !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value'))) {
      throw fail(400, 'Provide Studio action data fields.');
     }
     validate?.(value);
     input=structuredClone(value);
     signal=options.signal?AbortSignal.any([options.signal,lifecycle.signal]):lifecycle.signal;
     assertActive(signal);
    }catch(error){return Promise.reject(error.statusCode?error:fail(400,'Provide a copyable Studio action object.'));}
    const execute=async()=>{
     assertActive(signal);
     const lockId=lock?(input.assetId?library.asset(input.assetId).draft_id:input.draftId):null;
     if(lockId&&locks.has(lockId)){const retained=replay?.(input);if(retained)return structuredClone(retained);throw fail(409,'Another operation is using this draft. Wait for it to finish.');}
     if(lockId)locks.add(lockId);
     try{
      const result=await work(input,{signal:cancellable?signal:lifecycle.signal});
      const published=!file&&typeof result?.id==='string'&&result.id.startsWith('studio_')&&Array.isArray(result.images)&&Number.isSafeInteger(result.revision)
        ?await studioDraftReferenceEvidence(result,galleryProvider()):result;
      return file?published:structuredClone(published);
     }finally{if(lockId)locks.delete(lockId);}
    };
    const call=Promise.resolve().then(()=>referenceWrite?referenceMutation(execute):execute());
    active.add(call);void call.finally(()=>active.delete(call)).catch(()=>{});return call;
   };
  }
  const draft=input=>library.load(input.draftId),published=createStudioPublished({db,client});
  // A draft goes out with what Civitai last said of it.
  const withThere=(value,all)=>{const there=published.of(value,all);if(there)value.there=there;return value;};
  const operations=Object.freeze({
   listDrafts:operation(input=>{const result=library.list(input),all=published.kept();for(const row of result.items)withThere(row,all);return result;},{referenceWrite:false}),
   createDraft:operation(input=>library.create(input)),
   getDraft:operation(input=>{const current=draft(input),result=library.publicDraft(current,{preview:!['summary','submission'].includes(input.view)});if(input.view==='submission')result.submissionStatus=submission.status(current);return withThere(result);},{referenceWrite:false}),
   checkPublished:operation((_input,{signal})=>published.check(library.list({view:'summary'}).items,{signal}),{referenceWrite:false,cancellable:true}),
   saveDraft: operation(input => {
    if (input.imageUpdate !== undefined && (input.imageOrder !== undefined || input.removeImageId !== undefined)) {
     throw fail(400, 'Choose one Studio image action.');
    }
    return input.imageUpdate === undefined ? library.update(draft(input), input) : library.updateImage(draft(input), input);
   }, { lock: true }),
   removeDraft:operation(input=>library.removeDraft(draft(input),input),{lock:true}),
   addDraftImages:operation(input=>library.addImages(draft(input),input),{lock:true}),
   setArticleCover:operation(input=>library.setArticleCover(draft(input),input),{lock:true}),
   addDraftAttachment:operation(input=>library.addAttachment(draft(input),input),{lock:true}),
   duplicateDraft:operation(input=>library.duplicate(draft(input),{readAttachment:media.readAttachment,revision:input.revision,evenIfThere:input.evenIfThere}),{lock:true}),
   exportDraft: operation(input => library.exportDraft(draft(input), input),{referenceWrite:false}),
   importDraft: operation(input => library.importDraft(input), { validate: input => {
    if (input.portable !== true) return;
    studioEditingFields(input, ['portable', 'document'], ['portable', 'document']);
    validateStudioPortableDocument(input.document);
   } }),
   reviewDraft:operation((input,options)=>submission.review(draft(input),{...options,summary:input.view==='summary',revision:input.revision}),{lock:true,cancellable:true}),
   submitDraft:operation((input,options)=>submission.submit(draft(input),input,{...options,lifecycleSignal:lifecycle.signal}),{lock:true,cancellable:true,replay:input=>input.view==='summary'?submission.replay(draft(input),input):null}),
   recoverDraft:operation((input,options)=>submission.recover(draft(input),input,options),{lock:true,cancellable:true}),
   // Only the screen asks this, after the person looked: no AI tool leads here.
   notThereDraft:operation(input=>submission.notThere(draft(input)),{lock:true}),
   openAttachment:operation((input,options)=>media.openAttachment(library.asset(input.assetId),options),{file:true,cancellable:true,referenceWrite:false}),
   removeAttachment:operation(input=>library.removeAttachment(library.asset(input.assetId),input),{lock:true}),
   listCategories:operation(()=>({items:json(db.prepare("SELECT value FROM settings WHERE key='categories'").get()?.value,[])}),{referenceWrite:false}),
   refreshCategories: operation(async (_input, { signal }) => {
    if (categoriesRefreshing) throw fail(409, 'An article category refresh is already running.');
    categoriesRefreshing = true;
    try {
     const raw = await client.request('/api/trpc/tag.getAll?input=' + encodeURIComponent(JSON.stringify({ json: { categories: true, entityType: ['Article'], unlisted: false, limit: 100 } })), { signal });
     assertActive(signal);
     const data = parsedTrpc(raw), providerItems = Array.isArray(data) ? data : data?.items;
     if (Array.isArray(providerItems) && providerItems.length > 100) {
      throw fail(502, 'Civitai returned more article categories than the requested boundary.');
     }
     const items = categoryItems(data);
     if (items.some(item => !item.name.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(item.name))) {
      throw fail(502, 'Civitai returned invalid article category names.');
     }
     db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(JSON.stringify(items));
     return { items };
    } finally {
     categoriesRefreshing = false;
    }
   }, { cancellable: true }),
   listTemplates:operation(()=>library.listTemplates(),{referenceWrite:false}),
   saveTemplate:operation(input=>library.saveTemplate(input)),
   ...Object.fromEntries(Object.entries(resourceLibrary.operations).map(([name,run])=>[name,operation((input,options)=>run(input,options),{cancellable:true,referenceWrite:!['getResourceProfile','readResourcePreviews'].includes(name)})])),
  });
  const handle=createStudioHttpHandler(operations);
  function stop(){
   if(closing)return;closing=true;lifecycle.abort();resourceStopPromise=resourceLibrary.close();
  }
  function close(){
   if(!closePromise){
    stop();closePromise=(async()=>{
     await resourceStopPromise;
     await Promise.allSettled([...active]);
     library.close();
    })();
   }
   return closePromise;
  }
  return {operations,handle,stop,close,
    referencedAssetIds:()=>new Set(db.prepare('SELECT payload FROM drafts').all().flatMap(row=>(json(row.payload).images||[]).map(image=>image.galleryId)).filter(Boolean)),
    // Posts not sent yet, with the library files they will send.
    unsentPictures:()=>db.prepare("SELECT id,title,payload FROM drafts WHERE state<>'submitted'").all().map(row=>({id:row.id,title:row.title,assetIds:(json(row.payload).images||[]).map(image=>image.galleryId).filter(Boolean)})),
    activityDrafts:()=>{if(closing)throw fail(503,'Studio is closed.');return library.activityDrafts();}};
 }catch(error){await resourceLibrary?.close();library.close();throw error;}
}
