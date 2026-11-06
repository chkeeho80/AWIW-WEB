// The generation form owns every input even when its prompt fieldset is shown
// beside the preview. Keep the original controls and their listeners attached.
export function placeVideoPromptDock(host) {
  const form = host?.querySelector('#cv-form');
  const dock = host?.querySelector('[data-cv-prompt-dock]');
  if (!form || !dock) return;
  const fields = form.querySelector('[data-cv-prompt-fields]');
  if (!fields) { dock.replaceChildren(); return; }
  for (const control of fields.querySelectorAll('input,textarea,select,button')) {
    control.setAttribute('form', form.id);
  }
  dock.replaceChildren(fields);
}
