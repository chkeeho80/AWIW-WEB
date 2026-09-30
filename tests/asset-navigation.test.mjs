import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssetNavigation,readAssetRoute } from '../src/asset-navigation.js';

// History traversal is queued: pushState does not emit navigation events, while
// Back/Forward emit both popstate and hashchange for the same destination.
function browser(hash='#assets/models',state=null){
 const entries=[{hash,state:structuredClone(state)}],pending=[],applied=[],events=[],trace=[];let index=0,nav;
 const location={get hash(){return entries[index].hash;}};
 const history={
  get state(){return entries[index].state;},get length(){return entries.length;},
  pushState(state,unused,hash){trace.push('push');entries.splice(index+1);entries.push({state:structuredClone(state),hash});index++;},
  replaceState(state,unused,hash){trace.push('replace');entries[index]={state:structuredClone(state),hash};},
  go(delta){trace.push(['go',delta]);pending.push(()=>{const next=index+delta;if(next<0||next>=entries.length||next===index)return;index=next;events.push('popstate');nav.sync();events.push('hashchange');nav.sync();});},
  back(){history.go(-1);},forward(){history.go(1);},
 };
 const capture=origin=>{trace.push('capture');return origin?{assetMotionSnapshot:true,origin,fromHash:location.hash}:null;};
 const apply=(route,options={})=>{trace.push('apply');applied.push({route,options});};
 const start=()=>nav=createAssetNavigation({location,history,capture,apply});start();
 return{location,history,entries,applied,events,trace,get nav(){return nav;},reload(){start();nav.sync({force:true});},flush(){while(pending.length)pending.shift()();},visit(hash){entries.splice(index+1);entries.push({hash,state:null});index++;events.push('hashchange');nav.sync();}};
}
const model=id=>({type:'model',id}),image=id=>({type:'image',id});

test('music asset details keep the shared record identity through reload and Back',()=>{
 const audio={type:'audio',id:'image_shared-audio-record'};
 assert.deepEqual(readAssetRoute('#assets/music?asset='+audio.id),{base:'assets/music',target:audio});
 const b=browser('#assets/music');b.nav.show(audio);b.nav.show(model('related-model'));
 b.nav.back();b.flush();assert.deepEqual(b.applied.at(-1).route.target,audio);
 b.reload();assert.deepEqual(b.applied.at(-1).route.target,audio);
 b.nav.close();b.flush();assert.equal(b.location.hash,'#assets/music');
});

test('video asset routes retain identity across reload, related models and browser history',()=>{
 const video={type:'video',id:'image_shared-video-record'};
 assert.deepEqual(readAssetRoute('#assets/videos?asset='+video.id),{base:'assets/videos',target:video});
 const b=browser('#assets/videos');b.nav.show(video);b.nav.show(model('m1'));b.nav.back();b.flush();
 assert.deepEqual(b.applied.at(-1).route.target,video);b.reload();assert.deepEqual(b.applied.at(-1).route.target,video);
 b.nav.close();b.flush();assert.equal(b.location.hash,'#assets/videos');
});

test('correcting a media type replaces its URL without adding a back-navigation loop',()=>{
 const b=browser('#assets/images?asset=video');b.nav.show({type:'video',id:'video'},{replace:true});
 assert.equal(b.history.length,1);assert.equal(b.location.hash,'#assets/videos?asset=video');
 b.nav.back();b.flush();assert.equal(b.location.hash,'#assets/videos');
});

