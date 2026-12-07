// Results from other works are listed in Create's left list only while their file is still in the Library.
// A ComfyUI result address cannot tell: it keeps answering from AWIW's download copy after the asset was
// deleted. So the Library is asked for the saved file by its folder and name.
export function libraryHasResult(fetcher, file) {
  if (!file?.filename || (file.type && file.type !== 'output')) return Promise.resolve(false);
  const query = new URLSearchParams({ limit: '20', productionScope: 'all', q: file.filename.replace(/\.[^./\\]+$/, '') });
  if (file.subfolder) query.set('folder', file.subfolder);
  return Promise.resolve().then(() => fetcher('/api/gallery/images?' + query))
    .then(response => response?.ok ? response.json() : null)
    .then(data => (data?.items || []).some(item => item.file === file.filename), () => false);
}
