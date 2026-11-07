# AWIW crop zoom adaptation

The unmodified Filerobot 4.9.1 bundle and its MIT license remain beside the
opt-in `filerobot-4.9.1.awiw-crop-zoom.min.js` bundle.

Only editors configured with `awiwCropZoom: true` enable the following changes:

1. Keep the existing Stage zoom, wheel, pinch and pan handlers active in Crop.
2. Keep the existing zoom toolbar controls active in Crop.
3. Convert crop-handle absolute rectangles out of the Stage zoom/pan before
   calling the original crop bounds function, then convert the result back.
   The original canvasScale, aspect ratio, min/max and lock rules stay intact.

The crop mask and image already share the same Stage transform. Local crop
drag/end coordinates and saved crop pixels are unchanged. The AWIW application
adds its own Space/middle-button pan gesture so the crop rectangle does not
consume a gesture intended for viewport panning.

## Read-only native filter catalog

The adapted constructor also exposes the AWIW-specific static property
`FilerobotImageEditor.AWIW_FILTERS`. This is separate from the opt-in crop
behavior and is not an upstream Filerobot API.

The catalog contains the same 45 entries as Filerobot 4.9.1's internal filter
picker: Original plus 44 actual presets. Each entry is `{ id, label, filterFn }`.
The array and descriptor objects are frozen, and the static property is
non-writable. `filterFn` is the original native function reference, or `null`
for Original. The patch neither replaces nor modifies those functions, their
pixel algorithms, the native selection dispatch, or saved-design handling.

IDs come from the native function's `filterName` or `name`. Four otherwise
anonymous built-ins use the pinned native restoration IDs explicitly:
Invert → `Invert`, Sepia → `Sepia`, Solarize → `Solarize`, and Inkwell →
`Grayscale`. Original has ID `Original`; the AWIW UI represents no filter as an
empty ID and a native `null` filter. These IDs preserve the vendor's existing
serialization/restoration lookup rather than introducing new filter names.

The application uses this read-only catalog to build current crop/color
thumbnails and apply its own strength wrapper. Strength blending and its work
sidecar live in `src/image-postprocessing-filters.js`, outside the vendor
bundle. They do not change the catalog's native functions.

Reproduce or verify from the repository root:

```powershell
node scripts/patch-filerobot-crop-zoom.mjs
node scripts/patch-filerobot-crop-zoom.mjs --check
node --test tests/filerobot-crop-zoom.test.mjs
```

The script refuses an unknown baseline, requires exactly one match per patch,
and verifies both baseline and generated hashes.

- Baseline SHA-256: `ae0cb92ce35605b7e103e5403be71f20328509b7b9f354c7d84da7e3e1af1e16`
- Patched SHA-256: `549399a8d1db3cbc5ce841593a727ce276d042fab2307359c6ed170018f31997`

Official source references:

- https://github.com/scaleflex/filerobot-image-editor/blob/v4.9.1/packages/react-filerobot-image-editor/src/components/MainCanvas/CanvasNode.jsx
- https://github.com/scaleflex/filerobot-image-editor/blob/v4.9.1/packages/react-filerobot-image-editor/src/components/Topbar/CanvasZooming.jsx
- https://github.com/scaleflex/filerobot-image-editor/blob/v4.9.1/packages/react-filerobot-image-editor/src/components/Layers/TransformersLayer/CropTransformer.jsx
- https://github.com/scaleflex/filerobot-image-editor/blob/v4.9.1/packages/react-filerobot-image-editor/src/components/Layers/TransformersLayer/TransformersLayer.utils.js
