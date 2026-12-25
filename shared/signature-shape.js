// A text signature becomes a shape picture here, so text, logos and AI drawings all take the same road.
export function textSignatureShape(text, font, doc = globalThis.document) {
  const canvas = doc.createElement('canvas'), context = canvas.getContext('2d'), size = 160;
  context.font = `700 ${size}px ${font}`;
  const width = Math.ceil(context.measureText(text).width) + size * 0.4;
  canvas.width = Math.max(8, Math.min(4096, width)); canvas.height = Math.round(size * 1.5);
  context.font = `700 ${size}px ${font}`; context.fillStyle = '#ffffff'; context.textBaseline = 'middle'; context.textAlign = 'center';
  context.fillText(text, canvas.width / 2, canvas.height / 2);
  return { url: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height };
}

export const ANCHORS = [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]];
export const MARGIN = 0.035, BRIGHT_AT = 0.55;

export function signatureBounds(surface){
  const stage = surface?.ownerDocument?.defaultView?.Konva?.stages?.find(item => item.content === surface);
  const design = stage?.findOne?.('#FIE_design-layer'); if (!design) return null;
  const w = design.clipWidth?.(), h = design.clipHeight?.();
  if (w > 0 && h > 0) {
    const transform = design.getAbsoluteTransform(), x = design.clipX() || 0, y = design.clipY() || 0;
    // All four corners: a picture that is straightened stands tilted.
    const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([x, y]) => transform.point({ x, y })), across = corners.map(p => p.x), down = corners.map(p => p.y);
    const left = Math.min(...across), top = Math.min(...down);
    return { x: left, y: top, width: Math.max(...across) - left, height: Math.max(...down) - top };
  }
  const box = design.getClientRect({ skipShadow: true, skipStroke: true });
  return box.width > 0 && box.height > 0 ? box : null;
}
export function turnedBox(state, w, h) { const r = state.angle * Math.PI / 180; return { bw: Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r)), bh: Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r)) }; }
// centre of a w×h signature (pixels of the shown picture) — the same rule as the server's stamp
export function signatureCentre(state, W, H, w, h) {
  const { bw, bh } = turnedBox(state, w, h); let cx, cy;
  if (state.anchor !== null) { const [ax, ay] = ANCHORS[state.anchor]; cx = (MARGIN + (1 - 2 * MARGIN) * ax) * W + (0.5 - ax) * bw; cy = (MARGIN + (1 - 2 * MARGIN) * ay) * H + (0.5 - ay) * bh; }
  else { cx = state.x * W; cy = state.y * H; }
  return { cx: Math.min(W - bw / 2, Math.max(bw / 2, cx)), cy: Math.min(H - bh / 2, Math.max(bh / 2, cy)), bw, bh };
}

export function signaturePlacement(state,tone=state?.tone){
  if(!state?.id)return null;
  return { signatureId: state.id, ...(state.anchor !== null ? { anchor: state.anchor } : { x: Math.round(state.x * 10000) / 10000, y: Math.round(state.y * 10000) / 10000 }), width: state.size / 100, angle: state.angle, opacity: state.opacity / 100, tone, halo: state.halo };
}

export const signatureDefaults = () => ({ id: '', size: 18, opacity: 85, halo: true, tone: 'auto', angle: 0, anchor: 8, x: 0.5, y: 0.5, lum: 0 });

export function restoredSignature(value,previous=signatureDefaults()){
  const state={...previous};
  if(!value||typeof value!=="object")return {...state,id:""};
  const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
  if (typeof value.id === 'string') state.id = value.id;
  for (const [key, min, max] of [['size', 4, 40], ['opacity', 10, 100], ['angle', -180, 180]]) if (Number.isFinite(value[key])) state[key] = clamp(Math.round(value[key]), min, max);
  if (['auto', 'light', 'dark'].includes(value.tone)) state.tone = value.tone;
  if (typeof value.halo === 'boolean') state.halo = value.halo;
  state.anchor = Number.isInteger(value.anchor) && value.anchor >= 0 && value.anchor <= 8 ? value.anchor : null;
  if (state.anchor === null) { state.x = clamp(value.x===0?0:Number(value.x)||0.5, 0, 1); state.y = clamp(value.y===0?0:Number(value.y)||0.5, 0, 1); }
  return state;
}

export const SNAP_PX = 70;
// Light colours are used where the picture is dark, dark colours where it is bright.
export const LIGHTS = ['#ffffff', '#f3ecd8', '#e6dcc4', '#d9d9de', '#f2d58a', '#f4c7c3', '#c9ead8', '#c7dcf2', '#d4f25a'], DARKS = ['#16161a', '#2b2b30', '#1d2433', '#3a2a1f', '#203325', '#4a1f24', '#2e2440', '#5a4632', '#6b6b70'];
export const LOOKS = ['pen', 'penBold', 'script', 'callig', 'brush', 'logo'];
export const MODELS = { both: ['flux3-image-klein', 'qwen-image-2.1'], flux: ['flux3-image-klein'], qwen: ['qwen-image-2.1'] };
export const FONTS = ["'Pretendard Variable',Pretendard,'Malgun Gothic',sans-serif", "Georgia,'Batang',serif", "'Segoe Script','Ink Free',cursive"];

export function signatureTone(state,lum){return state.tone === 'light' ? 'light' : state.tone === 'dark' ? 'dark' : lum > BRIGHT_AT ? 'dark' : 'light'}
export function signatureBrightness(surface,rect,probe,fx,fy,fw,fh,fallback=0){
  const scene = surface?.querySelector('canvas,video'); if (!scene || !rect || !probe) return fallback;
  const ratio = (scene.videoWidth||scene.width) / Math.max(1,scene.videoWidth?scene.getBoundingClientRect().width:surface.clientWidth);
  const frame=scene.videoWidth?surface.getBoundingClientRect():rect,box=scene.videoWidth?scene.getBoundingClientRect():null;
  const x=box?frame.left-box.left:rect.x,y=box?frame.top-box.top:rect.y;
  const sx=(x+fx*frame.width)*ratio,sy=(y+fy*frame.height)*ratio,sw=Math.max(1,fw*frame.width*ratio),sh=Math.max(1,fh*frame.height*ratio);
  try {
    probe.width = 24; probe.height = 24; const context = probe.getContext('2d', { willReadFrequently: true });
    context.clearRect(0, 0, 24, 24); context.drawImage(scene, sx, sy, sw, sh, 0, 0, 24, 24);
    const data = context.getImageData(0, 0, 24, 24).data; let total = 0, count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0) { total += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255; count++; }
    return count ? total / count : fallback;
  } catch { return fallback; }
}
