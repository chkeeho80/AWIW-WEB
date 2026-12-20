// The floating side menu (src/sidebar-island.css "whole page"): where it floats over the page, a screen keeps its words
// clear of it. One measure for every screen: how far into the element the menu's dock reaches (its right edge in the
// element's own CSS px, the large-screen page zoom taken out); 0 where the menu stands in its own column beside the page.

/** The page zoom an element is drawn at (1.5 on a 4K screen, src/ui-scale.css). */
export const zoomOf = (node: Element) => (node as Element & { currentCSSZoom?: number }).currentCSSZoom || 1;

export function sideMenuEdge(element: Element): number {
  const dock = element.ownerDocument.querySelector('#sidebar .sidebar-dock');
  if (!dock) return 0;
  const a = dock.getBoundingClientRect(), b = element.getBoundingClientRect();
  return a.width ? Math.max(0, (a.right - b.left) / zoomOf(element)) : 0;
}
