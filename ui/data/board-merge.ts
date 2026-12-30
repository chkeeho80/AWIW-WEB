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
    else if (isRow(base[key]) && isRow(mine[key]) && isRow(theirs[key])) out[key] = mergeRow(base[key], mine[key], theirs[key]);
    // The cards of a group are a list of its own: two windows each put one into it.
    else if (key === 'nodeIds' && [base[key], mine[key], theirs[key]].every(Array.isArray)) out[key] = mergeList(base[key] as unknown[], mine[key] as unknown[], theirs[key] as unknown[]);
    else out[key] = mine[key];
  }
  return out;
}
function mergeList(base: unknown[], mine: unknown[], theirs: unknown[]): unknown[] {
  const rows = (list: unknown[]) => new Map(list.map(item => [nameOf(item), item])), was = rows(base), now = rows(mine), there = rows(theirs);
  // Taken away here or over there: gone. Changed here: with the change. Put down here: added.
  const kept = new Map<string, unknown>();
  for (const [name, item] of there) {
    const before = was.get(name), here = now.get(name);
    if (!was.has(name) || now.has(name)) kept.set(name, isRow(item) && isRow(before) && isRow(here) ? mergeRow(before, here, item) : item);
  }
  for (const [name, item] of now) if (!was.has(name) && !there.has(name)) kept.set(name, item);
  // The order is this window's when it was changed here (the cuts of a film), else the other's; what only one side has
  // stands behind what it stood behind there.
  const stood = (list: Map<string, unknown>) => [...list.keys()].filter(name => was.has(name) && now.has(name)), moved = !same(stood(was), stood(now));
  const lead = [...(moved ? now : there).keys()].filter(name => kept.has(name)), rest = [...(moved ? there : now).keys()], order = [...lead];
  rest.forEach((name, at) => {
    if (order.includes(name) || !kept.has(name)) return;
    let to = order.indexOf(rest.slice(0, at).reverse().find(one => order.includes(one)) ?? '') + 1;
    while (to && to < order.length && !rest.includes(order[to])) to += 1;
    order.splice(to, 0, name);
  });
  return order.map(name => kept.get(name));
}
export function mergeLayout<T extends Layout>(base: Layout, mine: Layout, theirs: T): T {
  const nodes = mergeList(base.nodes, mine.nodes, theirs.nodes);
  return { ...theirs, ...(base.name === mine.name ? {} : { name: mine.name }), nodes, wires: mergeList(base.wires, mine.wires, theirs.wires), groups: mergeList(base.groups, mine.groups, theirs.groups) };
}
