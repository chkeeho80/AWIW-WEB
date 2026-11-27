# Performer foundation

The bundled Blender character was authored with [MPFB 2.0.18](https://github.com/makehumancommunity/mpfb2/tree/v2.0.18). The MakeHuman base, standard skeleton and weights, and [system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) are CC0. Included system assets are young Asian male skin, high-poly eyes, brow 001, lashes 01, base teeth, tongue 01, short hair 01, a fitted athletic singlet and running shorts recut from male casual suit 06 and shoes 05.

The [Faceunits 01](https://static.makehumancommunity.org/assets/assetpacks/faceunits01.html) and [Visemes 01](https://static.makehumancommunity.org/assets/assetpacks/visemes01.html) target packs are by Mika Suominen, CC0 as recorded in both pack manifests. Shape deltas have been transferred to the corresponding brows, lashes, eyes, teeth and tongue where applicable. The file embeds the textures and can be used in Blender without installing MPFB.

AWIW's athlete variation adds an original generated facial colour texture, a strand groom, athletic proportions and garment detailing. The facial texture is packed in the editable model and deforms with its shape keys.

The normalized walking markers in `walk-cycle.json` derive from subject 07, trial 01, of the [Carnegie Mellon University Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu/), using the [BVH conversion](https://github.com/una-dinosauria/cmu-mocap/blob/master/data/007/07_01.bvh). The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

The salon actor also uses original front and back generated skin and jersey material plates projected in bind pose. The separate facial, eye, cloth and hair materials relight in the Blender scene.

The turn markers in the same file derive from CMU subject 69, trial 16, [turn in place](https://github.com/una-dinosauria/cmu-mocap/blob/master/data/069/69_16.bvh), source samples 196–376 at 120 Hz. They drive support transfer, foot travel and lift, pelvis heading, and arm response.

The searchable CMU motion descriptions in `cmu-motions.txt` are adapted from the [CMU catalog compiled by B. Hahne](https://github.com/una-dinosauria/cmu-mocap/blob/master/cmu-mocap-index-text.txt). Selected BVH files are downloaded individually from that conversion archive.
