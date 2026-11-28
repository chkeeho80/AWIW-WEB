// Does a styled place picture keep the framing of the gray clay render it was made from?
// An image edit sometimes moves the viewpoint (a wider lens, a camera stepped back or turned). A place
// picture that does not line up with the clay guide makes the video model follow the picture instead of
// the guide: in Set studio test 0-0 (2026-11-28) people came out smaller and further away than planned.
// The clay's strongest edges (wall corners, floor and ceiling lines, furniture outlines) are looked for in
// the picture: an edge counts when the picture has an edge running the same way within two pixels.
// Fabric, plants and frames in the picture run every way, so they do not line up by chance the way the
// room's lines do. The clay's edges are also slid and scaled over the picture: a picture that lines up
// best where it is keeps the framing; one that lines up best zoomed or shifted does not, and the zoom and
// shift say how far it moved.
const W = 240, H = 160, BINS = 8, NEAR = 2;

async function gradients(bytes, keep) {
  const sharp = (await import('sharp')).default;
  const {data} = await sharp(bytes).removeAlpha().greyscale().resize(W, H, {fit: 'fill'}).blur(1.2).raw().toBuffer({resolveWithObject: true});
  const mag = new Float32Array(W * H), bin = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) {
    const p = (dx, dy) => data[(y + dy) * W + x + dx];
    const gx = p(1, -1) + 2 * p(1, 0) + p(1, 1) - p(-1, -1) - 2 * p(-1, 0) - p(-1, 1);
    const gy = p(-1, 1) + 2 * p(0, 1) + p(1, 1) - p(-1, -1) - 2 * p(0, -1) - p(1, -1);
    mag[y * W + x] = Math.hypot(gx, gy);
    bin[y * W + x] = Math.floor(((Math.atan2(gy, gx) + Math.PI) % Math.PI) / Math.PI * BINS) % BINS;
  }
  // The strongest edges of each picture, whatever its contrast (clay is soft, a photograph busy).
  const cut = Float32Array.from(mag).sort()[Math.floor(W * H * (1 - keep))] || 1;
  const on = new Uint8Array(W * H);
  for (let i = 0; i < on.length; i += 1) on[i] = mag[i] >= cut && mag[i] > 0 ? 1 : 0;
  return {on, bin};
}

// For each direction, where the picture has an edge running that way (or the next way), within NEAR pixels.
function reach({on, bin}) {
  const maps = Array.from({length: BINS}, () => new Uint8Array(W * H));
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const i = y * W + x; if (!on[i]) continue;
    for (const b of [bin[i], (bin[i] + 1) % BINS, (bin[i] + BINS - 1) % BINS])
      for (let dy = -NEAR; dy <= NEAR; dy += 1) for (let dx = -NEAR; dx <= NEAR; dx += 1) {
        const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < H && xx >= 0 && xx < W) maps[b][yy * W + xx] = 1;
      }
  }
  return maps;
}

// Share of the clay's edges, scaled by s about the centre and shifted, that the picture has too.
function found(points, maps, s, dx, dy) {
  let hit = 0, n = 0;
  for (const [x, y, b] of points) {
    const u = Math.round((x - W / 2) * s + W / 2 + dx), v = Math.round((y - H / 2) * s + H / 2 + dy);
    if (u < 0 || v < 0 || u >= W || v >= H) continue;
    hit += maps[b][v * W + u]; n += 1;
  }
  return n > points.length * .6 ? hit / n : 0;
}

// {aligned, score (share of the clay's lines found in place, 0-1), best: {score, scale, shiftX, shiftY (share of the frame)}}.
export async function placeMatch(clayBytes, pictureBytes) {
  const [clay, picture] = await Promise.all([gradients(clayBytes, .06), gradients(pictureBytes, .16)]);
  const points = [];
  for (let i = 0; i < clay.on.length; i += 1) if (clay.on[i]) points.push([i % W, Math.floor(i / W), clay.bin[i]]);
  const maps = reach(picture), here = found(points, maps, 1, 0, 0);
  let best = {score: here, s: 1, dx: 0, dy: 0};
  for (let s = .76; s <= 1.32; s += .04) for (let dx = -30; dx <= 30; dx += 3) for (let dy = -20; dy <= 20; dy += 2) {
    const v = found(points, maps, s, dx, dy);
    if (v > best.score) best = {score: v, s, dx, dy};
  }
  // In place when nothing else lines up clearly better, or the best fit is itself close to where it is.
  // (Calibrated on the 0-0 tests: pictures that lined up were best within 8% zoom and 1.3% shift; a
  // moved viewpoint, another room or another camera were best 10% or more away. Wide search finds some
  // better fit for any photograph, so only a far one counts against it.)
  const near = Math.abs(best.s - 1) < .1 && Math.abs(best.dx / W) < .05 && Math.abs(best.dy / H) < .05;
  const aligned = near || here >= best.score * .85;
  const round = v => Math.round(v * 1000) / 1000;
  return {aligned, score: round(here), best: {score: round(best.score), scale: round(best.s), shiftX: round(best.dx / W), shiftY: round(best.dy / H)}};
}
