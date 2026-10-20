import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createLibrary } from '../backend/library.mjs';
import { initializeLibrarySchema } from '../backend/library-schema.mjs';
import { classifyVoiceModelFile } from '../backend/voice-model-catalog.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'awiw-library-voice-'));
  const folder = path.join(root, 'models'), dataDir = path.join(root, 'data');
  await fs.mkdir(folder);
  const library = await createLibrary({ dataDir });
  t.after(async () => { await library.close(); assert.equal(path.dirname(root), path.resolve(tmpdir())); assert.ok(path.basename(root).startsWith('awiw-library-voice-')); await fs.rm(root, {recursive:true,force:true}); });
  const source = await library.addSource(folder);
  return { root, folder, dataDir, library, source };
}
async function weight(filename) {
  await fs.mkdir(path.dirname(filename), {recursive:true});
  const header=Buffer.from(JSON.stringify({weight:{dtype:'F16',shape:[1],data_offsets:[0,2]}})), length=Buffer.alloc(8); length.writeBigUInt64LE(BigInt(header.length));
  await fs.writeFile(filename,Buffer.concat([length,header,Buffer.alloc(2)]));
}
async function scan(f) { await f.library.scanSource(f.source.id); await f.library.waitForScan(f.source.id); assert.equal(f.library.listSources()[0].status,'ready'); }

test('Voice classification requires the known package and exact manifest path; generic pt and safetensors remain visual', () => {
  assert.equal(classifyVoiceModelFile(path.resolve('loras/flow.pt')),null);
  assert.equal(classifyVoiceModelFile(path.resolve('tts/Unknown/model.safetensors')),null);
  assert.equal(classifyVoiceModelFile(path.resolve('Fun-CosyVoice3-0.5B-2512/user-lora.pt')),null);
  const value=classifyVoiceModelFile(path.resolve('tts/Qwen3-TTS-12Hz-1.7B-CustomVoice/speech_tokenizer/model.safetensors'));
  assert.equal(value.modelId,'qwen3-tts-custom-voice'); assert.equal(value.role,'tokenizer'); assert.equal(value.relativePath,'speech_tokenizer/model.safetensors');
  assert.equal(classifyVoiceModelFile(path.resolve('Fun-CosyVoice3-0.5B-2512/hift.pt')).role,'vocoder');
});

test('visual scope, folders, facets and sources exclude Voice internals while all resource identities survive', async t => {
  const f=await fixture(t);
  await weight(path.join(f.folder,'tts/Qwen3-TTS-12Hz-1.7B-CustomVoice/model.safetensors'));
  await weight(path.join(f.folder,'tts/Qwen3-TTS-12Hz-1.7B-CustomVoice/speech_tokenizer/model.safetensors'));
  await weight(path.join(f.folder,'text_encoders/Qwen3-ASR-0.6B/model.safetensors'));
  await fs.mkdir(path.join(f.folder,'loras')); await fs.writeFile(path.join(f.folder,'loras/custom.pt'),'opaque weight');
  await scan(f);
  assert.equal(f.library.listModels().total,4); assert.equal(f.library.listResourceModels().length,4);
  const visual=f.library.listModels({domain:'visual',scope:'all'});
  assert.equal(visual.total,1); assert.equal(visual.facets.total,1); assert.deepEqual(visual.facets.folders.map(row=>row.folder),['loras']);
  assert.equal(visual.facets.groups.reduce((sum,row)=>sum+row.count,0),1);
  const voice=f.library.listModels({domain:'voice',view:'summary'});
  assert.equal(voice.total,3); assert.ok(voice.items.every(item=>item.domain==='voice'&&item.voicePackage));
  assert.equal(f.library.listModels({scope:'components',domain:'all'}).total,0,'An ASR below a text encoder root must not become a visual component.');
  assert.equal(f.library.listSources({domain:'visual'})[0].modelCount,1);
  assert.equal(f.library.listSources({domain:'voice'})[0].modelCount,3);
  assert.throws(()=>f.library.listModels({domain:'speech'}),error=>error.statusCode===400);
  assert.throws(()=>f.library.listSources({domain:'speech'}),error=>error.statusCode===400);
});

