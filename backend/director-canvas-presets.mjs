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
import { lintSongCuts } from './director-canvas-song.mjs';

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

// A music video is cut to its song: the song comes first, is put on the clock, and every video has its place on it.
// What the old Music Video page did by hand — choose a song, cut it into adjoining scenes, mark the scenes where the
// singer's mouth follows the vocal — is here a method an AI follows on the canvas, and reads once more before it lays it out.
const MV_RULES = [
  'The song is the clock. Its music card shows "song": seconds, bars, energy and — when its lyrics could be timed — parts and lines with the second each is sung from and to. Every cut is a video card with the song card wired in and "at": the second where it begins; a cut lasts until the next cut begins.',
  'The cuts follow one another without a gap from second 0 to the end of the song. A cut is 3 to 10 seconds long (never under 2, never over 15). Cut on a bar line near the end of a line or a part; never inside a sung line. "seconds" of a cut is the whole number that covers it: the time to the next cut, rounded up.',
  'A performance cut shows the singer singing: "sing": true, the lines sung in it are known from the song\'s "lines", the face is seen from the front or three-quarters, medium or close (a mouth too small to see cannot sing), and nothing covers it. Where no words are sung — an intro, an interlude — nobody sings: an image cut, or the singer not singing, with "sing" left out.',
  'A place is a scene. Each time the video returns to a place, the singer stands in the same spot, in the same clothes, with the same things around, and the camera stays on the same side; only the distance and the moment change. What is true in a place changes only by something a cut shows.',
  'Pictures are a chain within a place. The first picture of a place is its wide view with the singer where they stand: from [the place picture, the singer, the Look card]. Every later picture of that place is made from a picture of that place already made — the one of the cut before in that place — and its words say only the new distance, where the singer is, what has changed, and that everything else stays exactly as it is. A picture card changes ONE picture and takes from ONE more picture or character.',
  'A cut\'s video is made from [its picture, the characters visible in it, the song card], "start": true. Its words, in English: what the singer does while singing — stance, hands, where the eyes go, how much they move — and what the camera does; for an image cut, what moves. They never quote the lyrics and never say that someone speaks: the song is the only sound.',
  'When what was made differs from the plan, the video follows what was made: a later picture of the same place is made again from what is there now, not from what was planned.',
].join('\n');

