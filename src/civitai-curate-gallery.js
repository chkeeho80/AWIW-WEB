// The moving part of Curate: pictures hung in a row (walk), the same pictures
// stepped back onto one wall (wall), and the places standing side by side
// (street). Curate owns what is shown; this module only places and moves it.
export function createCurateGallery({ thumb = url => url, onWalk = () => {}, onPicture = () => {}, onStreet = () => {}, onPlace = () => {}, onNearEnd = () => {}, label = (en) => en } = {}) {
  let stage = null, strip, street, spacer, cap, count, glowA, glowB, controller, observer, raf = 0;
  let level = 'walk', about = false, images = [], places = [], setKey = '';
  let pos = 0, target = 0, spos = 0, starget = 0, wheelAt = 0, drag = null, dragged = false, centre = null, glowFor = '';
  const pics = new Map(), halls = new Map(), palettes = new Map();
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const size = () => ({ w: stage?.clientWidth || 1, h: stage?.clientHeight || 1 });
  const ratio = image => image.width > 0 && image.height > 0 ? image.width / image.height : 2 / 3;

  function palette(image) {
    if (palettes.has(image.id)) return palettes.get(image.id);
    const result = new Promise(resolve => {
      const source = thumb(image.previewUrl) || image.previewUrl; if (!source) { resolve([]); return; }
      const picture = new Image(); picture.decoding = 'async';
      picture.onerror = () => resolve([]);
      picture.onload = () => {
        try {
          const canvas = stage.ownerDocument.createElement('canvas'); canvas.width = canvas.height = 24;
          const context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(picture, 0, 0, 24, 24);
          const data = context.getImageData(0, 0, 24, 24).data, bins = new Map();
          for (let i = 0; i < data.length; i += 4) {
            const key = (data[i] >> 5) << 6 | (data[i + 1] >> 5) << 3 | data[i + 2] >> 5, bin = bins.get(key) || [0, 0, 0, 0];
            bin[0]++; bin[1] += data[i]; bin[2] += data[i + 1]; bin[3] += data[i + 2]; bins.set(key, bin);
          }
          resolve([...bins.values()].map(bin => {
            const r = bin[1] / bin[0], g = bin[2] / bin[0], b = bin[3] / bin[0];
            return { css: `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`, lum: r * .3 + g * .59 + b * .11, score: bin[0] * (.6 + (Math.max(r, g, b) - Math.min(r, g, b)) / 255 * 1.6) };
          }).sort((a, b) => b.score - a.score).slice(0, 4));
        } catch { resolve([]); }
      };
      picture.src = source;
    });
    while (palettes.size >= 400) palettes.delete(palettes.keys().next().value);
    palettes.set(image.id, result); return result;
  }
  function light(key, image) {
    if (!image || glowFor === key) return; glowFor = key;
    void palette(image).then(colors => {
      if (glowFor !== key || !stage) return;
      const bright = colors.filter(color => color.lum > 40), pick = bright.length ? bright : colors;
      if (pick[0]) glowA.style.setProperty('--cg-c', pick[0].css);
      if (pick[0]) glowB.style.setProperty('--cg-c', (pick[1] || pick[0]).css);
      if (level === 'street') return;
      [...cap.querySelectorAll('i')].forEach((dot, index) => { dot.style.background = colors[index]?.css || 'transparent'; dot.hidden = !colors[index]; });
    });
  }

  function attach(element) {
    detach(); stage = element; controller = new AbortController();
    const options = { signal: controller.signal };
    stage.innerHTML = '<div class="cg-glow cg-glow-a"></div><div class="cg-glow cg-glow-b"></div><div class="cg-street"></div><div class="cg-strip"><div class="cg-spacer"></div></div><div class="cg-floor"></div><div class="cg-cap"><strong></strong><small></small><span class="cg-dots"><i hidden></i><i hidden></i><i hidden></i><i hidden></i></span></div><div class="cg-count"></div>';
    [glowA, glowB] = stage.querySelectorAll('.cg-glow'); street = stage.querySelector('.cg-street'); strip = stage.querySelector('.cg-strip'); spacer = stage.querySelector('.cg-spacer'); cap = stage.querySelector('.cg-cap'); count = stage.querySelector('.cg-count');
    stage.addEventListener('wheel', event => {
      if (level === 'wall') return;
      const now = Date.now(); if (now - wheelAt < 170) return; wheelAt = now;
      step(event.deltaY > 0 || event.deltaX > 0 ? 1 : -1);
    }, { ...options, passive: true });
    strip.addEventListener('scroll', () => { if (level === 'wall' && strip.scrollTop + strip.clientHeight > strip.scrollHeight - 500) onNearEnd(); }, { ...options, passive: true });
    stage.addEventListener('pointerdown', event => { if (event.button !== 0) return; dragged = false; drag = { x: event.clientX, from: level === 'street' ? starget : target }; }, options);
    stage.ownerDocument.addEventListener('pointermove', event => {
      if (!drag || level === 'wall') return;
      const dx = event.clientX - drag.x; if (Math.abs(dx) < 8) return; dragged = true;
      const { w } = size();
      if (level === 'street') starget = clamp(drag.from - dx / (w * .34), 0, Math.max(0, places.length - 1));
      else target = clamp(drag.from - dx / (w * .3), 0, Math.max(0, images.length - 1));
      kick();
    }, options);
    stage.ownerDocument.addEventListener('pointerup', () => {
      if (!drag) return; drag = null; if (!dragged) return;
      target = Math.round(target); starget = Math.round(starget); kick(); announce();
      stage.ownerDocument.defaultView.setTimeout(() => { dragged = false; }, 0);
    }, options);
    stage.addEventListener('click', event => {
      if (dragged) return;
      const pic = event.target.closest('.cg-pic'), hall = event.target.closest('.cg-hall');
      if (pic) { const id = Number(pic.dataset.id), index = images.findIndex(image => image.id === id); onPicture(id, level === 'walk' && index === Math.round(target)); }
      else if (hall) { const index = places.findIndex(place => place.key === hall.dataset.key); onPlace(hall.dataset.key, index === Math.round(starget)); }
    }, options);
    const Observer = stage.ownerDocument.defaultView.ResizeObserver;
    if (Observer) { observer = new Observer(() => layout()); observer.observe(stage); }
  }
  function detach() {
    if (!stage) return;
    controller?.abort(); observer?.disconnect(); observer = null;
    if (raf) stage.ownerDocument.defaultView.cancelAnimationFrame(raf); raf = 0;
    pics.clear(); halls.clear(); stage = null; centre = null; glowFor = ''; drag = null;
  }
  function announce() {
    if (level === 'street') { const place = places[Math.round(starget)]; if (place) onStreet(place.key); return; }
    const image = images[Math.round(target)]; if (image) onWalk(image.id);
    if (images.length - Math.round(target) <= 4) onNearEnd();
  }
  function step(direction) {
    if (!stage || level === 'wall') return false;
    if (level === 'street') { const next = clamp(Math.round(starget) + direction, 0, Math.max(0, places.length - 1)); if (next === Math.round(starget)) return false; starget = next; }
    else { const next = clamp(Math.round(target) + direction, 0, Math.max(0, images.length - 1)); if (next === Math.round(target)) return false; target = next; }
    kick(); announce(); return true;
  }

  function reconcilePictures() {
    const wanted = new Set(images.map(image => image.id));
    for (const [id, element] of pics) if (!wanted.has(id)) { element.remove(); pics.delete(id); }
    for (const image of images) {
      if (pics.has(image.id)) continue;
      const element = stage.ownerDocument.createElement('button'), small = thumb(image.previewUrl) || image.previewUrl || '';
      element.type = 'button'; element.className = 'cg-pic'; element.dataset.id = String(image.id);
      element.setAttribute('aria-label', `${label('Picture by', '그림, 만든 이')} ${image.username || 'Civitai'}`);
      const picture = stage.ownerDocument.createElement('img'); picture.alt = ''; picture.decoding = 'async'; picture.draggable = false;
      if (small) picture.src = small;
      const reflection = stage.ownerDocument.createElement('span'); reflection.className = 'cg-refl';
      if (small) reflection.style.backgroundImage = `url("${small}")`;
      element.append(picture, reflection); strip.append(element); pics.set(image.id, element);
    }
  }
  function reconcilePlaces() {
    const wanted = new Set(places.map(place => place.key));
    for (const [key, element] of halls) if (!wanted.has(key)) { element.remove(); halls.delete(key); }
    for (const place of places) {
      let element = halls.get(place.key);
      if (!element) {
        element = stage.ownerDocument.createElement('button'); element.type = 'button'; element.className = 'cg-hall'; element.dataset.key = place.key;
        element.innerHTML = '<span class="cg-hall-grid"></span><strong></strong><small></small>';
        street.append(element); halls.set(place.key, element);
      }
      const signature = (place.thumbs || []).join('|');
      if (element.dataset.thumbs !== signature) {
        element.dataset.thumbs = signature;
        element.firstChild.innerHTML = Array.from({ length: 9 }, (_, index) => `<span>${place.thumbs?.[index] ? `<img src="${String(place.thumbs[index]).replace(/"/g, '&quot;')}" alt="" loading="lazy" decoding="async" draggable="false">` : ''}</span>`).join('');
      }
      const [title, sub] = [element.children[1], element.children[2]];
      if (title.textContent !== place.name) title.textContent = place.name;
      if (sub.textContent !== place.sub) sub.textContent = place.sub;
      element.classList.toggle('is-mine', Boolean(place.mine));
    }
  }

  function wallPlan(w, h) {
    const full = w * .88, gap = 14, rowHeight = clamp(h * .26, 150, 300), rows = []; let row = [], sum = 0;
    images.forEach((image, index) => { const r = ratio(image); row.push([index, r]); sum += r * rowHeight + gap; if (sum > full) { rows.push(row); row = []; sum = 0; } });
    if (row.length) rows.push(row);
    const plan = []; let y = 210;
    rows.forEach((items, n) => {
      const ratios = items.reduce((total, item) => total + item[1], 0), fitted = (full - gap * (items.length - 1)) / ratios;
      const height = n === rows.length - 1 ? Math.min(rowHeight * 1.15, fitted) : fitted, width = items.reduce((total, item) => total + item[1] * height, 0) + gap * (items.length - 1);
      let x = (w - width) / 2;
      for (const item of items) { const pw = item[1] * height; plan[item[0]] = { w: pw, h: height, x: x + pw / 2, y: y + height / 2 }; x += pw + gap; }
      y += height + gap;
    });
    return { plan, height: y + 130 };
  }
  function layout(offset = 0) {
    if (!stage) return;
    const { w, h } = size();
    if (level === 'street') {
      const hallWidth = clamp(w * .34, 300, 680), gridHeight = clamp(h * .44, 200, 520);
      places.forEach((place, index) => {
        const element = halls.get(place.key); if (!element) return;
        const d = index - spos, a = Math.abs(d), opacity = Math.max(0, 1 - Math.max(0, a - 1) * .45);
        element.style.width = hallWidth + 'px'; element.style.marginLeft = -hallWidth / 2 + 'px'; element.style.marginTop = -(gridHeight + 80) / 2 + 'px';
        element.firstChild.style.height = gridHeight + 'px';
        element.style.zIndex = String(100 - Math.round(a * 10)); element.style.opacity = String(opacity); element.style.visibility = opacity <= 0 ? 'hidden' : '';
        element.style.setProperty('--dim', a > .5 ? String(Math.min(.6, a * .28)) : '0');
        element.style.transform = `translate(${Math.sign(d) * (Math.min(a, 1) * w * .34 + Math.max(0, a - 1) * w * .2)}px,0) rotateY(${-clamp(d, -1.4, 1.4) * 30}deg) scale(${1 - Math.min(a, 1) * .24})`;
        element.classList.toggle('is-centre', Math.round(spos) === index); element.tabIndex = Math.round(spos) === index ? 0 : -1;
      });
      const at = clamp(Math.round(spos), 0, Math.max(0, places.length - 1)), place = places[at];
      count.textContent = places.length ? `${at + 1} / ${places.length}` : '';
      if (place?.light) light('place:' + place.key + ':' + place.light.id, place.light);
      return;
    }
    const tall = h * .74, widest = w * .56;
    const fit = image => { const r = ratio(image); let ph = tall, pw = ph * r; if (pw > widest) { pw = widest; ph = pw / r; } return [pw, ph]; };
    if (level === 'wall') {
      const { plan, height } = wallPlan(w, h);
      spacer.style.height = height + 'px';
      images.forEach((image, index) => {
        const element = pics.get(image.id), g = plan[index]; if (!element || !g) return;
        element.style.width = g.w + 'px'; element.style.height = g.h + 'px'; element.style.marginLeft = -g.w / 2 + 'px'; element.style.marginTop = -g.h / 2 + 'px';
        element.style.opacity = '1'; element.style.visibility = ''; element.style.zIndex = '1'; element.style.setProperty('--dim', '0'); element.tabIndex = 0;
        element.style.transform = `translate(${g.x - w / 2}px,${g.y - h * .46 + offset}px)`;
      });
      count.textContent = images.length ? String(images.length) : '';
      return;
    }
    spacer.style.height = '0px';
    const at = clamp(Math.round(pos), 0, Math.max(0, images.length - 1)), centreWidth = images[at] ? fit(images[at])[0] : 0;
    images.forEach((image, index) => {
      const element = pics.get(image.id); if (!element) return;
      const [pw, ph] = fit(image), d = index - pos, a = Math.abs(d), scale = 1 - Math.min(a, 1) * .42 - clamp(a - 1, 0, 3) * .06;
      const near = centreWidth / 2 + pw * .58 / 2 + w * .035, x = Math.sign(d) * (Math.min(a, 1) * near + Math.max(0, a - 1) * w * .13) + (about ? -w * .2 : 0);
      const opacity = about ? (a < .5 ? 1 : 0) : Math.max(0, 1 - Math.max(0, a - 1) * .4);
      element.style.width = pw + 'px'; element.style.height = ph + 'px'; element.style.marginLeft = -pw / 2 + 'px'; element.style.marginTop = -ph / 2 + 'px';
      element.style.zIndex = String(100 - Math.round(a * 10)); element.style.opacity = String(opacity); element.style.visibility = opacity <= 0 ? 'hidden' : '';
      element.style.setProperty('--dim', a > .5 ? String(Math.min(.6, a * .2)) : '0'); element.tabIndex = index === at ? 0 : -1;
      element.style.transform = `translate(${x}px,${offset}px) rotateY(${-clamp(d, -1.6, 1.6) * 22}deg) scale(${scale})`;
    });
    const image = images[at];
    count.textContent = images.length ? `${at + 1} / ${images.length}` : '';
    if (centre !== (image?.id ?? null)) {
      centre = image?.id ?? null;
      cap.firstChild.textContent = image?.username || (image ? 'Civitai' : '');
      cap.children[1].textContent = image ? [(image.createdAt || '').slice(0, 10), image.width > 0 && image.height > 0 ? `${image.width} × ${image.height}` : ''].filter(Boolean).join(' · ') : '';
      for (const dot of cap.querySelectorAll('i')) dot.hidden = true;
    }
    if (image) light('image:' + image.id, image);
  }
  // The large file replaces the small one only once the walk has come to rest.
  function sharpen() {
    if (level !== 'walk') return;
    const at = Math.round(pos);
    for (const index of [at, at + 1, at - 1]) {
      const image = images[index], element = image && pics.get(image.id), picture = element?.firstChild;
      if (!picture || element.dataset.full || !image.previewUrl) continue;
      element.dataset.full = '1';
      if (picture.getAttribute('src') === image.previewUrl) continue;
      // Load it aside first, so the small picture stays up until it is ready.
      const large = new Image(); large.decoding = 'async';
      // Decode it off the screen first: swapping in an undecoded large file makes the walk hitch.
      large.onload = () => { const swap = () => { if (picture.isConnected) picture.src = image.previewUrl; }; if (large.decode) large.decode().then(swap, swap); else swap(); };
      large.onerror = () => { delete element.dataset.full; };
      large.src = image.previewUrl;
    }
  }
  function kick() {
    if (!stage || raf) return;
    const view = stage.ownerDocument.defaultView;
    // The walk takes the same time whatever the screen's frame rate: on a large or slow
    // screen fewer frames are drawn, each one covers more ground.
    let last = 0;
    const frame = now => {
      raf = 0; if (!stage) return;
      const dt = last ? Math.min(100, Math.max(1, now - last)) : 16.7; last = now;
      const k = 1 - Math.exp(-dt / 96);
      const d = target - pos, e = starget - spos; let moving = false;
      if (Math.abs(d) > .002) { pos += d * k; moving = true; } else pos = target;
      if (Math.abs(e) > .002) { spos += e * k; moving = true; } else spos = starget;
      stage.classList.toggle('is-moving', moving); layout();
      if (moving) raf = view.requestAnimationFrame(frame); else sharpen();
    };
    raf = view.requestAnimationFrame(frame);
  }

  function sync(next) {
    if (!next.stage) { detach(); return; }
    if (next.stage !== stage) { attach(next.stage); level = ''; setKey = ''; }
    const previous = level, changedSet = next.setKey !== setKey;
    images = next.images || []; places = next.places || []; about = Boolean(next.about); setKey = next.setKey;
    reconcilePictures(); reconcilePlaces();
    const index = Math.max(0, images.findIndex(image => image.id === next.at));
    const placeIndex = Math.max(0, places.findIndex(place => place.key === next.streetAt));
    if (previous !== next.level) {
      // Leaving the wall: keep every picture where it is on screen while the
      // scrolled wall is put back to the top, then let it travel from there.
      if (previous === 'wall' && strip.scrollTop) { const scrolled = strip.scrollTop; stage.classList.add('is-moving'); layout(-scrolled); strip.scrollTop = 0; void stage.offsetWidth; }
      level = next.level; stage.dataset.level = level; stage.classList.remove('is-moving');
      if (level === 'walk') { pos = target = index; centre = null; }
      if (level === 'street') { spos = starget = placeIndex; glowFor = ''; }
      if (level === 'wall') { strip.scrollTop = 0; centre = null; }
    }
    stage.dataset.about = String(about);
    if (changedSet || !drag && Math.round(target) !== index) { target = index; if (changedSet || level !== 'walk') pos = index; }
    if (!drag && Math.round(starget) !== placeIndex) { starget = placeIndex; if (level !== 'street') spos = placeIndex; }
    layout(); kick();
    if (level === 'wall' && previous !== 'wall') {
      const element = images[index] && pics.get(images[index].id), view = stage.ownerDocument.defaultView;
      view.setTimeout(() => { if (stage && level === 'wall' && element?.isConnected) element.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 750);
    }
  }
  return { sync, step, detach };
}
