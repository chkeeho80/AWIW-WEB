import { logicalRect } from './ui-geometry.js';

// Both prompt fields describe the same image and share one user-selected height.
export function linkPromptHeights(container, { height, compactDefault = false, onResize = () => {} } = {}) {
  const fields = [...(container?.querySelectorAll('textarea') || [])];
  if (fields.length !== 2 || typeof ResizeObserver === 'undefined') return () => {};
  let disposed = false;
  const expected = new Map();
  let current = Math.max(80, Math.min(450, height || Math.max(...fields.map(field => logicalRect(field).height))));
  const apply = value => {
    current = Math.max(80, Math.min(450, Math.round(value)));
    for (const field of fields) { field.style.height = current + 'px'; expected.set(field, current); }
  };
  apply(current);
  // A short negative prompt starts as one line. A deliberate resize still
  // links both fields, and restoring a chosen height keeps that choice.
  if (compactDefault && !height) {
    const negative = fields[1];
    negative.style.height = '36px';
    const initial = Math.max(36, Math.min(current, negative.scrollHeight || 36));
    negative.style.height = initial + 'px';
    expected.set(negative, initial);
  }
  const observer = new ResizeObserver(entries => {
    if (disposed) return;
    const changed = entries.find(entry => Math.abs(logicalRect(entry.target).height - expected.get(entry.target)) >= 1);
    if (!changed) return;
    apply(logicalRect(changed.target).height);
    onResize(current);
  });
  for (const field of fields) observer.observe(field);
  return () => { disposed = true; observer.disconnect(); };
}
