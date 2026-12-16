// Library gerak bawaan kit (F0). Pose = rotasi sendi relatif istirahat; gesture = urutan pose + waktu.
// Konvensi sumbu: lihat types.ts. Nilai ditulis tangan lalu dihaluskan solver (spring, idle) saat diputar.
import type { Gesture, Pose } from '../types';

export const POSES: readonly Pose[] = [
  {
    id: 'pose_netral',
    description: 'berdiri santai, lengan turun',
    joints: { upperArmL: [0, 0, 0.12], upperArmR: [0, 0, -0.12], lowerArmL: [-0.15, 0, 0], lowerArmR: [-0.15, 0, 0] },
  },
  {
    id: 'pose_antisipasi_kaget',
    description: 'sedikit merendah dan menarik bahu sebelum terkejut',
    joints: {
      hips: [0, 0, 0], spine: [0.12, 0, 0], chest: [0.1, 0, 0], head: [0.15, 0, 0],
      upperArmL: [-0.2, 0, 0.05], upperArmR: [-0.2, 0, -0.05], lowerArmL: [-0.5, 0, 0], lowerArmR: [-0.5, 0, 0],
      upperLegL: [-0.25, 0, 0], upperLegR: [-0.25, 0, 0], lowerLegL: [0.45, 0, 0], lowerLegR: [0.45, 0, 0],
      footL: [-0.2, 0, 0], footR: [-0.2, 0, 0],
    },
  },
  {
    id: 'pose_kaget',
    description: 'kedua tangan terangkat, badan condong ke belakang',
    joints: {
      spine: [-0.12, 0, 0], chest: [-0.14, 0, 0], neck: [-0.08, 0, 0], head: [-0.12, 0, 0],
      shoulderL: [0, 0, 0.12], shoulderR: [0, 0, -0.12],
      upperArmL: [-0.5, 0, 1.25], upperArmR: [-0.5, 0, -1.25], lowerArmL: [-1.1, 0, 0], lowerArmR: [-1.1, 0, 0],
      handL: [0, 0, 0.3], handR: [0, 0, -0.3],
    },
  },
  {
    id: 'pose_menunjuk',
    description: 'tangan kanan menunjuk lurus ke depan, badan sedikit condong',
    joints: {
      spine: [0.05, -0.12, 0], chest: [0.05, -0.1, 0], head: [-0.05, 0.1, 0],
      upperArmR: [-1.45, -0.15, -0.1], lowerArmR: [-0.1, 0, 0], handR: [0, 0, 0],
      upperArmL: [0, 0, 0.18], lowerArmL: [-0.3, 0, 0],
    },
  },
  {
    id: 'pose_tangan_di_pinggang',
    description: 'kedua tangan bertolak pinggang, dada membusung',
    joints: {
      spine: [-0.05, 0, 0], chest: [-0.08, 0, 0], head: [-0.05, 0, 0],
      upperArmL: [0.15, 0, 0.75], upperArmR: [0.15, 0, -0.75], lowerArmL: [-0.6, 0, -1.25], lowerArmR: [-0.6, 0, 1.25],
    },
  },
  {
    id: 'pose_tepuk_jidat',
    description: 'telapak tangan kanan menempel di dahi, kepala tertunduk',
    joints: {
      spine: [0.1, 0, 0], chest: [0.08, 0, 0], neck: [0.1, 0, 0], head: [0.25, 0, 0.1],
      upperArmR: [-1.55, 0.15, -0.55], lowerArmR: [-1.9, 0, 0], handR: [0.3, 0, 0],
      upperArmL: [0, 0, 0.12], lowerArmL: [-0.2, 0, 0],
    },
  },
  {
    id: 'pose_angkat_bahu',
    description: 'bahu terangkat, telapak tangan terbuka ke atas, kepala miring',
    joints: {
      shoulderL: [0, 0, 0.28], shoulderR: [0, 0, -0.28], neck: [0, 0, 0.12], head: [-0.05, 0, 0.18],
      upperArmL: [-0.15, 0, 0.45], upperArmR: [-0.15, 0, -0.45], lowerArmL: [-1.35, 0.6, 0], lowerArmR: [-1.35, -0.6, 0],
      handL: [0, 0, 0.5], handR: [0, 0, -0.5],
    },
  },
  {
    id: 'pose_bicara_a',
    description: 'tangan kanan sedikit terangkat menjelaskan',
    joints: { upperArmR: [-0.45, 0, -0.25], lowerArmR: [-1.0, -0.3, 0], handR: [0, 0, -0.3], upperArmL: [0, 0, 0.14], lowerArmL: [-0.25, 0, 0], head: [0, 0, -0.05] },
  },
  {
    id: 'pose_bicara_b',
    description: 'kedua tangan terbuka di depan dada',
    joints: { upperArmL: [-0.4, 0, 0.3], upperArmR: [-0.4, 0, -0.3], lowerArmL: [-1.1, 0.35, 0], lowerArmR: [-1.1, -0.35, 0], chest: [0.04, 0, 0], head: [0.04, 0, 0.04] },
  },
  {
    id: 'pose_menyodorkan',
    description: 'kedua tangan menyodorkan sesuatu ke depan',
    joints: { spine: [0.1, 0, 0], chest: [0.08, 0, 0], head: [0.1, 0, 0], upperArmL: [-1.0, 0, 0.12], upperArmR: [-1.0, 0, -0.12], lowerArmL: [-0.35, 0, 0], lowerArmR: [-0.35, 0, 0] },
  },
];

