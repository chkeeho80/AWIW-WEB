// Presets of the Director canvas. A preset is a way of working, not a separate
// screen: the person says what they want made, and the AI asked in place lays
// the whole work out on the canvas by the preset's method — once. From then on
// it is an ordinary canvas: every card can be changed by hand or by asking.
const RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];

const film = {
  options(value = {}) { const seconds = Number(value.seconds); return { seconds: [30, 60, 120].includes(seconds) ? seconds : 60, ratio: RATIOS.includes(value.ratio) ? value.ratio : '16:9' }; },
  method({ seconds, ratio }) { const shots = seconds <= 30 ? '5 to 6' : seconds <= 60 ? '9 to 11' : '16 to 20';
    return [
      `PRESET — A SHORT FILM. The request below is a story idea, not an instruction about cards. Lay the whole film out on the canvas so that it can be made step by step from left to right, about ${seconds} seconds long, every picture and video in ratio ${ratio}.`,
      `Think it through before you write: a beginning, a turn and an end that can be followed without narration; ${shots} shots of 4 to 8 seconds; one to three places and one to three people — every further face or place is a risk to keeping them alike. One thing happens in a shot. A spoken line must fit its shot: at most about three Korean syllables or two English words for each second.`,
      'The cards, in this order (columns from left to right):',
      '1. A text card titled with the film\'s title: the story in three to six sentences, in the person\'s language. It is for the person; wire it into nothing.',
      '2. A text card "Look" (title in the person\'s language): one paragraph of plain English — the kind of film, lens and film feel, light, colours, time and weather. Wire it into EVERY place picture and shot picture, never into a video.',
      '3. The people. Use a listed character when one clearly is this person; otherwise add a new character (with "wear": what they wear in this film). For each person who speaks, one audio card, mode "voice", titled with their name and "voice" in the person\'s language, with a fitting recorded voiceId and as prompt one short line they would say, in the spoken language.',
      '4. The places. One image card for each place, titled with the place: the empty place without people, a wide establishing view; from [the Look card].',
      '5. The shots, in story order. Each shot is an image card (its first frame) and a video card, both titled "S<scene>-<shot>" plus two or three words.',
      '   The picture: from [the place picture, the character in the shot, the Look card]. The place picture is changed to show that person there, so the prompt says the framing (wide, medium, close-up), where in the frame they are, what they are doing and their expression, and that the place stays as it is. Two people in one shot take two steps: a first image card with the first person, then a second image card from [that first picture, the second person] that adds the second person — the video then starts from the second. A shot without people: from [the place picture] and the Look card, with what is different in this view.',
      '   The video: from [the shot\'s picture, the characters in it, and the voice card of the one who speaks], "start": true, "seconds" 4 to 8. Its prompt, in English: what moves during these seconds — the person and the camera, one action — then the line, exactly as spoken and in the spoken language, like: She says in Korean: "…" ; or "Nobody speaks." ; then the sounds of the place in a few words.',
      '6. One video card with "mode":"join", titled with the film\'s title, from all the shot videos in story order. Add a music card (audio, mode "music", at least as long as the film) to its "from" only when the story or the person asks for music.',
      '7. Groups: the shot cards of each scene together, named after the scene; the people with their voices; the places.',
      '"make" now holds only the first round: the new characters (their faces are then made for the person to choose) and the place pictures. Add the shot pictures only when nobody in the film is a new character. Never a video in this answer: each takes more than a minute, and the person looks at the pictures first.',
      '"say": three or four short sentences — the film in one line; what is being made now; and what the person does next, in order: choose the faces (when there are new people), then ask here to make the shot pictures, look at them and fix what is off, then ask for the videos, then join them into the film.',
    ].join('\n'); },
};

export const CANVAS_PRESETS = Object.freeze({ film });
