import test from 'node:test';
import assert from 'node:assert/strict';

test('video favorite changes link to the existing video asset identity',()=>{
 const result=describe({method:'POST',path:'/api/gallery/images/video-id/favorite',target:{name:'clip.mp4',mediaType:'video'},previous:{favorite:false}},{data:{favorite:true}});
 assert.equal(result.data.route,'#assets/videos?asset=video-id');
});
import { describeActivityRequest as describe } from '../backend/activity-requests.mjs';

test('music favorite changes reopen the Music asset instead of the image library',()=>{
 const result=describe({method:'POST',path:'/api/gallery/images/audio-id/favorite',target:{name:'song.flac',mediaType:'audio'},previous:{favorite:false}},{data:{favorite:true}});
 assert.equal(result.data.route,'#assets/music?asset=audio-id');
});

test('ordinary reads, reviews, failed changes, account settings and draft autosaves never become change records', () => {
  for (const path of ['/api/gallery/images', '/api/model-actions/review', '/api/civitai/settings', '/api/prompts/state', '/api/civitai/studio/drafts']) {
    for (const method of ['GET', 'POST', 'PUT']) assert.equal(describe({ method, path, body: { apiKey: 'secret', content: 'private', title: 'Draft' } }, { data: {} }), null);
  }
  assert.equal(describe({ method: 'PUT', path: '/api/model-actions/watch', body: { enabled: true } }, { status: 409 }), null);
});

test('watch and auto-sync preference changes preserve readable folder target and omit unchanged state', () => {
  const ctx = { method: 'PUT', path: '/api/model-actions/watch', body: { sourceId: 'opaque', enabled: true }, target: { name: 'Models', path: 'X:/Models' }, previous: { enabled: false } };
  const value = describe(ctx, { data: { items: [] } });
  assert.equal(value.data.target, 'Models'); assert.equal(value.data.titleKo, '폴더 변경 감지 켜기');
  assert.equal(value.data.detail.facts[0].value, 'X:/Models');
  assert.equal(describe({ ...ctx, previous: { enabled: true } }, {}), null);
  const gallery = describe({ ...ctx, method: 'POST', path: '/api/gallery/sources/one/watch', body: { enabled: false }, previous: { enabled: true } }, {});
  assert.equal(gallery.data.route, '#assets/images');
  const sync = describe({ method: 'POST', path: '/api/civitai/source-sync', body: { sourceIds: ['a', 'a', 'b'], action: 'disable' } }, {});
  assert.equal(sync.data.detail.facts[0].value, '2');
  assert.equal(describe({ method: 'POST', path: '/api/civitai/source-sync', body: { action: 'retry' } }, {}), null, 'job lifecycle handles retries');
});

test('record removal is distinct from physical deletion and retains pre-removal target', () => {
  const value = describe({ method: 'DELETE', path: '/api/models/opaque/record', target: { name: 'Known model', path: 'X:/Models/known.safetensors' } }, { data: { removed: true, id: 'opaque' } });
  assert.equal(value.data.action, 'missing-record-removed');
  assert.equal(value.data.target, 'Known model');
  assert.equal(value.data.detail.facts[0].value, 'X:/Models/known.safetensors');
  assert.doesNotMatch(JSON.stringify(value), /opaque/);
});

test('missing media record removal returns to its library without linking to the removed asset',()=>{
 for(const [mediaType,route]of [['image','#assets/images'],['video','#assets/videos'],['audio','#assets/music']]){
  const ctx={method:'DELETE',path:'/api/gallery/images/obsolete/record',target:{name:'Missing file',path:'X:/Media/missing',mediaType}};
  const value=describe(ctx,{data:{removed:true,id:'obsolete'}});
  assert.equal(value.data.action,'missing-record-removed');assert.equal(value.data.route,route);
  assert.equal(value.data.target,'Missing file');assert.equal(value.data.detail.facts[0].value,'X:/Media/missing');
  assert.equal(describe(ctx,{status:409,data:{error:{message:'File returned'}}}),null);
  assert.equal(describe(ctx,{data:{removed:false}}),null);
 }
});

test('batch media changes are summarized without expanding every file or copying metadata', () => {
  const value = describe({ method: 'POST', path: '/api/gallery/batch', body: { action: 'favorite', favorite: true, ids: Array(500).fill('image'), notes: 'secret notes' } }, { data: { updated: 500, ids: Array(500).fill('image') } });
  assert.equal(value.data.action, 'media-batch-favorite');
  assert.equal(value.data.detail.facts[0].value, '500');
  assert.doesNotMatch(JSON.stringify(value), /secret notes|"ids"/);
  const created = describe({ method: 'POST', path: '/api/gallery/collections' }, { data: { name: 'Favorites', id: 'collection' } });
  assert.equal(created.data.target, 'Favorites');
  const favorite = describe({ method: 'POST', path: '/api/gallery/images/photo/favorite', body: { favorite: false } }, { data: { id: 'photo', favorite: false } });
  assert.equal(favorite.data.route, '#assets/images?asset=photo');
  assert.equal(favorite.data.titleKo, '미디어 즐겨찾기 해제');
});
