import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLocalAiOutput} from '../backend/local-ai-runtime.mjs';
import {directorOpeningInventorySchema,normalizeDirectorOpeningInventory,directorOpeningInventoryInstruction,
  directorOpeningClarificationSchema,directorOpeningClarificationInstruction,directorOpeningClarificationOutputTokens,
  directorOpeningClarificationMessages,directorOpeningClarificationReservation,normalizeDirectorOpeningClarification} from '../backend/director-opening-clarification.mjs';

const row=(category,kind,facts,visibility='visible',region='whole frame')=>({category,kind,region,visibility,facts});
const scene=()=>({
  sceneSetting:row('scene-setting','lake and distant trees','Open water fills the foreground and trees line the far shore.'),
  imageAppearance:row('image-appearance','nocturnal light and color','Warm horizon light and a violet starry sky reflect on the water.'),
  items:[],limitations:''
});
const invalid=cause=>cause.code==='director_material_opening_inventory_invalid'&&cause.statusCode===422&&cause.retryableOutput===true;
const freeze=value=>{if(value&&typeof value==='object'){Object.freeze(value);for(const child of Object.values(value))freeze(child);}return value;};

test('primary native schema requires both named scene observations with exact categories and six remaining items',()=>{
  const schema=directorOpeningInventorySchema;
  assert.deepEqual(schema.required,['sceneSetting','imageAppearance','items','limitations']);
  assert.deepEqual(schema.properties.sceneSetting.properties.category.enum,['scene-setting']);
  assert.deepEqual(schema.properties.imageAppearance.properties.category.enum,['image-appearance']);
  assert.equal(schema.properties.items.maxItems,6);
  assert.deepEqual(schema.properties.items.items.properties.category.enum,['living-figure','head-or-body-clothing','support-or-contact-object','other-object']);
  const value=scene();assert.strictEqual(validateLocalAiOutput(value,schema),value);
  for(const key of schema.required){const absent=structuredClone(value);delete absent[key];assert.throws(()=>validateLocalAiOutput(absent,schema),{code:'invalid-ai-output'});}
});

test('normalization preserves exact candidate observations and creates stable setting/appearance indices without mutating output',()=>{
  const value=scene();value.sceneSetting.facts='  The lake reflects violet light — “quiet water” 🌌.  ';
  value.imageAppearance.facts='  The image has warm light and painterly texture; lake label “호수” is visible.  ';
  value.items=[row('living-figure','dog','A small dog sits on a sled.'),row('head-or-body-clothing','winter hat','A knitted hat covers the dog’s head.'),
    row('support-or-contact-object','sled','A wooden sled supports the seated dog.')];
  const before=structuredClone(value);freeze(value);
  const normalized=normalizeDirectorOpeningInventory(value);
  assert.deepEqual(normalized,{items:[before.sceneSetting,before.imageAppearance,...before.items],limitations:before.limitations});
  assert.notStrictEqual(normalized.items[0],value.sceneSetting);assert.deepEqual(value,before);
  assert.ok(normalized.items.every(item=>!Object.hasOwn(item,'index')));
  assert.equal(normalized.items[0].facts,before.sceneSetting.facts);assert.equal(normalized.items[1].facts,before.imageAppearance.facts);
});

test('inanimate landscape observation establishes setting and appearance without invented living or clothing entries',()=>{
  const value=scene();value.items=[row('other-object','sky','The sky contains bright stars and colored bands.', 'visible','upper frame'),
    row('other-object','lake','The water reflects the bright horizon.', 'visible','lower frame'),
    row('other-object','forest','Dark trees line the distant shore.', 'visible','far shore')];
  const inventory=normalizeDirectorOpeningInventory(value);
  assert.deepEqual(inventory.items.map(item=>item.category),['scene-setting','image-appearance','other-object','other-object','other-object']);
  assert.equal(inventory.items[0].kind,'lake and distant trees');assert.equal(inventory.items[2].kind,'sky');
});

test('empty or graphic images retain their observed content rather than inventing a physical landscape',()=>{
  const value={sceneSetting:row('scene-setting','flat written page','Dense lettering covers a flat field; no depicted physical environment is discernible.'),
    imageAppearance:row('image-appearance','high contrast graphic','Pale glyphs contrast with a uniform dark background.'),items:[],
    limitations:'No living figures or spatial environment can be established from this flat graphic.'};
  assert.deepEqual(normalizeDirectorOpeningInventory(value),{items:[value.sceneSetting,value.imageAppearance],limitations:value.limitations});
  assert.equal(normalizeDirectorOpeningInventory(scene()).items.length,2,'No fabricated absence item is needed for an empty cast.');
});

