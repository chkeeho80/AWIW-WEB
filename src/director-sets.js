// Sets: the list of sets and, opened, a set's floor plan — its rooms, the doors, openings and windows in their walls, its
// furniture and what hangs on the walls, its camera spots — drawn and moved by hand, with what the story needs of it, the
// things that must look the same in every picture and how it is dressed; the checks the plan is held against; and its rough
// 3D model, photographed from every camera spot.
import { t } from './i18n.js';
import './locales/director-sets.js';

// (The same as the app's: a spot's rough picture goes old when the place changes or that spot moves.)
const camKey = camera => JSON.stringify([camera?.at || null, camera?.look || null, camera?.fov ?? null, camera?.height ?? null]);
const shotOld = (set, cameraId) => { const shot = set.shots?.[cameraId], camera = set.cameras.find(row => row.id === Number(cameraId)); return !shot || (shot.layout || 0) < (set.layout || 1) || Boolean(shot.cam && camera && shot.cam !== camKey(camera)); };

const tr = (key, values) => t('directorSets.' + key, values);
const fallbackEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const SNAP = .05, snap = value => Math.round(value / SNAP) * SNAP, round = value => Math.round(value * 100) / 100;
const FACES = ['N', 'E', 'S', 'W'], TURN = { N: 'E', E: 'S', S: 'W', W: 'N', NE: 'SE', SE: 'SW', SW: 'NW', NW: 'NE' };
const FRONT = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0], NE: [.7, -.7], NW: [-.7, -.7], SE: [.7, .7], SW: [-.7, .7] };
const DECOR = ['frames', 'shelf', 'sconce', 'clock', 'mirror'];
const I = {
  plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>',
  back: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>',
  trash: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>',
  room: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="1"/></svg>',
  sofa: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 9V6.5a1.5 1.5 0 011.5-1.5h7A1.5 1.5 0 0113 6.5V9M2 9h12v3H2zM3.5 12v1.5M12.5 12v1.5"/></svg>',
  door: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 14V2.5h10V14M3 14h10M10 8.5v.5"/></svg>',
  slide: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 13.5v-11h11v11M8 2.5v11M5 8h1.5M9.5 8H11"/></svg>',
  open: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h3M11 8h3M6.5 8h3" stroke-dasharray="1.5 1.5"/></svg>',
  window: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M8 3v10M2.5 8h11"/></svg>',
  camera: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="5" width="8.5" height="7" rx="1.5"/><path d="M10.5 7.5L14 5.5v6l-3.5-2"/></svg>',
  frame: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2.5" width="10" height="11" rx="1"/><path d="M5 11l2.5-3 2 2 1.5-1.5L12 10"/></svg>',
  cube: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8zM8 8l5.5-3.2M8 8L2.5 4.8M8 8v6.2"/></svg>',
  map: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3.5l4-1.5 4 1.5 4-1.5v10.5l-4 1.5-4-1.5-4 1.5zM6 2v10.5M10 3.5V14"/></svg>',
  turn: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M12.5 7.5A4.5 4.5 0 104 10"/><path d="M12.5 3.5v4h-4"/></svg>',
};

