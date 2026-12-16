// Library gerak bawaan kit. Pose = rotasi sendi relatif istirahat; gesture = urutan pose + waktu.
// Konvensi sumbu: lihat types.ts (lengan kanan = cermin lengan kiri: z & y berlawanan tanda).
// Nilai ditulis tangan lalu dihaluskan solver (spring, idle, follow-through) saat diputar.
import type { Gesture, JointRotations, Pose, Vec3 } from '../types';

/** Cerminkan rotasi lengan kiri ke kanan (dan sebaliknya). */
const mir = (v: Vec3): Vec3 => [v[0], -v[1], -v[2]];
/** Pose simetris dari nilai sisi kiri. */
function sym(base: JointRotations, left: { shoulder?: Vec3; upper?: Vec3; lower?: Vec3; hand?: Vec3 }): JointRotations {
  const j: JointRotations = { ...base };
  if (left.shoulder) { j.shoulderL = left.shoulder; j.shoulderR = mir(left.shoulder); }
  if (left.upper) { j.upperArmL = left.upper; j.upperArmR = mir(left.upper); }
  if (left.lower) { j.lowerArmL = left.lower; j.lowerArmR = mir(left.lower); }
  if (left.hand) { j.handL = left.hand; j.handR = mir(left.hand); }
  return j;
}
const ARMS_DOWN = { upperArmL: [0, 0, 0.12], upperArmR: [0, 0, -0.12], lowerArmL: [-0.15, 0, 0], lowerArmR: [-0.15, 0, 0] } as const satisfies JointRotations;

