export const imageAdjustmentFields=Object.freeze([
  {key:'exposure',group:'light',label:['Exposure','노출']},
  {key:'brightness',group:'light',label:['Brightness','밝기']},
  {key:'contrast',group:'light',label:['Contrast','대비']},
  {key:'highlights',group:'light',label:['Highlights','하이라이트']},
  {key:'shadows',group:'light',label:['Shadows','그림자']},
  {key:'temperature',group:'color',label:['Temperature','색온도']},
  {key:'tint',group:'color',label:['Tint','틴트']},
  {key:'saturation',group:'color',label:['Saturation','채도']},
  {key:'vibrance',group:'color',label:['Vibrance','생동감']},
  {key:'sharpness',group:'texture',label:['Sharpness','선명도']},
  {key:'vignette',group:'texture',label:['Vignette','비네트']},
].map(field=>Object.freeze({...field,min:-100,max:100,step:1})));
