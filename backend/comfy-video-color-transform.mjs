const invalid = () => Object.assign(new Error('Choose a version 1 RGB color transform with three numeric gains and optional gamma values from 0.5 to 2, and offsets from -32 to 32.'), {
  statusCode: 400, code: 'video_color_transform_invalid',
});

// This is an explicit, fixed SDR edit in decoded 8-bit RGB code values. It is
// neither automatic matching nor a caller-supplied FFmpeg expression or LUT.
export function normalizeVideoColorTransform(value) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => !['schemaVersion', 'gain', 'offset', 'gamma'].includes(key))
    || value.schemaVersion !== 1) throw invalid();
  const vector = (items, min, max) => {
    if (!Array.isArray(items) || items.length !== 3
      || ![0, 1, 2].every(index => Object.hasOwn(items, index) && typeof items[index] === 'number'
        && Number.isFinite(items[index]) && items[index] >= min && items[index] <= max)
      || Reflect.ownKeys(items).some(key => !['0', '1', '2', 'length'].includes(key))) throw invalid();
    return items.map(item => Object.is(item, -0) ? 0 : item);
  };
  const gain = vector(value.gain, 0.5, 2), offset = vector(value.offset, -32, 32);
  const gamma = value.gamma === undefined ? [1, 1, 1] : vector(value.gamma, 0.5, 2), gammaChanged = gamma.some(item => item !== 1);
  // Preserve historical export/cache identities when no actual edit is made.
  return gain.every(item => item === 1) && offset.every(item => item === 0) && !gammaChanged
    ? undefined : { schemaVersion: 1, gain, offset, ...(gammaChanged ? { gamma } : {}) };
}

export function videoColorTransformFilter(value, { colorSpace, colorRange } = {}) {
  const transform = normalizeVideoColorTransform(value);
  if (!transform) return '';
  // swscale's bt2020 matrix is nonconstant luminance. Keeping a bt2020c tag
  // after that conversion would mislabel the pixels instead of preserving it.
  if (colorSpace === 'bt2020c') throw Object.assign(new Error('RGB color transforms do not support constant-luminance BT.2020 video. Convert its color space before applying this edit.'), {
    statusCode: 400, code: 'video_color_transform_colorspace_unsupported',
  });
  // Explicit matrices prevent swscale's implicit BT.601 conversion from being
  // written into a stream still tagged BT.709. Only fixed decoder enum mappings
  // can enter these options; callers cannot supply a filter expression.
  const matrices = { bt709: 'bt709', fcc: 'fcc', bt470bg: 'bt601', smpte170m: 'smpte170m', smpte240m: 'smpte240m', bt2020nc: 'bt2020' };
  const matrix = Object.hasOwn(matrices, colorSpace) ? matrices[colorSpace] : undefined;
  const range = colorRange === 'pc' ? 'pc' : 'tv';
  const input = matrix ? `format=yuv420p,scale=in_color_matrix=${matrix}:in_range=${range}:out_range=pc,format=rgb24` : 'format=rgb24';
  const output = matrix ? `scale=out_color_matrix=${matrix}:in_range=pc:out_range=${range},format=yuv420p` : 'format=yuv420p';
  return input + ',lutrgb=' + ['r', 'g', 'b'].map((channel, index) => {
    const signal = transform.gamma && transform.gamma[index] !== 1 ? `255*pow(val/255,1/${transform.gamma[index]})` : 'val';
    return `${channel}='clip(${signal}*${transform.gain[index]}+${transform.offset[index]},0,255)'`;
  }).join(':') + ',' + output;
}
