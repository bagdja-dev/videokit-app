// Prompt sutradara AI (overview §6): dibangun dari registry kit + pemeran + personality + aturan. Tiga tugas:
// naskah (ide → dialog), storyboard (naskah → scene/beat JSON), revisi scene (scene + instruksi → scene pengganti).
import { z } from 'zod';
import { LOCATIONS, spawnsOf } from '../environment/catalog';
import { registryForPrompt } from '../registry';
import { objectTemplateMovementOptions } from '../object-template';
import type { Issue } from '../schema';
import { formatIssues } from '../schema';
import type { AnimEpisode, CharacterSpec, EnvironmentSpec, SceneSpec } from '../types';
import { NARRATOR } from '../types';

export interface LlmMessage { role: 'system' | 'user' | 'assistant'; content: string }

// ── Naskah ───────────────────────────────────────────────────────────────────────────────────────────────────

export const scriptSchema = z.strictObject({
  title: z.string().min(1).max(120),
  lines: z.array(z.strictObject({
    speaker: z.string().min(1).max(60),
    line: z.string().min(1).max(220),
    direction: z.string().max(160).optional(),
  })).min(2).max(40),
});
export type AnimScript = z.infer<typeof scriptSchema>;

/** Naskah sebagai teks `TOKOH : kalimat (arahan)` — dipakai di prompt storyboard & editor naskah (F3). */
export function scriptToText(script: AnimScript, cast: Record<string, CharacterSpec>): string {
  return script.lines.map((l) => `${l.speaker === NARRATOR ? 'NARATOR' : cast[l.speaker]?.name ?? l.speaker} : ${l.line}${l.direction ? ` (${l.direction})` : ''}`).join('\n');
}

function castBlock(cast: Record<string, CharacterSpec>): string {
  return Object.values(cast).map((c) => `- ${c.id} — ${c.name}${c.objectTemplate
    ? ` (hewan/objek ${c.objectTemplate.species}; gerakan Galeri: ${objectTemplateMovementOptions(c.objectTemplate)
      .map((option) => `${option.kind === 'animation' ? option.animationId : option.action} (${option.label})`).join(', ') || 'tidak ada'})`
    : ''}${c.personality ? `: ${c.personality}` : ''}`).join('\n');
}

function locationsBlock(extra: Record<string, EnvironmentSpec> | undefined): string {
  if (!extra || !Object.keys(extra).length) return '';
  const lines = Object.values(extra).map((l) => {
    const sp = spawnsOf(l);
    const stand = Object.keys(sp).filter((k) => !sp[k]!.seat), seats = Object.keys(sp).filter((k) => !!sp[k]!.seat);
    return `- ${l.id} — ${l.description}; berdiri: ${stand.join(', ')}${seats.length ? `; kursi: ${seats.join(', ')}` : ''}`;
  });
  return `LOKASI MILIK AKUN:\n${lines.join('\n')}`;
}

const LANG: Record<string, string> = { id: 'Bahasa Indonesia', en: 'English', su: 'Bahasa Sunda', jv: 'Bahasa Jawa' };
const langName = (code = 'id') => LANG[code] ?? code;

export interface ScriptInput {
  idea: string;
  cast: Record<string, CharacterSpec>;
  /** Target durasi (detik). Default 40. */
  targetSeconds?: number;
  language?: string;
  /** Narator boleh dipakai. Default true. */
  narrator?: boolean;
}

export function scriptMessages(input: ScriptInput): LlmMessage[] {
  const secs = input.targetSeconds ?? 40;
  const narrator = input.narrator ?? true;
  return [
    {
      role: 'system',
      content: [
        'Kamu penulis naskah video pendek vertikal (9:16) beranimasi 3D bergaya mainan, untuk media sosial.',
        `Tulis dialog dalam ${langName(input.language)}. Kalimat pendek dan alami diucapkan, maksimal 220 karakter per baris.`,
        `Durasi total ±${secs} detik (±13 karakter per detik ucapan). Pembuka langsung masuk ke situasi, akhiri dengan punchline.`,
        'Hanya pakai tokoh di daftar PEMERAN; dialog dan sikap tiap tokoh konsisten dengan personality-nya.',
        narrator ? `Narator boleh dipakai seperlunya dengan speaker "${NARRATOR}".` : 'Jangan memakai narator.',
        '`direction` = arahan akting singkat (emosi, gerak, jeda), opsional.',
        'Jawab HANYA satu objek JSON: {"title": string, "lines": [{"speaker": id_tokoh, "line": string, "direction"?: string}]}.',
      ].join('\n'),
    },
    { role: 'user', content: `PEMERAN:\n${castBlock(input.cast)}\n\nIDE:\n${input.idea.trim()}` },
  ];
}

