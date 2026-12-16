// Episode uji F1 (execution plan F1 "E2E"): ditulis tangan, ±30 dtk, 3 tokoh, 3 scene, 2 lokasi, jalan & duduk,
// barang di tangan, SFX, BGM, overlay teks. Niche: satire kantor/birokrasi (keputusan 17 Des 2026).
import { KIT_VERSION } from '../registry';
import type { AnimEpisode, CharacterSpec, StyleId } from '../types';
import { SAMPLE_CHARACTERS } from './f0-office';

export const F1_CHARACTERS: Record<string, CharacterSpec> = {
  ...SAMPLE_CHARACTERS,
  char_dimas: {
    id: 'char_dimas',
    name: 'Dimas',
    body: { build: 'sedang', height: 1.0, skin: '#d9a77c' },
    head: { hair: 'belah_samping', hairColor: '#1d140f' },
    outfit: { top: 'kemeja', topColor: '#8fb8de', bottom: 'celana', bottomColor: '#2b2f3a', shoes: 'sepatu_kets', shoeColor: '#3a3f4a' },
    accessories: ['jam_tangan'],
    personality: 'fresh graduate polos, sabar tapi mulai lelah',
  },
};

/** Kalimat — juga dipakai scripts/make-anim-samples.mjs untuk audio uji (TTS macOS, bukan suara final). */
export const F1_LINES = [
  { id: 'f1_01', speaker: 'char_dimas', text: 'Permisi, Mbak. Mau legalisir ijazah.' },
  { id: 'f1_02', speaker: 'char_mbak_sari', text: 'Fotokopinya sudah dilegalisir belum, Mas?' },
  { id: 'f1_03', speaker: 'char_dimas', text: 'Lho, justru itu yang mau dilegalisir.' },
  { id: 'f1_04', speaker: 'char_mbak_sari', text: 'Minta tanda tangan Pak Bowo dulu, ya.' },
  { id: 'f1_05', speaker: 'char_dimas', text: 'Pak, minta tanda tangan untuk legalisir.' },
  { id: 'f1_06', speaker: 'char_pak_bowo', text: 'Saya lagi rapat. Besok saja.' },
  { id: 'f1_07', speaker: 'char_dimas', text: 'Tapi Bapak kan lagi main HP.' },
  { id: 'f1_08', speaker: 'char_pak_bowo', text: 'Ini rapat online!' },
  { id: 'f1_09', speaker: 'char_mbak_sari', text: 'Nomor antreannya empat puluh tujuh ya, Mas.' },
  { id: 'f1_10', speaker: 'char_dimas', text: 'Saya nomor satu tadi pagi, Mbak.' },
] as const;