test('cached migration preserves ID/hash/metadata, and unchanged rescans repair domain membership', async t => {
  const f=await fixture(t), filename=path.join(f.folder,'tts/Fun-CosyVoice3-0.5B-2512/flow.pt');
  await fs.mkdir(path.dirname(filename),{recursive:true}); await fs.writeFile(filename,'opaque checkpoint'); await scan(f);
  const original=f.library.listModels().items[0];
  const db=new DatabaseSync(path.join(f.dataDir,'library.sqlite3'));
  try {
  db.prepare("UPDATE models SET domain='visual',voice_model_id='',hash=?,hash_status='ready',metadata=? WHERE id=?").run('a'.repeat(64),'{"saved":"keep"}',original.id);
  db.prepare('DELETE FROM library_migrations WHERE name=?').run('voice-model-packages-v1');
  initializeLibrarySchema(db);
  const migrated=f.library.getModel(original.id);
  assert.equal(migrated.domain,'voice'); assert.equal(migrated.hash,'a'.repeat(64)); assert.deepEqual(migrated.metadata,{saved:'keep'});
  db.prepare("UPDATE models SET domain='visual',voice_model_id='' WHERE id=?").run(original.id);
  await scan(f);
  const rescanned=f.library.getModel(original.id);
  assert.equal(rescanned.domain,'voice'); assert.equal(rescanned.voicePackage.relativePath,'flow.pt'); assert.equal(rescanned.hash,'a'.repeat(64));
  await fs.unlink(filename); await scan(f);
  assert.equal(f.library.getModel(original.id).availability,'missing'); assert.equal(f.library.listModels({domain:'voice'}).total,1);
  } finally { db.close(); }
});

test('file moves recalculate package membership without replacing file identity or hash', async t => {
  const f=await fixture(t), original=path.join(f.folder,'tts/Fun-CosyVoice3-0.5B-2512/flow.pt'), target=path.join(f.folder,'other.pt');
  await fs.mkdir(path.dirname(original),{recursive:true}); await fs.writeFile(original,'opaque checkpoint'); await scan(f);
  const model=f.library.listModels().items[0], release=await f.library.acquireAssetLease([model.id]);
  try {
    await fs.rename(original,target);
    const moved=await f.library.commitFileAction({operationId:'voice-move',action:'move',modelId:model.id,previousPath:original,path:target,sourceId:f.source.id});
    assert.equal(moved.id,model.id); assert.equal(moved.domain,'visual'); assert.equal(moved.voicePackage,undefined);
    assert.equal(f.library.listModels({domain:'voice'}).total,0); assert.equal(f.library.listModels({domain:'visual'}).total,1);
  } finally { release(); }
});

test('runtime-verified renamed package membership survives unchanged rescans and restart without guessing generic files', async t => {
  const f=await fixture(t), packagePath=path.join(f.folder,'asr/my-local-transcriber'), filename=path.join(packagePath,'model.safetensors');
  await weight(filename); await weight(path.join(packagePath,'my-adapter.safetensors')); await scan(f);
  const original=f.library.listModels().items.find(item=>item.path===filename);
  assert.equal(original.domain,'visual');
  assert.equal(f.library.classifyVoicePackage({modelId:'qwen3-asr-0.6b',packagePath}).updated,2);
  assert.equal(f.library.getModel(original.id).domain,'voice');
  assert.equal(f.library.listModels({domain:'visual'}).total,1,'An unrelated adapter in the same directory remains visual.');
  await scan(f);
  assert.equal(f.library.getModel(original.id).domain,'voice');
  assert.equal(f.library.getModel(original.id).voicePackage.path,packagePath);
  const reopened=await createLibrary({dataDir:f.dataDir});
  try { assert.equal(reopened.getModel(original.id).domain,'voice'); await reopened.scanSource(f.source.id); await reopened.waitForScan(f.source.id); assert.equal(reopened.getModel(original.id).domain,'voice'); }
  finally { await reopened.close(); }
  assert.throws(()=>f.library.classifyVoicePackage({modelId:'unknown',packagePath}),error=>error.statusCode===400);
});
