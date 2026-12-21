// Validasi episode & aset kit dengan zod (execution-plan F1): pesan galat ditulis agar bisa dikirim balik ke AI
// sutradara apa adanya ("path: masalah (pilihan: …)"). Bentuk data dicek di sini; rujukan antar-bagian
// (tokoh di scene, titik di lokasi, id gesture, dst) dicek checkEpisode() di timeline.ts.
import { z } from 'zod';
import { BGM, SFX } from './audio/library';
import { LIGHTING_PRESETS, PROPS } from './environment/catalog';
import { GESTURES } from './motion/library';
import { JOINT_LIMITS, poseViolations } from './motion/limits';
import { checkEpisode } from './timeline';
import { objectTemplateSchema } from './object-template';
import type { AnimEpisode, CharacterSpec, EnvironmentSpec, Pose } from './types';
import {
  ACCESSORIES, BOTTOMS, BUILDS, CAMERA_MOTIONS, CAMERA_PRESETS, EASES, EXPRESSIONS, FACIAL_HAIR, HAIR_STYLES, JOINTS, OBJECT_ACTIONS,
  OVERLAY_ALIGNMENTS, OVERLAY_VERTICAL_POSITIONS, SHOES, TOPS,
} from './types';

const ids = <T extends { id: string }>(xs: readonly T[]) => xs.map((x) => x.id) as [string, ...string[]];
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'warna harus hex #rrggbb');
const id = z.string().regex(/^[a-z0-9_]+$/, 'id hanya huruf kecil, angka, garis bawah').max(60);
const sec = z.number().min(0).max(60);
const vec3 = z.tuple([z.number(), z.number(), z.number()]);

const model = z.string().min(1).max(200);
export const ttsVoiceSchema = z.strictObject({
  mode: z.literal('tts'), model, voice: z.string().max(100).optional(), speed: z.number().min(0.5).max(2).optional(),
  instructions: z.string().max(500).optional(),
});
export const voiceSchema = z.discriminatedUnion('mode', [
  ttsVoiceSchema,
  z.strictObject({
    mode: z.literal('vc'), model, character: z.string().max(100).optional(), voiceRef: z.string().max(60).optional(),
    pitch: z.number().min(-2).max(2).optional(),
  }).refine((v) => !(v.character && v.voiceRef), { message: 'pilih salah satu: character atau voiceRef' }),
]);

const beatAudio = z.strictObject({
  source: z.enum(['vc', 'tts', 'temp', 'asli']),
  takeFileId: z.string().max(100).optional(),
  fileId: z.string().min(1).max(100),
  durationMs: z.number().int().min(100).max(60000),
  hash: z.string().max(100),
  line: z.string().max(400),
  voiceKey: z.string().max(300),
  visemes: z.string().max(4000).optional(),
  words: z.array(z.strictObject({ word: z.string().max(60), startMs: z.number().min(0), endMs: z.number().min(0) })).max(200).optional(),
});

export const characterSchema = z.strictObject({
  id,
  name: z.string().min(1).max(40),
  body: z.strictObject({ build: z.enum(BUILDS), height: z.number().min(0.8).max(1.25), skin: hex }),
  head: z.strictObject({ hair: z.enum(HAIR_STYLES), hairColor: hex, facialHair: z.enum(FACIAL_HAIR).optional() }),
  outfit: z.strictObject({
    top: z.enum(TOPS), topColor: hex, shirtColor: hex.optional(),
    bottom: z.enum(BOTTOMS).optional(), bottomColor: hex,
    shoes: z.enum(SHOES).optional(), shoeColor: hex,
  }),
  accessories: z.array(z.enum(ACCESSORIES)).max(4).optional(),
  personality: z.string().max(300).optional(),
  voice: voiceSchema.optional(),
  objectTemplate: objectTemplateSchema.optional(),
});

const camera = z.strictObject({
  preset: z.enum(CAMERA_PRESETS),
  target: z.string().optional(),
  from: z.string().optional(),
  motion: z.enum(CAMERA_MOTIONS).optional(),
  intensity: z.number().min(0).max(1).optional(),
  orbit: z.number().min(-75).max(75).optional(),
  tilt: z.number().min(-30).max(45).optional(),
  zoom: z.number().min(0.5).max(2).optional(),
  shift: z.tuple([z.number().min(-0.5).max(0.5), z.number().min(-0.5).max(0.5)]).optional(),
});

const gestureId = z.enum(ids(GESTURES));
const expression = z.enum(EXPRESSIONS);
const hand = z.enum(['R', 'L']);
const handheld = z.enum(PROPS.filter((p) => p.handheld).map((p) => p.id) as [string, ...string[]]);
const overlaySchema = z.strictObject({
  headline: z.string().max(60).optional(),
  subtext: z.string().max(90).optional(),
  tag: z.string().max(20).optional(),
  fontSize: z.strictObject({
    tag: z.number().int().min(14).max(64).optional(),
    headline: z.number().int().min(28).max(120).optional(),
    subtext: z.number().int().min(18).max(80).optional(),
  }).optional(),
  position: z.strictObject({
    horizontal: z.enum(OVERLAY_ALIGNMENTS).optional(),
    vertical: z.enum(OVERLAY_VERTICAL_POSITIONS).optional(),
  }).optional(),
});

