/** One active instance per library route. Removing it releases the screen's resources. */
export function libraryScreen<T extends HTMLElement & {context:unknown}>(Screen:new()=>T){
  let current:T|undefined;
  function unmount(){
    current?.remove();
    current=undefined;
  }
  function mount(root:HTMLElement,context:T['context']){
    unmount();
    current=new Screen();
    current.context=context;
    root.replaceChildren(current);
  }
  return {mount,unmount};
}
