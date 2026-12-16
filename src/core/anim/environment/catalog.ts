// Katalog props & lokasi bawaan kit sebagai DATA (tanpa three.js): dipakai validator, registry/prompt AI, dan
// builder 3D (props.ts / build.ts). Satuan meter; tokoh gaya mainan tingginya ±1,05 m.
import type { EnvironmentSpec } from '../types';

export interface PropMeta {
  id: string;
  description: string;
  tags: string[];
  /** Bisa dipegang tokoh (items di beat). */
  handheld?: boolean;
  /** Tinggi dudukan bila bisa diduduki (meter). */
  seatHeight?: number;
  /** Menempel di dinding (y dipakai). */
  wall?: boolean;
}

export const PROPS: readonly PropMeta[] = [
  // perabot
  { id: 'meja_kantor_besar', description: 'meja kerja pejabat besar dari kayu gelap dengan plakat', tags: ['meja', 'pejabat'] },
  { id: 'meja_kerja', description: 'meja kerja staf sederhana', tags: ['meja'] },
  { id: 'meja_rapat', description: 'meja rapat panjang untuk 6 orang', tags: ['meja', 'rapat'] },
  { id: 'kursi_direktur', description: 'kursi kulit bersandaran tinggi', tags: ['kursi', 'pejabat'], seatHeight: 0.24 },
  { id: 'kursi_kantor', description: 'kursi kantor beroda', tags: ['kursi'], seatHeight: 0.24 },
  { id: 'kursi_rapat', description: 'kursi rapat empuk', tags: ['kursi', 'rapat'], seatHeight: 0.24 },
  { id: 'bangku_tunggu', description: 'bangku besi ruang tunggu untuk 3 orang', tags: ['kursi', 'antre'], seatHeight: 0.24 },
  { id: 'rak_buku', description: 'rak buku kayu penuh buku dan map', tags: ['rak'] },
  { id: 'lemari_arsip', description: 'lemari arsip besi abu-abu bertingkat', tags: ['lemari', 'arsip'] },
  { id: 'sekat_kubikel', description: 'sekat kubikel berlapis kain', tags: ['kubikel'] },
  { id: 'loket', description: 'meja loket pelayanan dengan kaca dan lubang bicara', tags: ['loket', 'pelayanan'] },
  // dekorasi & peralatan
  { id: 'bendera', description: 'bendera merah putih bertiang', tags: ['bendera', 'resmi'] },
  { id: 'tanaman_pot', description: 'tanaman hias dalam pot', tags: ['tanaman'] },
  { id: 'jendela_malam', description: 'jendela dengan pemandangan kota malam', tags: ['jendela', 'malam'], wall: true },
  { id: 'jendela_siang', description: 'jendela dengan langit biru siang', tags: ['jendela', 'siang'], wall: true },
  { id: 'pintu', description: 'pintu kayu dengan gagang', tags: ['pintu'], wall: true },
  { id: 'bingkai_foto', description: 'foto resmi berbingkai emas di dinding', tags: ['foto', 'resmi'], wall: true },
  { id: 'jam_dinding', description: 'jam dinding bundar', tags: ['jam', 'waktu'], wall: true },
  { id: 'kalender', description: 'kalender dinding', tags: ['kalender', 'tanggal'], wall: true },
  { id: 'poster', description: 'poster motivasi kantor', tags: ['poster'], wall: true },
  { id: 'papan_pengumuman', description: 'papan pengumuman gabus penuh kertas', tags: ['pengumuman'], wall: true },
  { id: 'papan_tulis', description: 'papan tulis putih dengan coretan grafik', tags: ['papan', 'rapat'], wall: true },
  { id: 'layar_proyektor', description: 'layar proyektor menampilkan grafik turun', tags: ['presentasi', 'rapat'], wall: true },
  { id: 'dispenser_air', description: 'dispenser air galon', tags: ['pantry'] },
  { id: 'printer', description: 'printer kantor besar di atas meja kecil', tags: ['printer'] },
  { id: 'kipas_angin', description: 'kipas angin berdiri', tags: ['kipas'] },
  { id: 'mesin_antrian', description: 'mesin nomor antrean', tags: ['antre', 'pelayanan'] },
  { id: 'tong_sampah', description: 'tong sampah kecil', tags: ['sampah'] },
  { id: 'lampu_meja', description: 'lampu meja hijau klasik', tags: ['lampu'] },
  // barang di meja
  { id: 'komputer', description: 'monitor dan keyboard komputer', tags: ['komputer', 'kerja'] },
  { id: 'laptop', description: 'laptop terbuka', tags: ['komputer'] },
  { id: 'tumpukan_kertas', description: 'tumpukan berkas tinggi', tags: ['berkas', 'birokrasi'] },
  { id: 'telepon_meja', description: 'telepon kantor', tags: ['telepon'] },
  { id: 'papan_nama', description: 'papan nama di meja', tags: ['nama'] },
  // barang yang bisa dipegang
  { id: 'kertas', description: 'selembar surat/kertas', tags: ['surat', 'berkas'], handheld: true },
  { id: 'map', description: 'map dokumen', tags: ['berkas', 'map'], handheld: true },
  { id: 'cangkir', description: 'cangkir kopi', tags: ['kopi', 'santai'], handheld: true },
  { id: 'hp', description: 'telepon genggam', tags: ['hp', 'telepon'], handheld: true },
  { id: 'pulpen', description: 'pulpen', tags: ['tanda tangan'], handheld: true },
  { id: 'stempel', description: 'stempel kantor', tags: ['stempel', 'birokrasi'], handheld: true },
];

