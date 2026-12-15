// The picture inspector can also open outside the memory workspace.
// Keep the image workspace lazy and never put draft data in the route.
let openComposer;

export function bindReminiqueComposer(open) {
  openComposer=open;
}

export function openRecommendedPair(value) {
  return openComposer?.(value) ?? false;
}
