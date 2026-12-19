// Build text-only controls in the document that owns the panel (including embedded editors).
export function element<K extends keyof HTMLElementTagNameMap>(
  parent: Element, tag: K, text: string | number = '', className = '',
): HTMLElementTagNameMap[K] {
  const node = parent.ownerDocument.createElement(tag);
  if (className) node.className = className;
  if (text || text === 0) node.textContent = String(text);
  parent.append(node);
  return node;
}

export function button(parent: Element, text: string, click: HTMLButtonElement['onclick'], className = '') {
  const node = element(parent, 'button', text, className);
  node.type = 'button';
  node.onclick = click;
  return node;
}
