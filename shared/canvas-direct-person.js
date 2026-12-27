// A person made on a canvas card: what is asked for a face and for a body. (No clothes in either: whatever is seen of them would be worn
// in every scene whose words do not say otherwise.)
export const FACES = 4, FACE_SIZE = Object.freeze({ width: 832, height: 1216 });
/** Every picture a kept character can have (its seven identity views, the two body views, and the old three-quarter ones), the first being the one shown. */
export const CHARACTER_VIEWS = Object.freeze(['portrait', 'smile', 'talking', 'seated', 'hands', 'front', 'profileLeft', 'profileRight', 'back', 'fullbody', 'fullbodyBack', 'shirtlessFront', 'shirtlessBack', 'swimFront', 'swimBack', 'bodyFront', 'bodyBack', 'left', 'right']);
export const BUILDS = Object.freeze(['slim', 'athletic', 'muscular', 'broad']);
const FACE = 'A front-facing close-up of the face, from the top of the head to just below the collarbones, the whole hair and both ears in view, a relaxed expression that suits this person, the mouth closed, looking straight at the camera, bare shoulders with no clothing and no jewelry, a plain light grey background, soft even daylight, a photo.';
const BUILD = { slim: 'a thin, slender build with narrow shoulders, a flat chest, thin arms and a flat, smooth stomach with no muscle showing', athletic: 'a fit, athletic build with a firm chest and softly defined abs', muscular: 'a heavily muscular build with a big chest, broad shoulders, thick arms and defined abs', broad: 'a broad, solid build with wide shoulders, a thick chest and a full waist' };
/** The two of a kept character's pictures that go into a scene: the face, and the bare upper body when there is one. */
export function faceAndBody(pictures = []) { const of = view => pictures.find(row => row.view === view), face = of('portrait') || of('front'); return { face, body: [of('front'), of('shirtlessFront')].find(row => row && row !== face) }; }
/** What sets the faces to choose from apart, one each: without it the four come out as nearly the same person. (The card says so.) */
const APART = ['a long, slim face with narrow, sharp eyes', 'an oval face with large, gentle eyes', 'a broad jaw, straight thick brows and deep-set eyes', 'a soft, youthful face with a small chin and full lips'];
export const faceWords = (text, at = 0) => `${text.trim()}\n\nAs far as that leaves it open: ${APART[at % APART.length]}.\n\n${FACE}`;
export const bodyWords = build => `The same person as in the picture, with exactly the same face and hair, seen from the front from the top of the head to the waist, shoulders square to the camera, arms relaxed at the sides, ${BUILD[build]}, bare upper body with no clothing and no jewelry, a plain light grey background, soft even daylight, a photo.`;
