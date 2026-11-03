// Keep feature reads and lazy workspace imports on the same accessible brand
// loading treatment. Contexts can size the container without copying the mark.
export function createWorkspaceLoading({document=globalThis.document,label='',className=''}={}) {
  const box=document.createElement('div');
  box.className=['workspace-loading',className].filter(Boolean).join(' ');
  box.setAttribute('role','status');box.setAttribute('aria-live','polite');
  const mark=document.createElement('span');mark.className='workspace-loading-mark';mark.setAttribute('aria-hidden','true');
  for(const [theme,file] of [['light','awiw-compact.png'],['dark','awiw-compact-light.png']]) {
    const image=document.createElement('img');image.className='workspace-loading-logo brand-'+theme;
    image.src='/public/brand/'+file;image.alt='';image.width=131;image.height=107;image.draggable=false;mark.append(image);
  }
  const dots=document.createElement('span');dots.className='workspace-loading-dots';dots.setAttribute('aria-hidden','true');
  for(let index=0;index<3;index++)dots.append(document.createElement('i'));
  const message=document.createElement('p');message.textContent=label;box.append(mark,dots,message);
  return box;
}
