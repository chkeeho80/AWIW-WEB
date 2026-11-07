// Keep native validation and the existing input listeners when direction moves
// beside the stage. Inspector settings and the prompt share one real form.
export function placeImagePromptDock(host) {
  const form=host?.querySelector('#ci-generation-form'),dock=host?.querySelector('[data-ci-prompt-dock]');
  if(!form||!dock)return;
  const prompt=form.querySelector('.ci-prompts');
  if(!prompt)return;
  const options=form.querySelector('[data-ci-prompt-options]');
  const negative=prompt.querySelector('.ci-negative')?.closest('label');
  const cleanup=prompt.querySelector('.ci-prompt-tools');
  if(options){if(negative)options.append(negative);if(cleanup)options.append(cleanup);}
  const remix=prompt.querySelector('[data-ci-remix]'),overlay=host.querySelector('[data-ci-remix-overlay]');
  if(remix&&overlay)overlay.replaceChildren(remix);
  const fields=host.ownerDocument.createElement('fieldset');fields.className='ci-prompt-fields';
  fields.disabled=Boolean(form.querySelector('fieldset')?.disabled);fields.append(prompt);
  for(const control of fields.querySelectorAll('input,textarea,select,button'))control.setAttribute('form',form.id);
  dock.replaceChildren(fields);
}
