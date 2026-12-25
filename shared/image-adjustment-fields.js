export const imageAdjustmentFields=Object.freeze([
  {key:'exposure',group:'light',label:['Exposure','노출']},
  {key:'brightness',group:'light',label:['Brightness','밝기']},
  {key:'contrast',group:'light',label:['Contrast','대비']},
  {key:'highlights',group:'light',label:['Highlights','밝은 곳']},
  {key:'shadows',group:'light',label:['Shadows','어두운 곳']},
  {key:'temperature',group:'color',label:['Temperature','따뜻함']},
  {key:'tint',group:'color',label:['Tint','색조']},
  {key:'saturation',group:'color',label:['Saturation','색 진하기']},
  {key:'vibrance',group:'color',label:['Vibrance','생기']},
  {key:'sharpness',group:'texture',label:['Sharpness','선명도']},
  {key:'vignette',group:'texture',label:['Vignette','가장자리']},
].map(field=>Object.freeze({...field,min:-100,max:100,step:1})));
