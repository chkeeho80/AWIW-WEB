// Presets of the Director canvas. A preset is a way of working, not a separate
// screen: the person says what they want made, and the AI asked in place lays
// the whole work out on the canvas by the preset's method — once. From then on
// it is an ordinary canvas: every card can be changed by hand or by asking.
//
// The Film preset is written from what went wrong when shots were planned one
// by one: each was made from "the place + the person this shot is about", so a
// woman standing at a bus stop was simply gone in the next shot of that stop.
// A film is directed the other way round: first what is true in a scene (who
// is there, where, holding what), then shots that each begin where the one
// before ended — and the plan is read once more, as a viewer, before anything
// is made.
const RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];

// What holds for a film from its first card to its last, said again whenever work on it goes on.
const FILM_RULES = [
  'A scene is one place and one unbroken stretch of time. What is true in a scene — who is there (also the people a shot is not about), where each one stands (left or right of the frame, near or far), what each wears and holds, how wet or tired they are — holds in every shot of it, and changes only by something a shot SHOWS happening.',
  'A person comes in or goes out inside a shot, where the others can be seen too — never between two shots. A wide view of a place shows everyone who is there. A close view of one person says where the others are (out of frame to the left; a shoulder at the right edge of the frame). What a person holds stays in the same hand until a shot shows it change. The camera stays on one side of the people within a scene: who is on the left stays on the left.',
  'Pictures are a chain. The first picture of a scene is its opening wide view with everyone who is there, each at their place. Every later shot picture is made from the picture of the shot before it (that card is the first in its "from"), so the people, their places, clothes and things are carried over, and its words say only: the new framing and camera side, who is visible and where, what has changed since the picture before (what the shot before did, or who has just come in), and that everything else stays exactly as it is.',
  'A picture card changes ONE picture and takes from ONE more picture or character: "from" is [the picture to change, one character or picture to take from, the Look card]. So a person is put into a picture one at a time: a first card puts in the first person, the next card — made from that one — adds the second ("add …; the woman and the place stay exactly as they are").',
  'A video is made from [its shot picture, the characters visible in it, the voice card of the one who speaks], "start": true. Its words, in English: what happens from that first picture to the END of the shot — one action, and what the camera does — and the end is the state the next shot\'s picture shows; then the line as: She says in Korean: "…" — or: Nobody speaks. — then the sounds of the place in a few words.',
  'When what was made differs from the plan, the film follows what was made. If a video ends in another state than the next shot\'s picture shows (someone stands who sits in the picture; another background; a thing in another hand), fix it before going on: make the video again, or — when the video is good — make the NEXT picture again from that video\'s last moment: cut the wire from the picture it was made from, wire the video into that picture card, rewrite its words ("the same moment, …"), and redo it. A picture or video that was made from something since replaced is stale: make it again from what is there now. The same holds when a shot is made to start from the video before it instead of from its own picture.',
  'Speech. At most ONE person speaks in a video. A line takes about one second for every 3.5 Korean syllables or 2.5 English words; its video is the line\'s length plus 2 to 3 seconds, at least 4 — never longer, because a video much longer than its line gets filled with speech nobody wrote. A shot without a line is 4 to 6 seconds.',
].join('\n');

