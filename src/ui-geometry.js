import {readUiScale} from '../shared/ui-rect.js';
export {readUiScale, logicalRect} from '../shared/ui-rect.js';

// The zoom of the whole page (1, 1.25 or 1.5), for boxes measured anywhere in it.
export function pageZoom(view=globalThis) {
  return readUiScale(view);
}
