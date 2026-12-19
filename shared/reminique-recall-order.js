// Order already eligible memories. Ranking never grants access to a memory.
export const isResting = row => row.recall?.level === 'faint' || row.recall?.level === 'rest';
export const firstRecalled = (a, b) =>
  (b.recall?.rank ?? 1000) - (a.recall?.rank ?? 1000) ||
  (b.recall?.lastAt ?? b.at) - (a.recall?.lastAt ?? a.at);
