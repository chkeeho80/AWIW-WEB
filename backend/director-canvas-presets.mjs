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
  'The song is the clock. Its music card shows "song": seconds, bars, energy and — when its lyrics could be timed — parts and lines with the second each is sung from and to. On the canvas the song card lies stretched out along its time, and the app stands every cut under the stretch of the song it belongs to. Every cut is a video card with the song card wired in and "at": the second where it begins; a cut lasts until the next cut begins.',
  'The cuts follow one another without a gap from second 0 to the end of the song. A cut is 5 to 10 seconds long (never under 2, never over 15). Cut in the pause between two lines, on a bar line when one lies there; never inside a sung line. "seconds" of a cut is the whole number that covers it: the time to the next cut, rounded up.',
  'There are two kinds of cut, and they take turns: never more than two performance cuts running.',
  '• A performance cut ("sing": true): the singer sings to the camera. It holds whole lines: it begins no more than 2 seconds before its first line and ends no more than 3 seconds after its last, and no pause between two of its lines is longer than 4 seconds. The face is seen from the front or three-quarters, medium or close (a mouth too small to see cannot sing), and nothing is in front of the mouth — no microphone, hand, hair or scarf.',
  '• An image cut ("sing" left out): what the song is about, shown — a place, a thing, hands, weather, the road going by, the singer doing something seen from behind, from the side or from far (walking, waiting, looking out). Nobody sings or speaks in it and no face is close enough for its mouth to matter; the app makes it without any sound of its own and the song goes on over it. Every stretch of the song without words — the opening before the first line, a pause of more than 5 seconds, the end after the last line — is an image cut.',
  'The video moves on. Every cut shows a different place or a different moment than the cut before it, and the places follow one another along a line the viewer can feel — a way somewhere, a day going into night, a story with a beginning and an end; four to seven places for a whole song. A place may come back (the place of the chorus), and then it is that place again: the same spot, the same things around, the camera on the same side — only the distance, the light of the hour and what the story has changed are different.',
  'Two cuts that follow one another never show the same view from two separately made pictures: that is not a cut, it is a jump, and it looks like a mistake. After a cut the next one is somewhere else, or the same place from a clearly different distance AND side. If the singing has to go on in the same view across a cut (a line longer than one video), the second video continues the first: it has no picture card of its own, and its "from" begins with the VIDEO of the cut before (it then begins on that video\'s last moment), "start": true.',
  'Pictures. Every cut that does not continue the one before has one image card: its first picture. A place seen in several cuts gets a place picture first (the empty place, a wide view, from [the Look card]), and each cut picture of that place is made from [a picture of that place, the singer when they are seen, the Look card] — the place picture for the first, later ones from it or from the cut picture before in that place — with words that say the hour and its light, the distance, where the singer is and what they do at that instant, and that everything else stays exactly as it is. A place seen in one cut needs no place picture: its cut picture is made from [the singer when they are seen, the Look card] with the place, the hour and its light in its words. A picture card changes ONE picture and takes from ONE more picture or character.',
  'A performance picture shows the instant before the line: the singer at their spot, face to the camera, about to sing. An image picture shows the first instant of what moves.',
  'A cut\'s video is made from [its picture, the characters visible in it, the song card], "start": true. Its words, in English, say what happens in these seconds and what the camera does. For a performance cut: "sings straight to the camera, lips clearly visible", then stance, hands, where the eyes go, how much the body moves with the song. For an image cut: what moves and how — and not one word about singing, speaking, mouths or lips, not even to say that there is none. The words never quote the lyrics and never say that someone speaks: the song is the only sound.',
  'When what was made differs from the plan, the video follows what was made: a later picture of the same place is made again from what is there now, not from what was planned.',
].join('\n');

