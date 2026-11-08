const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// AI authoring shows production receipts. The manual scene form keeps its own
// existing renderer and remains the sole editor for the same saved draft.
export function renderInfluencerAiWorkspace({tr,esc=escape}={}){
  return `<div class="aiic-workspace"><section class="aiic-materials"><p class="aiic-recovery" data-ai-recovery role="status" hidden></p><div data-ai-material-map></div><div class="aiic-status" data-ai-status role="status" aria-live="polite" hidden></div></section><aside class="aiic-inspector"><header><h2>${esc(tr('details'))}</h2></header><div data-ai-material-detail></div><p class="aiic-manual-hint">${esc(tr('manualHint'))}</p></aside></div>`;
}
