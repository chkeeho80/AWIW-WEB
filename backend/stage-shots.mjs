// Near cuts filmed from the place's stage cameras (agreed 2026-12-01: people in near cuts so faces are sharp, place cuts between;
// a near cut's room is a CUT of the place picture, never redrawn). A stage camera stands where a real picture of the room was
// taken; a cut filmed from that same spot with a longer lens, aimed at a face, sees exactly a part of that picture — so its
// background is the picture cropped and made larger, and the room keeps its look.
//
// Geometry: metres, x east, y north, z up; heading in degrees from east towards north; a camera's picture is fitted across a
// 36 mm sensor (Blender "horizontal"); shiftX/shiftY in parts of the picture's width.
import { personAt } from './scene-production-room.mjs';

const rad = d => d * Math.PI / 180, SENSOR = 36, HEAD = 0.24;
// How large a face is in a near cut, as a part of the picture's height (from the face tests: a close shot about a third,
// two together about a fifth), and the sizes a director uses.
export const FACE_PART = { face: 0.5, chest: 0.33, waist: 0.22, knee: 0.15, full: 0.1 };
export const NEAR = ['face', 'chest', 'waist', 'knee'];

// The base stage cameras of a set (not the zoomed or tall pictures made from the same spot).
export const baseCameras = cams => (cams || []).filter(c => !c.tall && (c.zoom || 1) === 1 && Array.isArray(c.location) && Number.isFinite(c.heading) && Number.isFinite(c.lens));

// A camera's axes: forward, right, up.
function axes(heading, pitch = 0) {
  const h = rad(heading), p = rad(pitch);
  const forward = [Math.cos(h) * Math.cos(p), Math.sin(h) * Math.cos(p), Math.sin(p)], right = [Math.sin(h), -Math.cos(h), 0];
  const up = [right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0]];
  return { forward, right, up };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// Where a point of the room is in a stage camera's picture (pixels from the top left), and how far in front of it.
export function project(cam, width, height, point) {
  const { forward, right, up } = axes(cam.heading, cam.pitch || 0), d = [point[0] - cam.location[0], point[1] - cam.location[1], (point[2] ?? 1.2) - cam.location[2]];
  const z = dot(d, forward); if (z <= 0.05) return null;
  const f = cam.lens / SENSOR * width;
  return { u: width / 2 + (cam.shiftX || 0) * width + f * dot(d, right) / z, v: height / 2 - (cam.shiftY || 0) * width - f * dot(d, up) / z, z };
}

// The points of a person a near cut aims at: head and chest, seated or standing, at a moment of the shoot.
export function bodyPoints(spec, who, t = 0) {
  const p = personAt(spec, who, t); if (!p) return null;
  const seated = who === 'partner' ? spec.partner?.pose === 'sit' && !spec.partner?.walk : spec.begin === 'sit' && t < (spec.riseAt ?? 0.4) + 0.6 || spec.end === 'sit' && t >= (spec.sitAt ?? 99);
  const tall = (who === 'partner' ? spec.partner?.height : spec.height) || 1.8, scale = tall / 1.8;
  return { at: p.at, faces: p.faces, seated, head: [p.at[0], p.at[1], (seated ? 1.15 : 1.62) * scale], chest: [p.at[0], p.at[1], (seated ? 0.92 : 1.32) * scale], waist: [p.at[0], p.at[1], (seated ? 0.62 : 1.0) * scale] };
}

// Does a stage camera see this person's face (he faces it, not his back), and from how far.
export function seesFace(cam, body) {
  const toCam = Math.atan2(cam.location[1] - body.at[1], cam.location[0] - body.at[0]) * 180 / Math.PI, off = Math.abs(((toCam - body.faces) % 360 + 540) % 360 - 180);
  return { off, distance: Math.hypot(cam.location[0] - body.at[0], cam.location[1] - body.at[1]) };
}

