// The floating side menu (ui/screens/side-menu): where it floats over the page, a screen keeps its words
// clear of it. One measure for every screen: how far into the element the menu's dock reaches (its right edge in the
// element's own CSS px, the large-screen page zoom taken out); 0 where the menu stands in its own column beside the page.

/** The page zoom an element is drawn at (1.5 on a 4K screen, public/ui-scale.js). */
export const zoomOf = (node: Element) => (node as Element & { currentCSSZoom?: number }).currentCSSZoom || 1;

export function sideMenuEdge(element: Element): number {
  const menu = element.ownerDocument.querySelector('#sidebar') as { edge?(): number } | null;
  return Math.max(0, ((menu?.edge?.() ?? 0) - element.getBoundingClientRect().left) / zoomOf(element));
}