const beat = z.strictObject({
  speaker: z.string(),
  line: z.string().min(1).max(220),
  durationMs: z.number().int().min(200).max(30000).optional(),
  audio: z.union([z.string(), beatAudio]).optional(),
  visemes: z.string().optional(),
  expression: expression.optional(),
  gestures: z.array(z.strictObject({ gesture: gestureId, at: sec, actor: z.string().optional(), target: z.string().optional() })).max(6).optional(),
  objectActions: z.array(z.union([
    z.strictObject({ animationId: id, at: sec, actor: z.string().optional() }),
    z.strictObject({ action: z.enum(OBJECT_ACTIONS), at: sec, actor: z.string().optional() }),
  ])).max(8).optional(),
  lookAt: z.string().optional(),
  camera: camera.optional(),
  facing: z.record(z.string(), z.string()).optional(),
  rotate: z.record(z.string(), z.number().min(-180).max(180)).optional(),
  locked: z.array(z.enum(['camera', 'facing', 'gestures', 'objectActions'])).max(4).optional(),
  reactions: z.array(z.strictObject({
    character: z.string(), at: sec, expression: expression.optional(), gesture: gestureId.optional(), target: z.string().optional(),
  })).max(6).optional(),
  moves: z.array(z.strictObject({ actor: z.string().optional(), at: sec, to: z.string(), speed: z.number().min(0.2).max(2).optional() })).max(4).optional(),
  items: z.array(z.strictObject({ actor: z.string().optional(), at: sec, hand, item: handheld.nullable() })).max(4).optional(),
  sfx: z.array(z.strictObject({ id: z.enum(ids(SFX)), at: sec, volume: z.number().min(0).max(2).optional() })).max(4).optional(),
  offsetMs: z.number().int().min(-2000).max(5000).optional(),
  gapAfterMs: z.number().int().min(0).max(5000).optional(),
});

const scene = z.strictObject({
  id,
  environment: z.string(),
  camera,
  actors: z.array(z.strictObject({
    character: z.string(),
    spawn: z.string(),
    pose: z.enum(['berdiri', 'duduk']).optional(),
    expression: expression.optional(),
    facing: z.string().optional(),
    holding: z.strictObject({ R: handheld.optional(), L: handheld.optional() }).optional(),
    offset: z.tuple([z.number().min(-0.5).max(0.5), z.number().min(-0.5).max(0.5)]).optional(),
    rotate: z.number().min(-180).max(180).optional(),
    headRotate: z.number().min(-45).max(45).optional(),
  })).min(1).max(4),
  beats: z.array(beat).min(1).max(30),
  overlay: overlaySchema.optional(),
  padAfterMs: z.number().int().min(0).max(5000).optional(),
  locked: z.array(z.enum(['camera', 'actors'])).max(2).optional(),
});

const xz = z.tuple([z.number().min(-10).max(10), z.number().min(-10).max(10)]);
export const environmentSchema = z.strictObject({
  id,
  description: z.string().min(1).max(300),
  room: z.strictObject({
    width: z.number().min(2).max(12), depth: z.number().min(2).max(12), height: z.number().min(2).max(5).optional(),
    wallColor: hex, trimColor: hex.optional(),
    floor: z.enum(['kayu', 'keramik', 'karpet', 'vinil']), floorColor: hex.optional(),
    rug: z.strictObject({ color: hex, at: xz, size: z.tuple([z.number().min(0.3).max(8), z.number().min(0.3).max(8)]) }).optional(),
  }),
  props: z.array(z.strictObject({
    prop: z.enum(ids(PROPS)),
    at: z.union([xz, z.tuple([z.number(), z.number().min(0).max(4), z.number()])]),
    rot: z.number().min(-360).max(360).optional(),
    scale: z.number().min(0.3).max(3).optional(),
    color: hex.optional(),
    seat: id.optional(),
  })).max(60),
  spawns: z.record(id, xz),
  lighting: z.enum(LIGHTING_PRESETS),
});

export const episodeSchema = z.strictObject({
  version: z.literal(1),
  kitVersion: z.string(),
  meta: z.strictObject({ title: z.string().min(1).max(120), fps: z.number().int().min(1).max(60), language: z.string().regex(/^[a-z]{2}$/).optional() }),
  style: z.enum(['toy', 'flat']),
  narrator: z.strictObject({ voice: ttsVoiceSchema }).optional(),
  characters: z.record(z.string(), characterSchema),
  environments: z.record(z.string(), environmentSchema).optional(),
  overlay: overlaySchema.optional(),
  scenes: z.array(scene).min(1).max(12),
  bgm: z.strictObject({ id: z.enum(ids(BGM)), volume: z.number().min(0).max(2).optional() }).optional(),
  debug: z.strictObject({ rawMotion: z.boolean().optional() }).optional(),
});

