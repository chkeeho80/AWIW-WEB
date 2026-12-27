// The people of a Director canvas, in the app's own Characters (`characters(method, path, body)` is their owner, /api/mcp-characters):
// a name changed on a card is changed there too, and one that was only ever this canvas's goes with the canvas.
export function createCanvasCasting({ characters }) {
  const ready = () => { if (typeof characters !== 'function') throw new Error('Characters cannot be changed here.'); };
  return {
    async rename(characterId, name) { ready(); const called = String(name || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 160); if (called) await characters('POST', `/characters/${characterId}/update`, { name: called }); },
    // The person of a canvas that is gone goes to the Characters' trash, unless they were grown in the meantime.
    async retire(characterId, canvasId) { ready(); const held = await characters('GET', `/characters/${characterId}`);
      if (held?.character?.canvasId !== canvasId || held.character.deletedAt) return false;
      await characters('POST', `/characters/${characterId}/lifecycle`, { revision: held.revision, action: 'trash' }); return true; },
  };
}
