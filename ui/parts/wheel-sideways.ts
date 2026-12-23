// A row that runs off to the side is turned with an ordinary mouse wheel. A sideways swipe scrolls by itself.
export function wheelSideways(event: WheelEvent) {
  const row = event.currentTarget as HTMLElement;
  if (event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX) || row.scrollWidth <= row.clientWidth) return;
  event.preventDefault();
  row.scrollLeft += event.deltaY;
}
