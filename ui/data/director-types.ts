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
  recipeId?: string; modelName?: string; steps?: number; cfg?: number; editEngine?: string; videoModel?: string; via?: 'image' | 'reference'; loras?: Lora[]; voiceId?: string;
  engine?: 'swap'; pace?: 'fast'; begin?: number; skip?: number; keep?: number; move?: string; mute?: boolean; tight?: boolean;
  about?: string; titled?: boolean; subtitled?: boolean; captionAt?: string; sound?: JoinSound;
  /** A video kept for its sound alone, laid under the cuts it names ("C1-C5"). */
  ambience?: boolean; cuts?: string;
  /** A picture of one thing, or of clothes someone wears: not one a cut begins on. */
  prop?: boolean; worn?: boolean;
};
type Wire = { id: string; from: string; to: string };
export type Approval = { at?: string; changed?: boolean };
export type Group = { id: string; name: string; nodeIds: string[]; folded?: boolean; approved?: Approval | null; virtual?: boolean };
type FaceRow = { name?: string; score?: number; angle?: number; far?: boolean };
type Drawn = { name: string; look?: string; lookFile?: string; angle?: number; characterId?: string; file?: string; assetId?: string; madeAt?: string };
export type Step = { label?: string; fileId?: string; assetId?: string; promptId?: string; index?: number };
type Candidate = { assetId: string; model?: string };
export type Result = {
  status: 'queued' | 'running' | 'done' | 'failed'; error?: string; kind?: Kind; fileId?: string; promptId?: string; index?: number;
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
export type BoardState = { active?: { nodeId: string; startedAt: string } | null; queued?: string[] };
export type Board = {
  id: string; name: string; environmentId: string; revision: number; layoutRevision: number;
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
  cardIds: string[]; added?: string[]; made?: string[]; changed?: { id: string; was?: Record<string, unknown> }[]; preset?: string;
  record?: { cards?: RecordCard[]; notDone?: { title: string; keys: string[] }[] };
  wants?: { op: string; title?: string; from?: string; to?: string }[]; fixed?: string[]; checks?: { ok: boolean; title?: string; note?: string }[];
  watching?: string[]; skipped?: number; why?: { code?: string; op?: string; what?: string }[]; looked?: boolean; found?: number; searched?: string[];
  offer?: { assetId: string; name?: string; kind?: string }[]; stuck?: string[]; another?: Record<string, { how?: string }[]>; [key: string]: unknown;
};
export type AngleSet = { madeAt?: string; pictures: { file: string; target: number }[] };
/** What a card shows: what it made, a file put into it, or something from the library. */
export type Shown = { kind: Kind; url: string; key: string; thumb?: string; size?: Size };
