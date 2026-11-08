/** Missing previews remain references to the original file. Never delete or
 * rewrite an asset merely because the browser could not load it. */
export function setStudioImageAvailability(image,{available=false,label='Original image unavailable'}={}){
  if(image?.tagName!=='IMG'||!/^\/api\/gallery\/images\/[A-Za-z0-9_-]+\/(?:file|thumbnail)$/.test(image.getAttribute('src')||'')||image.closest('.studio-rich-editor'))return false;
  const parent=image.parentElement;if(!parent)return false;
  const existing=[...parent.children].find(node=>node.dataset.studioUnavailable===image.getAttribute('src'));
  image.hidden=!available;
  if(available){existing?.remove();parent.classList.remove('studio-image-unavailable');return true;}
  if(existing)return true;
  const element=image.ownerDocument.createElement('span');element.className='studio-unavailable-image';element.dataset.studioUnavailable=image.getAttribute('src');element.setAttribute('role','status');element.setAttribute('title',label);
  const icon=image.ownerDocument.createElement('img');icon.className='icon';icon.src='/public/icons/image.svg';icon.alt='';const text=image.ownerDocument.createElement('span');text.textContent=label;element.append(icon,text);parent.classList.add('studio-image-unavailable');image.insertAdjacentElement('afterend',element);return true;
}