/** Validasi naskah: bentuk + speaker ada di pemeran. */
export function validateScript(raw: unknown, cast: Record<string, CharacterSpec>, narrator = true): { ok: true; value: AnimScript } | { ok: false; issues: Issue[] } {
  const r = scriptSchema.safeParse(raw);
  if (!r.success) return { ok: false, issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
  const allowed = new Set([...Object.keys(cast), ...(narrator ? [NARRATOR] : [])]);
  const issues = r.data.lines.flatMap((l, i) => (allowed.has(l.speaker) ? [] : [{ path: `lines[${i}].speaker`, message: `"${l.speaker}" bukan pemeran (pilihan: ${[...allowed].join(', ')})` }]));
  return issues.length ? { ok: false, issues } : { ok: true, value: r.data };
}

// ── Storyboard & revisi scene ────────────────────────────────────────────────────────────────────────────────

/** Format scene untuk LLM — sepadan dengan schema.ts (bagian yang ditulis AI saja). */
const SCENE_FORMAT = `FORMAT SCENE (JSON):
{
  "id": "huruf_kecil_angka_garis_bawah",
  "environment": "id lokasi",
  "camera": { "preset": "...", "target"?: "id tokoh", "from"?: "id tokoh (over_shoulder)", "motion"?: "...", "intensity"?: 0..1 },
  "actors": [ { "character": "id tokoh", "spawn": "titik berdiri/kursi lokasi", "pose"?: "berdiri"|"duduk" (duduk hanya di kursi),
               "expression"?: "...", "facing"?: "id tokoh"|"kamera", "holding"?: { "R"?: "barang", "L"?: "barang" } } ],   // 1–4 tokoh, satu titik satu tokoh
  "beats": [ {                                                    // 1–30 beat; satu beat = satu kalimat
      "speaker": "id tokoh di scene" | "${NARRATOR}",
      "line": "kalimat persis dari naskah",
      "expression"?: "...",
      "gestures"?: [ { "gesture": "id", "at": detik_sejak_awal_beat, "actor"?: "id tokoh (default pembicara)", "target"?: "id tokoh|kamera|barang" } ],
      "objectActions"?: [ { "animationId": "id gerakan kustom dari PEMERAN", "at": detik_sejak_awal_beat, "actor"?: "id template hewan/objek" } | { "action": "preset lama dari PEMERAN", "at": detik_sejak_awal_beat, "actor"?: "id template hewan/objek" } ],
      "lookAt"?: "id tokoh"|"kamera",
      "camera"?: { ...cut kamera khusus beat ini... },
      "reactions"?: [ { "character": "id tokoh", "at": detik, "expression"?: "...", "gesture"?: "id", "target"?: "..." } ],
      "moves"?: [ { "actor"?: "id", "at": detik, "to": "titik lokasi", "speed"?: 0.2..2 } ],
      "items"?: [ { "actor"?: "id", "at": detik, "hand": "R"|"L", "item": "barang"|null } ],
      "sfx"?: [ { "id": "sfx_…", "at": detik, "volume"?: 0..2 } ],
      "gapAfterMs"?: jeda_setelah_beat_ms (0–5000)
  } ],
  "overlay"?: { "headline"?: "≤60 huruf", "subtext"?: "≤90", "tag"?: "≤20" },
  "padAfterMs"?: ms
}
ATURAN: pakai HANYA id yang ada di KIT/PEMERAN/LOKASI; jangan menulis durasi audio, "audio", "durationMs", atau "visemes" (diisi sistem).
Field bertanda ? boleh dihilangkan: hapus key-nya, jangan diisi null/"" (kecuali "item": null untuk melepas barang).
Beat narator: tidak ada tokoh yang bicara, jadi gestures/moves/items wajib menyebut "actor" dan tanpa lookAt.
Untuk hewan/objek gunakan objectActions, bukan gestures manusia. Pilih animationId persis dari daftar gerakan Galeri milik aktor tersebut; hanya gunakan action preset lama jika id preset itu tercantum di daftar gerakannya.
Jangan beri pose "duduk" pada hewan/objek; gunakan objectActions dengan action "sit".
Variasikan kamera (wide untuk pembuka, closeup untuk reaksi & punchline) dan beri gesture yang menguatkan kalimat.`;

function directorSystem(): string {
  return [
    'Kamu sutradara animasi 3D bergaya mainan untuk video pendek vertikal 9:16. Ubah naskah menjadi scene & beat JSON.',
    SCENE_FORMAT,
    registryForPrompt(),
  ].join('\n\n');
}

export interface StoryboardInput {
  script: AnimScript;
  cast: Record<string, CharacterSpec>;
  /** Lokasi milik akun (selain lokasi kit). */
  environments?: Record<string, EnvironmentSpec>;
  /** Lokasi yang diminta pengguna (opsional). */
  locationHint?: string;
}

export function storyboardMessages(input: StoryboardInput): LlmMessage[] {
  const user = [
    `PEMERAN:\n${castBlock(input.cast)}`,
    locationsBlock(input.environments),
    input.locationHint ? `LOKASI YANG DIMINTA: ${input.locationHint}` : '',
    `JUDUL: ${input.script.title}`,
    `NASKAH (id speaker → kalimat):\n${input.script.lines.map((l) => `${l.speaker}: ${l.line}${l.direction ? ` (${l.direction})` : ''}`).join('\n')}`,
    'Bagi naskah menjadi 1–6 scene; setiap baris naskah menjadi satu beat dengan kalimat yang sama persis dan urutan yang sama.',
    'Jawab HANYA satu objek JSON: {"scenes": [scene, ...], "bgm"?: {"id": "bgm_…", "volume"?: 0..2}}.',
  ].filter(Boolean).join('\n\n');
  return [{ role: 'system', content: directorSystem() }, { role: 'user', content: user }];
}

export interface ReviseSceneInput {
  episode: AnimEpisode;
  sceneIndex: number;
  instruction: string;
}

/** Scene tanpa data sistem (audio, durasi, viseme) — yang dikirim ke LLM. */
export function sceneForPrompt(scene: SceneSpec): SceneSpec {
  const s = structuredClone(scene);
  for (const b of s.beats) { delete b.audio; delete b.durationMs; delete b.visemes; }
  return s;
}

export function reviseSceneMessages(input: ReviseSceneInput): LlmMessage[] {
  const ep = input.episode;
  const scene = ep.scenes[input.sceneIndex];
  if (!scene) throw new Error(`Scene ${input.sceneIndex} tidak ada`);
  const user = [
    `PEMERAN:\n${castBlock(ep.characters)}`,
    locationsBlock(ep.environments),
    `SCENE ${input.sceneIndex + 1} SEKARANG:\n${JSON.stringify(sceneForPrompt(scene))}`,
    `INSTRUKSI REVISI:\n${input.instruction.trim()}`,
    'Kembalikan scene pengganti lengkap. Pertahankan kalimat yang tidak diminta berubah (persis sama) agar rekaman suaranya tetap terpakai.',
    'Jawab HANYA satu objek JSON: {"scene": scene}.',
  ].filter(Boolean).join('\n\n');
  return [{ role: 'system', content: directorSystem() }, { role: 'user', content: user }];
}

/** Pesan perbaikan: jawaban sebelumnya + daftar galat validasi (format formatIssues). */
export function repairMessages(previous: LlmMessage[], answer: string, issues: Issue[]): LlmMessage[] {
  return [
    ...previous,
    { role: 'assistant', content: answer },
    {
      role: 'user',
      content: `JSON di atas tidak valid:\n${formatIssues(issues)}\n\nPerbaiki semua masalah itu dan kirim ulang objek JSON lengkap dengan format yang sama, tanpa penjelasan.`,
    },
  ];
}

export const BUILTIN_LOCATION_IDS = LOCATIONS.map((l) => l.id);
