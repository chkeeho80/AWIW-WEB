// Results from other works are listed in Create's left list only while their file is still in the Library.
// A ComfyUI result address cannot tell: it keeps answering from AWIW's download copy after the asset was
// deleted. So the Library is asked for the saved file.
//
// Checks asked in the same moment go out together as one indexed lookup of the built-in ComfyUI output
// files. Only a file that lookup does not find (another ComfyUI's output, or one that is really gone) is
// searched for by its folder and name, as before.
const batches = new WeakMap();

function searchLibrary(fetcher, file) {
  const query = new URLSearchParams({ limit: '20', productionScope: 'all', q: file.filename.replace(/\.[^./\\]+$/, '') });
  if (file.subfolder) query.set('folder', file.subfolder);
  return Promise.resolve().then(() => fetcher('/api/gallery/images?' + query))
    .then(response => response?.ok ? response.json() : null)
    .then(data => (data?.items || []).some(item => item.file === file.filename), () => false);
}

function lookUp(fetcher, rows) {
  const query = new URLSearchParams();
  for (const { file } of rows) query.append('f', (file.subfolder ? file.subfolder.replace(/\\/g, '/') + '/' : '') + file.filename);
  return Promise.resolve().then(() => fetcher('/api/gallery/results-present?' + query))
    .then(response => response?.ok ? response.json() : null, () => null)
    .then(data => {
      const present = Array.isArray(data?.present) ? data.present : [];
      for (const [at, row] of rows.entries()) {
        if (present[at] === true) row.resolve(true);
        else searchLibrary(fetcher, row.file).then(row.resolve);
      }
    });
}

export function libraryHasResult(fetcher, file) {
  if (!file?.filename || (file.type && file.type !== 'output')) return Promise.resolve(false);
  return new Promise(resolve => {
    let rows = batches.get(fetcher);
    if (!rows) {
      rows = [];batches.set(fetcher, rows);
      queueMicrotask(() => {
        batches.delete(fetcher);
        for (let at = 0; at < rows.length; at += 48) void lookUp(fetcher, rows.slice(at, at + 48));
      });
    }
    rows.push({ file, resolve });
  });
}
