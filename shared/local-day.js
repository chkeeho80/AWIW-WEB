// Keep existing local day identifiers for stored choices and daily votes.
// UTC dates would move observations across midnight on the user's clock.
export const localDay = at => new Date(at).toDateString();

// Calendar keys are also used for date inputs, journals and output folders.
export function localDateKey(at) {
  const d = new Date(at);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
