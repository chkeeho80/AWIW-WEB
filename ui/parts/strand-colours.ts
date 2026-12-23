// The colours a picture gives to light drawn from it: one for each strand, the liveliest of its stretch of the picture, lifted until
// it shows on the dark. The canvas's lines take them from top to bottom, the model chooser from side to side.
const BRIGHT = 205;
type Rgb = [number, number, number];
const between = (value: number) => Math.max(40, Math.min(255, Math.round(value)));
const said = (rgb: Rgb) => `rgb(${rgb.map(between).join(' ')})`;

export function pictureStrands(picture: CanvasImageSource, strands: number, across = 48, sideways = false) {
  const [wide, high] = sideways ? [strands, across] : [across, strands], canvas = document.createElement('canvas');
  canvas.width = wide; canvas.height = high;
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(picture, 0, 0, wide, high);
  const { data } = pen.getImageData(0, 0, wide, high);
  return Array.from({ length: strands }, (_, strand) => {
    const sum: Rgb = [0, 0, 0]; let all = 0;
    for (let step = 0; step < across; step += 1) {
      const at = (sideways ? step * wide + strand : strand * wide + step) * 4, rgb = [data[at], data[at + 1], data[at + 2]], weight = ((Math.max(...rgb) - Math.min(...rgb)) / 255) ** 2 + .0015;
      rgb.forEach((value, part) => { sum[part] += value * weight; }); all += weight;
    }
    const own = sum.map(value => value / all) as Rgb, mean = (own[0] + own[1] + own[2]) / 3, lift = Math.max(1, BRIGHT / Math.max(...own, 1));
    return said(own.map(value => (mean + (value - mean) * 1.25) * lift) as Rgb);
  });
}
/** One colour of the design values as strands of slightly different light. */
export function plainStrands(hex: string, strands: number) {
  const rgb = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  return Array.from({ length: strands }, (_, strand) => said(rgb.map(value => value + (255 - value) * (strand % 5) * .07) as Rgb));
}
