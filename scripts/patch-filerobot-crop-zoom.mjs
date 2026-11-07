import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILEROBOT_CROP_ZOOM_BASE_SHA256 = 'ae0cb92ce35605b7e103e5403be71f20328509b7b9f354c7d84da7e3e1af1e16';
export const FILEROBOT_CROP_ZOOM_OUTPUT_SHA256 = '549399a8d1db3cbc5ce841593a727ce276d042fab2307359c6ed170018f31997';
export const FILEROBOT_CROP_ZOOM_FILENAME = 'filerobot-4.9.1.awiw-crop-zoom.min.js';
const digest = value => createHash('sha256').update(value).digest('hex');

// Konva's Transformer supplies absolute CSS-pixel rectangles. Existing FIE
// crop bounds already include responsive canvasScale, but not Stage zoom/pan.
// Remove only that zoom/pan before the existing bounds implementation, then
// restore it. Local crop coordinates, ratio/min/max/lock rules stay native.
export function awiwCropZoomBoundBox(oldBox, newBox, viewport, bound) {
  const factor = Number.isFinite(viewport?.factor) && viewport.factor > 0 ? viewport.factor : 1;
  const x = Number.isFinite(viewport?.x) ? viewport.x : 0;
  const y = Number.isFinite(viewport?.y) ? viewport.y : 0;
  const unzoom = box => ({ ...box, x: (box.x - x) / factor, y: (box.y - y) / factor, width: box.width / factor, height: box.height / factor });
  const result = bound(unzoom(oldBox), unzoom(newBox));
  if (!result) return oldBox;
  return { ...result, x: result.x * factor + x, y: result.y * factor + y, width: result.width * factor, height: result.height * factor };
}

export const FILEROBOT_CROP_ZOOM_PATCHES = [
  {
    id: 'read-only-native-filter-catalog',
    before: 'nv.TABS=OC,nv.TOOLS=kC,nv}));',
    after: 'nv.TABS=OC,nv.TOOLS=kC,Object.defineProperty(nv,"AWIW_FILTERS",{value:Object.freeze(Pz.map(function(item){var ids={Invert:"Invert",Sepia:"Sepia",Solarize:"Solarize",Inkwell:"Grayscale"};return Object.freeze({id:item.filterFn?item.filterFn.filterName||item.filterFn.name||ids[item.label]:"Original",label:item.label,filterFn:item.filterFn})}))}),nv}));',
  },
  {
    id: 'stage-zoom-and-input-gate',
    before: 'v=(y=v.config).previewPixelRatio,y=y.disableZooming,b=(Dx.pixelRatio=v,1),w=!y&&d!==kC.CROP',
    after: 'v=(y=v.config).previewPixelRatio,awiwCropZoom=y.awiwCropZoom===!0,y=y.disableZooming,b=(Dx.pixelRatio=v,1),w=!y&&(d!==kC.CROP||awiwCropZoom)',
  },
  {
    id: 'toolbar-zoom-gate',
    before: 'p=p.config.useZoomPresetsMenu,g=(s=0===s.duration,(v=qy(a.exports.useState(null),2))[0]),m=v[1],v=l===kC.CROP||s',
    after: 'awiwCropZoom=p.config.awiwCropZoom===!0,p=p.config.useZoomPresetsMenu,g=(s=0===s.duration,(v=qy(a.exports.useState(null),2))[0]),m=v[1],v=l===kC.CROP&&!awiwCropZoom||s',
  },
  {
    id: 'crop-bound-scope',
    before: 'E=v[kC.CROP],S=a.exports.useMemo',
    after: 'awiwCropZoom=v.awiwCropZoom===!0,E=v[kC.CROP],S=a.exports.useMemo',
  },
  {
    id: 'crop-absolute-bounds-mapping',
    before: 'boundBoxFunc:function(t,n){return OF(t,n,C.current,!(P||_)&&e(),S)}',
    after: 'boundBoxFunc:function(t,n){if(!awiwCropZoom)return OF(t,n,C.current,!(P||_)&&e(),S);var awiwStage=b.current&&b.current.getStage();return awiwCropZoomBoundBox(t,n,{factor:awiwStage&&awiwStage.getAttr("zoomFactor"),x:awiwStage&&awiwStage.x(),y:awiwStage&&awiwStage.y()},function(awiwOld,awiwNew){return OF(awiwOld,awiwNew,C.current,!(P||_)&&e(),S)})}',
  },
];

export function buildFilerobotCropZoom(original) {
  const bytes = Buffer.isBuffer(original) ? original : Buffer.from(original);
  const sourceSha256 = digest(bytes);
  if (sourceSha256 !== FILEROBOT_CROP_ZOOM_BASE_SHA256) throw new Error('Filerobot 4.9.1 baseline hash differs; refusing to patch an unknown bundle.');
  let source = bytes.toString('utf8');
  const counts = {};
  for (const patch of FILEROBOT_CROP_ZOOM_PATCHES) {
    counts[patch.id] = source.split(patch.before).length - 1;
    if (counts[patch.id] !== 1) throw new Error(`Filerobot patch ${patch.id} expected exactly one source match; found ${counts[patch.id]}.`);
    source = source.replace(patch.before, patch.after);
  }
  const anchor = '"use strict";';
  counts['geometry-helper-injection'] = source.split(anchor).length - 1;
  if (counts['geometry-helper-injection'] !== 1) throw new Error('Filerobot helper injection expected exactly one strict-mode anchor.');
  source = source.replace(anchor, anchor + awiwCropZoomBoundBox.toString().replace(/\r\n?/g, '\n'));
  source = `/* AWIW read-only built-in filter catalog export for Basic filter thumbnails and strength. Native functions are unchanged. */\n/* AWIW opt-in crop zoom patch; awiwCropZoom:true. Original Filerobot v4.9.1 MIT notice follows. Baseline SHA256 ${sourceSha256}. */\n` + source;
  const outputSha256 = digest(source);
  if (FILEROBOT_CROP_ZOOM_OUTPUT_SHA256 && outputSha256 !== FILEROBOT_CROP_ZOOM_OUTPUT_SHA256) throw new Error('Filerobot patched output hash differs from the reviewed output.');
  return { source, sourceSha256, outputSha256, counts };
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const folder = path.join(root, 'public', 'vendor', 'filerobot');
  const result = buildFilerobotCropZoom(await readFile(path.join(folder, 'filerobot-4.9.1.min.js')));
  const target = path.join(folder, FILEROBOT_CROP_ZOOM_FILENAME);
  if (process.argv.includes('--check')) {
    const existing = await readFile(target);
    if (digest(existing) !== result.outputSha256 || existing.toString('utf8') !== result.source) throw new Error('Installed Filerobot crop-zoom bundle differs from the reproducible output.');
  } else await writeFile(target, result.source, 'utf8');
  process.stdout.write(JSON.stringify({ file: path.relative(root, target), ...result, source: undefined }, null, 2) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });
