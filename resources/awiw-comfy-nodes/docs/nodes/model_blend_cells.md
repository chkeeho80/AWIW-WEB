# Model Blend Cells

`Anythingwhatiwant_ModelBlendCells` is an internal node of AWIW's Create screen.
It draws one prompt with one seed at many ratios of two or three models, so that
a person can choose a ratio by looking. It is not offered in Add Node.

- `model` is the first model with its LoRAs; `model_2` and `model_3` are the
  others. They must be of one family (the same weights in the same shapes).
- `cells` lists the ratios as parts of ten, for example `10-0-0,5-3-2`.
- Each picture is written to `temp/awiw-model-blend/<run>/<ratio>.jpg` as soon
  as it is drawn, and the node's progress counts them. ComfyUI empties that
  folder itself. No model file is written.
- The models are loaded once and only the weights on the device change between
  two ratios, by the same calculation as `ModelMergeSimple`. The LoRAs keep their
  own strength at every ratio.
- The text encoder and VAE are those of the first model.
- When memory runs short, a part of the models waits in ordinary memory. Models
  that do not fit whole on the graphics card even so, and models saved in a light
  8-bit form, are refused with the reason.

A picture at the chosen ratio is drawn with ComfyUI's own `ModelMergeSimple`.
