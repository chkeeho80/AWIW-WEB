// Read-only presentation of the native editor's authored state. This module
// never owns pixels, applies edits or writes a draft.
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

function geometry(source,designState) {
  const original=size(source);
  if(!original)return {original:null,cropped:null,cropChanged:false,rotation:0,flipX:false,flipY:false};
  const adjustments=designState?.adjustments||{},crop=adjustments.crop,shown=size(designState?.shownImageDimensions)||original;
  const cut=crop?.noEffect!==true&&size(crop);
  const cropped=cut?{width:cut.width/shown.width*original.width,height:cut.height/shown.height*original.height}:original;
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
  const rotated={width:cropped.width*cosine+cropped.height*sine,height:cropped.width*sine+cropped.height*cosine};
  const resize=designState?.resize||{};
  return {width:Math.max(1,Math.round(positive(resize.width)?resize.width:rotated.width)),height:Math.max(1,Math.round(positive(resize.height)?resize.height:rotated.height))};
}

export function imagePostprocessingSummaryRows({source,designState,lutId='',lutStrength=1,lutName='',tr=key=>key}={}) {
  const {original,cropped,cropChanged,rotation,flipX,flipY}=geometry(source,designState),none=tr('summaryNone');
  const transform=[];
  if(cropChanged)transform.push(tr('summaryCrop',{width:Math.round(cropped.width),height:Math.round(cropped.height)}));
  if(rotation)transform.push(tr('summaryRotation',{value:Math.round(rotation*100)/100}));
  if(flipX)transform.push(tr('flipHorizontal'));
  if(flipY)transform.push(tr('flipVertical'));
  const adjustments=Object.values(designState?.finetunesProps||{}).filter(value=>finite(value)&&Math.abs(value)>1e-9).length;
  const filter=filterIdentity(designState?.filter),hasLut=Boolean(clean(lutId)),strength=finite(lutStrength)?Math.max(0,Math.min(1,lutStrength)):1;
  const resize=designState?.resize||{},natural=imagePostprocessingOutputDimensions({source,designState:{...designState,resize:{}}});
  const output=imagePostprocessingOutputDimensions({source,designState});
  const resized=Boolean(original&&output&&natural&&(positive(resize.width)||positive(resize.height))&&(!close(output.width,natural.width)||!close(output.height,natural.height)));
  return [
    {id:'transform',label:tr('toolTransform'),value:transform.join(' · ')||none,changed:Boolean(transform.length)},
    {id:'color',label:tr('toolColor'),value:adjustments===1?tr('summaryAdjustment'):adjustments?tr('summaryAdjustments',{count:adjustments}):none,changed:adjustments>0},
    {id:'filters',label:tr('filters'),value:filter.active?filter.name||tr('summaryActiveFilter'):none,changed:filter.active},
    {id:'lut',label:tr('toolLut'),value:hasLut?tr('summaryLut',{name:clean(lutName)||clean(lutId),strength:Math.round(strength*100)}):none,changed:hasLut&&strength>0},
    {id:'resize',label:tr('resize'),value:resized&&output?tr('sourceDimensions',output):tr('summaryOriginalSize'),changed:resized}
  ];
}

export function renderImagePostprocessingSummary(options={}) {
  const esc=options.escapeHtml||escape;
  return imagePostprocessingSummaryRows(options).map(row=>'<button type="button" class="ipp-summary-row'+(!row.changed?' is-off':'')+'" data-ipp-tool="'+row.id+'" data-ipp-summary-row aria-pressed="'+(row.id===options.selectedTool)+'"'+(options.busy?' disabled':'')+' title="'+esc(row.label+': '+row.value)+'"><span>'+esc(row.label)+'</span><strong>'+esc(row.value)+'</strong></button>').join('');
}
