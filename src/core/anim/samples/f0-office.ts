// Episode contoh F0 (execution plan F0): 2 tokoh, 4 dialog, 5 gesture, perpindahan kamera — ditulis tangan.
// Durasi & viseme diisi lab dari audio (atau perkiraan teks bila audio tidak ada).
import type { AnimEpisode, CharacterSpec, StyleId } from '../types';

export const SAMPLE_CHARACTERS: Record<string, CharacterSpec> = {
  char_pak_bowo: {
    id: 'char_pak_bowo',
    name: 'Pak Bowo',
    body: { build: 'gemuk', height: 1.0, skin: '#e2b48c' },
    head: { hair: 'botak_samping', hairColor: '#2b1b14', facialHair: 'kumis_tebal' },
    outfit: { top: 'jas', topColor: '#1f3a5f', shirtColor: '#f4f1ea', bottomColor: '#22262e', shoeColor: '#1a1a1a' },
    accessories: ['peci', 'kacamata', 'dasi'],
    personality: 'pejabat sok penting, gampang panik',
  },
  char_mbak_sari: {
    id: 'char_mbak_sari',
    name: 'Mbak Sari',
    body: { build: 'kurus', height: 0.96, skin: '#f1c9a5' },
    head: { hair: 'bob', hairColor: '#3a2418' },
    outfit: { top: 'blazer', topColor: '#a8434f', shirtColor: '#fbf4ea', bottomColor: '#2d2d3a', shoeColor: '#4a2424' },
    accessories: ['id_card'],
    personality: 'staf HRD santai, selalu tersenyum, sedikit licik',
  },
};

/** Kalimat contoh — juga dipakai scripts/make-anim-samples.mjs untuk membuat audio. */
export const SAMPLE_LINES = [
  { id: 'line1', speaker: 'char_mbak_sari', text: 'Silakan tanda tangan di sini, Pak.' },
  { id: 'line2', speaker: 'char_pak_bowo', text: 'Lho, ini surat resign? Saya kan belum mulai kerja!' },
  { id: 'line3', speaker: 'char_mbak_sari', text: 'Justru itu, Pak. Biar nanti tidak repot.' },
  { id: 'line4', speaker: 'char_pak_bowo', text: 'Ya ampun.' },
] as const;

export function sampleEpisode(style: StyleId, rawMotion = false): AnimEpisode {
  const [l1, l2, l3, l4] = SAMPLE_LINES;
  return {
    version: 1,
    kitVersion: '2026.12.0-f0',
    meta: { title: 'Surat Resign Duluan', fps: 30 },
    style,
    characters: SAMPLE_CHARACTERS,
    debug: rawMotion ? { rawMotion: true } : undefined,
    scenes: [
      {
        id: 's1',
        environment: 'env_kantor_malam',
        camera: { preset: 'wide', motion: 'slow_zoom_in' },
        actors: [
          { character: 'char_pak_bowo', spawn: 'belakang_meja', expression: 'netral' },
          { character: 'char_mbak_sari', spawn: 'samping_meja', expression: 'senang' },
        ],
        beats: [
          {
            speaker: l1.speaker, line: l1.text, audio: l1.id,
            gestures: [{ gesture: 'gst_menyodorkan', at: 0.1 }],
          },
          {
            speaker: l2.speaker, line: l2.text, audio: l2.id, expression: 'kaget',
            gestures: [{ gesture: 'gst_kaget_mundur', at: 0 }, { gesture: 'gst_menunjuk', at: 1.7 }],
            camera: { preset: 'closeup', target: 'char_pak_bowo', motion: 'shake', intensity: 0.5 },
            reactions: [{ character: 'char_mbak_sari', at: 1.0, expression: 'senang' }],
          },
          {
            speaker: l3.speaker, line: l3.text, audio: l3.id, expression: 'senang',
            gestures: [{ gesture: 'gst_angkat_bahu', at: 0.2 }],
            camera: { preset: 'medium', target: 'char_mbak_sari', motion: 'slow_zoom_in' },
            reactions: [{ character: 'char_pak_bowo', at: 0.4, expression: 'marah' }],
          },
          {
            speaker: l4.speaker, line: l4.text, audio: l4.id, expression: 'sedih',
            gestures: [{ gesture: 'gst_tepuk_jidat', at: 0.05 }],
            camera: { preset: 'medium', target: 'char_pak_bowo', motion: 'slow_zoom_in' },
          },
        ],
        padAfterMs: 900,
      },
    ],
  };
}
