import { logicalRect } from './ui-geometry.js';

// Both prompt fields describe the same image and share one user-selected height.
export function linkPromptHeights(container, { height, onResize = () => {} } = {}) {
  const fields = [...(container?.querySelectorAll('textarea') || [])];
  if (fields.length !== 2 || typeof ResizeObserver === 'undefined') return () => {};
  let disposed = false;
  let current = Math.max(80, Math.min(450, height || Math.max(...fields.map(field => logicalRect(field).height))));
  const apply = value => {
    current = Math.max(80, Math.min(450, Math.round(value)));
    for (const field of fields) field.style.height = current + 'px';
  };
  apply(current);
  const observer = new ResizeObserver(entries => {
    if (disposed) return;
    const changed = entries.find(entry => Math.abs(logicalRect(entry.target).height - current) >= 1);
    if (!changed) return;
    apply(logicalRect(changed.target).height);
    onResize(current);
  });
  for (const field of fields) observer.observe(field);
  return () => { disposed = true; observer.disconnect(); };
}
