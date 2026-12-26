// What a Director board is, as the server keeps it. The layout (cards, wires, groups) is the person's; results come from the server.
export type Kind = 'text' | 'image' | 'video' | 'audio' | 'character';
export type Size = [number, number];
export type Lora = { name: string; strength: number };
export type JoinSound = {
  levels?: Record<string, number>; duck?: boolean; beds?: Bed[]; seams?: Record<string, 'j' | 'l'>;
  music?: { cardId: string; from?: string; fromAt?: number; to?: string; toAt?: number; fadeIn?: number; fadeOut?: number; start?: number };
};
export type Bed = { cardId: string; name?: string; from?: string; to?: string };
export type Card = {
  id: string; kind: Kind; title: string; x: number; y: number; w: number; mh?: number; size?: Size;
  text?: string; prompt?: string; intent?: string; lyrics?: string; wear?: string; ratio?: string; mode?: string; seconds?: number;
  at?: number; sing?: boolean; start?: boolean; hold?: boolean; ends?: boolean; carry?: boolean; close?: boolean; cut?: unknown; hand?: boolean;
  fileId?: string; assetId?: string; characterId?: string; pictures?: { assetId: string; view: string }[];
  casting?: boolean; spread?: boolean; models?: string[]; inherit?: boolean; view?: string;
  recipeId?: string; modelName?: string; steps?: number; cfg?: number; picked?: Record<string, string>; editEngine?: string; videoModel?: string; via?: 'image' | 'reference'; loras?: Lora[]; voiceId?: string;
  engine?: 'swap'; pace?: 'fast'; begin?: number; skip?: number; keep?: number; move?: string; mute?: boolean; tight?: boolean;
  about?: string; titled?: boolean; subtitled?: boolean; captionAt?: string; sound?: JoinSound;
  /** A video kept for its sound alone, laid under the cuts it names ("C1-C5"). */
  ambience?: boolean; cuts?: string;
  /** A picture of one thing, or of clothes someone wears: not one a cut begins on. */
  prop?: boolean; worn?: boolean;
} & Direct;
/** What a card made by hand keeps: the values it is made with (as Create has them), what is ticked to be minded, and a held seed. */
export type Settings = {
  prompt?: string; negativePrompt?: string; recipeId?: string; modelName?: string; clipName1?: string; clipName2?: string; vaeName?: string; width?: number; height?: number; resize?: boolean; editEngine?: string; editSteps?: number;
  /** A video's: its length in seconds, its seed and steps, a model kept under a name, the quick way, its own sound, and where in its song it begins. */
  seconds?: number; seed?: number; steps?: number; videoModel?: string; samplingProfileId?: string; generateAudio?: boolean; songAt?: number;
  /** A song's: its lyrics, tempo, key and meter, and whether one cut off at its most is sung again with more room. */
  lyrics?: string; bpm?: number; keyscale?: string; timesignature?: string; whenCut?: 'keep';
  /** What is sung: its language. What is said: who speaks and how, the voice model with a LoRA of its own, and a kept voice to speak with. */
  language?: string; direction?: string; modelId?: string; lora?: string; voiceId?: string;
  /** A joined film's: how loud its videos (`own`) and each sound are, where its lines are written, and whether it opens on the song's title. */
  levels?: Record<string, number>; captions?: string; titled?: boolean;
  generation?: { seed?: number; steps?: number; cfg?: number; sampler?: string; scheduler?: string }; loras?: { name: string; strengthModel: number; strengthClip: number }[];
};
/** The stretch of a video or a sound that is used, in frames: from this one, up to that one. */
export type Use = [number, number];
type Direct = { settings?: Settings; care?: string[]; ownCare?: string[]; lock?: boolean; use?: Use };
/** One thing such a card made, with all it was made with. */
export type Take = {
  id: string; kind: Kind; promptId: string; index: number; fileId?: string; size?: Size; frames?: number; fps?: number; seconds?: number; use?: Use; settings: Settings; care?: string[]; ownCare?: string[]; sent?: string; did?: string; of?: string;
  inputs?: { role: Role; from: string; key: string }[]; at?: string; took?: number;
  /** What made a video, what was noticed of a sound, and when each of its lines is heard (null: not found). */
  /** The direction as it was put into English for the model. */
  english?: string;
  maker?: string; note?: 'cut' | 'music' | 'korean'; lines?: ([number, number] | null)[];
  /** A face still to choose from; the bodies made for a face, and the one that goes with it. */
  fresh?: boolean; bodies?: Record<string, { promptId: string; index: number; size?: Size }>; build?: string;
  /** What a film was joined of, in its order. */
  wires?: Omit<Wire, 'id' | 'to'>[];
};
export type Role = 'base' | 'ref' | 'person' | 'start' | 'end' | 'from' | 'song' | 'speech' | 'voice' | 'motion' | 'swap' | 'clip' | 'bed';
export type Wire = {
  id: string; from: string; to: string; role?: Role;
  /** Into a joined film: the stretch used there, how it meets the cut before (its sound earlier, or that one's later), without its sound. */
  use?: Use; seam?: 'j' | 'l'; mute?: boolean;
  /** Where a sound lies: from so long after this cut begins, for so long, from here in the sound. */
  put?: { id: string; off: number; len: number; from: number };
};
/** What is known of a video or a sound as it is: its frames and length, and how loud it is. */
export type Facts = { fps?: number; frames?: number; seconds?: number; loud?: number };
export type Approval = { at?: string; changed?: boolean };
export type Group = { id: string; name: string; nodeIds: string[]; folded?: boolean; approved?: Approval | null; virtual?: boolean };
type FaceRow = { name?: string; score?: number; angle?: number; far?: boolean };
type Drawn = { name: string; look?: string; lookFile?: string; angle?: number; characterId?: string; file?: string; assetId?: string; madeAt?: string };
export type Step = { label?: string; fileId?: string; assetId?: string; promptId?: string; index?: number };
type Candidate = { assetId: string; model?: string };
export type Result = {
  status: 'queued' | 'running' | 'done' | 'failed'; error?: string; takeId?: string; startedAt?: string; doing?: 'words' | 'room'; of?: number; build?: string; kind?: Kind; fileId?: string; promptId?: string; index?: number;
  at?: string; placedAt?: string; earlier?: boolean; seconds?: number; took?: number; takes?: number; cut?: boolean;
  check?: { ok: boolean; note?: string; sees?: string; by?: string };
  sound?: { ok?: boolean; expected?: string; heard?: string; issue?: string; beds?: unknown };
  face?: FaceRow & { front?: number; people?: FaceRow[] };
  engine?: { model?: string; preset?: string; steps?: number; perStepSec?: number; slow?: boolean; slowRetried?: boolean; dynamicVram?: boolean; frames?: number };
  steps?: Step[]; drawnFrom?: Drawn[]; sent?: Sent; retook?: (string | string[])[]; passedOver?: string[]; faceLaugh?: string[]; faceUnsure?: string[];
  lipsync?: boolean; lead?: number; startOff?: number; flicker?: number; againLost?: boolean; sungAt?: number; toSong?: boolean; inputs?: string[];
  candidates?: Candidate[]; view?: { assetId: string }; views?: string[]; viewing?: boolean; review?: string[]; scores?: Record<string, number[]>;
  spans?: Laid[]; joined?: unknown[];
};
/** Where a cut lies in the joined film, and what of its video was left out before and after. */
type Laid = { id: string; at: number; seconds: number; before: number; after: number; keep?: number | null; skip?: number | null };
type Sent = {
  pictures?: number; things?: number; people?: { name: string; views?: string[]; clothes?: string }[];
  left?: { name?: string; what?: string; pictures?: number }[];
};
type SongLine = { from: number; to: number; text: string; about?: boolean };
export type Song = {
  seconds: number; bpm?: number; bars?: number[]; wave?: number[]; parts?: { from: number; to: number; name: string }[];
  lines?: SongLine[]; timing?: string; notSung?: string[]; unheard?: boolean;
};
export type BoardFile = { mime: string; name?: string; size?: Size };
/** What a short is made of besides its cuts; `card`: one the person brought is it. */
export type ShortMaterial = { id: string; kind: 'person' | 'clothes' | 'place' | 'thing' | 'dance'; name: string; tell: string; card?: string };
export type ShortCut = { id: string; what: string; line: string; seconds: number; uses: string[]; who?: string; sort?: 'sing' | 'dance' | 'scene' };
/** One of the songs a music video can be made to, and the card it is made on. */
export type MvSong = { title: string; about: string; style: string; lyrics: string; seconds: number; card?: string };
/** One of the stories a short can tell; `plan`: its cuts, once it had them. */
export type ShortStory = { title: string; story: string; end: string; plan?: unknown };
/** A short planned on this board (shared/canvas-short.js): the stories to choose from, its plan until its cards are laid out, and then which card is what. */
export type Short = {
  title: string; story: string; limit: number; materials: ShortMaterial[]; cuts: ShortCut[]; laid?: boolean; again?: boolean; going?: boolean; trouble?: string;
  asked?: string; stories?: ShortStory[]; chosen?: number;
  /** Cut to a song (shared/canvas-mv.js): the songs to choose from, the card of the chosen one, and the stretch of it the cuts lie on. */
  kind?: 'mv'; ratio?: '16:9' | '9:16'; songs?: MvSong[]; song?: string; whole?: boolean; span?: { from: number; to: number };
  cards?: Record<string, string>; film?: string; written?: Record<string, string>; choosing?: string[]; notes?: Record<string, { why: string; takeId?: string }>;
};
export type BoardState = { active?: { nodeId: string; startedAt: string } | null; queued?: string[]; short?: { step: 'songs' | 'measure' | 'words' | 'looks' | 'make' | 'again'; nodeId: string } | null };
export type Board = {
  id: string; name: string; environmentId: string; revision: number; layoutRevision: number;
  /** Its cards are made by hand (open-card.ts): every take stays in its card; `shown` says which one it shows. */
  short?: Short;
  direct?: boolean; takes?: Record<string, Take[]>; shown?: Record<string, string>;
  preset?: { id: string; gated?: boolean; options?: { way?: string; ratio?: string; seconds?: number } } | null;
  story?: { storyId: string; sceneId: string } | null; limits?: { cards?: number }; stages?: { pictures?: Approval | null };
  nodes: Card[]; wires: Wire[]; groups: Group[]; results: Record<string, Result>; state?: BoardState;
  files: Record<string, BoardFile>; songs?: Record<string, Song>; kept?: Record<string, unknown>; asks?: Ask[];
};
export type BoardRow = {
  id: string; name: string; environmentId?: string; cards?: number; createdAt?: string; updatedAt?: string;
  cover?: { promptId: string; index?: number } | null; film?: { fileId: string } | null; preset?: string | null;
};
type RecordCard = { id: string; title: string; state: string; off?: string; againFor?: string[] };
export type Ask = {
  id: string; at: string; status: string; text: string; say?: string; error?: string; provider?: string; model?: string; reasoning?: string; took?: number;
  cardIds: string[]; added?: string[]; made?: string[]; changed?: { id: string; was?: Record<string, unknown> }[]; preset?: string; pick?: number; others?: boolean;
  record?: { cards?: RecordCard[]; notDone?: { title: string; keys: string[] }[] };
  wants?: { op: string; title?: string; from?: string; to?: string }[]; fixed?: string[]; checks?: { ok: boolean; title?: string; note?: string }[];
  watching?: string[]; skipped?: number; why?: { code?: string; op?: string; what?: string }[]; looked?: boolean; found?: number; searched?: string[];
  offer?: { assetId: string; name?: string; kind?: string }[]; stuck?: string[]; another?: Record<string, { how?: string }[]>; [key: string]: unknown;
};
export type AngleSet = { madeAt?: string; pictures: { file: string; target: number }[] };
/** What a card shows: what it made, a file put into it, or something from the library. */
export type Shown = { kind: Kind; url: string; key: string; thumb?: string; size?: Size };