const mv = {
  options(value = {}) { return { ratio: RATIOS.includes(value.ratio) ? value.ratio : '16:9' }; },
  method({ ratio }) { return [
    `PRESET — A MUSIC VIDEO. The request below is an idea for a music video, not an instruction about cards. You are its director. Every picture and video in ratio ${ratio}.`,
    'A music video is cut to its song, so the song comes first.',
    '• If a music card on the canvas holds the song (it shows "song"), that is the song — the picked one when several do.',
    '• If there is no song yet, THIS ANSWER MAKES ONLY THE SONG: one text card titled with the song\'s title holding the idea in two or three sentences (the person\'s language, wired into nothing), and one audio card, "mode":"music", titled with the title: "prompt" is the musical style in English (genre, tempo, instruments, the kind of voice), "lyrics" are the words in the language asked for, with [verse] and [chorus] on lines of their own, and "seconds" is its length — about 30 seconds unless the person asks for more. Write only as many lines as fit: a song stops at its length whether or not its words are finished. A slow song sings one short line in seven or eight seconds, a fast one in four or five, and often begins with a few seconds without words — so about three short lines for a slow 30 seconds, five for a fast one. Put the music card in "make" with "watch": true, and say that the cuts are laid out as soon as the song is there. You are then asked again, with the song measured; lay the rest out then.',
    '• If a song is there but shows no "lines" although it has words, cut by its bars and energy, and treat the words as spread evenly — say so. If it shows "notSung", those lines are not in the recording (the song ended first): plan only with the lines that are sung, and say that the song stops before its words do.',
    'When the song is there, direct the video. Think before you write: who performs (one singer unless the idea says otherwise) and what they wear; one or two places for the performance and, if the idea wants it, image cuts without the singer; and how the video grows from the first line to the last — closer, wider, more movement where the song is loud.',
    'Then write the cut list on the song\'s clock: go through the song from 0 to its end and decide every cut — its second, whether the singer sings in it, the place, the distance, what happens, and how it follows the cut before (the same place from nearer; a cut away and back).',
    'The rules of this music video:', MV_RULES,
    'The cards, in this order (columns from left to right):',
    '1. (If not there yet) the text card with the idea.',
    '2. A text card of direction notes, titled with the words for "cut list" in the person\'s language, written in the person\'s language, wired into nothing: first each place and what is true in it (where the singer stands, what they wear and hold); then one line for each cut: "m:ss–m:ss [sung or image · distance] what is seen; the words sung in it; → how it follows the cut before".',
    '3. A text card "Look" (title in the person\'s language): one paragraph of plain English — the kind of video, lens and feel, light, colours, time and weather. Wire it into EVERY place picture and cut picture, never into a video.',
    '4. The singer: a listed character when one clearly is this person; otherwise a new character (with "wear": head to toe). No voice cards — the voice is the song.',
    '5. The places: one image card for each place, the empty place, a wide view; from [the Look card].',
    '6. The cuts, in the order of the song — for each an image card (its first picture) and a video card, both titled "C<number> m:ss" plus two or three words; the video with "at", "seconds", and "sing": true where the singer sings, made as the rules say.',
    '7. One video card with "mode":"join", titled with the song\'s title: from [every cut video in the order of the song, then the song card]. It joins them on the song\'s clock with the song as the sound.',
    '8. Groups: the cards of each place together, named after the place; the song with the idea and the cut list; the singer.',
    '"make" holds only the first round — new characters (their faces are made for the person to choose) and the place pictures — with "watch": true so that you look at the place pictures. No cut picture before the faces are chosen, and no video.',
    '"say": four or five short sentences — the video in one line; that the cut list is on the canvas to read and change; what is being made now; and how it goes on: the person chooses the face and tells you to go on; you make the pictures one after another, looking at each next to the one before it; the person looks; then the videos in the order of the song, each looked at; then the whole is joined to the song.',
  ].join('\n'); },
  review() { return [
    'BEFORE ANYTHING IS PUT ON THE CANVAS, read your draft once more as the one who checks a cut list against its song and makes sure every cut follows from the one before. Go through the cuts in the order of the song and ask:',
    '1. Do the cuts cover the song from 0 to its last second with no gap and no overlap — each "at" exactly where the cut before ends? Is each 2 to 15 seconds long, with "seconds" covering the time to the next cut?',
    '2. Does any cut begin inside a sung line? Move it to the bar line before or after the line.',
    '3. Wherever words are sung: is it a performance cut with "sing": true and the singer\'s face large and unhidden — or deliberately an image cut? Wherever no words are sung: is "sing" left out?',
    '4. Each time the video is in a place again: same spot, same clothes, same things, same side — and is its picture made from a picture of that place (that card first in its "from"), with one character per picture card?',
    '5. Is the song card in the "from" of every cut video and of the joining card, and are the cut videos in the joining card in the order of the song?',
    '6. Do any video words quote the lyrics or say that someone speaks? Take that out.',
    '7. Does the cut list in the notes say the same seconds as the cards?',
    'Correct every fault you find, in the cards and in the notes. Then answer with the WHOLE corrected JSON in the same shape, and add "fixed": [short sentences in the person\'s language, each saying one thing you corrected] — [] when nothing needed correcting.',
  ].join('\n'); },
  going() { return [
    'THIS CANVAS HOLDS A MUSIC VIDEO laid out by the Music Video preset: its song card is the clock, and its cut list (a text card) says what is seen at every second and how each cut follows the one before. Go by them, and keep the list true: when you change a cut, change its line.',
    'The rules of this music video:', MV_RULES,
    'How it goes on. The face first: a cut picture is made only when the singer\'s face is chosen. Then the pictures, place by place, each looked at next to the picture it was made from before the next one is made. When all pictures are made and looked at, stop and let the person look. Videos only when the person asks: one at a time, in the order of the song, each looked at before the next; after the last one, the joining card. A video in which someone sings cannot be listened to for words — what is heard is the song: look at whether the singer is there, at their spot, with the face large enough and the mouth unhidden; whether the mouth really follows the song is for the person to judge, and "say" tells them so.',
  ].join('\n'); },
  // What can be counted against the song before anything is laid out.
  lint(answer, board) {
    const cuts = answer.steps.filter(step => step.op === 'add' && step.kind === 'video' && step.mode !== 'join' && Number.isFinite(step.at)), wired = cuts.flatMap(step => Array.isArray(step.from) ? step.from : []);
    const cards = (board.nodes || []).filter(node => node.kind === 'audio' && node.mode === 'music' && board.songs?.[node.id]), card = cards.find(node => wired.includes(node.id)) || (cards.length === 1 ? cards[0] : null);
    if (!cuts.length) return answer.steps.some(step => step.op === 'add' && step.kind === 'video' && step.mode !== 'join') ? ['No video card says where in the song it sits: give every cut video "at" (the second of the song where it begins) and wire the song card into it.'] : [];
    if (!card) return [];
    const problems = lintSongCuts(cuts.map(step => ({ title: step.title, at: step.at, seconds: Number(step.seconds), sing: step.sing === true })), board.songs[card.id]);
    const loose = cuts.filter(step => !(Array.isArray(step.from) ? step.from : []).includes(card.id)); if (loose.length) problems.push(`${loose.length} cut video(s) do not have the song card (${card.id}) in "from": ${loose.slice(0, 4).map(step => step.title || step.at).join(', ')}.`);
    const join = answer.steps.find(step => step.op === 'add' && step.kind === 'video' && step.mode === 'join'); if (join && !(Array.isArray(join.from) ? join.from : []).includes(card.id)) problems.push(`The joining card does not have the song card (${card.id}) in "from": without it the videos are not joined on the song.`);
    return problems;
  },
};

export const CANVAS_PRESETS = Object.freeze({ film, mv });