export function f1Episode(style: StyleId = 'toy', rawMotion = false): AnimEpisode {
  const L = Object.fromEntries(F1_LINES.map((l) => [l.id, l])) as Record<(typeof F1_LINES)[number]['id'], (typeof F1_LINES)[number]>;
  const say = (id: keyof typeof L) => ({ speaker: L[id].speaker, line: L[id].text, audio: L[id].id });
  return {
    version: 1,
    kitVersion: KIT_VERSION,
    meta: { title: 'Legalisir 5 Menit', fps: 30 },
    style,
    characters: F1_CHARACTERS,
    bgm: { id: 'bgm_jenaka' },
    debug: rawMotion ? { rawMotion: true } : undefined,
    scenes: [
      {
        id: 'loket_pagi',
        environment: 'env_loket_pelayanan',
        camera: { preset: 'wide', motion: 'slow_zoom_in' },
        overlay: { tag: 'Satire', headline: 'Legalisir 5 Menit', subtext: 'katanya…' },
        actors: [
          { character: 'char_mbak_sari', spawn: 'petugas', pose: 'duduk', expression: 'datar' },
          { character: 'char_dimas', spawn: 'samping_loket', expression: 'senang', holding: { R: 'map' } },
        ],
        beats: [
          { ...say('f1_01'), gestures: [{ gesture: 'gst_menyodorkan', at: 0.2 }], sfx: [{ id: 'sfx_kertas', at: 0.5 }],
            items: [{ at: 1.2, hand: 'R', item: null }, { actor: 'char_mbak_sari', at: 1.2, hand: 'R', item: 'map' }] },
          { ...say('f1_02'), expression: 'datar', gestures: [{ gesture: 'gst_pegang_dagu', at: 0.1 }],
            camera: { preset: 'over_shoulder', target: 'char_mbak_sari', from: 'char_dimas' } },
          { ...say('f1_03'), expression: 'bingung', gestures: [{ gesture: 'gst_garuk_kepala', at: 0.1 }],
            camera: { preset: 'closeup', target: 'char_dimas' } },
          { ...say('f1_04'), expression: 'senang', gestures: [{ gesture: 'gst_presentasi', at: 0.2 }], sfx: [{ id: 'sfx_ding', at: 0.1 }],
            camera: { preset: 'medium', target: 'char_mbak_sari', motion: 'slow_zoom_in' },
            items: [{ actor: 'char_mbak_sari', at: 0.1, hand: 'R', item: null }, { actor: 'char_dimas', at: 0.1, hand: 'R', item: 'map' }],
            reactions: [{ character: 'char_dimas', at: 1.0, expression: 'sedih', gesture: 'gst_lemas' }] },
        ],
        padAfterMs: 500,
      },
      {
        id: 'ruang_pejabat',
        environment: 'env_ruang_pejabat',
        camera: { preset: 'wide' },
        actors: [
          { character: 'char_pak_bowo', spawn: 'kursi_pejabat', pose: 'duduk', expression: 'netral', holding: { R: 'hp' }, facing: 'kamera' },
          { character: 'char_dimas', spawn: 'pintu', expression: 'netral', holding: { R: 'map' } },
        ],
        beats: [
          { ...say('f1_05'), gestures: [{ gesture: 'gst_membungkuk', at: 2.0 }],
            moves: [{ at: 0, to: 'depan_meja' }], sfx: [{ id: 'sfx_langkah', at: 0 }], offsetMs: 0 },
          { ...say('f1_06'), expression: 'datar', gestures: [{ gesture: 'gst_lihat_jam', at: 0.1 }],
            camera: { preset: 'low_angle', target: 'char_pak_bowo' } },
          { ...say('f1_07'), expression: 'curiga', gestures: [{ gesture: 'gst_menunjuk', at: 0.4, target: 'char_pak_bowo' }],
            camera: { preset: 'over_shoulder', target: 'char_dimas', from: 'char_pak_bowo' },
            reactions: [{ character: 'char_pak_bowo', at: 0.8, expression: 'kaget' }] },
          { ...say('f1_08'), expression: 'marah', gestures: [{ gesture: 'gst_gebrak_meja', at: 0 }], sfx: [{ id: 'sfx_gebrak', at: 0.45 }],
            camera: { preset: 'closeup', target: 'char_pak_bowo', motion: 'shake', intensity: 0.7 },
            reactions: [{ character: 'char_dimas', at: 0.45, expression: 'kaget', gesture: 'gst_kaget_mundur' }] },
        ],
        padAfterMs: 600,
      },
      {
        id: 'loket_sore',
        environment: 'env_loket_pelayanan',
        camera: { preset: 'wide', motion: 'whip_to' },
        overlay: { headline: 'Sorenya…' },
        actors: [
          { character: 'char_mbak_sari', spawn: 'petugas', pose: 'duduk', expression: 'senang' },
          { character: 'char_dimas', spawn: 'samping_loket', expression: 'sedih', holding: { R: 'map' } },
        ],
        beats: [
          { ...say('f1_09'), expression: 'senang', sfx: [{ id: 'sfx_whoosh', at: 0 }, { id: 'sfx_ding', at: 0.4 }],
            gestures: [{ gesture: 'gst_jempol', at: 0.6 }],
            camera: { preset: 'medium', target: 'char_mbak_sari' } },
          { ...say('f1_10'), expression: 'datar', gestures: [{ gesture: 'gst_lemas', at: 0.1 }],
            camera: { preset: 'extreme_closeup', target: 'char_dimas', motion: 'slow_zoom_in' },
            sfx: [{ id: 'sfx_jangkrik', at: 1.8 }] },
        ],
        padAfterMs: 1800,
      },
    ],
  };
}
