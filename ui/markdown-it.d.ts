// markdown-it ships no types, and prosemirror-markdown's types name it as a type. Only what the letter editor
// (screens/civitai-studio/editor/editor.ts) and prosemirror-markdown use.
declare module 'markdown-it' {
  interface MarkdownIt { validateLink(url: string): boolean; enable(rule: string | string[]): MarkdownIt; parse(src: string, env: object): unknown[] }
  function MarkdownIt(preset?: string, options?: object): MarkdownIt;
  export default MarkdownIt;
}