export const POSES: readonly Pose[] = [
  { id: 'pose_netral', description: 'berdiri santai, lengan turun', joints: { ...ARMS_DOWN } },
  {
    id: 'pose_duduk', description: 'duduk tegak, tangan di pangkuan',
    joints: sym({ upperLegL: [-1.28, 0, 0.06], upperLegR: [-1.28, 0, -0.06], lowerLegL: [1.25, 0, 0], lowerLegR: [1.25, 0, 0], footL: [0.05, 0, 0], footR: [0.05, 0, 0], spine: [0.04, 0, 0] }, { upper: [-0.35, 0, 0.12], lower: [-1.0, 0, -0.25] }),
  },
  {
    id: 'pose_antisipasi_kaget', description: 'sedikit merendah dan menarik bahu sebelum terkejut',
    joints: {
      spine: [0.12, 0, 0], chest: [0.1, 0, 0], head: [0.15, 0, 0],
      upperArmL: [-0.2, 0, 0.05], upperArmR: [-0.2, 0, -0.05], lowerArmL: [-0.5, 0, 0], lowerArmR: [-0.5, 0, 0],
      upperLegL: [-0.25, 0, 0], upperLegR: [-0.25, 0, 0], lowerLegL: [0.45, 0, 0], lowerLegR: [0.45, 0, 0],
      footL: [-0.2, 0, 0], footR: [-0.2, 0, 0],
    },
  },
  {
    id: 'pose_kaget', description: 'kedua tangan terangkat, badan condong ke belakang',
    joints: sym({ spine: [-0.12, 0, 0], chest: [-0.14, 0, 0], neck: [-0.08, 0, 0], head: [-0.12, 0, 0] },
      { shoulder: [0, 0, 0.12], upper: [-0.5, 0, 1.25], lower: [-1.1, 0, 0], hand: [0, 0, 0.3] }),
  },
  {
    id: 'pose_menunjuk', description: 'tangan kanan menunjuk lurus ke depan, badan sedikit condong',
    joints: { spine: [0.05, -0.12, 0], chest: [0.05, -0.1, 0], head: [-0.05, 0.1, 0], upperArmR: [-1.45, -0.15, -0.1], lowerArmR: [-0.1, 0, 0], upperArmL: [0, 0, 0.18], lowerArmL: [-0.3, 0, 0] },
  },
  {
    id: 'pose_tangan_di_pinggang', description: 'kedua tangan bertolak pinggang, dada membusung',
    joints: sym({ spine: [-0.05, 0, 0], chest: [-0.08, 0, 0], head: [-0.05, 0, 0] }, { upper: [0.15, 0, 0.75], lower: [-0.6, 0, -1.25] }),
  },
  {
    id: 'pose_tepuk_jidat', description: 'telapak tangan kanan menempel di dahi, kepala tertunduk',
    joints: { spine: [0.1, 0, 0], chest: [0.08, 0, 0], neck: [0.1, 0, 0], head: [0.25, 0, 0.1], upperArmR: [-1.55, 0.15, -0.55], lowerArmR: [-1.9, 0, 0], handR: [0.3, 0, 0], upperArmL: [0, 0, 0.12], lowerArmL: [-0.2, 0, 0] },
  },
  {
    id: 'pose_seka_keringat', description: 'punggung tangan kanan mengusap dahi ke samping',
    joints: { chest: [0.05, 0, 0], head: [0.12, -0.15, -0.1], upperArmR: [-1.4, 0.1, -0.85], lowerArmR: [-1.7, 0, 0.4], upperArmL: [0, 0, 0.12], lowerArmL: [-0.2, 0, 0] },
  },
  {
    id: 'pose_angkat_bahu', description: 'bahu terangkat, telapak tangan terbuka ke atas, kepala miring',
    joints: sym({ neck: [0, 0, 0.12], head: [-0.05, 0, 0.18] }, { shoulder: [0, 0, 0.28], upper: [-0.15, 0, 0.45], lower: [-1.35, 0.6, 0], hand: [0, 0, 0.5] }),
  },
  { id: 'pose_bicara_a', description: 'tangan kanan sedikit terangkat menjelaskan', joints: { upperArmR: [-0.45, 0, -0.25], lowerArmR: [-1.0, -0.3, 0], handR: [0, 0, -0.3], upperArmL: [0, 0, 0.14], lowerArmL: [-0.25, 0, 0], head: [0, 0, -0.05] } },
  { id: 'pose_bicara_b', description: 'kedua tangan terbuka di depan dada', joints: sym({ chest: [0.04, 0, 0], head: [0.04, 0, 0.04] }, { upper: [-0.4, 0, 0.3], lower: [-1.1, 0.35, 0] }) },
  { id: 'pose_bicara_c', description: 'tangan kiri menekankan poin, kepala mengangguk', joints: { upperArmL: [-0.55, 0, 0.2], lowerArmL: [-1.2, 0, -0.2], handL: [0.3, 0, 0], upperArmR: [0, 0, -0.14], lowerArmR: [-0.25, 0, 0], head: [0.08, 0.05, 0.04] } },
  { id: 'pose_tekan_poin', description: 'tangan kanan memotong udara ke bawah', joints: { chest: [0.08, 0, 0], head: [0.12, 0, 0], upperArmR: [-0.8, 0, -0.2], lowerArmR: [-0.5, 0, 0], handR: [0.4, 0, 0], upperArmL: [0, 0, 0.14], lowerArmL: [-0.25, 0, 0] } },
  { id: 'pose_menyodorkan', description: 'kedua tangan menyodorkan sesuatu ke depan', joints: sym({ spine: [0.1, 0, 0], chest: [0.08, 0, 0], head: [0.1, 0, 0] }, { upper: [-1.0, 0, 0.12], lower: [-0.35, 0, 0] }) },
  { id: 'pose_angguk', description: 'kepala menunduk mengangguk', joints: { ...ARMS_DOWN, neck: [0.12, 0, 0], head: [0.28, 0, 0] } },
  { id: 'pose_geleng_kiri', description: 'kepala menoleh ke kiri', joints: { ...ARMS_DOWN, head: [0.05, 0.38, 0] } },
  { id: 'pose_geleng_kanan', description: 'kepala menoleh ke kanan', joints: { ...ARMS_DOWN, head: [0.05, -0.38, 0] } },
  { id: 'pose_bersedekap', description: 'kedua tangan bersedekap di dada', joints: sym({ chest: [-0.05, 0, 0], head: [-0.06, 0, 0] }, { upper: [-0.45, 0, 0.18], lower: [-1.55, 0, -1.1] }) },
  {
    id: 'pose_garuk_kepala', description: 'tangan kiri menggaruk kepala, kepala miring',
    joints: { head: [0.05, 0.1, -0.2], neck: [0, 0, -0.08], upperArmL: [-0.35, 0, 2.25], lowerArmL: [-0.3, 0, 1.35], handL: [0.3, 0, 0], upperArmR: [0, 0, -0.12], lowerArmR: [-0.2, 0, 0] },
  },
  { id: 'pose_pegang_dagu', description: 'tangan kanan memegang dagu, berpikir', joints: { head: [-0.05, 0.12, 0.08], upperArmR: [-0.75, 0, -0.15], lowerArmR: [-2.15, 0, 0.45], upperArmL: [-0.35, 0, 0.1], lowerArmL: [-1.5, 0, -1.0] } },
  { id: 'pose_melambai_a', description: 'tangan kanan terangkat melambai', joints: { upperArmR: [-0.2, 0, -1.3], lowerArmR: [0, 0, -1.0], upperArmL: [0, 0, 0.12], lowerArmL: [-0.2, 0, 0], head: [0, 0, 0.06] } },
  { id: 'pose_melambai_b', description: 'tangan kanan melambai ke sisi lain', joints: { upperArmR: [-0.2, 0, -1.3], lowerArmR: [0, 0, -1.65], upperArmL: [0, 0, 0.12], lowerArmL: [-0.2, 0, 0], head: [0, 0, 0.06] } },
  { id: 'pose_jempol', description: 'tangan kanan mengacungkan jempol ke depan', joints: { upperArmR: [-0.6, 0, -0.25], lowerArmR: [-1.25, 0, 0], handR: [0, 0, -0.8], upperArmL: [0, 0, 0.12], lowerArmL: [-0.2, 0, 0], head: [0, 0, 0.08] } },
  { id: 'pose_memohon', description: 'kedua tangan dikatupkan di depan dada memohon', joints: sym({ chest: [0.1, 0, 0], head: [0.06, 0, 0.12] }, { upper: [-0.9, 0, 0.12], lower: [-1.25, 0, -0.65] }) },
  { id: 'pose_angkat_tinju', description: 'tangan kanan terangkat tinggi siap menggebrak', joints: { chest: [-0.12, 0.1, 0], head: [-0.08, 0, 0], upperArmR: [-2.4, 0, -0.25], lowerArmR: [-1.1, 0, 0], upperArmL: [0, 0, 0.2], lowerArmL: [-0.4, 0, 0] } },
  { id: 'pose_gebrak', description: 'tinju kanan menghantam meja, badan condong', joints: { spine: [0.15, 0, 0], chest: [0.2, -0.1, 0], head: [0.05, 0, 0], upperArmR: [-0.9, 0, -0.15], lowerArmR: [-0.55, 0, 0], handR: [0.5, 0, 0], upperArmL: [0, 0, 0.2], lowerArmL: [-0.4, 0, 0] } },
  { id: 'pose_lemas', description: 'bahu turun, kepala tertunduk lesu', joints: sym({ spine: [0.15, 0, 0], chest: [0.22, 0, 0], neck: [0.15, 0, 0], head: [0.3, 0, 0] }, { shoulder: [0, 0, -0.15], upper: [0.05, 0, 0.04], lower: [-0.1, 0, 0] }) },
  { id: 'pose_tertawa_a', description: 'tertawa terbahak, badan condong ke belakang, tangan di perut', joints: sym({ spine: [-0.1, 0, 0], chest: [-0.18, 0, 0], head: [-0.28, 0, 0] }, { upper: [-0.3, 0, 0.22], lower: [-1.25, 0, -0.85] }) },
  { id: 'pose_tertawa_b', description: 'tertawa, badan sedikit membungkuk', joints: sym({ spine: [0.08, 0, 0], chest: [0.12, 0, 0], head: [0.05, 0, 0.06] }, { upper: [-0.3, 0, 0.22], lower: [-1.25, 0, -0.85] }) },
  { id: 'pose_lihat_jam', description: 'melihat jam di pergelangan tangan kiri', joints: { head: [0.35, 0.3, 0], neck: [0.1, 0.1, 0], upperArmL: [-0.9, 0, 0.3], lowerArmL: [-1.6, 0, -0.7], upperArmR: [0, 0, -0.12], lowerArmR: [-0.2, 0, 0] } },
  { id: 'pose_membungkuk', description: 'membungkuk hormat, tangan di samping', joints: { ...ARMS_DOWN, spine: [0.35, 0, 0], chest: [0.28, 0, 0], head: [0.12, 0, 0] } },
  { id: 'pose_tutup_wajah', description: 'kedua telapak tangan menutup wajah', joints: sym({ chest: [0.1, 0, 0], neck: [0.1, 0, 0], head: [0.2, 0, 0] }, { upper: [-1.2, 0, 0.35], lower: [-2.1, 0, -0.55] }) },
  { id: 'pose_presentasi', description: 'kedua tangan terbuka lebar mempersilakan', joints: sym({ chest: [-0.04, 0, 0], head: [-0.04, 0, 0] }, { upper: [-0.5, 0, 0.6], lower: [-0.85, 0, 0.45], hand: [0, 0, 0.3] }) },
  { id: 'pose_mengetik_a', description: 'duduk mengetik, tangan kiri turun', joints: { head: [0.25, 0, 0], chest: [0.08, 0, 0], upperArmL: [-0.6, 0, 0.1], lowerArmL: [-0.95, 0, -0.25], upperArmR: [-0.55, 0, -0.1], lowerArmR: [-0.85, 0, 0.25] } },
  { id: 'pose_mengetik_b', description: 'duduk mengetik, tangan kanan turun', joints: { head: [0.25, 0, 0], chest: [0.08, 0, 0], upperArmL: [-0.55, 0, 0.1], lowerArmL: [-0.85, 0, -0.25], upperArmR: [-0.6, 0, -0.1], lowerArmR: [-0.95, 0, 0.25] } },
  { id: 'pose_menelepon', description: 'tangan kanan memegang telepon di telinga', joints: { head: [0.05, -0.1, -0.15], upperArmR: [-0.45, 0, -0.55], lowerArmR: [-2.3, 0, 0.6], upperArmL: [0, 0, 0.14], lowerArmL: [-0.3, 0, 0] } },
  { id: 'pose_acung_tangan', description: 'tangan kanan terangkat lurus ke atas', joints: { chest: [-0.05, 0, 0.05], upperArmR: [0, 0, -2.75], lowerArmR: [-0.1, 0, 0.1], upperArmL: [0, 0, 0.12], lowerArmL: [-0.2, 0, 0] } },
  { id: 'pose_hormat', description: 'memberi hormat dengan tangan kanan di pelipis', joints: { chest: [-0.06, 0, 0], head: [-0.06, 0, 0], upperArmR: [-0.35, -0.3, -1.35], lowerArmR: [0, 0, -1.7], handR: [0, 0, -0.4], upperArmL: [0, 0, 0.05], lowerArmL: [0, 0, 0] } },
  { id: 'pose_panik_a', description: 'kedua tangan memegang kepala, panik', joints: sym({ head: [0.05, 0.15, 0], chest: [0.05, 0, 0] }, { upper: [-0.3, 0, 2.2], lower: [-0.3, 0, 1.4] }) },
  { id: 'pose_panik_b', description: 'kedua tangan memegang kepala, menoleh ke sisi lain', joints: sym({ head: [0.05, -0.15, 0], chest: [0.05, 0, 0] }, { upper: [-0.3, 0, 2.1], lower: [-0.3, 0, 1.5] }) },
  { id: 'pose_menimbang_a', description: 'kedua telapak terbuka ke atas, kiri lebih tinggi', joints: { head: [0, 0, 0.1], upperArmL: [-0.45, 0, 0.25], lowerArmL: [-1.55, 0.4, 0], upperArmR: [-0.4, 0, -0.25], lowerArmR: [-1.05, -0.4, 0] } },
  { id: 'pose_menimbang_b', description: 'kedua telapak terbuka ke atas, kanan lebih tinggi', joints: { head: [0, 0, -0.1], upperArmL: [-0.4, 0, 0.25], lowerArmL: [-1.05, 0.4, 0], upperArmR: [-0.45, 0, -0.25], lowerArmR: [-1.55, -0.4, 0] } },
  { id: 'pose_tunjuk_diri', description: 'menunjuk dada sendiri', joints: { chest: [-0.06, 0, 0], head: [-0.08, 0, 0.05], upperArmR: [-0.5, 0, -0.3], lowerArmR: [-1.85, 0, 1.0], upperArmL: [0, 0, 0.14], lowerArmL: [-0.3, 0, 0] } },
];

