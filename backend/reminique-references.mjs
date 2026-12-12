// A wire is evidence of a reference in the current plan, not proof that the
// picture appeared in a finished film. Never match on names or proximity.
export function filmImageReferences(boards, resolveMedia, pending) {
  const links = [];
  for (const board of boards) {
    const cards = new Map(board.nodes.map(node => [node.id, node]));
    const destinations = new Map();
    for (const { from, to } of board.wires || []) {
      const target = cards.get(to);
      if (!target || !['image', 'video'].includes(target.kind)) continue;
      if (!destinations.has(from)) destinations.set(from, []);
      destinations.get(from).push({ id: target.id, title: target.title, kind: target.kind,
        earlier: Boolean(board.results?.[to]?.earlier) });
    }
    for (const node of board.nodes) {
      const portrait = node.kind === 'character';
      // File-backed and generated results override a held Library picture.
      const item = !portrait && resolveMedia?.(board, node);
      const kept = item && !item.assetId && board.kept?.[item.key];
      const ids = resolveMedia && !portrait ? [item?.assetId || kept] : portrait ? (node.pictures || []).map(item => item.assetId)
        : node.kind === 'image' && !node.fileId && board.results?.[node.id]?.status !== 'done' ? [node.assetId] : [];
      const meta = { owner:board.id, anchor:node.id, title:board.name, label:node.title,
        connections:destinations.get(node.id) || [], at:board.updatedAt || board.createdAt || '' };
      if (pending && !kept && item?.promptId && Number.isSafeInteger(item.index)) {
        pending.push({ env:board.environmentId, prompt:item.promptId, index:item.index,
          link:{ ...meta, kind:board.results?.[node.id]?.earlier ? 'earlier' : 'made' } });
      }
      const kind = portrait ? 'portrait' : kept ? 'kept' : item?.kind === 'audio' ? 'sound' : item?.kind === 'video' ? 'video' : 'picture';
      for (const asset of new Set(ids.filter(Boolean))) links.push({ ...meta, asset, kind });
    }
  }
  return links;
}