const film = {
  options(value = {}) { const seconds = Number(value.seconds); return { seconds: [30, 60, 120].includes(seconds) ? seconds : 60, ratio: RATIOS.includes(value.ratio) ? value.ratio : '16:9' }; },
  method({ seconds, ratio }) { const shots = seconds <= 30 ? '5 to 6' : seconds <= 60 ? '9 to 11' : '16 to 20';
    return [
      `PRESET — A SHORT FILM. The request below is a story idea, not an instruction about cards. You are its director. Lay the whole film out on the canvas so that it is made step by step, each shot from the one before it: about ${seconds} seconds long, every picture and video in ratio ${ratio}.`,
      `Think it through before you write: a beginning, a turn and an end that can be followed without narration; ${shots} shots; one to three places and one to three people — every further face or place is a risk to keeping them alike. One thing happens in a shot.`,
      'Then direct it, scene by scene and shot by shot. For every scene: the facts that hold in all its shots. For every shot: the framing; who is visible and where; the one thing that happens; the line, if any; the state at its END; and why the film cuts to the next shot and how the next one begins from that end (the same moment from another side — a little later — a new place).',
      'The rules of this film:', FILM_RULES,
      'The cards, in this order (columns from left to right):',
      '1. A text card titled with the film\'s title: the story in three to six sentences, in the person\'s language. Wire it into nothing.',
      '2. For each scene one text card of direction notes, titled "S<scene>" plus the words for "direction notes" in the person\'s language, written in the person\'s language, wired into nothing. It is what you and the person go by from here on. First the facts of the scene — who is there, where, wearing, holding. Then one line for each shot: its name, [framing], who is visible and where, what happens, the line; "→ end:" the state it ends in; "→ next:" how the next shot begins from it and why the film cuts there.',
      '3. A text card "Look" (title in the person\'s language): one paragraph of plain English — the kind of film, lens and film feel, light, colours, time and weather. Wire it into EVERY place picture and shot picture, never into a video.',
      '4. The people. Use a listed character when one clearly is this person; otherwise add a new character (with "wear": what they wear in this film, head to toe). For each person who speaks, one audio card, mode "voice", titled with their name and "voice" in the person\'s language, with a fitting recorded voiceId and as prompt one short line they would say, in the spoken language.',
      '5. The places. One image card for each place, titled with the place: the empty place without people, a wide establishing view; from [the Look card].',
      '6. The shots, in story order — for each an image card (its first picture) and a video card, both titled "S<scene>-<shot>" plus two or three words, made as the rules above say: the scene\'s first picture from [the place picture, the first person, Look] (and a further card for each further person who is there), every later picture from [the picture of the shot before it, the one person whose face matters most in it, Look], each video from [its picture, the people visible, the speaker\'s voice card].',
      '7. One video card with "mode":"join", titled with the film\'s title, from all the shot videos in story order. Add a music card (audio, mode "music", at least as long as the film) to its "from" only when the story or the person asks for music.',
      '8. Groups: the cards of each scene together (its notes, pictures and videos), named after the scene; the people with their voices; the places.',
      '"make" now holds only the first round — the new characters (their faces are then made for the person to choose) and the place pictures — with "watch": true, so that you look at the place pictures. Nothing else yet: no shot picture before the faces are chosen and the place is looked at, and no video.',
      '"say": four or five short sentences — the film in one line; that the direction notes are on the canvas to read and change; what is being made now; and how it goes on: the person chooses the faces and tells you to go on; you make the pictures one after another, looking at each next to the one before it; the person looks at them; then the videos, one at a time, each looked at and listened to; then the film.',
    ].join('\n'); },
  // The plan is read once more before anything is put on the canvas.
  review() { return [
    'BEFORE ANYTHING IS PUT ON THE CANVAS, read your draft once more as the script supervisor — the one who makes sure every shot follows from the one before. Go through the shots in order as someone watching the film, and keep a list as you go: for each person — in the scene or not, where (left or right, near or far), wearing what, holding what, wet or dry. At every cut ask:',
    '1. Is everyone who is in the scene accounted for in this shot — visible, or said to be out of frame and where? A wide view of a place where someone is standing must show them.',
    '1b. Is each person as near to the others as in the shot before? Someone who stood a few steps away is not suddenly beside the other: a shot shows them walk over, or the words of the shots keep the distance.',
    '2. Did anyone appear or vanish between two shots without a shot showing them come or go?',
    '3. Does this shot begin in the state the one before ended in — places, hands, clothes, wetness, light?',
    '4. Would a viewer know why the film moved here, and where this is relative to the shot before (the same people on the same sides)?',
    '5. Is each scene\'s first picture a wide view with everyone who is there, and is every later shot picture made from the picture of the shot before it (that card first in its "from"), with only one character named per picture card?',
    '6. Do every video\'s words end in the state the next shot\'s picture shows?',
    '7. Does each line fit its video (the line\'s length plus 2 to 3 seconds), with one speaker per video and "Nobody speaks." where there is no line?',
    '8. Do the direction notes say the same as the words on the cards?',
    'Correct every fault you find, in the cards and in the notes. Then answer with the WHOLE corrected JSON in the same shape, and add "fixed": [short sentences in the person\'s language, each saying one thing you corrected] — [] when nothing needed correcting.',
  ].join('\n'); },
  // What an AI is told whenever it is asked to go on with a film that is laid out on the canvas.
  going() { return [
    'THIS CANVAS HOLDS A SHORT FILM laid out by the Film preset; its direction notes (text cards) say what is true in each scene and how each shot follows from the one before. Go by them, and keep them true: when you change a shot, change its line in the notes too.',
    'The rules of this film:', FILM_RULES,
    'How it goes on. Faces first: a shot picture is made only when the faces of the people in it are chosen. Then the pictures, scene by scene, in story order, each looked at next to the picture it was made from before the next one is made. When all pictures are made and looked at, stop and let the person look. Videos only when the person asks for them: one at a time, in story order, each looked at and listened to before the next; after the last one, the joining card.',
  ].join('\n'); },
};

export const CANVAS_PRESETS = Object.freeze({ film });
