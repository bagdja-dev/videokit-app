// Kit Studio Animasi (plan/videokit/animation-studio/overview.md §4–§5). Tipe data murni: dipakai pratinjau (main
// thread), render (compositor worker), dan uji unit. Tidak boleh bergantung pada DOM atau three.js.

export const JOINTS = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'shoulderL', 'upperArmL', 'lowerArmL', 'handL',
  'shoulderR', 'upperArmR', 'lowerArmR', 'handR',
  'upperLegL', 'lowerLegL', 'footL',
  'upperLegR', 'lowerLegR', 'footR',
] as const;
export type JointName = (typeof JOINTS)[number];

/** Rotasi Euler (radian, urutan XYZ) relatif terhadap pose istirahat (berdiri, lengan turun). */
export type Vec3 = readonly [number, number, number];

/**
 * Konvensi sumbu (tokoh menghadap +Z / ke kamera, sisi kiri tokoh = +X):
 * - x positif: menunduk / membungkuk ke depan; lengan & kaki: x negatif = terangkat ke depan.
 * - y positif: menoleh ke kiri tokoh.
 * - z positif pada lengan kiri = terangkat ke samping; lengan kanan memakai z negatif.
 */
export type JointRotations = Partial<Record<JointName, Vec3>>;

export interface Pose {
  id: string;
  /** Deskripsi untuk AI & galeri (Bahasa Indonesia, satu kalimat). */
  description: string;
  joints: JointRotations;
}

export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'snap' | 'hold';

export interface GestureKey {
  /** Detik sejak gesture dimulai. */
  at: number;
  pose: string;
  /** Cara MENUJU key ini dari key sebelumnya. Default inOut. */
  ease?: Ease;
}

export interface Gesture {
  id: string;
  description: string;
  keys: GestureKey[];
  /** Gerak badan relatif arah hadap tokoh (meter, kumulatif — tokoh tetap di posisi baru). */
  root?: { at: number; move: Vec3; dur?: number; ease?: Ease }[];
  /** Detik menahan pose terakhir sebelum kembali ke pose dasar. `null` = tidak kembali. Default 0.6. */
  hold?: number | null;
  /** Lama kembali ke pose dasar (detik). Default 0.45. */
  release?: number;
}

export const EXPRESSIONS = ['netral', 'senang', 'kaget', 'marah', 'sedih'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** Bentuk mulut lip-sync. `-` = tertutup. */
export const VISEMES = ['-', 'A', 'I', 'U', 'E', 'O'] as const;
export type Viseme = (typeof VISEMES)[number];

export type StyleId = 'toy' | 'flat';

export type HairStyle = 'pendek' | 'botak_samping' | 'bob';
export type Accessory = 'peci' | 'kacamata' | 'dasi' | 'id_card';
export type FacialHair = 'tidak_ada' | 'kumis' | 'kumis_tebal';

export interface CharacterSpec {
  id: string;
  name: string;
  body: { build: 'kurus' | 'sedang' | 'gemuk'; height: number; skin: string };
  head: { hair: HairStyle; hairColor: string; facialHair?: FacialHair };
  outfit: { top: 'jas' | 'kemeja' | 'blazer'; topColor: string; shirtColor?: string; bottomColor: string; shoeColor: string };
  accessories?: Accessory[];
  /** Untuk sutradara AI (F2), tidak memengaruhi tampilan. */
  personality?: string;
}

export type CameraPreset = 'wide' | 'medium' | 'closeup';
export type CameraMotion = 'static' | 'slow_zoom_in' | 'slow_zoom_out' | 'shake';

export interface CameraSpec {
  preset: CameraPreset;
  /** Id tokoh yang dibingkai (medium/closeup). wide = seluruh panggung. */
  target?: string;
  motion?: CameraMotion;
  /** 0..1, untuk shake. */
  intensity?: number;
}

export interface ActorPlacement {
  character: string;
  /** Nama titik muncul dari lokasi. */
  spawn: string;
  expression?: Expression;
  /** Menghadap tokoh lain (id) atau 'kamera'. Default: lawan bicara bila hanya berdua. */
  facing?: string;
}

export interface BeatGesture {
  gesture: string;
  /** Detik sejak awal beat. */
  at: number;
  /** Default: pembicara. */
  actor?: string;
}

export interface Reaction {
  character: string;
  at: number;
  expression?: Expression;
  gesture?: string;
}

export interface BeatSpec {
  speaker: string;
  line: string;
  /** Durasi audio (diisi sistem dari TTS/rekaman). Bila kosong: perkiraan dari panjang kalimat. */
  durationMs?: number;
  /** Kunci input audio di render spec. */
  audio?: string;
  /** Satu karakter per frame episode (lihat VISEMES). Diisi sistem. */
  visemes?: string;
  expression?: Expression;
  gestures?: BeatGesture[];
  /** Pembicara menatap tokoh ini atau 'kamera'. */
  lookAt?: string;
  /** Kamera khusus beat ini (cut), kembali ke kamera scene setelahnya. */
  camera?: CameraSpec;
  reactions?: Reaction[];
  gapAfterMs?: number;
}

export interface SceneSpec {
  id: string;
  environment: string;
  camera: CameraSpec;
  actors: ActorPlacement[];
  beats: BeatSpec[];
  padAfterMs?: number;
}

export interface AnimEpisode {
  version: 1;
  kitVersion: string;
  meta: { title: string; fps: number };
  style: StyleId;
  /** F0: spesifikasi tokoh disematkan. F2+: rujukan ke pemeran milik akun. */
  characters: Record<string, CharacterSpec>;
  scenes: SceneSpec[];
  /** Untuk uji pembanding di lab: matikan solver (pose mentah, tanpa spring/idle). */
  debug?: { rawMotion?: boolean };
}
