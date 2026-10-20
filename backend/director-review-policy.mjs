import { isDeepStrictEqual } from 'node:util';
import { directorGeneratedStorySourceCurrent, directorStoryFingerprint } from './director-story.mjs';
import { directorTimelineAuthorityDigest } from './director-plan.mjs';
import { directorStructuredPromptCurrent, directorTimelineCurrent } from './director-shot-contract.mjs';
import { directorCameraAuthorityCurrent } from './director-camera-authority.mjs';
import { directorNarrativeSourceContract, directorNarrativeSourceCues } from './director-narrative-source.mjs';
import { directorProductionSourceText } from './director-production-source.mjs';

const policy = (camera, reason) => ({ version: 1, camera, reason });
// This is deliberately conservative. A human camera request retains its full
// authority; a missed synonym cannot turn an edited/unknown receipt advisory.
const englishCamera = /\bcamera(?:work)?\b|\bcinematography\b|\b(?:zoom(?:s|ing)?|pan(?:s|ning)?|tilt(?:s|ing)?|tracking|orbit(?:s|ing)?|dolly|handheld|framing|viewpoint|static|fixed|locked[- ]off)\b|\b(?:close[- ]?up|wide[- ]angle|over[- ]shoulder|overhead|eye[- ]level|low[- ]angle|high[- ]angle|(?:wide|medium|long|tracking)\s+shot|(?:push|pull)[- ](?:in|out))\b/iu;
const koreanCamera = /카메라|촬영\s*(?:각도|시점|방향|구도)|프레이밍|화각|줌|패닝|틸트|트래킹|돌리|오비트|핸드\s*헬드|클로즈\s*업|클로즈업|(?:와이드|미디엄|롱|고정)\s*(?:샷|숏)|(?:하이|로우)\s*앵글|오버\s*숄더|오버\s*헤드|(?:^|[\s.,:;!?])팬(?:$|[\s.,:;!?])/u;
function humanCameraDirection(project) {
  const texts = [project?.idea, project?.script, project?.style,
    ...(project?.references || []).flatMap(reference => [reference?.label, reference?.description, reference?.notes]),
    ...(project?.comments || []).map(comment => comment?.text)];
  return texts.some(text => typeof text === 'string' && (englishCamera.test(text) || koreanCamera.test(text)));
}

// Callers pass a server-normalized project. Generated source, camera and timed
// receipts can only be preserved or minted by their respective server paths;
// this helper never creates authority from an inbound hash or quality result.
// Only camera preference fidelity can be advisory. Physical continuity, cast,
// props, required actions and endings retain their existing inspection gates.
export function directorCameraReviewPolicy(project, shot) {
  try {
    if (!project || !shot) return policy('required', 'unknown-source');
    // Expanded production detail still passes the same source checks below.
    // Its existence does not turn every automatic camera preference into a
    // human requirement. Plan and pixel reviews share this stable policy.
    if (humanCameraDirection(project)) return policy('required', 'human-camera-direction');
    const story = project.story;
    if (!directorGeneratedStorySourceCurrent(project, story)) return policy('required', 'story-source-unverified');
    if (story.pipeline !== 'narrative-first-v1' || story.status !== 'confirmed'
      || story.fingerprint !== directorStoryFingerprint(story)) return policy('required', 'story-source-changed');
    const plan = project.plan, saved = plan?.shots?.find(item => item.id === shot.id);
    if (!saved || plan.storyId !== story.id || plan.storyFingerprint !== story.fingerprint)
      return policy('required', 'plan-source-unverified');
    if (!directorStructuredPromptCurrent(shot) || !directorCameraAuthorityCurrent(project, shot)
      || !isDeepStrictEqual(saved.cameraAuthority, shot.cameraAuthority)) return policy('required', 'shot-source-unverified');
    if (!directorTimelineCurrent(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) })
      || !isDeepStrictEqual(saved.timelineProvenance, shot.timelineProvenance)) return policy('required', 'timeline-source-unverified');
    const event = story.beats?.find(item => item.id === shot.beatId);
    const original = story.storyboard?.generatedEvents?.find(item => item.id === shot.beatId);
    const range = story.storyboard?.sourceRanges?.find(item => item.eventId === shot.beatId && item.shotId === shot.id);
    if (!event || !original || !isDeepStrictEqual(event, original) || shot.action !== event.description
      || !range || !Number.isSafeInteger(range.startOffset) || !Number.isSafeInteger(range.endOffset)
      || range.startOffset < 0 || range.endOffset <= range.startOffset || range.endOffset > directorProductionSourceText(story).length
      || range.sourceText !== directorProductionSourceText(story).slice(range.startOffset, range.endOffset)) return policy('required', 'source-allocation-unverified');
    // Literal timed source cues, when present, must still belong to this exact
    // screenplay allocation. Non-English allocations stay conservative until
    // they have an equally explicit source compiler receipt.
    const source = directorNarrativeSourceContract(project, range);
    if (!source.actionOwned || source.actionText !== shot.action || !Array.isArray(shot.timeline?.sourceCues)
      || !isDeepStrictEqual(shot.timeline.sourceCues, directorNarrativeSourceCues(source))) return policy('required', 'timed-source-unverified');
    return policy('advisory', 'current-automatic-camera-preference');
  } catch {
    return policy('required', 'unknown-source');
  }
}
