// Test transport construction only: role selection is explicitly supplied by
// the fixture. Source offsets here are not sent to the inference API.
export function directorSourceRoleCueReply(sourceAction, cue, parts) {
  const firstPart = { role: parts[0].role, evidence: parts[0].evidence };
  if (parts.length === 1) return firstPart;
  return { firstPart, followingParts: parts.slice(1).map(part => {
    const suffix = sourceAction.slice(part.startOffset, cue.endOffset);
    let startAnchor = '';
    for (const character of suffix) {
      startAnchor += character;
      if (startAnchor.length > 100) throw new Error('Fixture needs a unique anchor within 100 characters.');
      const start = cue.text.indexOf(startAnchor);
      if (start === part.startOffset - cue.startOffset && cue.text.indexOf(startAnchor, start + 1) < 0)
        return { startAnchor, role: part.role, evidence: part.evidence };
    }
    throw new Error('Fixture boundary has no unique exact textual anchor.');
  }) };
}
