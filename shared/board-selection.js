// Director reads the selected board on entry. Let the caller prevent navigation on storage failure.
/** @param {string} id */
export function selectBoard(id) {
  localStorage.setItem('awiw.director.canvas.v1', id);
}