const jointKey = z.enum(JOINTS);
export const poseSchema = z.strictObject({ id, description: z.string().min(1).max(200), joints: z.partialRecord(jointKey, vec3) });
export const gestureSchema = z.strictObject({
  id,
  description: z.string().min(1).max(200),
  tags: z.array(z.string()).max(8).optional(),
  keys: z.array(z.strictObject({ at: sec, pose: z.string(), ease: z.enum(EASES).optional() })).min(2).max(16),
  root: z.array(z.strictObject({ at: sec, move: vec3, dur: z.number().min(0.05).max(3).optional(), ease: z.enum(EASES).optional() })).max(4).optional(),
  hold: z.number().min(0).max(10).nullable().optional(),
  release: z.number().min(0.05).max(3).optional(),
  aim: z.enum(['R', 'L']).optional(),
  upperBodyOnly: z.boolean().optional(),
});

// Bukti tipe: keluaran skema harus cocok dengan tipe kit (gagal kompilasi bila salah satu berubah sendirian).
type Assignable<A, B> = A extends B ? true : false;
const typeChecks: [
  Assignable<z.infer<typeof episodeSchema>, AnimEpisode>,
  Assignable<z.infer<typeof characterSchema>, CharacterSpec>,
  Assignable<z.infer<typeof environmentSchema>, EnvironmentSpec>,
  Assignable<z.infer<typeof poseSchema>, Pose>,
] = [true, true, true, true];
void typeChecks;

export interface Issue { path: string; message: string }
export type Validated<T> = { ok: true; value: T; issues: [] } | { ok: false; issues: Issue[] };

const pathOf = (p: readonly PropertyKey[]) => p.reduce<string>((acc, k) => (typeof k === 'number' ? `${acc}[${k}]` : acc ? `${acc}.${String(k)}` : String(k)), '');

/** Ubah issue zod jadi kalimat pendek berbahasa Indonesia untuk manusia & AI. */
function describe(iss: z.core.$ZodIssue): string {
  switch (iss.code) {
    case 'invalid_value': {
      const vals = iss.values.map(String);
      return `nilai tidak dikenal (pilihan: ${vals.length > 40 ? `${vals.slice(0, 40).join(', ')}, …` : vals.join(', ')})`;
    }
    case 'invalid_type': return `harus ${iss.expected}`;
    case 'too_small': return iss.origin === 'array' ? `minimal ${String(iss.minimum)} item` : iss.origin === 'string' ? `minimal ${String(iss.minimum)} karakter` : `minimal ${String(iss.minimum)}`;
    case 'too_big': return iss.origin === 'array' ? `maksimal ${String(iss.maximum)} item` : iss.origin === 'string' ? `maksimal ${String(iss.maximum)} karakter` : `maksimal ${String(iss.maximum)}`;
    case 'unrecognized_keys': return `kunci tidak dikenal: ${iss.keys.join(', ')}`;
    case 'invalid_union': return 'bentuk tidak cocok dengan format yang diizinkan';
    default: return iss.message;
  }
}

function zodIssues(err: z.ZodError): Issue[] {
  return err.issues.map((i) => ({ path: pathOf(i.path), message: describe(i) }));
}

/** Validasi penuh episode: bentuk (zod) lalu rujukan (checkEpisode). */
export function validateEpisode(input: unknown): Validated<AnimEpisode> {
  const r = episodeSchema.safeParse(input);
  if (!r.success) return { ok: false, issues: zodIssues(r.error) };
  const ep = r.data as AnimEpisode;
  const ref = checkEpisode(ep).map((m) => {
    const i = m.indexOf(': ');
    return i > 0 && /^[\w[\].]+$/.test(m.slice(0, i)) ? { path: m.slice(0, i), message: m.slice(i + 2) } : { path: '', message: m };
  });
  return ref.length ? { ok: false, issues: ref } : { ok: true, value: ep, issues: [] };
}

/** Validasi pose (buatan AI di F4): bentuk + batas sendi. */
export function validatePose(input: unknown): Validated<Pose> {
  const r = poseSchema.safeParse(input);
  if (!r.success) return { ok: false, issues: zodIssues(r.error) };
  const v = poseViolations(r.data.joints);
  return v.length ? { ok: false, issues: v.map((m) => ({ path: `joints.${m.split(' ')[0]}`, message: `di luar batas sendi: ${m}` })) } : { ok: true, value: r.data, issues: [] };
}

export function validateCharacter(input: unknown): Validated<CharacterSpec> {
  const r = characterSchema.safeParse(input);
  return r.success ? { ok: true, value: r.data, issues: [] } : { ok: false, issues: zodIssues(r.error) };
}

export function validateEnvironment(input: unknown): Validated<EnvironmentSpec> {
  const r = environmentSchema.safeParse(input);
  return r.success ? { ok: true, value: r.data, issues: [] } : { ok: false, issues: zodIssues(r.error) };
}

/** Satu baris per masalah — format yang dikirim balik ke AI untuk perbaikan otomatis. */
export const formatIssues = (issues: Issue[]) => issues.map((i) => `- ${i.path || '(episode)'}: ${i.message}`).join('\n');

export { JOINT_LIMITS };