export const propById = new Map(PROPS.map((p) => [p.id, p]));

/** Preset cahaya: dipakai builder (lighting.ts). */
export const LIGHTING_PRESETS = ['kantor_malam', 'kantor_siang', 'ruang_rapat', 'pelayanan_siang', 'studio'] as const;

export const LOCATIONS: readonly EnvironmentSpec[] = [
  {
    id: 'env_ruang_pejabat',
    description: 'ruang kerja pejabat malam hari: meja besar, kursi direktur, bendera, rak buku, jendela kota',
    room: { width: 5.4, depth: 4.6, wallColor: '#d9c7a5', trimColor: '#6e4a33', floor: 'kayu', floorColor: '#8a5a3c', rug: { color: '#7c2430', at: [-0.1, -0.55], size: [3.2, 2.2] } },
    props: [
      { prop: 'jendela_malam', at: [1.05, 1.5, -2.13] },
      { prop: 'bingkai_foto', at: [-0.35, 1.72, -2.13] },
      { prop: 'bendera', at: [-1.35, -1.75] },
      { prop: 'rak_buku', at: [-2.1, -1.9] },
      { prop: 'tanaman_pot', at: [1.95, -1.7] },
      { prop: 'kursi_direktur', at: [-0.35, -1.5], seat: 'kursi_pejabat' },
      { prop: 'meja_kantor_besar', at: [-0.35, -0.82] },
      { prop: 'tumpukan_kertas', at: [-0.12, 0.535, -0.78] },
      { prop: 'lampu_meja', at: [-0.66, 0.535, -1.0] },
      { prop: 'telepon_meja', at: [-0.95, 0.535, -0.7], rot: 20 },
      { prop: 'pintu', at: [2.68, 0, -0.6], rot: -90 },
    ],
    spawns: { belakang_meja: [-0.35, -1.12], samping_meja: [0.6, -0.98], depan_meja: [0.45, -0.1], tengah: [0.1, 0.2], dekat_jendela: [1.1, -1.4], pintu: [2.3, -0.6] },
    lighting: 'kantor_malam',
  },
  {
    id: 'env_ruang_rapat',
    description: 'ruang rapat siang hari: meja panjang, kursi di kedua sisi, layar proyektor, jam dinding',
    room: { width: 5.6, depth: 4.8, wallColor: '#e4e1d8', trimColor: '#8b8b86', floor: 'karpet', floorColor: '#5d6b7a' },
    props: [
      { prop: 'layar_proyektor', at: [0, 1.45, -2.33] },
      { prop: 'jam_dinding', at: [-1.7, 1.95, -2.33] },
      { prop: 'jendela_siang', at: [2.78, 1.45, -0.8], rot: -90 },
      { prop: 'tanaman_pot', at: [-2.3, -1.9] },
      { prop: 'dispenser_air', at: [2.3, -1.9] },
      { prop: 'meja_rapat', at: [0, -0.6] },
      { prop: 'kursi_rapat', at: [-0.95, -1.15], rot: 60, seat: 'kiri_1' },
      { prop: 'kursi_rapat', at: [-0.95, -0.25], rot: 60, seat: 'kiri_2' },
      { prop: 'kursi_rapat', at: [0.95, -1.15], rot: -60, seat: 'kanan_1' },
      { prop: 'kursi_rapat', at: [0.95, -0.25], rot: -60, seat: 'kanan_2' },
      { prop: 'kursi_rapat', at: [0, -1.75], seat: 'kepala_meja' },
      { prop: 'tumpukan_kertas', at: [-0.35, 0.465, -0.9] },
      { prop: 'laptop', at: [0.3, 0.465, -1.2], rot: 180 },
      { prop: 'pintu', at: [-2.78, 0, 0.2], rot: 90 },
    ],
    spawns: { depan_layar: [-0.9, -1.85], ujung_meja: [0, 0.35], pintu: [-2.4, 0.2], tengah: [0.4, 0.6] },
    lighting: 'ruang_rapat',
  },
  {
    id: 'env_area_kubikel',
    description: 'area kubikel kantor: dua meja bersekat dengan komputer, printer, dispenser, poster',
    room: { width: 5.6, depth: 4.6, wallColor: '#dfe6e3', trimColor: '#7a8a86', floor: 'vinil', floorColor: '#9a9488' },
    props: [
      { prop: 'poster', at: [-1.2, 1.55, -2.23] },
      { prop: 'kalender', at: [0.4, 1.6, -2.23] },
      { prop: 'jendela_siang', at: [1.65, 1.5, -2.23] },
      // Tokoh duduk menghadap kamera; monitor di samping, layar menghadap tokoh (staging 9:16).
      { prop: 'sekat_kubikel', at: [-0.8, -1.8] },
      { prop: 'kursi_kantor', at: [-0.8, -1.38], seat: 'kubikel_1' },
      { prop: 'meja_kerja', at: [-0.8, -0.85] },
      { prop: 'komputer', at: [-0.5, 0.46, -0.95], rot: 200 },
      { prop: 'sekat_kubikel', at: [0.8, -1.8] },
      { prop: 'kursi_kantor', at: [0.8, -1.38], seat: 'kubikel_2' },
      { prop: 'meja_kerja', at: [0.8, -0.85] },
      { prop: 'komputer', at: [1.1, 0.46, -0.95], rot: 200 },
      { prop: 'tumpukan_kertas', at: [0.5, 0.46, -0.8] },
      { prop: 'printer', at: [-2.2, -1.7] },
      { prop: 'dispenser_air', at: [2.3, -1.8] },
      { prop: 'tong_sampah', at: [1.6, -1.0] },
      { prop: 'kipas_angin', at: [-2.2, -0.6] },
    ],
    spawns: { lorong: [0, -0.25], dekat_printer: [-1.65, -1.25], lorong_kanan: [1.6, -0.3], depan_kubikel_1: [-0.8, -0.25], depan_kubikel_2: [0.8, -0.25], tengah: [0, 0.4] },
    lighting: 'kantor_siang',
  },
  {
    id: 'env_loket_pelayanan',
    description: 'kantor pelayanan publik: loket berkaca, petugas di balik loket, bangku antrean, mesin nomor antrean',
    room: { width: 6, depth: 5, wallColor: '#e9dfc4', trimColor: '#2f6b4f', floor: 'keramik', floorColor: '#cfcabd' },
    props: [
      { prop: 'papan_pengumuman', at: [-1.9, 1.5, -2.43] },
      { prop: 'jam_dinding', at: [0.9, 2.0, -2.43] },
      { prop: 'bendera', at: [2.3, -2.1] },
      { prop: 'kursi_kantor', at: [0.2, -1.95], seat: 'petugas' },
      { prop: 'loket', at: [0.2, -1.35] },
      { prop: 'mesin_antrian', at: [-2.2, -0.6] },
      { prop: 'bangku_tunggu', at: [-1.2, 0.7], seat: 'bangku' },
      { prop: 'tanaman_pot', at: [2.4, 0.6] },
      { prop: 'tong_sampah', at: [-2.5, 0.9] },
    ],
    spawns: { depan_loket: [0.2, -0.75], samping_loket: [0.85, -0.85], antre_2: [0.2, -0.05], antre_3: [0.25, 0.55], dekat_mesin: [-1.6, -0.5], pintu: [2.4, 1.2] },
    lighting: 'pelayanan_siang',
  },
  {
    id: 'env_studio',
    description: 'latar studio polos untuk uji tokoh dan gerakan',
    room: { width: 6, depth: 6, wallColor: '#2f4f4f', floor: 'vinil', floorColor: '#3c5a5a' },
    props: [],
    spawns: { tengah: [0, 0], kiri: [-0.6, 0], kanan: [0.6, 0] },
    lighting: 'studio',
  },
];

