// Two people on one canvas: what this window changed since it last agreed with the server is put on the canvas as the
// server has it now. Where both changed the same value, this window's stays: someone is typing it here.
type Row = Record<string, unknown>;
type Layout = { name?: string; nodes: unknown[]; wires: unknown[]; groups: unknown[] };

const same = (one: unknown, two: unknown) => JSON.stringify(one) === JSON.stringify(two);
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
/** By its own id, or as it is written (a wire has none). */
const nameOf = (item: unknown) => isRow(item) && typeof item.id === 'string' ? item.id : JSON.stringify(item);

function mergeRow(base: Row, mine: Row, theirs: Row): Row {
  const out = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (same(base[key], mine[key])) continue;
    if (!(key in mine)) delete out[key];
    else out[key] = isRow(base[key]) && isRow(mine[key]) && isRow(theirs[key]) ? mergeRow(base[key], mine[key], theirs[key]) : mine[key];
  }
  return out;
}
function mergeList(base: unknown[], mine: unknown[], theirs: unknown[]): unknown[] {
  const was = new Map(base.map(item => [nameOf(item), item])), now = new Map(mine.map(item => [nameOf(item), item])), there = new Set(theirs.map(nameOf));
  return [
    // Taken away here: gone. Changed here: with the change.
    ...theirs.filter(item => !was.has(nameOf(item)) || now.has(nameOf(item))).map(item => {
      const before = was.get(nameOf(item)), here = now.get(nameOf(item));
      return isRow(item) && isRow(before) && isRow(here) ? mergeRow(before, here, item) : item;
    }),
    // Put down here. (What was taken away over there stays away.)
    ...mine.filter(item => !was.has(nameOf(item)) && !there.has(nameOf(item))),
  ];
}
export function mergeLayout<T extends Layout>(base: Layout, mine: Layout, theirs: T): T {
  const nodes = mergeList(base.nodes, mine.nodes, theirs.nodes);
  return { ...theirs, ...(base.name === mine.name ? {} : { name: mine.name }), nodes, wires: mergeList(base.wires, mine.wires, theirs.wires), groups: mergeList(base.groups, mine.groups, theirs.groups) };
}