export const GESTURES: readonly Gesture[] = [
  {
    id: 'gst_kaget_mundur',
    description: 'terkejut lalu mundur setengah langkah',
    keys: [
      { at: 0.0, pose: 'pose_netral' },
      { at: 0.14, pose: 'pose_antisipasi_kaget', ease: 'out' },
      { at: 0.32, pose: 'pose_kaget', ease: 'snap' },
    ],
    root: [{ at: 0.28, move: [0, 0, -0.14], dur: 0.3, ease: 'out' }],
    hold: 0.9,
  },
  {
    id: 'gst_menunjuk',
    description: 'menunjuk ke depan dengan tangan kanan',
    keys: [{ at: 0.0, pose: 'pose_netral' }, { at: 0.28, pose: 'pose_menunjuk', ease: 'snap' }],
    hold: 0.8,
  },
  {
    id: 'gst_tepuk_jidat',
    description: 'menepuk dahi karena kesal atau tidak percaya',
    keys: [{ at: 0.0, pose: 'pose_netral' }, { at: 0.35, pose: 'pose_tepuk_jidat', ease: 'snap' }],
    hold: 0.9,
  },
  {
    id: 'gst_angkat_bahu',
    description: 'mengangkat bahu tanda tidak tahu',
    keys: [{ at: 0.0, pose: 'pose_netral' }, { at: 0.3, pose: 'pose_angkat_bahu', ease: 'out' }],
    hold: 0.7,
  },
  {
    id: 'gst_bertolak_pinggang',
    description: 'bertolak pinggang dan bertahan',
    keys: [{ at: 0.0, pose: 'pose_netral' }, { at: 0.4, pose: 'pose_tangan_di_pinggang', ease: 'inOut' }],
    hold: null,
  },
  {
    id: 'gst_bicara',
    description: 'gerak tangan wajar saat menjelaskan',
    keys: [
      { at: 0.0, pose: 'pose_netral' },
      { at: 0.35, pose: 'pose_bicara_a', ease: 'inOut' },
      { at: 1.0, pose: 'pose_bicara_b', ease: 'inOut' },
      { at: 1.7, pose: 'pose_bicara_a', ease: 'inOut' },
    ],
    hold: 0.4,
  },
  {
    id: 'gst_menyodorkan',
    description: 'menyodorkan kertas atau barang ke lawan bicara',
    keys: [{ at: 0.0, pose: 'pose_netral' }, { at: 0.45, pose: 'pose_menyodorkan', ease: 'inOut' }],
    hold: 1.0,
  },
];

export const poseById = new Map(POSES.map((p) => [p.id, p]));
export const gestureById = new Map(GESTURES.map((g) => [g.id, g]));
