// Presentation of the native editor's authored state. The identity adapter can
// repair missing vendor function metadata; it never runs pixels or edits a draft.
import {normalizePhotoAdjustments,photoAdjustmentAttribute} from './image-postprocessing-photo.js';

const finite = Number.isFinite;
const positive = value => finite(value) && value > 0;
const size = value => value && positive(value.width) && positive(value.height) ? {width:value.width,height:value.height} : null;
const close = (a,b) => Math.abs(a-b) < .001;
const clean = value => typeof value === 'string' ? value.slice(0,512) : '';
const escape = value => String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

function filterIdentity(value) {
  // Live Filerobot state holds the pixel function; exported drafts hold its
  // filterName/name string. Read metadata only: never invoke a filter here.
  const callable=typeof value==='function',metadata=callable||value&&typeof value==='object';
  const name=(typeof value==='string'?clean(value):metadata?clean(value.filterName)||clean(value.name):'').trim();
  const neutral=['original','none','nofilter','identity','noop'].includes(name.toLowerCase().replace(/[\s_-]/g,''));
  return {name:neutral?'':name,active:!neutral&&Boolean(name||callable)};
}

const anonymousNativeFilters=Object.freeze({Invert:'Invert',Sepia:'Sepia',Solarize:'Solarize',Inkwell:'Grayscale',Grayscale:'Grayscale'});

// These four pinned Konva filters lack both filterName and function.name, while
// Filerobot serializes filters with those fields. Preserve their vendor identity
// using only the selected built-in label (or its already serialized identity).
// A named/custom function must keep its own identity, even when labels collide.
export function identifyImagePostprocessingFilter(state,label) {
  const filter=state?.filter;
  if(typeof filter!=='function'||clean(filter.filterName).trim()||clean(filter.name).trim())return filterIdentity(filter).name;
  const key=clean(label).trim();
  if(!Object.hasOwn(anonymousNativeFilters,key))return '';
  const name=anonymousNativeFilters[key];
  try {Object.defineProperty(filter,'filterName',{value:name,writable:true,configurable:true});}
  catch {return '';}
  return name;
}

function geometry(source,designState) {
  const original=size(source);
  if(!original)return {original:null,cropped:null,cropChanged:false,rotation:0,flipX:false,flipY:false};
  const adjustments=designState?.adjustments||{},crop=adjustments.crop,shown=size(designState?.shownImageDimensions)||original;
  const cut=crop?.noEffect!==true&&size(crop);
  // Native QO converts preview crop coordinates to integer source pixels
  // before JO computes the rotated bounds.
  const cropped=cut?{width:Math.max(1,Math.round(cut.width/shown.width*original.width)),height:Math.max(1,Math.round(cut.height/shown.height*original.height))}:original;
  const cropChanged=Boolean(cut&&(!close(cut.width,shown.width)||!close(cut.height,shown.height)||(finite(crop.x)&&!close(crop.x,0))||(finite(crop.y)&&!close(crop.y,0))));
  const rotation=finite(adjustments.rotation)?((adjustments.rotation%360)+360)%360:0;
  return {original,cropped,cropChanged,rotation,flipX:adjustments.isFlippedX===true,flipY:adjustments.isFlippedY===true};
}

// Native crop coordinates are in shown-image space. Rebase them to source
// pixels, then apply the native output rotation/resize order. A measured output
// size may be supplied by an already captured canvas, without recapturing it.
export function imagePostprocessingOutputDimensions({source,designState,outputDimensions}={}) {
  const measured=size(outputDimensions);
  if(measured)return {width:Math.round(measured.width),height:Math.round(measured.height)};
  const {cropped,rotation}=geometry(source,designState);
  if(!cropped)return null;
  const radians=rotation*Math.PI/180,cosine=Math.abs(Math.cos(radians)),sine=Math.abs(Math.sin(radians));
  // Match pinned Filerobot JO: each contribution is rounded independently,
  // rather than rounding their sum (which can differ by one source pixel).
  const rotated={width:Math.round(cropped.width*cosine)+Math.round(cropped.height*sine),height:Math.round(cropped.width*sine)+Math.round(cropped.height*cosine)};
  const resize=designState?.resize||{};
  return {width:Math.max(1,Math.round(positive(resize.width)?resize.width:rotated.width)),height:Math.max(1,Math.round(positive(resize.height)?resize.height:rotated.height))};
}

