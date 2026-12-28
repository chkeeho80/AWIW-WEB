// Which Python parts a pack asks for are not there yet. Most packs ask only for what is already installed; then nothing
// has to be copied or installed at all, and when something is missing it can be said by name.
import { execFile } from 'node:child_process';

const SCRIPT = `
import json, re, sys
from importlib import metadata
from pip._vendor.packaging.requirements import Requirement
def lacking(req, extra=None):
    if req.marker and not req.marker.evaluate({"extra": extra or ""}): return False
    try: here = metadata.distribution(req.name)
    except metadata.PackageNotFoundError: return True
    if req.specifier and not req.specifier.contains(here.version, prereleases=True): return True
    for wanted in req.extras:
        for text in here.requires or []:
            if "extra" in text and lacking(Requirement(text), wanted): return True
    return False
out = []
for line in json.load(sys.stdin):
    text = re.split(r"(?:^|\\s)#", line)[0].split(" --")[0].strip().rstrip("\\\\").strip()
    if not text or text.startswith("-r") or text.startswith("-c") or text.startswith("--"): continue
    try: missing = lacking(Requirement(text))
    except Exception: missing = True
    if missing: out.append(text)
print(json.dumps(out))
`;
/** The requirement lines that are not met in this Python, or null when that could not be asked. */
export function unmetParts(python, lines) {
  if (!lines.length) return Promise.resolve([]);
  return new Promise(done => {
    let child;
    // A Python that cannot even be started answers like one that could not be asked.
    try { child = execFile(python, ['-I', '-c', SCRIPT], { timeout: 30_000, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      try { const value = error ? null : JSON.parse(stdout); done(Array.isArray(value) ? value : null); } catch { done(null); }
    }); } catch { done(null); return; }
    child.stdin?.on('error', () => {});
    child.stdin?.end(JSON.stringify(lines));
  });
}

/** The dependencies a pyproject.toml's [project] table names. */
export function projectParts(text) {
  const table = /^\s*\[project\]\s*$([\s\S]*?)(?=^\s*\[[^\]\n]+\]\s*$|(?![\s\S]))/m.exec(text)?.[1] || '';
  const list = /^\s*dependencies\s*=\s*\[([\s\S]*?)\]\s*$/m.exec(table)?.[1] || '';
  return [...list.replace(/^\s*#.*$/gm, '').matchAll(/"([^"\n]+)"|'([^'\n]+)'/g)].map(match => match[1] ?? match[2]);
}
/** What a maker's pyproject.toml says of a pack. */
export function projectFacts(text) {
  const table = name => new RegExp(`^\\s*\\[${name.replace(/\./g, '\\.')}\\]\\s*$([\\s\\S]*?)(?=^\\s*\\[[^\\]\\n]+\\]\\s*$|(?![\\s\\S]))`, 'm').exec(text)?.[1] || '';
  const word = (part, key) => new RegExp(`^\\s*["']?${key}["']?\\s*=\\s*(?:"((?:[^"\\\\\\n]|\\\\.)*)"|'([^'\\n]*)')`, 'mi').exec(part)?.slice(1).find(value => value !== undefined)?.replace(/\\(["\\])/g, '$1').trim() || '';
  const project = table('project'), comfy = table('tool.comfy'), links = table('project.urls');
  return { id: word(project, 'name'), version: word(project, 'version'), description: word(project, 'description').slice(0, 600), title: word(comfy, 'DisplayName').slice(0, 160), maker: word(comfy, 'PublisherId').slice(0, 120), repository: word(links, 'Repository') || word(links, 'Homepage') };
}
