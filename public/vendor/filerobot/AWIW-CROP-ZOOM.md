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

Reproduce or verify from the repository root:

```powershell
node scripts/patch-filerobot-crop-zoom.mjs
node scripts/patch-filerobot-crop-zoom.mjs --check
node --test tests/filerobot-crop-zoom.test.mjs
```

The script refuses an unknown baseline, requires exactly one match per patch,
and verifies both baseline and generated hashes.

- Baseline SHA-256: `ae0cb92ce35605b7e103e5403be71f20328509b7b9f354c7d84da7e3e1af1e16`
- Patched SHA-256: `abe2c2dc847bffef17d48cb6f234fe64e258ad384af7323742bd426a33b4353d`

Official source references:

- https://github.com/scaleflex/filerobot-image-editor/blob/v4.9.1/packages/react-filerobot-image-editor/src/components/MainCanvas/CanvasNode.jsx
- https://github.com/scaleflex/filerobot-image-editor/blob/v4.9.1/packages/react-filerobot-image-editor/src/components/Topbar/CanvasZooming.jsx
- https://github.com/scaleflex/filerobot-image-editor/blob/v4.9.1/packages/react-filerobot-image-editor/src/components/Layers/TransformersLayer/CropTransformer.jsx
- https://github.com/scaleflex/filerobot-image-editor/blob/v4.9.1/packages/react-filerobot-image-editor/src/components/Layers/TransformersLayer/TransformersLayer.utils.js
