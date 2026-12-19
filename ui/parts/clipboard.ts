// The one way screens copy text. Resolves true when the text is on the clipboard, false when the browser refused
// (no permission, the page not focused, an address that is not secure); the screen then says so, or selects the text
// for Ctrl+C. (Not `copyText`: parts/log-view/lines.ts already names the text a log view copies that way.)
export async function toClipboard(text: string) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { return false; }
}
