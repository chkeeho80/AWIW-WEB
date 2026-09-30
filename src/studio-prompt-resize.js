// Both prompt fields describe the same image and share one user-selected height.
export function linkPromptHeights(container, { height, onResize = () => {} } = {}) {
  const fields = [...(container?.querySelectorAll('textarea') || [])];
  if (fields.length !== 2 || typeof ResizeObserver === 'undefined') return () => {};
  let current = Math.max(80, Math.min(450, height || Math.max(...fields.map(field => field.getBoundingClientRect().height))));
  const apply = value => {
    current = Math.max(80, Math.min(450, Math.round(value)));
    for (const field of fields) field.style.height = current + 'px';
  };
  apply(current);
  const observer = new ResizeObserver(entries => {
    const changed = entries.find(entry => Math.abs(entry.target.getBoundingClientRect().height - current) >= 1);
    if (!changed) return;
    apply(changed.target.getBoundingClientRect().height);
    onResize(current);
  });
  for (const field of fields) observer.observe(field);
  return () => observer.disconnect();
}
