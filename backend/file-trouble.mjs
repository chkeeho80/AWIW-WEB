// What Windows says when a file cannot be used ("EPERM: operation not permitted, open 'C:\\...'") names folders of this PC and
// helps nobody. Here it becomes one plain sentence; the raw text belongs in the log.
const SAID = {
  gone: { status: 404, message: 'The file or folder is no longer there, or its drive is not connected.' },
  held: { status: 409, message: 'Another program is using this file. Close it there and try again.' },
  refused: { status: 503, message: 'Windows did not allow this file to be read or written. Another program may be using it, or the folder may be protected.' },
  full: { status: 507, message: 'The drive has no room left.' },
  exists: { status: 409, message: 'Something with this name is already there.' },
};
const KIND = { ENOENT: 'gone', ENOTDIR: 'gone', EBUSY: 'held', EPERM: 'refused', EACCES: 'refused', EROFS: 'refused', ENOSPC: 'full', EDQUOT: 'full', EEXIST: 'exists', ENOTEMPTY: 'exists' };
// The same causes as the Recycle Bin helper tells them: Windows' own numbers, and those of its file copying.
const NUMBER = { '80070002': 'gone', '80070003': 'gone', '80270023': 'gone', '80270025': 'gone', '80070020': 'held', '80070021': 'held', '80270027': 'held', '80070005': 'refused', '80270021': 'refused', '80070013': 'refused' };
const RAW = /^(E[A-Z]+): [^\n]*?, (?:access|copyfile|cp|fdatasync|fsync|ftruncate|link|lstat|mkdir|mkdtemp|open|opendir|read|readdir|readlink|realpath|rename|rm|rmdir|scandir|stat|symlink|truncate|unlink|utime|watch|write)\b/;

/** Status and sentence for an error of the file system, or null for any other error. @param {any} error */
export function fileTrouble(error) {
  const text = String(error?.message || '');
  return SAID[KIND[RAW.exec(text)?.[1]] || NUMBER[/^HRESULT: 0x([0-9A-F]{8})$/.exec(text)?.[1]]] || null;
}

/** The words to keep with a file, a job or a card that failed. @param {any} error */
export const troubleText = error => fileTrouble(error)?.message || String(error?.message || error || '');
