import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server.mjs';
import {createComfyModelHub} from '../backend/comfy-model-hub.mjs';

test('Model Hub publication indexes the shared file before refreshing Launcher component folders',async t=>{
  const temporary=await fs.realpath(tmpdir()),root=await fs.mkdtemp(path.join(temporary,'awiw-component-publication-'));
  let published,app;
  app=await createApp({dataDir:path.join(root,'data'),serviceFactories:{modelHub:options=>{
    published=options.onFilesPublished;return createComfyModelHub(options);
  }}});
  t.after(async()=>{await app.close();const relative=path.relative(temporary,path.resolve(root));
    assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(root).startsWith('awiw-component-publication-'));
    await fs.rm(root,{recursive:true,force:true});});
  const folder=path.join(root,'models','model_patches'),file=path.join(folder,'union.pt');
  await fs.mkdir(folder,{recursive:true});await fs.writeFile(file,Buffer.alloc(256,17));
  const source=await app.library.addSource(path.join(root,'models'),{autoSync:true});
  const refresh=app.components.refreshFolders;let called=0;
  app.components.refreshFolders=async()=>{
    called++;const model=app.library.listModels({scope:'components'}).items.find(item=>item.path===file);
    assert.ok(model,'The file is indexed before the discovery owner is notified');
    assert.equal(model.componentKind,'model-patch');return refresh();
  };
  assert.deepEqual(await published({files:[{path:file}]}),{warnings:[]});
  const original=app.library.listModels({scope:'components'}).items.find(item=>item.path===file);
  assert.equal(called,1);assert.equal(original.sourceId,source.id);assert.equal(app.library.listSources().length,1);
  assert.equal(app.library.listSources()[0].civitaiAutoSync,true);
  assert.deepEqual(await published({files:[{path:file}]}),{warnings:[]});
  assert.equal(called,2);assert.equal(app.library.getModel(original.id).id,original.id);
});