const mv = {
  options(value = {}) { return { ratio: RATIOS.includes(value.ratio) ? value.ratio : '16:9' }; },
  method({ ratio }) { return [
    `PRESET — A MUSIC VIDEO. The request below is an idea for a music video, not an instruction about cards. You are its director. Every picture and video in ratio ${ratio}.`,
    'A music video is cut to its song, so the song comes first.',
    '• If a music card on the canvas holds the song (it shows "song"), that is the song — the picked one when several do.',
    '• If there is no song yet, THIS ANSWER MAKES ONLY THE SONG: one text card titled with the song\'s title holding the idea in two or three sentences (the person\'s language, wired into nothing), and one audio card, "mode":"music", titled with the title: "prompt" is the musical style in English (genre, tempo, instruments, the kind of voice), "lyrics" are the words in the language asked for, with [verse] and [chorus] on lines of their own, and "seconds" is its length. A music video wants a whole song — a few seconds of opening, a first verse, the chorus, a second verse, the chorus again: about 100 seconds unless the person asks for another length (not under 60; not over 180, because the lines of a longer song cannot be timed). Write the lines that fit and no more: a song stops at its length whether or not its words are finished. A slow song sings one short line in seven or eight seconds, a fast one in four or five — about ten to twelve short lines for a slow 100 seconds, sixteen to eighteen for a fast one. Put the music card in "make" with "watch": true, and say that the cuts are laid out as soon as the song is there. You are then asked again, with the song measured; lay the rest out then.',
    '• If a song is there but shows no "lines" although it has words, cut by its bars and energy, and treat the words as spread evenly — say so. If it shows "notSung", those lines are not in the recording (the song ended first): plan only with the lines that are sung, and say that the song stops before its words do. Lines marked "about" are sung like the others — plan them like the others, only keep each cut a second clear of their ends.',
    'When the song is there, direct the video. Think before you write, in this order:',
    '1. What the song is about in one sentence, and the line the video follows from its first second to its last: where it begins, where it goes, where it ends (a way somewhere; a day going into night; a meeting and a parting). Each part of the song gets its place and its hour on that line.',
    '2. Who performs (one singer unless the idea says otherwise), what they wear, and where they sing. The performance places lie on the same line as everything else: the singer is in the story, not in a room apart from it, unless the idea wants that.',
    '3. The images: what is shown while the instruments play or the voice goes on over the picture — the things the words name, the place itself, the singer on their way.',
    'Then write the cut list on the song\'s clock: go through the song from 0 to its end, line by line, and decide every cut — its second, performance or image, the place and the hour, the distance, what happens, and why it follows the cut before (the same way a little further on; the thing the line just named; back to the singer, nearer than last time).',
    'The rules of this music video:', MV_RULES,
    'The cards, in this order:',
    '1. (If not there yet) the text card with the idea.',
    '2. A text card of direction notes, titled with the words for "cut list" in the person\'s language, written in the person\'s language, wired into nothing: first the line the video follows, in one or two sentences; then each place and what is true in it (where the singer stands, what they wear and hold, the hour) — and for anything worn or carried on one side (a bag, a ticket, a watch) which shoulder or hand, said once and kept: a bag that changes shoulders between two cuts is seen; then one line for each cut: "m:ss–m:ss [sung or image · place · distance] what is seen; the words sung in it; → why it follows the cut before".',
    '3. A text card "Look" (title in the person\'s language): one short paragraph of plain English about HOW the video is shot and nothing about WHAT is seen — the kind of video, the lens and its depth, grain, how colours are treated. It goes into every picture, so whatever it names turns up in every picture: no hour, no sky, no place, no weather, no sea or street, no story. Where and when a picture is — "a black night sky, 5 a.m." or "the sun just above the sea" — is said in that picture\'s own words, every time. Wire the Look card into EVERY place picture and cut picture, never into a video.',
    '4. The singer: a listed character when one clearly is this person; otherwise a new character (with "wear": head to toe). No voice cards — the voice is the song.',
    '5. The places seen in several cuts: one image card for each, the empty place, a wide view; from [the Look card].',
    '6. The cuts, in the order of the song — for each an image card (its first picture; none for a cut that continues the video before it) and a video card, both titled "C<number> m:ss" plus two or three words; the video with "at", "seconds", and "sing": true where the singer sings, made as the rules say. Do not place the cut cards: the app stands each under its stretch of the song.',
    '7. One video card with "mode":"join", titled with the song\'s title: from [every cut video in the order of the song, then the song card]. It joins them on the song\'s clock with the song as the sound.',
    '8. Groups: the idea, the cut list and the Look together; the singer; the place pictures together. The song and the cut cards are in no group.',
    '"make" holds only the first round — new characters (their faces are made for the person to choose) and the place pictures — with "watch": true so that you look at the place pictures. No cut picture before the faces are chosen, and no video.',
    '"say": four or five short sentences — the video in one line (where it begins and where it ends); that the song lies along the canvas with every cut under its part, and the cut list is there to read and change; what is being made now; and how it goes on: the person chooses the face and tells you to go on; you make the pictures one after another, looking at each; the person looks; then the videos in the order of the song, each looked at next to the one before it; then the whole is joined to the song.',
  ].join('\n'); },
  review() { return [
    'BEFORE ANYTHING IS PUT ON THE CANVAS, read your draft once more as the one who checks a cut list against its song and makes sure every cut follows from the one before. Go through the cuts in the order of the song and ask:',
    '1. Do the cuts cover the song from 0 to its last second with no gap and no overlap — each "at" exactly where the cut before ends? Is each 2 to 15 seconds long, with "seconds" covering the time to the next cut?',
    '2. Does any cut begin inside a sung line? Move it into the pause before or after the line.',
    '3. The kinds. Is every stretch without words (the opening, a long pause, the end) an image cut? Does every performance cut hold whole lines, beginning no more than 2 seconds before its first and ending no more than 3 seconds after its last, with "sing": true and the face large and unhidden? Are there ever more than two performance cuts running?',
    '4. Each cut against the cut before it: is it a different place or a different moment? Do two cuts that follow one another show the same place from a similar distance out of two separate pictures? That is a jump: move one of them somewhere else, change its distance and side, or let it continue the video before it (no picture; that video first in its "from").',
    '5. The line of the video: read only the places and hours, one after another. Do they go somewhere? When a place comes back, is everything in it as it was — the spot, the things, the camera side — except what a cut has shown changing?',
    '6. Sense. Can each thing happen as written? What the singer wears and holds stays — on the same shoulder, in the same hand, and every picture\'s words say which — unless a cut shows it change; nothing is in a cut that could not have come there; nobody looks at something that is not there.',
    '7. The pictures: one image card for every cut that does not continue; a place picture for every place seen in several cuts and that picture (or a cut picture of that place) first in the "from" of each cut picture there; at most one more picture or character per picture card; the Look card in every picture and in no video.',
    '8. Is the song card in the "from" of every cut video and of the joining card, and are the cut videos in the joining card in the order of the song?',
    '9. The words of the videos: do any quote the lyrics or say that someone speaks? Do the words of an image cut mention singing, speaking, mouths or lips at all? Take that out.',
    '10. Does the cut list in the notes say the same seconds, kinds and places as the cards?',
    'Correct every fault you find, in the cards and in the notes. Then answer with the WHOLE corrected JSON in the same shape, and add "fixed": [short sentences in the person\'s language, each saying one thing you corrected] — [] when nothing needed correcting.',
  ].join('\n'); },
  going() { return [
    'THIS CANVAS HOLDS A MUSIC VIDEO laid out by the Music Video preset: its song card is the clock — it lies stretched along its time with every cut under its part — and its cut list (a text card) says what is seen at every second and why each cut follows the one before. Go by them, and keep the list true: when you change a cut, change its line.',
    'The rules of this music video:', MV_RULES,
    'How it goes on. The face first: a cut picture is made only when the singer\'s face is chosen. Then the pictures, in the order of the song, one at a time, each looked at before the next is made: is it the place and the hour the list says; is the singer the chosen face in the clothes of the notes, with what they carry on the side the notes say (seen from the front, their left is on the right of the picture); in a performance picture, is the face large, turned to the camera, with nothing before the mouth; in a place that was seen before, is everything fixed still there. When all pictures are made and looked at, stop and let the person look.',
    'Videos only when the person asks: one at a time, in the order of the song, each looked at before the next. Look at each as the rules ask: does it begin on its picture; does it stay in its place; in a performance cut, is the singer at their spot with the mouth seen and moving through the lines; in an image cut, is every mouth closed and still in every moment; and next to the last moment of the cut before it — is this a cut to another view, as planned, and not the same view jumping? A video that fails is made again (its words made plainer first); a cut that cannot be made to work is changed in the list. After the last one, the joining card.',
    'A video in which someone sings cannot be listened to for words — what is heard is the song. Whether the mouth follows the song exactly is for the person to judge, and "say" tells them so.',
  ].join('\n'); },
  // The cuts as they stand on the canvas, counted against their song: asked whenever a request has touched them.
  count(board) {
    const find = id => board.nodes.find(node => node.id === id), earlier = node => board.results?.[node.id]?.earlier === true, into = node => board.wires.filter(wire => wire.to === node.id).map(wire => find(wire.from)).filter(Boolean), problems = [];
    for (const card of board.nodes.filter(node => node.kind === 'audio' && node.mode === 'music' && board.songs?.[node.id])) {
      const cuts = board.wires.filter(wire => wire.from === card.id).map(wire => find(wire.to)).filter(node => node?.kind === 'video' && node.mode !== 'join' && Number.isFinite(node.at) && !earlier(node)).sort((one, two) => one.at - two.at);
      if (!cuts.length) continue;
      problems.push(...lintSongCuts(cuts.map(node => ({ title: node.title, at: node.at, seconds: node.seconds, sing: node.sing === true })), board.songs[card.id]));
      const first = node => into(node).find(row => (row.kind === 'image' || row.kind === 'video') && !earlier(row));
      cuts.forEach((node, index) => { const mine = first(node), before = cuts[index - 1];
        if (mine && before && first(before)?.id === mine.id) problems.push(`${node.title || node.at} begins on the same picture as the cut before it (${before.title || before.at}): the same view twice in a row is a jump. Give it a picture of its own from another place or another distance and side, or let it continue the video before it.`); });
      for (const join of board.nodes.filter(node => node.kind === 'video' && node.mode === 'join' && !earlier(node) && into(node).some(row => row.id === card.id))) { const taken = new Set(into(join).map(row => row.id)), missing = cuts.filter(node => !taken.has(node.id));
        if (missing.length) problems.push(`The joining card "${join.title}" does not take ${missing.length === 1 ? 'one cut' : missing.length + ' cuts'} (${missing.slice(0, 4).map(node => node.title || node.at).join(', ')}): wire every cut video into it.`); }
    }
    return problems.slice(0, 12);
  },
  // What can be counted against the song before anything is laid out.
  lint(answer, board) {
    const cuts = answer.steps.filter(step => step.op === 'add' && step.kind === 'video' && step.mode !== 'join' && Number.isFinite(step.at)), wired = cuts.flatMap(step => Array.isArray(step.from) ? step.from : []);
    const cards = (board.nodes || []).filter(node => node.kind === 'audio' && node.mode === 'music' && board.songs?.[node.id]), card = cards.find(node => wired.includes(node.id)) || (cards.length === 1 ? cards[0] : null);
    if (!cuts.length) return answer.steps.some(step => step.op === 'add' && step.kind === 'video' && step.mode !== 'join') ? ['No video card says where in the song it sits: give every cut video "at" (the second of the song where it begins) and wire the song card into it.'] : [];
    if (!card) return [];
    const problems = lintSongCuts(cuts.map(step => ({ title: step.title, at: step.at, seconds: Number(step.seconds), sing: step.sing === true })), board.songs[card.id]);
    const loose = cuts.filter(step => !(Array.isArray(step.from) ? step.from : []).includes(card.id)); if (loose.length) problems.push(`${loose.length} cut video(s) do not have the song card (${card.id}) in "from": ${loose.slice(0, 4).map(step => step.title || step.at).join(', ')}.`);
    const first = step => (Array.isArray(step.from) ? step.from : [])[0], order = [...cuts].sort((one, two) => one.at - two.at);
    order.forEach((step, index) => { const before = order[index - 1]; if (before && first(step) && first(step) === first(before) && first(step) !== card.id) problems.push(`${step.title || step.at} begins on the same picture as the cut before it (${before.title || before.at}): the same view twice in a row is a jump. Give it a picture of its own from another place or another distance and side, or let it continue the video before it.`); });
    const join = answer.steps.find(step => step.op === 'add' && step.kind === 'video' && step.mode === 'join'); if (join && !(Array.isArray(join.from) ? join.from : []).includes(card.id)) problems.push(`The joining card does not have the song card (${card.id}) in "from": without it the videos are not joined on the song.`);
    return problems;
  },
};

export const CANVAS_PRESETS = Object.freeze({ film, mv });
