// Classify the differences between the options, never the winner. These are
// properties of the comparison, not explanations of the person's intent.
function visualRanges(candidates) {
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
  const ranges=[['color',chroma],['light',light],['aspect',spread(v=>v[6])]];
  return {ranges,spread};
}
function strongest(ranges){
  ranges.sort((a,b)=>b[1]-a[1]);
  // Small differences in rounded preview measurements should not break ties.
  return ranges[0][1]-ranges[1][1]<4?'mixed':ranges[0][0];
}

// A schema identifies one set of measurements in one domain. Change it when
// the meaning, order or units of a feature change, even at the same width.
export const imageProfile=Object.freeze({
  domain:'image',schema:'preview-v1',width:7,scale:100,embeddingSize:512,classify:candidates=>strongest(visualRanges(candidates).ranges),
});

export const videoProfile=Object.freeze({
  domain:'video',schema:'frames-v1',width:11,scale:100,
  classify(candidates){
    const {ranges,spread}=visualRanges(candidates);
    return strongest([...ranges,['motion',Math.max(spread(v=>v[7]),spread(v=>v[8]))],
      ['duration',spread(v=>v[9])],['sound',spread(v=>v[10])]]);
  },
});

function audioRanges(candidates){
  return i=>{
    const values=candidates.map(c=>c.values[i]);
    return Math.max(...values)-Math.min(...values);
  };
}

export const musicProfile=Object.freeze({
  domain:'music',schema:'excerpts-v1',width:7,scale:100,
  classify(candidates){
    const span=audioRanges(candidates);
    return strongest([['pulse',span(0)],['rhythm',span(1)],['brightness',span(2)],
      ['dynamics',span(3)],['arc',Math.max(span(4),span(5))],['duration',span(6)]]);
  },
});

export const voiceProfile=Object.freeze({
  domain:'voice',schema:'delivery-v1',width:7,scale:100,
  classify(candidates){
    const span=audioRanges(candidates);
    return strongest([['pitch',span(0)],['intonation',Math.max(span(1),span(2))],
      ['pause',span(3)],['brightness',span(4)],['dynamics',span(5)],['duration',span(6)]]);
  },
});

export const sfxProfile=Object.freeze({
  domain:'sfx',schema:'stereo-envelope-v1',width:7,scale:100,
  classify(candidates){
    const span=audioRanges(candidates);
    return strongest([['brightness',span(0)],['width',span(1)],['attack',span(2)],
      ['balance',span(3)],['dynamics',span(4)],['gaps',span(5)],['duration',span(6)]]);
  },
});