test('unresolved or non-visible scene rows remain uncertain observations and require factual limitations',()=>{
  for(const visibility of ['not-visible','occluded','uncertain']){
    const value=scene();value.sceneSetting=row('scene-setting','unresolved setting','No environment is identifiable in this inspected field.',visibility);
    value.imageAppearance=row('image-appearance','ambiguous visual appearance','The image appearance cannot be established from the obscured pixels.',visibility);
    value.limitations='The inspected field does not establish the environment or rendering appearance.';
    const normalized=normalizeDirectorOpeningInventory(value);
    assert.equal(normalized.items[0].visibility,visibility);assert.equal(normalized.items[1].visibility,visibility);
    assert.ok(!Object.hasOwn(normalized,'passed'));assert.ok(!Object.hasOwn(normalized,'expectedMatch'));
    assert.throws(()=>normalizeDirectorOpeningInventory({...value,limitations:'  '}),invalid);
  }
});

test('missing scene rows, old untyped arrays, wrong categories and invented index fields are protocol defects',()=>{
  const value=scene();
  for(const change of [
    raw=>delete raw.sceneSetting,raw=>delete raw.imageAppearance,raw=>raw.sceneSetting.category='other-object',
    raw=>raw.imageAppearance.category='scene-setting',raw=>raw.items.push(row('scene-setting','lake','A lake is visible.')),
    raw=>raw.items.push(row('image-appearance','lighting','Warm lighting is visible.')),raw=>raw.sceneSetting.index=0,raw=>raw.extra='unknown'
  ]){const raw=structuredClone(value);change(raw);assert.throws(()=>normalizeDirectorOpeningInventory(raw),invalid);}
  const old={items:[row('living-figure','person','No living figures are present.','not-visible'),
    row('head-or-body-clothing','clothing','No distinct garments are visible.','not-visible'),row('other-object','sky','A colored sky is visible.')],limitations:'A natural landscape is visible.'};
  assert.throws(()=>normalizeDirectorOpeningInventory(old),invalid,'The app must not manufacture scene categories from miscellaneous observations.');
});

test('six additional entries preserve the existing eight-item proof and text caps; oversized or nonfactual output is rejected',()=>{
  const value=scene();value.items=Array.from({length:6},(_,i)=>row('other-object','object '+i,'A distinct visible object rests in region '+i+'.'));
  validateLocalAiOutput(value,directorOpeningInventorySchema);assert.equal(normalizeDirectorOpeningInventory(value).items.length,8);
  for(const change of [raw=>raw.items.push(row('other-object','extra object','Another object is visible.')),
    raw=>raw.sceneSetting.facts='x'.repeat(161),raw=>raw.imageAppearance.kind='x'.repeat(65),raw=>raw.items[0].region='x'.repeat(49),
    raw=>raw.sceneSetting.facts='N/A',raw=>raw.imageAppearance.facts='   ',raw=>raw.items[0].facts='Visible\u0000text',raw=>raw.limitations='x'.repeat(161)]){
    const raw=structuredClone(value);change(raw);assert.throws(()=>normalizeDirectorOpeningInventory(raw),invalid);
  }
  assert.equal(directorOpeningClarificationReservation().items.length,8);assert.equal(directorOpeningClarificationOutputTokens,1100);
});

test('primary prompt requests named observations from candidate pixels only while secondary protocol remains unchanged',()=>{
  const url='data:image/png;base64,Y2FuZGlkYXRl',primary=directorOpeningClarificationMessages(url,{primary:true}),secondary=directorOpeningClarificationMessages(url);
  assert.equal(primary[0].content,directorOpeningInventoryInstruction);assert.match(primary[0].content,/sceneSetting/);assert.match(primary[0].content,/imageAppearance/);
  assert.deepEqual(JSON.parse(primary[1].content[0].text),{image:'CANDIDATE ONLY',scope:'independent-opening-inventory'});
  assert.deepEqual(primary[1].content[1],{type:'image_url',image_url:{url}});
  assert.equal(secondary[0].content,directorOpeningClarificationInstruction);
  assert.deepEqual(JSON.parse(secondary[1].content[0].text),{image:'CANDIDATE ONLY',scope:'independent-visible-inventory'});
  assert.deepEqual(directorOpeningClarificationSchema.required,['items','limitations']);assert.equal(directorOpeningClarificationSchema.properties.items.maxItems,8);
  const old={items:[],limitations:'The inspected image does not establish identifiable objects.'};
  assert.deepEqual(normalizeDirectorOpeningClarification(old),old);
});