const g = (id: string, description: string, tags: string[], keys: [number, string, Gesture['keys'][number]['ease']?][], extra: Partial<Gesture> = {}): Gesture => ({
  id, description, tags, keys: [{ at: 0, pose: 'pose_netral' }, ...keys.map(([at, pose, ease]) => ({ at, pose, ease }))], ...extra,
});

export const GESTURES: readonly Gesture[] = [
  g('gst_kaget_mundur', 'terkejut lalu mundur setengah langkah', ['kaget', 'reaksi'], [[0.14, 'pose_antisipasi_kaget', 'out'], [0.32, 'pose_kaget', 'snap']],
    { root: [{ at: 0.28, move: [0, 0, -0.14], dur: 0.3, ease: 'out' }], hold: 0.9, upperBodyOnly: false }),
  g('gst_kaget', 'terkejut di tempat, tangan terangkat', ['kaget', 'reaksi'], [[0.12, 'pose_antisipasi_kaget', 'out'], [0.3, 'pose_kaget', 'snap']], { hold: 0.7 }),
  g('gst_menunjuk', 'menunjuk ke target dengan tangan kanan', ['menunjuk', 'tegas'], [[0.28, 'pose_menunjuk', 'snap']], { hold: 0.8, aim: 'R' }),
  g('gst_tepuk_jidat', 'menepuk dahi karena kesal atau tidak percaya', ['kesal', 'frustrasi'], [[0.35, 'pose_tepuk_jidat', 'snap']], { hold: 0.9 }),
  g('gst_seka_keringat', 'mengusap keringat di dahi karena gugup', ['gugup', 'lega'], [[0.35, 'pose_tepuk_jidat', 'inOut'], [0.8, 'pose_seka_keringat', 'inOut']], { hold: 0.3 }),
  g('gst_angkat_bahu', 'mengangkat bahu tanda tidak tahu', ['tidak tahu', 'cuek'], [[0.3, 'pose_angkat_bahu', 'out']], { hold: 0.7 }),
  g('gst_bertolak_pinggang', 'bertolak pinggang dan bertahan', ['sombong', 'kesal'], [[0.4, 'pose_tangan_di_pinggang', 'inOut']], { hold: null }),
  g('gst_bersedekap', 'bersedekap dan bertahan', ['menunggu', 'skeptis'], [[0.45, 'pose_bersedekap', 'inOut']], { hold: null }),
  g('gst_bicara', 'gerak tangan wajar saat menjelaskan', ['bicara'], [[0.35, 'pose_bicara_a'], [1.0, 'pose_bicara_b'], [1.7, 'pose_bicara_a']], { hold: 0.4 }),
  g('gst_bicara_2', 'menjelaskan dengan kedua tangan terbuka', ['bicara'], [[0.4, 'pose_bicara_b'], [1.1, 'pose_presentasi'], [1.8, 'pose_bicara_b']], { hold: 0.4 }),
  g('gst_bicara_3', 'menekankan poin dengan tangan kiri lalu kanan', ['bicara', 'tegas'], [[0.3, 'pose_bicara_c'], [0.9, 'pose_tekan_poin', 'snap'], [1.5, 'pose_bicara_c']], { hold: 0.3 }),
  g('gst_tekan_poin', 'memotong udara untuk menegaskan', ['tegas'], [[0.25, 'pose_bicara_a', 'out'], [0.45, 'pose_tekan_poin', 'snap']], { hold: 0.5 }),
  g('gst_menyodorkan', 'menyodorkan kertas atau barang ke lawan bicara', ['memberi'], [[0.45, 'pose_menyodorkan', 'inOut']], { hold: 1.0, aim: 'R' }),
  g('gst_mengangguk', 'mengangguk setuju dua kali', ['setuju'], [[0.15, 'pose_angguk', 'out'], [0.35, 'pose_netral', 'inOut'], [0.55, 'pose_angguk', 'out'], [0.75, 'pose_netral', 'inOut']], { hold: 0 }),
  g('gst_menggeleng', 'menggeleng tidak setuju', ['tidak setuju', 'menolak'], [[0.15, 'pose_geleng_kiri'], [0.38, 'pose_geleng_kanan'], [0.61, 'pose_geleng_kiri'], [0.84, 'pose_netral']], { hold: 0 }),
  g('gst_garuk_kepala', 'menggaruk kepala karena bingung', ['bingung'], [[0.4, 'pose_garuk_kepala', 'inOut']], { hold: 1.0 }),
  g('gst_pegang_dagu', 'memegang dagu sambil berpikir', ['berpikir', 'curiga'], [[0.45, 'pose_pegang_dagu', 'inOut']], { hold: 1.2 }),
  g('gst_melambai', 'melambaikan tangan menyapa', ['menyapa', 'pamit'], [[0.3, 'pose_melambai_a', 'out'], [0.55, 'pose_melambai_b'], [0.8, 'pose_melambai_a'], [1.05, 'pose_melambai_b']], { hold: 0.2 }),
  g('gst_jempol', 'mengacungkan jempol', ['setuju', 'bagus'], [[0.3, 'pose_jempol', 'snap']], { hold: 0.8 }),
  g('gst_memohon', 'mengatupkan tangan memohon', ['memohon', 'minta maaf'], [[0.4, 'pose_memohon', 'inOut']], { hold: 1.0 }),
  g('gst_gebrak_meja', 'menggebrak meja karena marah', ['marah'], [[0.3, 'pose_angkat_tinju', 'out'], [0.45, 'pose_gebrak', 'snap']], { hold: 0.7 }),
  g('gst_lemas', 'lemas, bahu turun dan menunduk', ['sedih', 'pasrah'], [[0.6, 'pose_lemas', 'inOut']], { hold: 1.2, release: 0.7 }),
  g('gst_tertawa', 'tertawa terbahak-bahak', ['senang', 'mengejek'], [[0.25, 'pose_tertawa_a', 'out'], [0.5, 'pose_tertawa_b'], [0.75, 'pose_tertawa_a'], [1.0, 'pose_tertawa_b']], { hold: 0.3 }),
  g('gst_lihat_jam', 'melihat jam tangan, tidak sabar', ['menunggu', 'terlambat'], [[0.45, 'pose_lihat_jam', 'inOut']], { hold: 1.0 }),
  g('gst_membungkuk', 'membungkuk hormat', ['hormat', 'menyapa'], [[0.45, 'pose_membungkuk', 'inOut']], { hold: 0.5 }),
  g('gst_tutup_wajah', 'menutup wajah dengan kedua tangan', ['malu', 'frustrasi'], [[0.35, 'pose_tutup_wajah', 'inOut']], { hold: 1.0 }),
  g('gst_presentasi', 'membuka kedua tangan mempersilakan', ['menyambut', 'menjelaskan'], [[0.4, 'pose_presentasi', 'out']], { hold: 0.8 }),
  g('gst_mengetik', 'mengetik di keyboard (duduk)', ['bekerja'], [[0.2, 'pose_mengetik_a'], [0.4, 'pose_mengetik_b'], [0.6, 'pose_mengetik_a'], [0.8, 'pose_mengetik_b'], [1.0, 'pose_mengetik_a'], [1.2, 'pose_mengetik_b'], [1.4, 'pose_mengetik_a'], [1.6, 'pose_mengetik_b']], { hold: 0.2 }),
  g('gst_menelepon', 'menempelkan telepon ke telinga', ['menelepon'], [[0.45, 'pose_menelepon', 'inOut']], { hold: null }),
  g('gst_acung_tangan', 'mengacungkan tangan ingin bertanya', ['bertanya', 'izin'], [[0.35, 'pose_acung_tangan', 'out']], { hold: 1.0 }),
  g('gst_hormat', 'memberi hormat ala upacara', ['hormat'], [[0.35, 'pose_hormat', 'snap']], { hold: 1.0 }),
  g('gst_panik', 'memegang kepala panik', ['panik'], [[0.25, 'pose_panik_a', 'out'], [0.5, 'pose_panik_b'], [0.75, 'pose_panik_a'], [1.0, 'pose_panik_b']], { hold: 0.4 }),
  g('gst_menimbang', 'menimbang-nimbang dua pilihan', ['ragu', 'berpikir'], [[0.35, 'pose_menimbang_a'], [0.9, 'pose_menimbang_b'], [1.45, 'pose_menimbang_a']], { hold: 0.4 }),
  g('gst_tunjuk_diri', 'menunjuk diri sendiri', ['saya', 'bangga'], [[0.3, 'pose_tunjuk_diri', 'snap']], { hold: 0.8 }),
];

export const poseById = new Map(POSES.map((p) => [p.id, p]));
export const gestureById = new Map(GESTURES.map((x) => [x.id, x]));