export function createDirectorSets({ escapeHtml = fallbackEscape, toast = () => {}, fetcher = (...args) => fetch(...args) } = {}) {
  const esc = escapeHtml;
  let host = null, controller = null, epoch = 0, saveTimer = null, saving = null, again = false, drag = null, model = null, modelRevision = -1;
  const s = { items: [], types: {}, set: null, sel: null, view: 'plan', status: 'saved', error: '', loading: true, adding: false, menu: '', camera: 0, shooting: false, showAccepted: false, paint: {}, prompts: {}, boardId: null, painting: false, walks: {}, walkPlans: {}, walkFrom: 0, walkTo: 0, walking: false };
  let paintTimer = null;
  const request = async (path, body, method) => {
    const response = await fetcher(path, { signal: controller?.signal, method: method || (body === undefined ? 'GET' : 'POST'), headers: { 'x-awiw-request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error?.message || (typeof data.error === 'string' ? data.error : '') || tr('error')), { code: data.error?.code });
    return data.data ?? data;
  };
  const report = error => { if (error?.name !== 'AbortError') toast(error?.message || tr('error'), { kind: 'error' }); };
  const setId = () => new URLSearchParams(String(globalThis.location?.hash || '').split('?')[1] || '').get('set') || '';
  const go = id => { const hash = '#director/sets' + (id ? '?set=' + encodeURIComponent(id) : ''); if (globalThis.location.hash !== hash) globalThis.location.hash = hash; else void load(); };
  const type = key => s.types[key] || { name: key, w: 1, d: 1, h: 1 };
  const num = value => esc(String(round(Number(value) || 0)));

  async function load() {
    const mine = ++epoch; s.error = '';
    try { const id = setId();
      if (id) { const set = await request('/api/canvas/sets/' + encodeURIComponent(id)); if (mine !== epoch) return; take(set); if (!set.cameras.some(row => row.id === s.camera)) s.camera = set.hero || set.cameras[0]?.id || 0; void loadPaint(); }
      else { s.set = null; s.sel = null; const data = await request('/api/canvas/sets'); if (mine !== epoch) return; s.items = data.items || []; s.types = data.types || s.types; } }
    catch (error) { if (mine === epoch) s.error = error.message || tr('error'); }
    if (mine === epoch) { s.loading = false; paint(); }
  }
  // The plan as the server last kept it, with its checks; what is selected stays selected while it still exists.
  function take(set) { s.set = set; s.types = set.types || s.types; s.status = 'saved';
    if (s.sel && !find(s.sel.kind, s.sel.id)) s.sel = null; }
  const payload = () => { const { checks, types, shots, id, createdAt, updatedAt, revision, layout, schemaVersion, paint, boardId, ...plan } = s.set; return plan; };
  // A change is kept a moment after it is made; one made while another is on its way is kept right after it.
  function changed({ plan = true, inspector = false, checks = false } = {}) { s.status = 'unsaved'; paintStatus(); if (plan) paintPlan(); if (inspector) paintInspector(); if (checks) paintChecks();
    clearTimeout(saveTimer); saveTimer = setTimeout(save, 500); }
  async function save() { if (!s.set) return; if (saving) { again = true; return; }
    s.status = 'saving'; paintStatus(); const id = s.set.id;
    saving = request('/api/canvas/sets/' + encodeURIComponent(id), { revision: s.set.revision, set: payload() });
    try { const kept = await saving; if (s.set?.id === id) { Object.assign(s.set, { revision: kept.revision, layout: kept.layout, checks: kept.checks, shots: kept.shots, types: kept.types }); s.status = again ? 'unsaved' : 'saved'; } }
    catch (error) { if (error.code === 'stale') { toast(tr('stale')); again = false; saving = null; void load(); return; } s.status = 'unsaved'; report(error); }
    saving = null; paintStatus(); paintChecks(); if (s.sel) paintPlan(); void request(`/api/canvas/sets/${encodeURIComponent(id)}/prompts`).then(words => { s.prompts = words.prompts || {}; const box = host?.querySelector('.dz-prompt p'); if (box) box.textContent = s.prompts[s.camera] || ''; }).catch(() => {});
    if (again) { again = false; void save(); } }

  // --- what is where -------------------------------------------------------
  const LISTS = { room: 'rooms', piece: 'furniture', opening: 'openings', window: 'windows', decor: 'decor', camera: 'cameras' };
  function find(kind, id) { const list = s.set?.[LISTS[kind]]; return list ? list.find(row => String(row.id) === String(id)) : null; }
  const bounds = () => { const rooms = s.set.rooms; if (!rooms.length) return [0, 0, 10, 8];
    const x0 = Math.min(...rooms.map(r => r.rect[0])), z0 = Math.min(...rooms.map(r => r.rect[1])), x1 = Math.max(...rooms.map(r => r.rect[0] + r.rect[2])), z1 = Math.max(...rooms.map(r => r.rect[1] + r.rect[3]));
    return [x0, z0, x1 - x0, z1 - z0]; };
  const wallEdges = () => { const out = []; for (const room of s.set.rooms) { const [x, z, w, d] = room.rect; out.push([x, z, x + w, z], [x, z + d, x + w, z + d], [x, z, x, z + d], [x + w, z, x + w, z + d]); } return out; };
  // The wall edge nearest a point, and where along it the point falls.
  function nearestWall([px, pz]) { let best = null;
    for (const e of wallEdges()) { const vertical = e[0] === e[2], lo = vertical ? e[1] : e[0], hi = vertical ? e[3] : e[2], along = Math.min(hi, Math.max(lo, vertical ? pz : px)), q = vertical ? [e[0], along] : [along, e[1]], dist = Math.hypot(q[0] - px, q[1] - pz);
      if (!best || dist < best.dist) best = { e, vertical, lo, hi, along, dist }; } return best; }
  const flagged = () => { const out = new Set(); for (const issue of s.set.checks || []) if (!issue.accepted) for (const id of issue.ids) out.add(String(id)); return out; };

  // --- the page ------------------------------------------------------------
  function paint() { if (!host) return;
    host.innerHTML = `<div class="ds dz">${s.loading ? `<p class="ds-muted ds-pad">${esc(tr('loading'))}</p>` : s.error ? `<div class="ds-error"><p>${esc(s.error)}</p><button type="button" class="ds-btn" data-act="reload">${esc(tr('backToList'))}</button></div>` : s.set ? editor() : list()}</div>`;
    if (s.set && s.view === 'model') void paintModel(); }
  function list() {
    const count = s.items.length === 1 ? tr('countOne') : tr('count', { n: s.items.length });
    return `<header class="ds-top"><h2>${esc(tr('sets'))}</h2><span class="ds-muted ds-small">${esc(count)}</span><span class="ds-grow"></span><button type="button" class="ds-btn is-pri" data-act="new">${I.plus}${esc(tr('newSet'))}</button></header>
      <div class="ds-list">${s.adding ? `<form class="dz-new" data-form="new"><p class="ds-muted ds-small">${esc(tr('newSetHint'))}</p><label class="dz-field"><span>${esc(tr('newName'))}</span><input name="name" maxlength="80" placeholder="${esc(tr('newNameHint'))}" autocomplete="off" required></label>
        <div class="dz-row"><button type="submit" class="ds-btn is-pri">${esc(tr('create'))}</button><button type="button" class="ds-btn" data-act="cancel-new">${esc(tr('cancel'))}</button></div></form>` : ''}
      ${s.items.length ? `<div class="ds-grid">${s.items.map(row => `<button type="button" class="ds-card dz-card" data-open="${esc(row.id)}"><span class="dz-thumb">${row.shots ? `<img src="/api/canvas/sets/${esc(row.id)}/shots/${esc(String(row.hero || 1))}" alt="" loading="lazy" onerror="this.remove()">` : ''}${I.map}</span>
        <span class="dz-card-body"><strong>${esc(row.name)}</strong><span class="ds-muted ds-small">${esc(row.about || '')}</span><span class="ds-muted ds-small">${esc(tr('summary', row))}${row.shots ? ' · ' + esc(tr('shots', { n: row.shots })) : ''}</span></span></button>`).join('')}</div>`
        : s.adding ? '' : `<p class="ds-muted dz-empty">${esc(tr('empty'))}</p>`}</div>`;
  }
  function editor() { const set = s.set;
    return `<header class="ds-top"><button type="button" class="ds-crumb" data-act="list">${I.back}${esc(tr('sets'))}</button><span class="ds-sep">/</span><span class="ds-crumb-now">${esc(set.name)}</span>
      <span class="dz-status" data-status>${status()}</span><span class="ds-grow"></span>
      <div class="dz-switch" role="tablist"><button type="button" role="tab" aria-selected="${s.view === 'plan'}" data-view="plan">${I.map}${esc(tr('plan'))}</button><button type="button" role="tab" aria-selected="${s.view === 'model'}" data-view="model">${I.cube}${esc(tr('model'))}</button></div></header>
      ${s.view === 'plan' ? `<div class="dz-body"><nav class="dz-tools" aria-label="${esc(tr('tools'))}">${tools()}</nav><div class="dz-stage"><div class="dz-plan" data-plan>${planSvg()}</div><div class="dz-checks" data-checks>${checks()}</div></div><aside class="dz-side" data-inspector>${inspector()}</aside></div>`
        : `<div class="dz-body dz-body-model" data-model>${modelPane()}</div>`}`;
  }
  const status = () => `<span class="dz-dot is-${s.status}"></span>${esc(tr(s.status))}`;
  function paintStatus() { const node = host?.querySelector('[data-status]'); if (node) node.innerHTML = status(); }
  function tools() {
    const add = (act, icon, key) => `<button type="button" class="dz-tool" data-add="${act}" title="${esc(tr(key))}">${I[icon]}<span>${esc(tr(key))}</span></button>`;
    const types = Object.entries(s.types);
    return `${add('room', 'room', 'addRoom')}<div class="dz-tool-wrap">${add('piece', 'sofa', 'addFurniture')}${s.menu === 'piece' ? `<div class="dz-menu">${types.map(([key, row]) => `<button type="button" data-piece="${esc(key)}">${esc(row.name)}</button>`).join('')}</div>` : ''}</div>
      ${add('door', 'door', 'addDoor')}${add('slide', 'slide', 'addSlide')}${add('open', 'open', 'addOpen')}${add('window', 'window', 'addWindow')}
      <div class="dz-tool-wrap">${add('decor', 'frame', 'addDecor')}${s.menu === 'decor' ? `<div class="dz-menu">${DECOR.map(key => `<button type="button" data-decor="${key}">${esc(tr(key))}</button>`).join('')}</div>` : ''}</div>${add('camera', 'camera', 'addCamera')}`;
  }

  // The plan, drawn in metres (one unit is a metre); lines keep their width however it is zoomed.
  function planSvg() { const set = s.set, [bx, bz, bw, bd] = bounds(), m = 1.2, bad = flagged(), sel = s.sel;
    const isSel = (kind, id) => sel && sel.kind === kind && String(sel.id) === String(id);
    const cls = (kind, id) => `${isSel(kind, id) ? ' is-sel' : ''}${bad.has(String(kind === 'camera' ? 'cam' + id : id)) ? ' is-bad' : ''}`;
    let o = `<svg class="dz-svg" viewBox="${bx - m} ${bz - m} ${bw + 2 * m} ${bd + 2 * m}" preserveAspectRatio="xMidYMid meet" data-svg>`;
    o += `<defs><pattern id="dz-grid" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" class="dz-gridline"/></pattern></defs><rect x="${bx - m}" y="${bz - m}" width="${bw + 2 * m}" height="${bd + 2 * m}" fill="url(#dz-grid)"/>`;
    for (const room of set.rooms) { const [x, z, w, d] = room.rect; o += `<rect class="dz-room is-${room.floor}${cls('room', room.id)}" x="${x}" y="${z}" width="${w}" height="${d}" data-k="room" data-id="${esc(room.id)}"/>`; }
    for (const row of set.furniture.filter(r => r.type === 'rug')) o += pieceSvg(row, cls('piece', row.id));
    for (const row of set.furniture.filter(r => r.type !== 'rug')) o += pieceSvg(row, cls('piece', row.id));
    for (const n of set.walls?.neighbor || []) o += `<line class="dz-neighbor" x1="${n[0]}" y1="${n[1]}" x2="${n[2]}" y2="${n[3]}"/>`;
    for (const w of set.windows) o += `<line class="dz-window${cls('window', w.id)}" x1="${w.wall[0]}" y1="${w.wall[1]}" x2="${w.wall[2]}" y2="${w.wall[3]}" data-k="window" data-id="${esc(w.id)}"/>`;
    for (const p of set.openings) o += `<line class="dz-opening is-${p.kind}${cls('opening', p.id)}" x1="${p.wall[0]}" y1="${p.wall[1]}" x2="${p.wall[2]}" y2="${p.wall[3]}" data-k="opening" data-id="${esc(p.id)}"/>`;
    for (const dc of set.decor) { const [x, z] = decorAt(dc); o += `<circle class="dz-decor${cls('decor', dc.id)}" cx="${x}" cy="${z}" r=".09" data-k="decor" data-id="${esc(dc.id)}"/>`; }
    for (const room of set.rooms) { const [x, z, w, d] = room.rect, ty = z + (room.labelAt ?? d / 2);
      if (room.zones?.length) for (const zone of room.zones) o += `<text class="dz-room-name" x="${zone.at[0]}" y="${zone.at[1]}">${esc(zone.name)}</text>`;
      else o += `<text class="dz-room-name" x="${x + w / 2}" y="${ty}">${esc(room.name)}</text>`; }
    for (const c of set.cameras) o += cameraSvg(c, cls('camera', c.id), isSel('camera', c.id));
    if (sel && ['room', 'piece'].includes(sel.kind)) { const row = find(sel.kind, sel.id); if (row) { const [x, z, w, d] = row.rect; o += `<rect class="dz-handle" x="${x + w - .09}" y="${z + d - .09}" width=".18" height=".18" data-h="resize"/>`; } }
    return o + '</svg>';
  }
  function pieceSvg(row, extra) { const [x, z, w, d] = row.rect, kind = type(row.type), front = row.face && FRONT[row.face];
    let o = `<g class="dz-piece is-${esc(row.type)}${extra}" data-k="piece" data-id="${esc(row.id)}">`;
    o += row.round || kind.round ? `<ellipse cx="${x + w / 2}" cy="${z + d / 2}" rx="${w / 2}" ry="${d / 2}"/>` : `<rect x="${x}" y="${z}" width="${w}" height="${d}" rx=".03"/>`;
    if (front && !kind.flat) { const [fx, fz] = front, cx = x + w / 2, cz = z + d / 2, hx = fx ? w / 2 : 0, hz = fz ? d / 2 : 0;
      o += `<line class="dz-front" x1="${cx + fx * hx - (fz ? w * .35 : 0)}" y1="${cz + fz * hz - (fx ? d * .35 : 0)}" x2="${cx + fx * hx + (fz ? w * .35 : 0)}" y2="${cz + fz * hz + (fx ? d * .35 : 0)}"/>`; }
    // The name fits inside its piece: along the piece's long side, as large as fits but no larger than the rest.
    if (!row.nolabel && !kind.flat) { const text = row.label || row.name, tall = d > w * 1.3, along = tall ? d : w, across = tall ? w : d, size = Math.min(.15, along * .86 / Math.max(1, text.length), across * .55);
      o += `<text class="dz-piece-name" x="${x + w / 2}" y="${z + d / 2}" style="font-size:${round(size * 1000) / 1000}px"${tall ? ` transform="rotate(-90 ${x + w / 2} ${z + d / 2})"` : ''}>${esc(text)}</text>`; }
    else if (kind.flat && !row.nolabel) o += `<text class="dz-piece-name is-corner" x="${x + .08}" y="${z + .16}">${esc(row.label || row.name)}</text>`;
    return o + '</g>';
  }
  function cameraSvg(c, extra, selected) { const [x, z] = c.at, dx = c.look[0] - x, dz = c.look[1] - z, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len, half = (c.fov || 70) / 2 * Math.PI / 180, L = 1.1;
    const rot = a => [ux * Math.cos(a) - uz * Math.sin(a), ux * Math.sin(a) + uz * Math.cos(a)], [l1, l2] = rot(-half), [r1, r2] = rot(half);
    return `<g class="dz-camera${extra}" data-k="camera" data-id="${c.id}"><path d="M${x} ${z}L${x + l1 * L} ${z + l2 * L}L${x + r1 * L} ${z + r2 * L}Z" class="dz-fov"/><circle cx="${x}" cy="${z}" r=".2"/><text x="${x}" y="${z}">${c.id}</text></g>`
      + (selected ? `<circle class="dz-look" cx="${x + ux * 1.4}" cy="${z + uz * 1.4}" r=".11" data-h="look"/>` : '');
  }
  function decorAt(dc) { const mid = dc.from !== undefined ? (dc.from + dc.to) / 2 : dc.z ?? 0, off = (dc.side || 1) * .14; return dc.wall === 'x' ? [dc.at + off, mid] : [mid, dc.at + off]; }
  function paintPlan() { const node = host?.querySelector('[data-plan]'); if (node) node.innerHTML = planSvg(); }

  // --- the side panel --------------------------------------------------------
  const field = (label, name, value, { kind = 'number', step = .05, min, max, wide = false } = {}) => `<label class="dz-field${wide ? ' is-wide' : ''}"><span>${esc(label)}</span><input type="${kind}" name="${name}" value="${kind === 'number' ? num(value) : esc(value ?? '')}"${kind === 'number' ? ` step="${step}"${min !== undefined ? ` min="${min}"` : ''}${max !== undefined ? ` max="${max}"` : ''}` : ' maxlength="80"'}></label>`;
  const check = (label, name, on) => `<label class="dz-check"><input type="checkbox" name="${name}"${on ? ' checked' : ''}><span>${esc(label)}</span></label>`;
  const head = (title, removable = true) => `<div class="dz-side-head"><h3>${esc(title)}</h3>${removable ? `<button type="button" class="ds-btn ds-icon" data-act="delete" title="${esc(tr('deleteHint'))}" aria-label="${esc(tr('deleteHint'))}">${I.trash}</button>` : ''}</div>`;
  function inspector() { const sel = s.sel, row = sel && find(sel.kind, sel.id); if (!row) return setPanel();
    const r = row.rect, place = r ? `<div class="dz-grid2">${field('X', 'x', r[0])}${field('Z', 'z', r[1])}${field(tr('size') + ' ↔', 'w', r[2])}${field(tr('size') + ' ↕', 'd', r[3])}</div>` : '';
    if (sel.kind === 'room') return head(tr('room')) + `<div class="dz-form">${field(tr('name'), 'name', row.name, { kind: 'text', wide: true })}<label class="dz-field is-wide"><span>${esc(tr('floor'))}</span><select name="floor">${['wood', 'tile'].map(f => `<option value="${f}"${row.floor === f ? ' selected' : ''}>${esc(tr(f))}</option>`).join('')}</select></label>${place}</div>`;
    if (sel.kind === 'piece') { const kind = type(row.type);
      return head(tr('piece')) + `<div class="dz-form"><label class="dz-field is-wide"><span>${esc(tr('type'))}</span><select name="type">${Object.entries(s.types).map(([key, t2]) => `<option value="${esc(key)}"${row.type === key ? ' selected' : ''}>${esc(t2.name)}</option>`).join('')}</select></label>
        ${field(tr('name'), 'name', row.name, { kind: 'text', wide: true })}${place}${kind.hangs ? `<div class="dz-grid2">${field(tr('hang'), 'y', row.y)}${field(tr('shade'), 'size', row.size)}</div>` : kind.flat ? '' : field(tr('height'), 'h', row.h)}
        ${kind.face ? `<div class="dz-field is-wide"><span>${esc(tr('facing'))}</span><div class="dz-faces">${FACES.map(f => `<button type="button" class="dz-face${row.face === f ? ' is-on' : ''}" data-face="${f}">${esc(tr('face' + f))}</button>`).join('')}<button type="button" class="dz-face" data-act="turn" title="R">${I.turn}</button></div></div>` : ''}
        ${row.type === 'counter' ? check(tr('shelves'), 'shelves', row.shelves) : ''}${check(tr('noLabel'), 'nolabel', row.nolabel)}</div>`; }
    if (sel.kind === 'opening') return head(tr('opening')) + `<div class="dz-form"><label class="dz-field is-wide"><span>${esc(tr('kind'))}</span><select name="kind">${['door', 'slide', 'open'].map(k => `<option value="${k}"${row.kind === k ? ' selected' : ''}>${esc(tr(k))}</option>`).join('')}</select></label>
      ${field(tr('name'), 'name', row.name, { kind: 'text', wide: true })}${field(tr('length'), 'length', Math.hypot(row.wall[2] - row.wall[0], row.wall[3] - row.wall[1]))}${row.kind === 'door' ? check(tr('doorOpen'), 'open', row.open) : ''}</div>`;
    if (sel.kind === 'window') return head(tr('window')) + `<div class="dz-form">${field(tr('name'), 'name', row.name, { kind: 'text', wide: true })}<div class="dz-grid2">${field(tr('length'), 'length', Math.hypot(row.wall[2] - row.wall[0], row.wall[3] - row.wall[1]))}${field(tr('sill'), 'sill', row.sill ?? .1)}</div>${check(tr('curtains'), 'curtains', row.curtains)}</div>`;
    if (sel.kind === 'decor') return head(tr(row.type)) + `<div class="dz-form"><label class="dz-field is-wide"><span>${esc(tr('kind'))}</span><select name="type">${DECOR.map(k => `<option value="${k}"${row.type === k ? ' selected' : ''}>${esc(tr(k))}</option>`).join('')}</select></label>
      ${row.from !== undefined ? `<div class="dz-grid2">${field(tr('from'), 'from', row.from)}${field(tr('to'), 'to', row.to)}</div>` : field(tr('at'), 'zat', row.z)}${Array.isArray(row.y) ? `<div class="dz-grid2">${field(tr('y') + ' ↓', 'y0', row.y[0])}${field(tr('y') + ' ↑', 'y1', row.y[1])}</div>` : field(tr('y'), 'y', row.y)}</div>`;
    if (sel.kind === 'camera') return head(tr('camera', { n: row.id })) + `<div class="dz-form">${field(tr('cameraName'), 'name', row.name, { kind: 'text', wide: true })}${field(tr('cameraFor'), 'for', row.for, { kind: 'text', wide: true })}
      <div class="dz-grid2">${field(tr('fov'), 'fov', row.fov, { step: 1, min: 30, max: 110 })}${field(tr('eye'), 'height', row.height ?? 1.45)}</div><button type="button" class="ds-btn" data-act="see">${I.cube}${esc(tr('seeModel'))}</button></div>`;
    return setPanel();
  }
  function setPanel() { const set = s.set;
    return head(tr('setInfo'), false) + `<div class="dz-form">${field(tr('name'), 'set-name', set.name, { kind: 'text', wide: true })}<label class="dz-field is-wide"><span>${esc(tr('about'))}</span><textarea name="set-about" rows="2" maxlength="600">${esc(set.about)}</textarea></label>
      <div class="dz-grid2">${field(tr('ceiling'), 'set-ceiling', set.ceiling, { step: .05, min: 2, max: 4 })}<label class="dz-field"><span>${esc(tr('hero'))}</span><select name="set-hero">${set.cameras.map(c => `<option value="${c.id}"${set.hero === c.id ? ' selected' : ''}>${c.id} · ${esc(c.name)}</option>`).join('')}</select></label></div>
      <p class="ds-muted ds-small dz-hint">${esc(tr('heroHint'))}</p>
      <label class="dz-field is-wide"><span>${esc(tr('style'))}</span><textarea name="set-style" rows="4" maxlength="2000" placeholder="${esc(tr('styleHint'))}">${esc(set.style)}</textarea></label>
      <label class="dz-field is-wide"><span>${esc(tr('conditions'))}</span><textarea name="set-conditions" rows="4" placeholder="${esc(tr('conditionsHint'))}">${esc(set.conditions.join('\n'))}</textarea></label>
      <div class="dz-field is-wide"><span>${esc(tr('props'))}</span><p class="ds-muted ds-small dz-hint">${esc(tr('propsHint'))}</p><div class="dz-props">${set.props.map((p, i) => `<div class="dz-prop" data-prop="${i}"><input name="prop-name" value="${esc(p.name)}" placeholder="${esc(tr('propName'))}" maxlength="40"><textarea name="prop-text" rows="2" placeholder="${esc(tr('propText'))}" maxlength="400">${esc(p.text)}</textarea><button type="button" class="ds-btn ds-icon" data-act="prop-remove" aria-label="${esc(tr('remove'))}">${I.trash}</button></div>`).join('')}</div>
      <button type="button" class="ds-btn" data-act="prop-add">${I.plus}${esc(tr('addProp'))}</button></div>
      <button type="button" class="ds-btn is-bad-ghost dz-remove-set" data-act="remove-set">${I.trash}${esc(tr('removeSet'))}</button></div>`;
  }
  function paintInspector() { const node = host?.querySelector('[data-inspector]'); if (node) node.innerHTML = inspector(); }
  function checks() { const all = s.set.checks || [], open = all.filter(row => !row.accepted), done = all.filter(row => row.accepted);
    return `<div class="dz-checks-head"><strong>${esc(tr('checks'))}</strong><span class="ds-muted ds-small">${esc(open.length ? tr('checksCount', { n: open.length }) : tr('checksNone'))}</span>${done.length ? `<button type="button" class="dz-link" data-act="show-accepted">${esc(tr('accepted', { n: done.length }))}</button>` : ''}</div>
      <ul class="dz-issues">${[...open, ...(s.showAccepted ? done : [])].map(row => `<li class="dz-issue${row.accepted ? ' is-accepted' : ''}"><button type="button" class="dz-issue-text" data-issue="${esc(row.key)}">${esc(row.text)}</button><button type="button" class="dz-link" data-accept="${esc(row.key)}">${esc(tr(row.accepted ? 'unaccept' : 'accept'))}</button></li>`).join('')}</ul>`; }
  function paintChecks() { const node = host?.querySelector('[data-checks]'); if (node) node.innerHTML = checks(); }

  // --- adding ----------------------------------------------------------------
  const centreOfPlan = () => { const [x, z, w, d] = bounds(); return [snap(x + w / 2), snap(z + d / 2)]; };
  const fresh = prefix => prefix + Math.random().toString(36).slice(2, 9);
  function add(kind, sub) { const set = s.set, [cx, cz] = centreOfPlan(); let row, list;
    if (kind === 'room') { list = 'rooms'; const [x, z, w, d] = bounds(); row = { id: fresh('r'), name: tr('room'), rect: set.rooms.length ? [round(x + w), z, 3, 3] : [0, 0, 4, 3], floor: 'wood' }; }
    if (kind === 'piece') { list = 'furniture'; const t2 = type(sub); row = { id: fresh('f'), type: sub, name: t2.name, rect: [snap(cx - t2.w / 2), snap(cz - t2.d / 2), t2.w, t2.d], h: t2.h, ...(t2.face ? { face: 'S' } : {}), ...(t2.round ? { round: true } : {}), ...(t2.hangs ? { y: 1.6, size: .45 } : {}) }; }
    if (['door', 'slide', 'open', 'window'].includes(kind)) { const wall = nearestWall([cx, cz]); if (!wall) return; const len = kind === 'window' ? 1.6 : kind === 'slide' ? 1.2 : .8, a = Math.max(wall.lo, Math.min(wall.hi - len, wall.along - len / 2));
      const seg = wall.vertical ? [wall.e[0], round(a), wall.e[0], round(a + len)] : [round(a), wall.e[1], round(a + len), wall.e[1]];
      if (kind === 'window') { list = 'windows'; row = { id: fresh('w'), wall: seg, name: tr('window') }; } else { list = 'openings'; row = { id: fresh('o'), kind, wall: seg, name: tr(kind) }; } }
    if (kind === 'decor') { list = 'decor'; const wall = nearestWall([cx, cz]); if (!wall) return; const vertical = wall.vertical, inRoom = set.rooms.some(r => { const p = vertical ? [wall.e[0] + .3, wall.along] : [wall.along, wall.e[1] + .3]; return p[0] > r.rect[0] && p[0] < r.rect[0] + r.rect[2] && p[1] > r.rect[1] && p[1] < r.rect[1] + r.rect[3]; });
      const base = { id: fresh('d'), type: sub, wall: vertical ? 'x' : 'z', at: vertical ? wall.e[0] : wall.e[1], side: inRoom ? 1 : -1 };
      row = ['frames', 'shelf'].includes(sub) ? { ...base, from: round(wall.along - .6), to: round(wall.along + .6), y: sub === 'frames' ? [1.2, 1.8] : 1.55 } : { ...base, z: round(wall.along), y: sub === 'sconce' ? 1.25 : 1.6 }; }
    if (kind === 'camera') { list = 'cameras'; let id = 1; while (set.cameras.some(c => c.id === id)) id++; row = { id, name: '', at: [cx, cz], look: [cx - 3, cz], fov: 70, for: '' }; }
    if (!row) return; set[list] = [...set[list], row]; s.menu = ''; s.sel = { kind, id: row.id }; if (['door', 'slide', 'open'].includes(kind)) s.sel.kind = 'opening'; if (kind === 'window') s.sel.kind = 'window';
    paintTools(); changed({ inspector: true }); }
  function paintTools() { const node = host?.querySelector('.dz-tools'); if (node) node.innerHTML = tools(); }
  function remove() { const sel = s.sel; if (!sel) return; const list = LISTS[sel.kind]; s.set[list] = s.set[list].filter(row => String(row.id) !== String(sel.id)); s.sel = null; changed({ inspector: true }); }

  // --- dragging on the plan ----------------------------------------------------
  const toPlan = event => { const svg = host.querySelector('[data-svg]'), pt = svg.createSVGPoint(); pt.x = event.clientX; pt.y = event.clientY; const p = pt.matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
  function startDrag(event) { const svg = event.target.closest('[data-svg]'); if (!svg || event.button !== 0) return;
    const handle = event.target.closest('[data-h]'), item = event.target.closest('[data-k]'), at = toPlan(event);
    if (handle && s.sel) { drag = { mode: handle.dataset.h, start: at, row: find(s.sel.kind, s.sel.id) }; drag.was = structuredClone(drag.row); }
    else if (item) { const kind = item.dataset.k, id = kind === 'camera' ? Number(item.dataset.id) : item.dataset.id; s.sel = { kind, id }; const row = find(kind, id); drag = { mode: 'move', start: at, row, was: structuredClone(row) }; paintPlan(); paintInspector(); }
    else { drag = null; if (s.sel) { s.sel = null; paintPlan(); paintInspector(); } return; }
    drag.moved = false; event.preventDefault(); }
  function moveDrag(event) { if (!drag?.row) return; const [px, pz] = toPlan(event), dx = px - drag.start[0], dz = pz - drag.start[1], row = drag.row, was = drag.was, sel = s.sel;
    if (Math.abs(dx) + Math.abs(dz) > .02) drag.moved = true; if (!drag.moved) return;
    if (drag.mode === 'resize') { row.rect = [was.rect[0], was.rect[1], Math.max(.1, snap(was.rect[2] + dx)), Math.max(.1, snap(was.rect[3] + dz))]; }
    else if (drag.mode === 'look') { row.look = [round(px), round(pz)]; }
    else if (sel.kind === 'camera') { row.at = [snap(was.at[0] + dx), snap(was.at[1] + dz)]; row.look = [round(was.look[0] + (row.at[0] - was.at[0])), round(was.look[1] + (row.at[1] - was.at[1]))]; }
    else if (sel.kind === 'opening' || sel.kind === 'window') { // slides along a wall; dragged far enough it moves to the nearest wall
      const len = Math.hypot(was.wall[2] - was.wall[0], was.wall[3] - was.wall[1]), wall = nearestWall([px, pz]); if (!wall) return;
      const a = Math.max(wall.lo, Math.min(wall.hi - len, snap(wall.along - len / 2))); row.wall = wall.vertical ? [wall.e[0], round(a), wall.e[0], round(a + len)] : [round(a), wall.e[1], round(a + len), wall.e[1]]; }
    else if (sel.kind === 'decor') { const wall = nearestWall([px, pz]); if (!wall) return; row.wall = wall.vertical ? 'x' : 'z'; row.at = wall.vertical ? wall.e[0] : wall.e[1];
      if (was.from !== undefined) { const half = (was.to - was.from) / 2; row.from = round(snap(wall.along) - half); row.to = round(snap(wall.along) + half); } else row.z = round(snap(wall.along)); }
    else if (row.rect) row.rect = [snap(was.rect[0] + dx), snap(was.rect[1] + dz), was.rect[2], was.rect[3]];
    paintPlan(); }
  function endDrag() { if (!drag) return; const moved = drag.moved; drag = null; if (moved) changed({ inspector: true }); }

  // --- typing in the side panel ------------------------------------------------
  function edit(input) { const set = s.set, name = input.name, value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value;
    if (name.startsWith('set-')) { const key = name.slice(4);
      if (key === 'conditions') set.conditions = String(value).split('\n').map(line => line.trim()).filter(Boolean);
      else if (key === 'hero') set.hero = Number(value); else if (key === 'ceiling') set.ceiling = Number(value) || 2.4; else set[key] = value;
      if (key === 'name') { const now = host.querySelector('.ds-crumb-now'); if (now) now.textContent = value; } return changed({ plan: key === 'ceiling' }); }
    if (name === 'prop-name' || name === 'prop-text') { const i = Number(input.closest('[data-prop]').dataset.prop); set.props[i] = { ...set.props[i], [name === 'prop-name' ? 'name' : 'text']: value }; return changed({ plan: false }); }
    const row = s.sel && find(s.sel.kind, s.sel.id); if (!row) return;
    if (['x', 'z', 'w', 'd'].includes(name) && Number.isFinite(value)) { const i = ['x', 'z', 'w', 'd'].indexOf(name); row.rect = row.rect.map((v, j) => j === i ? Math.max(j > 1 ? .05 : -99, round(value)) : v); }
    else if (name === 'length' && Number.isFinite(value) && value > .1) { const [a, b, c, e] = row.wall; row.wall = a === c ? [a, b, c, round(b + value)] : [a, b, round(a + value), e]; }
    else if (name === 'type' && s.sel.kind === 'piece') { const was = type(row.type), now = type(value); row.type = value; if (!row.name || row.name === was.name) row.name = now.name; row.h = now.h; if (now.face && !row.face) row.face = 'S'; if (!now.face) delete row.face; if (now.round) row.round = true; else delete row.round; if (now.hangs) { row.y = row.y ?? 1.6; row.size = row.size ?? .45; } return changed({ inspector: true }); }
    else if (name === 'zat') row.z = round(value); else if (name === 'y0' || name === 'y1') row.y = name === 'y0' ? [round(value), row.y[1]] : [row.y[0], round(value)];
    else if (name === 'type' && s.sel.kind === 'decor') { const lengthy = ['frames', 'shelf'].includes(value), had = row.from !== undefined; row.type = value;
      if (lengthy && !had) { row.from = round((row.z ?? 0) - .6); row.to = round((row.z ?? 0) + .6); delete row.z; row.y = value === 'frames' ? [1.2, 1.8] : 1.55; }
      if (!lengthy && had) { row.z = round((row.from + row.to) / 2); delete row.from; delete row.to; row.y = value === 'sconce' ? 1.25 : 1.6; }
      if (lengthy && had) row.y = value === 'frames' ? (Array.isArray(row.y) ? row.y : [1.2, 1.8]) : (Array.isArray(row.y) ? 1.55 : row.y); return changed({ inspector: true }); }
    else if (['nolabel', 'shelves', 'curtains', 'open'].includes(name)) { if (value) row[name] = true; else delete row[name]; }
    else row[name] = input.type === 'number' ? round(value) : value;
    changed();
  }
  // Turning a piece swaps its footprint, so it stays where it stood.
  function face(f) { const row = s.sel?.kind === 'piece' && find('piece', s.sel.id); if (!row || row.face === f) return;
    const sideways = ['E', 'W'].includes(f) !== ['E', 'W'].includes(row.face || 'S'); if (sideways) { const [x, z, w, d] = row.rect, cx = x + w / 2, cz = z + d / 2; row.rect = [snap(cx - d / 2), snap(cz - w / 2), d, w]; }
    row.face = f; changed({ inspector: true }); }

  // --- the 3D model -------------------------------------------------------------
  const paintState = id => s.paint[id] || { status: 'none' };
  const paintWord = row => tr({ none: 'notPainted', queued: 'paintQueued', running: 'paintRunning', done: 'painted', failed: 'paintFailed' }[row.status] || 'notPainted');
  function modelPane() { const set = s.set; if (!set.cameras.length) return `<p class="ds-muted ds-pad">${esc(tr('noCameras'))}</p>`;
    const camera = set.cameras.find(c => c.id === s.camera) || set.cameras[0], here = paintState(camera.id), hero = paintState(set.hero), isHero = camera.id === set.hero;
    const busy = row => ['queued', 'running'].includes(row.status), rest = set.cameras.filter(c => c.id !== set.hero);
    return `<aside class="dz-cams">${set.cameras.map(c => { const shot = set.shots?.[c.id], old = shot && shotOld(set, c.id), painted = paintState(c.id);
      return `<button type="button" class="dz-cam${c.id === camera.id ? ' is-on' : ''}" data-cam="${c.id}"><span class="dz-cam-pic">${painted.url ? `<img src="${esc(painted.url)}" alt="">` : shot ? `<img src="/api/canvas/sets/${esc(set.id)}/shots/${c.id}?v=${esc(shot.at)}" alt="">` : ''}<b>${c.id}</b></span>
        <span class="dz-cam-text"><strong>${esc(c.name || tr('camera', { n: c.id }))}${c.id === set.hero ? ` <em class="dz-hero">${esc(tr('heroBadge'))}</em>` : ''}</strong>
        <span class="ds-small ${shot ? (old ? 'is-old' : 'is-ok') : 'ds-muted'}">${esc(shot ? (old ? tr('shotOld') : tr('shot')) : tr('noShot'))} · <span class="is-paint-${painted.status}">${esc(paintWord(painted))}</span></span></span></button>`; }).join('')}</aside>
      <div class="dz-view"><div class="dz-view-head"><strong>${esc(camera.id + ' · ' + (camera.name || ''))}</strong>${isHero ? `<em class="dz-hero">${esc(tr('heroBadge'))}</em>` : ''}<span class="ds-grow"></span>
        <button type="button" class="ds-btn" data-act="shoot"${s.shooting ? ' disabled' : ''}>${esc(tr('shoot'))}</button><button type="button" class="ds-btn" data-act="shoot-all"${s.shooting ? ' disabled' : ''}>${esc(s.shooting ? tr('shooting') : tr('shootAll'))}</button></div>
        <div class="dz-pair"><figure><figcaption>${esc(tr('roughLabel'))}</figcaption><div class="dz-canvas" data-canvas></div></figure>
          <figure><figcaption>${esc(tr('paintedLabel'))}${here.status !== 'none' ? ` · <span class="is-paint-${here.status}">${esc(paintWord(here))}</span>` : ''}</figcaption><div class="dz-painted">${here.url ? `<img src="${esc(here.url)}" alt="">` : `<p class="ds-muted ds-small">${esc(here.error || (busy(here) ? tr('paintWait') : isHero ? tr('paintHeroHint') : hero.status === 'done' ? tr('paintSpotHint') : tr('heroFirst')))}</p>`}</div></figure></div>
        <div class="dz-paint-row"><button type="button" class="ds-btn is-pri" data-act="paint"${s.painting || busy(here) || (!isHero && hero.status !== 'done') ? ' disabled' : ''}>${esc(isHero ? tr('paintHero') : tr('paintThis'))}</button>
          <button type="button" class="ds-btn" data-act="paint-rest"${s.painting || hero.status !== 'done' || !rest.length ? ' disabled' : ''}>${esc(tr('paintRest', { n: rest.length }))}</button>
          <span class="ds-grow"></span>${s.boardId ? `<button type="button" class="dz-link" data-act="open-canvas">${esc(tr('openCanvas'))}</button>` : ''}</div>
        <label class="dz-field is-wide"><span>${esc(tr('note'))}</span><textarea name="cam-note" rows="2" maxlength="600" placeholder="${esc(tr('noteHint'))}">${esc(camera.note || '')}</textarea></label>
        <details class="dz-prompt"><summary>${esc(tr('prompt'))}</summary><p>${esc(s.prompts[camera.id] || '')}</p></details>
        ${walkBox()}
        <p class="ds-muted ds-small">${esc(tr('modelHint'))}</p></div>`; }
  // A walk between two painted spots: from this spot to another, with how long it takes and how far it turns.
  function walkBox() { const set = s.set, from = s.walkFrom || s.camera || set.cameras[0]?.id, others = set.cameras.filter(c => c.id !== from), to = others.some(c => c.id === s.walkTo) ? s.walkTo : others[0]?.id;
    if (!to) return ''; const plan = s.walkPlans[`${from}-${to}`], ready = paintState(from).status === 'done' && paintState(to).status === 'done', mine = Object.entries(s.walks);
    const name = c => `${c.id} · ${c.name || tr('camera', { n: c.id })}`;
    return `<section class="dz-walk"><h3>${esc(tr('walk'))}</h3><div class="dz-walk-row"><label class="dz-field"><span>${esc(tr('walkFrom'))}</span><select name="walk-from">${set.cameras.map(c => `<option value="${c.id}"${c.id === from ? ' selected' : ''}>${esc(name(c))}</option>`).join('')}</select></label>
      <label class="dz-field"><span>${esc(tr('walkTo'))}</span><select name="walk-to">${others.map(c => `<option value="${c.id}"${c.id === to ? ' selected' : ''}>${esc(name(c))}</option>`).join('')}</select></label>
      <button type="button" class="ds-btn is-pri" data-act="walk" data-from="${from}" data-to="${to}"${!ready || s.walking ? ' disabled' : ''}>${esc(tr('walkMake'))}</button></div>
      <p class="ds-small ${plan?.tooFar ? 'dz-warn' : 'ds-muted'}">${esc(!ready ? tr('walkPaintFirst') : plan ? tr(plan.tooFar ? 'walkTooFar' : 'walkPlan', { seconds: plan.seconds, turn: Math.abs(plan.turn), dist: plan.dist }) : '')}</p>
      ${mine.length ? `<div class="dz-walks">${mine.map(([key, row]) => `<figure><figcaption>${esc(tr('walkName', { key: key.replace('-', '→') }))} · <span class="is-paint-${row.status}">${esc(tr({ queued: 'walkQueued', running: 'walkRunning', done: 'walkDone', failed: 'walkFailed' }[row.status] || 'walkQueued'))}</span></figcaption>${row.url ? `<video src="${esc(row.url)}" controls preload="metadata" playsinline></video>` : `<div class="dz-painted"><p class="ds-muted ds-small">${esc(row.error || tr('walkWait'))}</p></div>`}</figure>`).join('')}</div>` : ''}</section>`; }
  async function makeWalk(from, to) { if (s.walking) return; s.walking = true; paintModelPane();
    try { await request(`/api/canvas/sets/${encodeURIComponent(s.set.id)}/walk`, { from, to }); } catch (error) { report(error); }
    s.walking = false; await loadPaint(); paintModelPane(); }
  async function loadPaint() { if (!s.set) return; const id = s.set.id;
    try { const [state, words] = await Promise.all([request(`/api/canvas/sets/${encodeURIComponent(id)}/paint`), request(`/api/canvas/sets/${encodeURIComponent(id)}/prompts`)]); if (s.set?.id !== id) return;
      const before = JSON.stringify([s.paint, s.walks]); s.paint = state.spots || {}; s.walks = state.walks || {}; s.boardId = state.boardId; s.prompts = words.prompts || {}; s.walkPlans = words.walks || {};
      if (s.view === 'model' && before !== JSON.stringify([s.paint, s.walks])) paintModelPane(); }
    catch (error) { report(error); }
    clearTimeout(paintTimer); if ([...Object.values(s.paint), ...Object.values(s.walks)].some(row => ['queued', 'running'].includes(row.status))) paintTimer = setTimeout(loadPaint, 4000); }
  function paintModelPane() { const pane = host?.querySelector('[data-model]'); if (!pane) return; pane.innerHTML = modelPane(); void paintModel(); }
  async function paintSpots(ids) { if (s.painting) return; s.painting = true; paintModelPane();
    try { if (s.status !== 'saved') { clearTimeout(saveTimer); await save(); }
      const stale = ids.filter(id => shotOld(s.set, id)); if (stale.length) { s.painting = false; await shoot(stale); s.painting = true; }
      await request(`/api/canvas/sets/${encodeURIComponent(s.set.id)}/paint`, { cameraIds: ids }); }
    catch (error) { report(error); }
    s.painting = false; await loadPaint(); paintModelPane(); }
  async function ensureModel() { if (model && modelRevision === s.set.revision && model.setId === s.set.id) return model;
    model?.dispose(); model = null; const { buildBlockout } = await import('./director-sets-3d.js');
    try { model = buildBlockout(s.set); model.setId = s.set.id; modelRevision = s.set.revision; } catch { model = null; throw new Error(tr('webgl')); }
    return model; }
  async function paintModel() { const slot = host?.querySelector('[data-canvas]'); if (!slot || !s.set.cameras.length) return;
    try { const m = await ensureModel(), camera = s.set.cameras.find(c => c.id === s.camera) || s.set.cameras[0]; m.render(camera); if (m.canvas.parentElement !== slot) { slot.innerHTML = ''; slot.append(m.canvas); } }
    catch (error) { slot.innerHTML = `<p class="ds-muted ds-pad">${esc(error.message)}</p>`; } }
  async function shoot(ids) { if (s.shooting) return; s.shooting = true; paint();
    try { if (s.status !== 'saved') { clearTimeout(saveTimer); await save(); } const m = await ensureModel();
      for (const id of ids) { const camera = s.set.cameras.find(c => c.id === id); if (!camera) continue; const dataUrl = m.shot(camera);
        const kept = await request(`/api/canvas/sets/${encodeURIComponent(s.set.id)}/shots/${id}`, { dataUrl }); s.set.shots = { ...(s.set.shots || {}), [id]: kept.shot }; } }
    catch (error) { report(error); }
    s.shooting = false; paint(); }

  // --- events --------------------------------------------------------------------
  function mount(target) { host = target; controller = new AbortController(); const options = { signal: controller.signal };
    host.addEventListener('click', event => { const el = event.target.closest('[data-act],[data-open],[data-view],[data-add],[data-piece],[data-decor],[data-face],[data-issue],[data-accept],[data-cam]'); if (!el) { if (s.menu && !event.target.closest('.dz-menu')) { s.menu = ''; paintTools(); } return; }
      const act = el.dataset.act;
      if (el.dataset.open) return go(el.dataset.open);
      if (el.dataset.view) { s.view = el.dataset.view; return paint(); }
      if (el.dataset.add) { if (el.dataset.add === 'piece' || el.dataset.add === 'decor') { s.menu = s.menu === el.dataset.add ? '' : el.dataset.add; return paintTools(); } return add(el.dataset.add); }
      if (el.dataset.piece) return add('piece', el.dataset.piece);
      if (el.dataset.decor) return add('decor', el.dataset.decor);
      if (el.dataset.face) return face(el.dataset.face);
      if (el.dataset.cam) { s.camera = Number(el.dataset.cam); return paint(); }
      if (el.dataset.issue) { const issue = s.set.checks.find(row => row.key === el.dataset.issue), id = issue?.ids[0]; if (!id) return;
        const hit = String(id).startsWith('cam') ? { kind: 'camera', id: Number(String(id).slice(3)) } : Object.keys(LISTS).map(kind => ({ kind, id })).find(row => row.kind !== 'camera' && find(row.kind, row.id));
        if (hit) { s.sel = hit; paintPlan(); paintInspector(); } return; }
      if (el.dataset.accept) { const key = el.dataset.accept, set = s.set; set.accepted = (set.accepted || []).includes(key) ? set.accepted.filter(k => k !== key) : [...(set.accepted || []), key];
        set.checks = set.checks.map(row => row.key === key ? { ...row, accepted: set.accepted.includes(key) } : row); return changed({ checks: true }); }
      if (act === 'new') { s.adding = true; paint(); host.querySelector('[name="name"]')?.focus(); }
      if (act === 'cancel-new') { s.adding = false; paint(); }
      if (act === 'list') go('');
      if (act === 'reload') { s.error = ''; go(''); }
      if (act === 'delete') remove();
      if (act === 'turn') { const row = s.sel && find('piece', s.sel.id); if (row) face(TURN[row.face || 'S'] || 'S'); }
      if (act === 'see') { s.view = 'model'; s.camera = s.sel.id; paint(); }
      if (act === 'prop-add') { s.set.props = [...s.set.props, { name: '', text: '' }]; paintInspector(); }
      if (act === 'prop-remove') { const i = Number(el.closest('[data-prop]').dataset.prop); s.set.props = s.set.props.filter((_, j) => j !== i); paintInspector(); changed({ plan: false }); }
      if (act === 'show-accepted') { s.showAccepted = !s.showAccepted; paintChecks(); }
      if (act === 'remove-set') { if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.classList.add('is-bad'); return; } void request('/api/canvas/sets/' + encodeURIComponent(s.set.id), undefined, 'DELETE').then(() => { toast(tr('removed')); go(''); }).catch(report); }
      if (act === 'shoot') void shoot([s.camera || s.set.cameras[0]?.id]);
      if (act === 'shoot-all') void shoot(s.set.cameras.map(c => c.id));
      if (act === 'open-canvas') { try { globalThis.localStorage?.setItem('awiw.director.canvas.v1', s.boardId); } catch { /* the canvas opens its last board */ } globalThis.location.hash = '#director/canvas'; }
      if (act === 'walk') void makeWalk(Number(el.dataset.from), Number(el.dataset.to));
      if (act === 'paint') void paintSpots([s.camera || s.set.hero]);
      if (act === 'paint-rest') void paintSpots(s.set.cameras.filter(c => c.id !== s.set.hero).map(c => c.id));
    }, options);
    host.addEventListener('submit', event => { const form = event.target.closest('[data-form="new"]'); if (!form) return; event.preventDefault(); const name = form.querySelector('[name="name"]').value.trim(); if (!name) return;
      void request('/api/canvas/sets', { name }).then(set => { s.adding = false; go(set.id); }).catch(report); }, options);
    host.addEventListener('input', event => { const input = event.target.closest('[data-inspector] input, [data-inspector] textarea'); if (input && input.type === 'number') edit(input); }, options);
    host.addEventListener('change', event => { const input = event.target.closest('[data-inspector] input, [data-inspector] select, [data-inspector] textarea'); if (input && input.type !== 'number') edit(input); else if (input) paintInspector(); }, options);
    host.addEventListener('change', event => { const name = event.target.name; if (name !== 'walk-from' && name !== 'walk-to') return; if (name === 'walk-from') s.walkFrom = Number(event.target.value); else s.walkTo = Number(event.target.value); paintModelPane(); }, options);
    host.addEventListener('input', event => { if (event.target.name !== 'cam-note') return; const camera = s.set?.cameras.find(c => c.id === s.camera); if (!camera) return; camera.note = event.target.value; changed({ plan: false }); }, options);
    host.addEventListener('pointerdown', startDrag, options);
    globalThis.addEventListener('pointermove', moveDrag, options);
    globalThis.addEventListener('pointerup', endDrag, options);
    globalThis.addEventListener('pointercancel', endDrag, options);
    globalThis.addEventListener('keydown', event => { if (!s.set || s.view !== 'plan' || event.target.closest?.('input,textarea,select')) return;
      if ((event.key === 'Delete' || event.key === 'Backspace') && s.sel) { event.preventDefault(); remove(); }
      if (event.key === 'Escape' && s.sel) { s.sel = null; paintPlan(); paintInspector(); }
      if ((event.key === 'r' || event.key === 'R') && s.sel?.kind === 'piece') { const row = find('piece', s.sel.id); if (row?.face) face(TURN[row.face]); } }, options);
    globalThis.addEventListener('hashchange', () => { if (String(globalThis.location.hash).startsWith('#director/sets')) void load(); }, options);
    s.loading = true; paint(); void load();
  }
  function unmount() { clearTimeout(saveTimer); clearTimeout(paintTimer); if (s.set && s.status === 'unsaved') void save(); ++epoch; controller?.abort(); controller = null; model?.dispose(); model = null; host = null; }
  return { mount, unmount };
}
