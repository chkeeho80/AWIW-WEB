// Classify the differences between the options, never the winner. These are
// properties of the comparison, not explanations of the person's intent.
function imageContrast(candidates) {
  // Stored features are RGB, brightness, saturation, contrast and width share.
  const spread=read=>{
    const values=candidates.map(c=>read(c.values));
    return Math.max(...values)-Math.min(...values);
  };
  // Channel differences remove a shared brightness shift. Match the 0–100
  // scale of the palette, brightness and aspect measurements.
  const chroma=Math.max(spread(([r,g])=>(r-g)/2),spread(([,g,b])=>(g-b)/2),
    spread(([r,,b])=>(r-b)/2),spread(v=>v[4]));
  const light=Math.max(spread(v=>v[3]),spread(v=>v[5]*100/128));
  const ranges=[['color',chroma],['light',light],['aspect',spread(v=>v[6])]]
    .sort((a,b)=>b[1]-a[1]);
  // Small differences in rounded preview measurements should not break ties.
  return ranges[0][1]-ranges[1][1]<4?'mixed':ranges[0][0];
}

// A schema identifies one set of measurements in one domain. Change it when
// the meaning, order or units of a feature change, even at the same width.
export const imageProfile=Object.freeze({
  domain:'image',schema:'preview-v1',width:7,scale:100,embeddingSize:512,classify:imageContrast,
});
