// Pustaka audio kit (efek suara & musik latar). Semua disintesis sendiri oleh scripts/make-anim-audio.mjs
// (tanpa lisensi pihak ketiga, lihat docs/anim-audio-assets.md) dan disajikan statis dari /anim-audio/.

export interface AudioAsset { id: string; description: string; tags: string[]; durationSec: number }

export const SFX: readonly AudioAsset[] = [
  { id: 'sfx_gebrak', description: 'hantaman tangan ke meja kayu', tags: ['marah', 'meja'], durationSec: 0.5 },
  { id: 'sfx_kaget', description: 'nada kejut dramatis (stinger)', tags: ['kaget', 'dramatis'], durationSec: 1.2 },
  { id: 'sfx_ketik', description: 'suara mengetik di keyboard', tags: ['kerja', 'komputer'], durationSec: 1.6 },
  { id: 'sfx_telepon', description: 'dering telepon kantor', tags: ['telepon'], durationSec: 2.0 },
  { id: 'sfx_ketuk_pintu', description: 'tiga ketukan pintu', tags: ['pintu', 'tamu'], durationSec: 1.0 },
  { id: 'sfx_stempel', description: 'stempel dihentak ke kertas', tags: ['birokrasi', 'stempel'], durationSec: 0.4 },
  { id: 'sfx_kertas', description: 'gemerisik kertas', tags: ['berkas', 'kertas'], durationSec: 0.6 },
  { id: 'sfx_ding', description: 'bunyi bel/notifikasi "ding"', tags: ['ide', 'notifikasi', 'antrean'], durationSec: 1.0 },
  { id: 'sfx_jangkrik', description: 'jangkrik — hening canggung', tags: ['canggung', 'hening'], durationSec: 2.0 },
  { id: 'sfx_whoosh', description: 'desir cepat untuk transisi', tags: ['transisi', 'cepat'], durationSec: 0.45 },
  { id: 'sfx_badum', description: 'ba-dum-tss penutup lelucon', tags: ['lucu', 'punchline'], durationSec: 1.1 },
  { id: 'sfx_langkah', description: 'beberapa langkah kaki', tags: ['jalan'], durationSec: 1.2 },
];

export const BGM: readonly AudioAsset[] = [
  { id: 'bgm_santai', description: 'musik santai ringan, tempo sedang', tags: ['santai', 'kantor'], durationSec: 16 },
  { id: 'bgm_jenaka', description: 'musik jenaka, langkah pizzicato', tags: ['lucu', 'satire'], durationSec: 16 },
  { id: 'bgm_tegang', description: 'musik tegang berdenyut', tags: ['tegang', 'konflik'], durationSec: 16 },
];

export const sfxById = new Map(SFX.map((a) => [a.id, a]));
export const bgmById = new Map(BGM.map((a) => [a.id, a]));

export const audioUrl = (id: string) => `/anim-audio/${id}.m4a`;

/** Volume default (gain linear). Musik ditekan (ducking) saat ada suara tokoh. */
export const SFX_GAIN = 0.8;
export const BGM_GAIN = 0.22;
export const BGM_DUCK_GAIN = 0.08;

/** Loudness mix akhir episode (acuan YouTube/TikTok): −14 LUFS terintegrasi, puncak ≤ −1 dBTP. */
export const ANIM_LOUDNESS = { target_lufs: -14, true_peak_db: -1 } as const;
