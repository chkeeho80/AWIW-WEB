import test from 'node:test';
import assert from 'node:assert/strict';
import {renderAssetDetail} from '../src/asset-detail.js';

test('shared detail keeps navigation and optional asset commands outside the scrollable pane grid',()=>{
 const html=renderAssetDetail({type:'image',id:'image-one',title:'An image',actions:'<button data-example-nav>Next</button>',toolbar:'<button data-example-command>Preview</button>',visual:'Image preview',content:'Generation details',related:'Used models'});
 const headerEnd=html.indexOf('</header>'),toolbar=html.indexOf('class="asset-detail-toolbar"'),command=html.indexOf('data-example-command'),grid=html.indexOf('class="asset-detail-grid"');
 assert.ok(html.indexOf('data-example-nav')<headerEnd);
 assert.ok(html.indexOf('data-asset-back')<headerEnd&&html.indexOf('data-asset-close')<headerEnd);
 assert.ok(headerEnd<toolbar&&toolbar<command&&command<grid,'Commands occupy their own row above every content pane');
 assert.ok(html.indexOf('Image preview')>grid&&html.indexOf('Generation details')>grid&&html.indexOf('Used models')>grid);
});

test('details without asset commands render no empty toolbar, including model and loading states',()=>{
 for(const options of [{type:'model',id:'model-one',visual:'Model cover'},{type:'image',id:'image-one',loading:true}]){
  const html=renderAssetDetail(options);
  assert.doesNotMatch(html,/class="asset-detail-toolbar"/);
  assert.ok(html.indexOf('</header>')<html.indexOf('class="asset-detail-grid"'));
 }
});