export function imagePostprocessingSummaryRows({source,designState,photoAdjustments,filterName='',filterStrength,lutId='',lutStrength=1,lutName='',signature=null,tr=key=>key}={}) {
  const {original,cropped,cropChanged,rotation,flipX,flipY}=geometry(source,designState),none=tr('summaryNone');
  const transform=[];
  if(cropChanged)transform.push(tr('summaryCrop',{width:Math.round(cropped.width),height:Math.round(cropped.height)}));
  if(rotation)transform.push(tr('summaryRotation',{value:Math.round(rotation*100)/100}));
  if(flipX)transform.push(tr('flipHorizontal'));
  if(flipY)transform.push(tr('flipVertical'));
  // Existing native corrections retain their own pixel effects. The new
  // photographic sidecar is counted once, using its shared validated schema;
  // its nested native runtime attribute is not itself another adjustment.
  const nativeAdjustments=Object.values(designState?.finetunesProps||{}).filter(value=>finite(value)&&Math.abs(value)>1e-9).length;
  const photographic=normalizePhotoAdjustments(photoAdjustments??designState?.finetunesProps?.[photoAdjustmentAttribute]);
  const adjustments=nativeAdjustments+Object.values(photographic).filter(value=>Math.abs(value)>1e-9).length;
  const filter=filterIdentity(designState?.filter),hasLut=Boolean(clean(lutId)),strength=finite(lutStrength)?Math.max(0,Math.min(1,lutStrength)):1;
  const rawFilterStrength=finite(filterStrength)?filterStrength:finite(designState?.filter?.awiwFilterStrength)?designState.filter.awiwFilterStrength:designState?.filterStrength;
  const selectedFilterStrength=finite(rawFilterStrength)?Math.max(0,Math.min(1,rawFilterStrength)):1;
  const filterLabel=clean(filterName).trim()||filter.name||tr('summaryActiveFilter');
  const filterValue=filter.active?filterLabel+(selectedFilterStrength<1?' · '+Math.round(selectedFilterStrength*10000)/100+'%':''):none;
  const resize=designState?.resize||{},natural=imagePostprocessingOutputDimensions({source,designState:{...designState,resize:{}}});
  const output=imagePostprocessingOutputDimensions({source,designState});
  const resized=Boolean(original&&output&&natural&&(positive(resize.width)||positive(resize.height))&&(!close(output.width,natural.width)||!close(output.height,natural.height)));
  return [
    {id:'transform',label:tr('toolTransform'),value:transform.join(' · ')||none,changed:Boolean(transform.length)},
    {id:'color',label:tr('toolColor'),value:adjustments===1?tr('summaryAdjustment'):adjustments?tr('summaryAdjustments',{count:adjustments}):none,changed:adjustments>0},
    {id:'filters',label:tr('filters'),value:filterValue,changed:filter.active&&selectedFilterStrength>0},
    {id:'lut',label:tr('toolLut'),value:hasLut?tr('summaryLut',{name:clean(lutName)||clean(lutId),strength:Math.round(strength*100)}):none,changed:hasLut&&strength>0},
    {id:'resize',label:tr('resize'),value:resized&&output?tr('sourceDimensions',output):tr('summaryOriginalSize'),changed:resized},
    {id:'signature',label:tr('toolSignature'),value:signature?clean(signature.name)+' · '+clean(signature.where):none,changed:Boolean(signature)}
  ];
}

export function renderImagePostprocessingSummary(options={}) {
  const esc=options.escapeHtml||escape;
  return imagePostprocessingSummaryRows(options).map(row=>'<button type="button" class="ipp-summary-row'+(!row.changed?' is-off':'')+'" data-ipp-tool="'+row.id+'" data-ipp-summary-row aria-pressed="'+(row.id===options.selectedTool)+'"'+(options.busy?' disabled':'')+' title="'+esc(row.label+': '+row.value)+'"><span>'+esc(row.label)+'</span><strong>'+esc(row.value)+'</strong></button>').join('');
}