// A near (or place) cut from a stage camera: the shoot's camera key (at the stage camera's spot, aimed at the person, a lens that
// makes the face its planned size — no more than three times nearer than the picture, or the crop turns soft) and what of the
// stage picture it sees (the crop, in parts of the picture).
// (fileWidth: the stage picture's own width — a crop is kept at least 416 pixels wide, or it turns soft when made larger.)
export function stageShot(cam, spec, { on = 'walker', size = 'chest', t = 0, width = 832, height = 544, fileWidth = 832 } = {}) {
  const at = cam.location.slice(0, 3);
  if (size === 'wide' || !FACE_PART[size] && size !== 'full') {
    const { forward } = axes(cam.heading, cam.pitch || 0), look = [at[0] + forward[0] * 3, at[1] + forward[1] * 3, at[2] + forward[2] * 3];
    return { key: { t: 0, from: { at }, look, part: 'head', size: Math.round(cam.lens * 10) / 10 }, crop: [0, 0, 1, 1], zoom: 1 };
  }
  const people = on === 'both' ? ['walker', 'partner'] : [on], bodies = people.map(who => bodyPoints(spec, who, t)).filter(Boolean); if (!bodies.length) return null;
  // Aimed at the chest (a face shot at the head): the head then sits in the upper part of the frame.
  // (A seated man is aimed between chest and head, so the seat's back stands behind him and the seat is in the frame.)
  const aimAt = size === 'face' ? 'head' : 'chest', point = b => b.seated && aimAt === 'chest' ? b.chest.map((v, i) => (v + b.head[i]) / 2) : b[aimAt], aim = [0, 1, 2].map(i => bodies.reduce((sum, b) => sum + point(b)[i], 0) / bodies.length);
  const near = Math.min(...bodies.map(b => Math.hypot(b.head[0] - at[0], b.head[1] - at[1], b.head[2] - at[2])));
  const part = on === 'both' ? Math.min(0.2, FACE_PART[size] || 0.2) : FACE_PART[size], sensorH = SENSOR * height / width;
  let lens = part * sensorH * near / HEAD;
  // Two people both in the frame: no longer than lets the two (and a shoulder each side) in.
  if (bodies.length > 1) { const apart = Math.hypot(bodies[0].at[0] - bodies[1].at[0], bodies[0].at[1] - bodies[1].at[1]) + 0.9; lens = Math.min(lens, SENSOR * near / apart); }
  // (How much nearer the size wanted than the picture allows: above 1 the cut cannot be that near from here — said, never
  // silently made wider: the towel scene's C2 asked knees-up from B, 3.5 m off in an 832-pixel picture, 2026-12-01.)
  const wanted = lens; lens = Math.max(cam.lens, Math.min(cam.lens * Math.max(1, Math.min(4, fileWidth / 416)), lens));
  const short = Math.round(wanted / lens * 100) / 100, zoom = lens / cam.lens, c = project(cam, width, height, aim); if (!c) return null;
  const w = width / zoom, h = height / zoom, x = Math.max(0, Math.min(width - w, c.u - w / 2)), y = Math.max(0, Math.min(height - h, c.v - h / 2));
  return { key: { t: 0, from: { at }, look: aim.map(v => Math.round(v * 100) / 100), part: aimAt, size: Math.round(lens * 10) / 10 }, crop: [x / width, y / height, w / width, h / height], zoom: Math.round(zoom * 100) / 100, short };
}

// Who a fixed camera sees (head, chest or waist inside its frame, no wall between): for words that say nobody is there.
// (cam: location, heading, pitch, lens; the crop of its picture the cut shows.)
export function inView(cam, spec, { crop = [0, 0, 1, 1], width = 832, height = 544, wallBetween = null } = {}) {
  return ['walker', 'partner'].filter(who => { const b = bodyPoints(spec, who, 0); if (!b || wallBetween?.(cam.location, b.at)) return false;
    return [b.head, b.chest, b.waist].some(point => { const p = project(cam, width, height, point); if (!p) return false; const x = (p.u / width - crop[0]) / crop[2], y = (p.v / height - crop[1]) / crop[3]; return x > -0.02 && x < 1.02 && y > -0.02 && y < 1.02; }); });
}

// Where each person is across a crop (screen left, middle, right), for the words of the first picture.
export function sidesIn(cam, spec, crop, { width = 832, height = 544, t = 0 } = {}) {
  const out = {};
  for (const who of ['walker', 'partner']) { const b = bodyPoints(spec, who, t); if (!b) continue; const p = project(cam, width, height, b.head); if (!p) continue;
    const x = (p.u / width - crop[0]) / crop[2], y = (p.v / height - crop[1]) / crop[3];
    out[who] = x < -0.05 || x > 1.05 || y < -0.1 || y > 1.1 ? 'out' : x < 0.38 ? 'left' : x > 0.62 ? 'right' : 'middle'; }
  return out;
}
