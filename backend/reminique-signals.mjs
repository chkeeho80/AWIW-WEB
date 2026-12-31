const domains={
  video:['direction','duration','sound','pickedVideo'],image:['imageShape','pickedImage'],
  motion:['direction'],character:['hair'],music:['tempo'],voice:['medium'],
  canvas:['medium'],edit:['medium'],
};
/** Whether anything of this kind of work may be told, by what the person left out. */
export function allowsWorkSignal(kind,omitted) {
  return Object.hasOwn(domains,kind)&&!domains[kind].some(key=>omitted.has(key));
}
