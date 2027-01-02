// What a Director board is, as the server keeps it. The layout (cards, wires, groups) is the person's; results come from the server.
export type Kind = 'text' | 'image' | 'video' | 'audio' | 'character';
export type Size = [number, number];
export type Card = {
  id: string; kind: Kind; title: string; x: number; y: number; w: number; size?: Size; mode?: string;
  /** A note's words; what a card is there for; what is known of a person. */
  text?: string; intent?: string; about?: string; wear?: string;
  fileId?: string; assetId?: string; characterId?: string; pictures?: { assetId: string; view: string }[];
  settings?: Settings; care?: string[]; ownCare?: string[]; lock?: boolean; use?: Use;
  /** Where a step put it (an AI's): standing elsewhere, it was moved by hand. */
  placed?: [number, number];
};
/** What a card keeps: the values it is made with (as Create has them), what is ticked to be minded, and a held seed. */
export type Settings = {
  prompt?: string; negativePrompt?: string; recipeId?: string; modelName?: string; clipName1?: string; clipName2?: string; vaeName?: string; width?: number; height?: number; resize?: boolean; editEngine?: string; editSteps?: number;
  /** A video's: its length in seconds, its seed and steps, a model kept under a name, the quick way, its own sound, and where in its song it begins. */
  seconds?: number; seed?: number; steps?: number; videoModel?: string; samplingProfileId?: string; generateAudio?: boolean; songAt?: number;
  /** A song's: its lyrics, tempo, key and meter, and whether one cut off at its most is sung again with more room. */
  lyrics?: string; bpm?: number; keyscale?: string; timesignature?: string; whenCut?: 'keep';
  /** What is sung: its language. What is said: who speaks and how, the voice model with a LoRA of its own, and a kept voice to speak with. */
  language?: string; direction?: string; modelId?: string; lora?: string; voiceId?: string;
  /** A joined film's: how loud its videos (`own`) and each sound are, where its lines are written, and whether it opens on the song's title. */
  levels?: Record<string, number>; captions?: string; captionLook?: string; titled?: boolean; fade?: boolean;
  /** How far down its captions stand where a hand put them, the language they are written in, what the person or an AI changed of them, and which AI put them into that language. */
  captionAt?: number; captionLang?: string; captionRows?: CaptionRow[]; captionBy?: string;
  generation?: { seed?: number; steps?: number; cfg?: number; sampler?: string; scheduler?: string }; loras?: { name: string; strengthModel: number; strengthClip: number }[];
};
/** What is changed of one caption: `said` is the line as it is spoken (none: added by hand), the place is in the seconds of the card it is said in. */
type CaptionRow = { card: string; nth: number | string; said?: string; words?: Record<string, string>; off?: number; len?: number; gone?: boolean };
/** A caption as it will stand in the film, on its clock; `waits`: not put into the chosen language yet. */
export type CaptionLine = { card: string; nth: number | string; said: string; from: number; to: number; text: string; waits?: boolean; sung?: boolean };
/** The stretch of a video or a sound that is used, in frames: from this one, up to that one. */
export type Use = [number, number];
/** One thing a card made, with all it was made with. */
export type Take = {
  id: string; kind: Kind; promptId: string; index: number; fileId?: string; size?: Size; frames?: number; fps?: number; seconds?: number; use?: Use; settings: Settings; care?: string[]; ownCare?: string[]; sent?: string; did?: string; of?: string;
  inputs?: { role: Role; from: string; key: string }[]; at?: string; took?: number;
  /** The words written on the brought-in songs of a joined film whose captions say them. */
  lyrics?: string;
  /** What made a video, what was noticed of a sound, and when each of its lines is heard (null: not found). */
  /** The direction as it was put into English for the model. */
  english?: string;
  maker?: string; note?: 'cut' | 'music' | 'korean'; lines?: ([number, number] | null)[];
  /** A face still to choose from; the bodies made for a face, and the one that goes with it. */
  /** Made larger; of a joined film: the large one without its words, and that only the words were written anew. */
  larger?: '2x' | '4k'; bare?: { fileId: string; key: string; size: Size }; rewritten?: boolean;
  fresh?: boolean; bodies?: Record<string, { promptId: string; index: number; size?: Size }>; build?: string;
  /** What a film was joined of, in its order. */
  wires?: Omit<Wire, 'id' | 'to'>[];
};
export type Role = 'base' | 'ref' | 'person' | 'start' | 'end' | 'from' | 'song' | 'speech' | 'voice' | 'motion' | 'swap' | 'clip' | 'bed';
export type View = { at?: number; box?: [number, number, number, number] };
export type Wire = {
  id: string; from: string; to: string; role?: Role;
  /** Into a joined film: the stretch used there, how it meets the cut before (its sound earlier, or that one's later), without its sound. */
  use?: Use; seam?: 'j' | 'l'; mute?: boolean;
  /** Out of a video: which of its moments goes in (none: the last), and which part of the picture is looked at. Into a joined film: the part of the cut that is seen. */
  view?: View;
  /** Where a sound lies: from so long after this cut begins, for so long, from here in the sound. */
  put?: { id: string; off: number; len: number; from: number };
};
/** What is known of a video or a sound as it is: its frames and length, and how loud it is. */
/** The words that will stand in a joined film, on its clock. */
export type JoinWords = { size: [number, number]; title: string; lines: { card: string; nth: number; from: number; to: number; text: string }[] };
export type Facts = { size?: Size; fps?: number; frames?: number; seconds?: number; loud?: number };
export type Group = { id: string; name: string; nodeIds: string[]; folded?: boolean };
export type Result = {
  status: 'queued' | 'running' | 'done' | 'failed'; error?: string; takeId?: string; startedAt?: string; doing?: 'words' | 'again'; of?: number; build?: string; enlarge?: '2x' | '4k'; kind?: Kind; fileId?: string; promptId?: string; index?: number; took?: number;
};
type SongLine = { from: number; to: number; text: string; about?: boolean };
export type Song = {
  key?: string; words?: string; seconds: number; bpm?: number; bars?: number[]; wave?: number[]; parts?: { from: number; to: number; name: string }[];
  lines?: SongLine[]; timing?: string; unheard?: boolean;
};
export type BoardFile = { mime: string; name?: string; size?: Size };
/** `share`: how far the one being made larger is; `pace`: how long that takes here, in seconds for a million points of each frame, by `video-4k`. */
type BoardState = { active?: { nodeId: string; startedAt: string; share?: number } | null; queued?: string[]; pace?: Record<string, number> };
export type Board = {
  id: string; name: string; environmentId: string; revision: number; layoutRevision: number;
  /** Every take stays in its card; `shown` says which one it shows. */
  takes?: Record<string, Take[]>; shown?: Record<string, string>;
  limits?: { cards?: number };
  /** It lies in the trash, under this key (put there by another window or an AI while it was open here). */
  trashed?: string;
  nodes: Card[]; wires: Wire[]; groups: Group[]; results: Record<string, Result>; state?: BoardState;
  files: Record<string, BoardFile>; songs?: Record<string, Song>; kept?: Record<string, unknown>; asks?: Ask[];
};
export type BoardRow = {
  id: string; name: string; environmentId?: string; cards?: number; createdAt?: string; updatedAt?: string;
};
/** A canvas as it is seen from far away: its cards where they stand, what each shows, the lines, and the result it is known by. */
export type SketchCard = { id: string; kind: string; x: number; y: number; w: number; size?: Size; shows?: { media: Kind; assetId?: string; fileId?: string; promptId?: string; index?: number } };
type Sketch = { cards: SketchCard[]; wires: [string, string][]; hero: string | null };
export type FarBoard = BoardRow & { sketch: Sketch; making?: number; doing?: string; film?: { fileId: string } | null; key?: string; removedAt?: string };
type RecordCard = { id: string; title: string; state: string };
export type Ask = {
  id: string; at: string; status: string; text: string; say?: string; error?: string; provider?: string; model?: string; reasoning?: string; took?: number;
  cardIds: string[]; added?: string[]; made?: string[]; changed?: { id: string; was?: Record<string, unknown> }[];
  record?: { cards?: RecordCard[]; notDone?: { title: string; keys: string[] }[] };
  /** It has been silent for too long (`since`), or could not answer at all; `next`: the AI that could take over, if one is connected. */
  quiet?: { why: 'quiet' | 'limit' | 'login' | 'failed'; since?: string; next: string };
  /** Words of its answer are coming in. */
  writing?: boolean;
  wants?: { op: string; id?: string; title?: string; from?: string; to?: string }[];
  /** Where on the board it was asked. `lasting`: it took something away or wired cards that were there, which putting back does not undo. */
  spot?: { x: number; y: number }; lasting?: boolean;
  watching?: string[]; looked?: boolean; found?: number; searched?: string[];
  offer?: { assetId: string; name?: string; kind?: string }[];
};
/** What a card shows: what it made, a file put into it, or something from the library. */
export type Shown = { kind: Kind; url: string; key: string; thumb?: string; size?: Size };
