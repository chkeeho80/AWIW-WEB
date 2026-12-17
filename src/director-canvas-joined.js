// What a joined film was made from, written down with the film: each video it joined, in its order, with the made video that card
// showed (its key) and the part of it the film used (frames left out at its start, seconds kept). The joining card's edit panel holds
// the cards wired in now against it: "Join again" is marked only when the film would come out different — another order, another
// cut, another take of a cut, another start or end — and not because something was moved and moved back.
export const joinedFrom = rows => rows.map(row => [String(row.id || ''), String(row.key || ''), Number.isInteger(row.skip) ? row.skip : null, Number(row.keep) > 0 ? Number(row.keep) : 0]);
// (A film joined before this was written down, and a card not joined yet, are not marked.)
export const joinStale = (result, rows) => result?.status === 'done' && Array.isArray(result.joined) ? JSON.stringify(joinedFrom(rows)) !== JSON.stringify(result.joined) : false;
