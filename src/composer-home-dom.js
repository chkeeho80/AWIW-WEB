// Compare authored markup, not the src, preload and ready classes changed by
// media binding. Keep unchanged cards and their complete parent chain attached.
export function createComposerHomePainter() {
  const states = new WeakMap();
  const slotKey = node => node.classList[0] || node.nodeName;
  const rowKey = node => node.querySelector('[data-composer-recent-id]')?.dataset.composerRecentId;
  const signature = (row, live = false) => {
    const copy = row.cloneNode(true);
    for (const button of copy.querySelectorAll('button')) button.removeAttribute('disabled');
    if (live) {
      for (const thumb of copy.querySelectorAll('.composer-recent-thumbnail')) thumb.classList.remove('is-ready');
      for (const video of copy.querySelectorAll('[data-composer-recent-video]')) { video.removeAttribute('src'); video.setAttribute('preload', 'none'); }
    }
    return copy.outerHTML;
  };
  return function paintHome(root, html) {
    if (!root) return;
    const previous = states.get(root);
    if (previous?.html === html && root.querySelector('.composer-start-copy')) return;
    const parsed = root.ownerDocument.createElement('div'); parsed.innerHTML = html;
    const fresh = parsed.querySelector('.composer-start-copy'), current = root.querySelector('.composer-start-copy');
    const slots = new Map(), rows = new Map();
    for (const node of fresh?.children || []) slots.set(slotKey(node), node.outerHTML);
    for (const row of parsed.querySelectorAll('.composer-recent-grid > .composer-recent-item')) rows.set(rowKey(row), signature(row));
    if (!fresh || !current || !previous) root.innerHTML = html;
    else {
      const existing = new Map([...current.children].map(node => [slotKey(node), node]));
      let cursor = current.firstElementChild;
      for (const slot of [...fresh.children]) {
        const key = slotKey(slot), old = existing.get(key); let node = slot;
        if (old && previous.slots.get(key) === slot.outerHTML) node = old;
        else if (old && key === 'composer-start-content') {
          const grid = old.querySelector('.composer-recent-grid'), next = slot.querySelector('.composer-recent-grid');
          if (grid && next) {
            const cards = new Map([...grid.children].map(row => [rowKey(row), row]));
            let position = grid.firstElementChild;
            for (const row of [...next.children]) {
              const id = rowKey(row), prior = cards.get(id);
              // A receipt may have patched this one preview between renders.
              // Accept that exact authored result too, without decoding it again.
              const retained = prior && (previous.rows.get(id) === rows.get(id) || signature(prior, true) === rows.get(id)) ? prior : row;
              if (retained === prior) {
                const controls = retained.querySelectorAll('button'), freshControls = row.querySelectorAll('button');
                for (let i = 0; i < controls.length; i++) controls[i].disabled = freshControls[i].disabled;
              }
              if (retained !== position) grid.insertBefore(retained, position); else position = position.nextElementSibling;
              if (prior && prior !== retained) { if (position === prior) position = prior.nextElementSibling; prior.remove(); }
              cards.delete(id);
            }
            for (const row of cards.values()) row.remove();
            const heading = old.querySelector('.composer-recent > h3'), nextHeading = slot.querySelector('.composer-recent > h3');
            if (heading && nextHeading && heading.textContent !== nextHeading.textContent) heading.textContent = nextHeading.textContent;
            node = old;
          }
        }
        if (node !== cursor) current.insertBefore(node, cursor); else cursor = cursor.nextElementSibling;
        if (old && old !== node) { if (cursor === old) cursor = old.nextElementSibling; old.remove(); }
        existing.delete(key);
      }
      for (const node of existing.values()) node.remove();
    }
    states.set(root, {html, slots, rows});
  };
}