test('asset routes preserve model/image identities and leave other workspaces as base routes',()=>{
 assert.deepEqual(readAssetRoute(''),{base:'assets/models',target:null});
 assert.deepEqual(readAssetRoute('#assets/models?asset=civitai%3A123'),{base:'assets/models',target:model('civitai:123')});
 assert.deepEqual(readAssetRoute('#assets/images?asset=image%20one%26two'),{base:'assets/images',target:image('image one&two')});
 assert.deepEqual(readAssetRoute('#assets/images?asset='),{base:'assets/images',target:null});
 assert.deepEqual(readAssetRoute('#civitai/search?asset=ignored'),{base:'civitai/search',target:null});
});
test('show captures origin before changing route and passes the snapshot through apply only',()=>{
 const b=browser('#assets/images',{session:'retained'}),origin={card:'selected image'};b.nav.show(model('m1'),{origin,from:'related'});
 assert.deepEqual(b.trace,['capture','push','apply']);assert.equal(b.location.hash,'#assets/models?asset=m1');
 assert.deepEqual(b.history.state,{session:'retained',awiwAsset:{depth:1,root:'#assets/images'}});
 assert.deepEqual(b.applied[0].options.origin,{assetMotionSnapshot:true,origin,fromHash:'#assets/images'});assert.equal(b.applied[0].options.from,'related');
 assert.equal('origin' in b.history.state,false,'DOM/motion origin must not enter history state');
});
test('workspace detail changes update history without applying an already rendered selection again',()=>{
 const b=browser();b.nav.changed(model('m1'));assert.equal(b.applied.length,0);assert.equal(b.location.hash,'#assets/models?asset=m1');assert.equal(b.history.state.awiwAsset.depth,1);
 b.nav.sync();assert.equal(b.applied.length,0);b.nav.changed(model('m1'));assert.equal(b.history.length,2);assert.equal(b.history.state.awiwAsset.depth,1);
 b.nav.changed(null);b.flush();assert.equal(b.location.hash,'#assets/models');assert.deepEqual(b.applied.at(-1).route,{base:'assets/models',target:null});
});
test('removing a record replaces its detail route with the current library without traversing an asset chain',()=>{
 const b=browser('#assets/images',{session:'retained'});b.nav.show(image('i1'));b.nav.show(model('removed'));
 const length=b.history.length;b.trace.length=0;b.nav.changed(null,{replace:true});b.flush();
 assert.equal(b.location.hash,'#assets/models');assert.equal(b.history.length,length);
 assert.deepEqual(b.history.state,{session:'retained',awiwAsset:null});assert.deepEqual(b.trace,['replace','apply']);
 assert.deepEqual(b.applied.at(-1).route,{base:'assets/models',target:null});
 b.nav.show(model('next'));assert.deepEqual(b.history.state.awiwAsset,{depth:1,root:'#assets/models'});
 b.nav.close();b.flush();assert.equal(b.location.hash,'#assets/models');
});
test('browser Back and Forward traverse nested image/model selections one step at a time',()=>{
 const b=browser('#assets/images');b.nav.show(image('i1'));b.nav.show(model('m1'));b.nav.show(image('i2'));assert.equal(b.history.state.awiwAsset.depth,3);
 b.history.back();b.flush();assert.deepEqual(b.applied.at(-1).route.target,model('m1'));assert.equal(b.history.state.awiwAsset.depth,2);
 b.nav.back();b.flush();assert.deepEqual(b.applied.at(-1).route.target,image('i1'));
 b.history.forward();b.flush();assert.deepEqual(b.applied.at(-1).route.target,model('m1'));
 b.history.back();b.flush();b.history.back();b.flush();assert.deepEqual(b.applied.at(-1).route,{base:'assets/images',target:null});
});
test('Close leaves an entire nested asset chain at its originating workspace',()=>{
 const b=browser('#composer/prompt');b.nav.show(image('i1'));b.nav.show(model('m1'));b.nav.show(image('i2'));const before=b.applied.length;
 b.nav.close();assert.equal(b.location.hash,'#assets/images?asset=i2','history traversal is asynchronous');b.flush();
 assert.equal(b.location.hash,'#composer/prompt');assert.deepEqual(b.applied.at(-1).route,{base:'composer/prompt',target:null});assert.equal(b.applied.length,before+1);
 assert.ok(b.trace.some(entry=>Array.isArray(entry)&&entry[0]==='go'&&entry[1]===-3));
});
test('direct asset links render on startup and Close replaces them with their local library',()=>{
 const b=browser('#assets/models?asset=bookmarked',{session:'direct'});b.nav.sync({force:true});assert.deepEqual(b.applied.at(-1).route.target,model('bookmarked'));
 b.nav.close();b.flush();assert.equal(b.location.hash,'#assets/models');assert.equal(b.history.length,1);assert.equal(b.history.state.session,'direct');assert.equal(b.history.state.awiwAsset,null);assert.equal(b.applied.at(-1).route.target,null);
 const imageLink=browser('#assets/images?asset=image-link');imageLink.nav.back();imageLink.flush();assert.equal(imageLink.location.hash,'#assets/images');
});
test('Close after following related assets from a direct link reaches the library, not the initial detail',()=>{
 const b=browser('#assets/models?asset=direct-model');b.nav.sync({force:true});b.nav.show(image('related-image'));b.nav.show(model('another-model'));
 b.nav.close();b.flush();assert.equal(b.location.hash,'#assets/models');assert.deepEqual(b.applied.at(-1).route,{base:'assets/models',target:null});
});
test('Back from a nested direct-link chain retains the initial detail until the next explicit Back',()=>{
 const b=browser('#assets/images?asset=direct-image');b.nav.show(model('related-model'));b.nav.back();b.flush();
 assert.equal(b.location.hash,'#assets/images?asset=direct-image');assert.deepEqual(b.applied.at(-1).route.target,image('direct-image'));
 b.nav.back();b.flush();assert.equal(b.location.hash,'#assets/images');assert.equal(b.history.length,2);
});
test('reload restores the URL selection and existing chain depth without adding another entry',()=>{
 const b=browser('#assets/models');b.nav.show(model('m1'));b.nav.show(image('i1'));const length=b.history.length;
 b.reload();assert.equal(b.history.length,length);assert.equal(b.history.state.awiwAsset.depth,2);assert.deepEqual(b.applied.at(-1).route.target,image('i1'));
 b.nav.close();b.flush();assert.equal(b.location.hash,'#assets/models');assert.equal(b.applied.at(-1).route.target,null);
});
test('popstate/hashchange for one traversal apply once while force refresh applies the same route',()=>{
 const b=browser();b.nav.show(model('m1'));b.nav.show(image('i1'));const before=b.applied.length;
 b.history.back();b.flush();assert.deepEqual(b.events,['popstate','hashchange']);assert.equal(b.applied.length,before+1);
 b.nav.sync();assert.equal(b.applied.length,before+1);b.nav.sync({force:true});assert.equal(b.applied.length,before+2);assert.equal(b.applied.at(-1).options.force,true);
});
test('opening the same route again applies fresh options without duplicating history entries',()=>{
 const b=browser();b.nav.show(model('same'),{origin:{card:'first'}});const depth=b.history.state.awiwAsset.depth,length=b.history.length;
 const second={card:'second'};b.nav.show(model('same'),{origin:second,reason:'explicit re-open'});
 assert.equal(b.history.length,length);assert.equal(b.history.state.awiwAsset.depth,depth);assert.equal(b.applied.length,2);assert.equal(b.applied.at(-1).options.origin.origin,second);assert.equal(b.applied.at(-1).options.reason,'explicit re-open');
 b.nav.sync();assert.equal(b.applied.length,2);
});
test('ordinary workspace navigation ends the old chain and starts a new close destination',()=>{
 const b=browser('#assets/models');b.nav.show(model('m1'));b.visit('#civitai/search');assert.equal(b.applied.at(-1).route.base,'civitai/search');
 b.nav.show(image('i1'));assert.deepEqual(b.history.state.awiwAsset,{depth:1,root:'#civitai/search'});b.nav.close();b.flush();assert.equal(b.location.hash,'#civitai/search');
});
