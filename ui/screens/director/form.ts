// Small things the fields of a card share.
/** A file as a person reads it: without its folders and its ending. */
export const fileStem = (name = '') => name.replaceAll('\\', '/').split('/').pop()!.replace(/\.(safetensors|gguf|ckpt|pt|pth|bin)$/i, '');
