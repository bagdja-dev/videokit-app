// Registry kit (P5: sumber kebenaran): semua id yang boleh dipakai AI sutradara & penyusun, dalam satu tempat.
// registryForPrompt() = ringkasan padat untuk prompt LLM (F2b); galeri /dev/anim-kit/ membaca data yang sama.
import { BGM, SFX } from './audio/library';
import { LIGHTING_PRESETS, LOCATIONS, PROPS, spawnsOf } from './environment/catalog';
import { GESTURES, POSES } from './motion/library';
import {
  ACCESSORIES, BOTTOMS, BUILDS, CAMERA_MOTIONS, CAMERA_PRESETS, EXPRESSIONS, FACIAL_HAIR, HAIR_STYLES, SHOES, TOPS,
} from './types';

/** Naikkan setiap kali id dihapus/diganti artinya (episode lama menyimpan kitVersion untuk migrasi). */
export const KIT_VERSION = '2026.12.1';

export const CAMERA_DESCRIPTIONS: Record<(typeof CAMERA_PRESETS)[number], string> = {
  wide: 'semua tokoh terlihat utuh — pembuka & penutup scene',
  medium: 'satu tokoh setengah badan — dialog biasa',
  closeup: 'wajah & bahu — reaksi, kalimat penting',
  extreme_closeup: 'wajah penuh layar — punchline, kaget',
  top_down: 'dari atas — situasi/denah, kesan "diawasi"',
  low_angle: 'dari bawah — tokoh tampak berkuasa/sombong',
  over_shoulder: 'dari balik bahu tokoh `from` ke wajah `target` — percakapan dua arah',
};
export const CAMERA_MOTION_DESCRIPTIONS: Record<(typeof CAMERA_MOTIONS)[number], string> = {
  static: 'diam',
  slow_zoom_in: 'mendekat pelan — ketegangan naik',
  slow_zoom_out: 'menjauh pelan — penutup/canggung',
  pan: 'geser pelan ke samping',
  shake: 'guncang singkat — kaget, gebrak meja',
  whip_to: 'sapuan cepat ke subjek — transisi lucu',
  orbit: 'memutari subjek perlahan — momen dramatis',
};

export const registry = {
  kitVersion: KIT_VERSION,
  expressions: EXPRESSIONS,
  poses: POSES.map((p) => ({ id: p.id, description: p.description })),
  gestures: GESTURES.map((g) => ({ id: g.id, description: g.description, tags: g.tags ?? [], aim: g.aim ?? null, holds: g.hold === null })),
  locations: LOCATIONS.map((l) => {
    const sp = spawnsOf(l);
    return {
      id: l.id, description: l.description, lighting: l.lighting,
      spawns: Object.keys(sp).filter((k) => !sp[k]!.seat),
      seats: Object.keys(sp).filter((k) => !!sp[k]!.seat),
    };
  }),
  props: PROPS,
  handheld: PROPS.filter((p) => p.handheld).map((p) => p.id),
  lighting: LIGHTING_PRESETS,
  camera: { presets: CAMERA_DESCRIPTIONS, motions: CAMERA_MOTION_DESCRIPTIONS },
  sfx: SFX,
  bgm: BGM,
  character: { builds: BUILDS, hair: HAIR_STYLES, facialHair: FACIAL_HAIR, tops: TOPS, bottoms: BOTTOMS, shoes: SHOES, accessories: ACCESSORIES },
} as const;

/**
 * Ringkasan padat untuk prompt AI sutradara: hanya id + makna singkat. Target ±2–3 rb token agar murah
 * dikirim di setiap permintaan (overview §6).
 */
export function registryForPrompt(): string {
  const r = registry;
  const lines: string[] = [];
  lines.push(`KIT ${r.kitVersion}`);
  lines.push(`EKSPRESI: ${r.expressions.join(', ')}`);
  lines.push('GESTURE (id — makna [tag]; * = bisa diarahkan ke target; ∞ = bertahan sampai gesture berikutnya):');
  for (const g of r.gestures) lines.push(`- ${g.id}${g.aim ? '*' : ''}${g.holds ? '∞' : ''} — ${g.description} [${g.tags.join(', ')}]`);
  lines.push('LOKASI (id — isi; titik berdiri; kursi untuk pose "duduk"):');
  for (const l of r.locations) lines.push(`- ${l.id} — ${l.description}; berdiri: ${l.spawns.join(', ')}${l.seats.length ? `; kursi: ${l.seats.join(', ')}` : ''}`);
  lines.push(`BARANG DI TANGAN: ${r.handheld.join(', ')}`);
  lines.push('KAMERA preset:');
  for (const [k, v] of Object.entries(r.camera.presets)) lines.push(`- ${k} — ${v}`);
  lines.push(`KAMERA motion: ${Object.entries(r.camera.motions).map(([k, v]) => `${k} (${v})`).join('; ')}`);
  lines.push(`SFX: ${r.sfx.map((s) => `${s.id} (${s.description})`).join('; ')}`);
  lines.push(`BGM: ${r.bgm.map((s) => `${s.id} (${s.description})`).join('; ')}`);
  return lines.join('\n');
}