export const locationById = new Map(LOCATIONS.map((l) => [l.id, l]));

/** Id lama F0 → lokasi F1. */
export const LOCATION_ALIASES: Record<string, string> = { env_kantor_malam: 'env_ruang_pejabat' };

/** Lokasi kustom episode lebih dulu, lalu lokasi bawaan kit (termasuk alias). */
export function resolveLocation(id: string, custom?: Record<string, EnvironmentSpec>): EnvironmentSpec | undefined {
  return custom?.[id] ?? locationById.get(LOCATION_ALIASES[id] ?? id);
}

/** Titik muncul efektif sebuah lokasi: titik berdiri + titik duduk dari kursi. */
export interface SpawnInfo { x: number; z: number; seat?: { height: number; yaw: number } }
export function spawnsOf(env: EnvironmentSpec): Record<string, SpawnInfo> {
  const out: Record<string, SpawnInfo> = {};
  for (const [name, [x, z]] of Object.entries(env.spawns)) out[name] = { x, z };
  for (const p of env.props) {
    if (!p.seat) continue;
    const meta = propById.get(p.prop);
    const yaw = ((p.rot ?? 0) * Math.PI) / 180;
    // Kursi menghadap +Z pada rot 0; pinggul sedikit di depan sandaran.
    const [x, z] = p.at.length === 3 ? [p.at[0], p.at[2]] : [p.at[0], p.at[1]];
    out[p.seat] = { x: x + Math.sin(yaw) * 0.04, z: z + Math.cos(yaw) * 0.04, seat: { height: meta?.seatHeight ?? 0.24, yaw } };
  }
  return out;
}
