// Keep internal media identities in data attributes and saved receipts. A
// generated UUID is useful for reconciliation, not as the name of a take.
export function readableTakeLabel(value, fallback) {
  const label=typeof value==='string'?value.trim():'';
  return label&&!/^(?:(?:image|video|take|job|request|result)[_:-])?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(label)
    ?label:String(fallback||'');
}
