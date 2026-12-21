// Kit Studio Animasi (plan/videokit/animation-studio/overview.md §4–§5). Tipe data murni: dipakai pratinjau (main
// thread), render (compositor worker), dan uji unit. Tidak boleh bergantung pada DOM atau three.js.
// Skema validasi (zod) yang sepadan ada di schema.ts — ubah keduanya bersamaan.
import type { ObjectAction, ObjectTemplate } from './object-template';
export { OBJECT_ACTIONS } from './object-template';
export type { ObjectAction } from './object-template';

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

export const EASES = ['linear', 'in', 'out', 'inOut', 'snap', 'hold'] as const;
export type Ease = (typeof EASES)[number];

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
  tags?: string[];
  keys: GestureKey[];
  /** Gerak badan relatif arah hadap tokoh (meter, kumulatif — tokoh tetap di posisi baru). */
  root?: { at: number; move: Vec3; dur?: number; ease?: Ease }[];
  /** Detik menahan pose terakhir sebelum kembali ke pose dasar. `null` = tidak kembali. Default 0.6. */
  hold?: number | null;
  /** Lama kembali ke pose dasar (detik). Default 0.45. */
  release?: number;
  /** Lengan yang diarahkan ke `target` beat (menunjuk / menyodorkan). */
  aim?: 'R' | 'L';
  /** Hanya tubuh atas — kaki tetap mengikuti pose dasar (berdiri/duduk). Default true. */
  upperBodyOnly?: boolean;
}

export const EXPRESSIONS = ['netral', 'senang', 'sedih', 'marah', 'kaget', 'bingung', 'curiga', 'malu', 'panik', 'datar'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** Bentuk mulut lip-sync. `-` = tertutup. */
export const VISEMES = ['-', 'A', 'I', 'U', 'E', 'O'] as const;
export type Viseme = (typeof VISEMES)[number];

export type StyleId = 'toy' | 'flat';

export const HAIR_STYLES = ['pendek', 'cepak', 'belah_samping', 'botak', 'botak_samping', 'bob', 'panjang', 'kuncir', 'jilbab'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];
export const FACIAL_HAIR = ['tidak_ada', 'kumis', 'kumis_tebal', 'jenggot', 'brewok'] as const;
export type FacialHair = (typeof FACIAL_HAIR)[number];
export const TOPS = ['jas', 'blazer', 'kemeja', 'batik', 'seragam', 'kaos'] as const;
export type Top = (typeof TOPS)[number];
export const BOTTOMS = ['celana', 'rok', 'rok_panjang', 'celana_pendek'] as const;
export type Bottom = (typeof BOTTOMS)[number];
export const SHOES = ['pantofel', 'sepatu_kets', 'sandal'] as const;
export type Shoes = (typeof SHOES)[number];
export const ACCESSORIES = ['peci', 'kacamata', 'kacamata_hitam', 'dasi', 'id_card', 'jam_tangan', 'pulpen_saku', 'headset'] as const;
export type Accessory = (typeof ACCESSORIES)[number];
export const BUILDS = ['kurus', 'sedang', 'gemuk'] as const;

/** Speaker khusus narator (AS-D13): suara dari `narrator.voice` episode (TTS), tanpa tokoh yang bicara. */
export const NARRATOR = 'narrator';

/** Suara dibacakan model TTS aitools (narator, tokoh robot/figuran). */
export interface TtsVoiceSpec {
  mode: 'tts';
  /** Model TTS App VideoKit, mis. onnx/supertonic-3-id. */
  model: string;
  /** Suara model (kosong = default model). */
  voice?: string;
  speed?: number;
  /** Gaya bicara, hanya untuk model yang mendukung instructions. */
  instructions?: string;
}

/** Act as character (overview §7.2): rekaman pengisi suara dikonversi (VC) ke suara tokoh. */
export interface VcVoiceSpec {
  mode: 'vc';
  /** Model VC App VideoKit, mis. onnx/openvoice-v2-vc. */
  model: string;
  /** Target: nama karakter pustaka App (GET /anim/voice/voices › library). */
  character?: string;
  /** Target: id suara milik akun (anim_voice). Salah satu dari character/voiceRef. */
  voiceRef?: string;
  /** Sentuhan nada setelah VC (semitone, ±2). Bukan cara utama membedakan tokoh. */
  pitch?: number;
}

export type VoiceSpec = TtsVoiceSpec | VcVoiceSpec;

/** Waktu per kata dari STT (ms relatif awal audio beat). */
export interface WordTiming { word: string; startMs: number; endMs: number }

/**
 * Suara beat (overview §5.1, §7.3), diisi sistem — bukan LLM. `source`:
 * - `vc` rekaman aktor dikonversi ke suara tokoh,
 * - `tts` narator / tokoh mode tts,
 * - `temp` suara sementara (AS-D16) untuk dialog tokoh vc yang belum direkam,
 * - `asli` voice over suara asli: rekaman/unggahan dipakai apa adanya, tanpa konversi (fileId = takeFileId).
 */
export interface BeatAudio {
  source: 'vc' | 'tts' | 'temp' | 'asli';
  /** Rekaman mentah (privat milik akun) — ganti tokoh = konversi ulang dari sini. */
  takeFileId?: string;
  /** Audio akhir di storage (kunci input audio render). */
  fileId: string;
  durationMs: number;
  /** Hash masukan dari videokit-api (cache). */
  hash: string;
  /** Kalimat saat audio dibuat — beda dengan `line` = usang. */
  line: string;
  /** Kunci suara saat audio dibuat (voiceKey) — beda dengan suara tokoh sekarang = usang. */
  voiceKey: string;
  /** Satu karakter per frame (VISEMES). Narator: tidak ada. */
  visemes?: string;
  words?: WordTiming[];
}

export interface CharacterSpec {
  id: string;
  name: string;
  body: { build: (typeof BUILDS)[number]; height: number; skin: string };
  head: { hair: HairStyle; hairColor: string; facialHair?: FacialHair };
  outfit: {
    top: Top; topColor: string; shirtColor?: string;
    bottom?: Bottom; bottomColor: string;
    shoes?: Shoes; shoeColor: string;
  };
  accessories?: Accessory[];
  /** Untuk sutradara AI (F2), tidak memengaruhi tampilan. */
  personality?: string;
  /** Cara suara tokoh dibuat (overview §7.2). Kosong = vc dengan target default. */
  voice?: VoiceSpec;
  /** Template prosedural non-manusia dari Galeri; bila ada, renderer memakai rig objek. */
  objectTemplate?: ObjectTemplate;
}

export const CAMERA_PRESETS = ['wide', 'medium', 'closeup', 'extreme_closeup', 'top_down', 'low_angle', 'over_shoulder'] as const;
export type CameraPreset = (typeof CAMERA_PRESETS)[number];
export const CAMERA_MOTIONS = ['static', 'slow_zoom_in', 'slow_zoom_out', 'pan', 'shake', 'whip_to', 'orbit'] as const;
export type CameraMotion = (typeof CAMERA_MOTIONS)[number];

export interface CameraSpec {
  preset: CameraPreset;
  /** Id tokoh yang dibingkai. wide/top_down tanpa target = seluruh tokoh di scene. */
  target?: string;
  /** over_shoulder: tokoh yang bahunya di depan kamera. */
  from?: string;
  motion?: CameraMotion;
  /** 0..1, untuk shake / pan. */
  intensity?: number;
  // ── Penyetelan manual (AS-D17): relatif terhadap subjek, tetap benar saat tokoh dipindah. ──
  /** Putar mengelilingi subjek (derajat, + = ke kanan penonton). */
  orbit?: number;
  /** Naik/turun (derajat, + = dari atas). */
  tilt?: number;
  /** > 1 = lebih dekat. */
  zoom?: number;
  /** Geser bingkai [x, y], satuan ½ tinggi bingkai (+x kanan, +y atas). */
  shift?: [number, number];
}

/** Bagian yang diatur tangan; revisi sutradara tidak menimpanya (AS-D18). */
export type BeatLock = 'camera' | 'facing' | 'gestures' | 'objectActions';
export type SceneLock = 'camera' | 'actors';

export interface ActorPlacement {
  character: string;
  /** Nama titik muncul dari lokasi. */
  spawn: string;
  /** Duduk hanya di titik muncul yang punya kursi. */
  pose?: 'berdiri' | 'duduk';
  expression?: Expression;
  /** Menghadap tokoh lain (id) atau 'kamera' sepanjang scene. Kosong = otomatis: pendengar menghadap pembicara. */
  facing?: string;
  /** Geser halus dari titik muncul [x, z] (m), hanya untuk tokoh berdiri. */
  offset?: [number, number];
  /** Putar badan sepanjang scene (derajat): 0 = menghadap kamera, + = ke kanan layar. Mengalahkan `facing`. */
  rotate?: number;
  /** Putar kepala relatif ke badan sepanjang scene (derajat). */
  headRotate?: number;
  /** Barang di tangan sejak awal scene. */
  holding?: { R?: string; L?: string };
}

export interface BeatGesture {
  gesture: string;
  /** Detik sejak awal beat. */
  at: number;
  /** Default: pembicara. */
  actor?: string;
  /** Untuk gesture ber-`aim`: tokoh, 'kamera', atau barang di lokasi. */
  target?: string;
}

export interface ObjectAnimationCue {
  animationId: string;
  /** Detik sejak awal beat. */
  at: number;
  /** Default: pembicara. */
  actor?: string;
}

export interface LegacyObjectActionCue {
  action: ObjectAction;
  /** Detik sejak awal beat. */
  at: number;
  /** Default: pembicara. */
  actor?: string;
}

export type ObjectActionCue = ObjectAnimationCue | LegacyObjectActionCue;

export interface Reaction {
  character: string;
  at: number;
  expression?: Expression;
  gesture?: string;
  target?: string;
}

/** Pindah ke titik lain dengan berjalan. */
export interface Move { actor?: string; at: number; to: string; speed?: number }
/** Ganti barang di tangan (null = lepas). */
export interface ItemChange { actor?: string; at: number; hand: 'R' | 'L'; item: string | null }
export interface SfxCue { id: string; at: number; volume?: number }

export interface BeatSpec {
  /** Id tokoh di scene, atau NARRATOR. */
  speaker: string;
  line: string;
  /** Durasi audio (diisi sistem dari TTS/rekaman). Bila kosong: perkiraan dari panjang kalimat. */
  durationMs?: number;
  /** Suara beat (diisi sistem). String = kunci input audio langsung (sampel F0/F1). */
  audio?: string | BeatAudio;
  /** Satu karakter per frame episode (lihat VISEMES). Diisi sistem. */
  visemes?: string;
  expression?: Expression;
  gestures?: BeatGesture[];
  objectActions?: ObjectActionCue[];
  /** Pembicara menatap tokoh ini atau 'kamera'. */
  lookAt?: string;
  /** Kamera khusus beat ini (cut), kembali ke kamera scene setelahnya. */
  camera?: CameraSpec;
  /** Arah hadap per tokoh selama beat ini (id tokoh atau 'kamera'), mengalahkan aturan otomatis & facing scene. */
  facing?: Record<string, string>;
  /** Putar badan per tokoh selama beat ini (derajat, seperti ActorPlacement.rotate). Mengalahkan `facing`. */
  rotate?: Record<string, number>;
  locked?: BeatLock[];
  reactions?: Reaction[];
  moves?: Move[];
  items?: ItemChange[];
  sfx?: SfxCue[];
  /** Geser awal beat (ms) dari editor tanpa mengubah durasi audio. */
  offsetMs?: number;
  gapAfterMs?: number;
}

export const OVERLAY_FONT_SIZE_DEFAULTS = { tag: 34, headline: 68, subtext: 40 } as const;
export const OVERLAY_ALIGNMENTS = ['left', 'center', 'right'] as const;
export type OverlayAlignment = (typeof OVERLAY_ALIGNMENTS)[number];
export const OVERLAY_VERTICAL_POSITIONS = ['top', 'center', 'bottom'] as const;
export type OverlayVerticalPosition = (typeof OVERLAY_VERTICAL_POSITIONS)[number];
export const OVERLAY_POSITION_DEFAULTS = { horizontal: 'center', vertical: 'top' } as const;

export interface OverlaySpec {
  headline?: string;
  subtext?: string;
  tag?: string;
  fontSize?: { tag?: number; headline?: number; subtext?: number };
  position?: { horizontal?: OverlayAlignment; vertical?: OverlayVerticalPosition };
}

export interface SceneSpec {
  id: string;
  environment: string;
  camera: CameraSpec;
  actors: ActorPlacement[];
  beats: BeatSpec[];
  /** Overlay legacy per-scene; AnimEpisode.overlay overrides it globally. */
  overlay?: OverlaySpec;
  padAfterMs?: number;
  locked?: SceneLock[];
}

/** Lokasi sebagai data (overview §4.3). Lokasi bawaan kit memakai format yang sama. */
export interface PropPlacement {
  prop: string;
  /** [x, z] di lantai, atau [x, y, z]. */
  at: readonly [number, number] | readonly [number, number, number];
  /** Derajat, rotasi sumbu Y. */
  rot?: number;
  scale?: number;
  color?: string;
  /** Nama titik duduk (kursi) — tokoh bisa `duduk` di sini. */
  seat?: string;
}

export interface EnvironmentSpec {
  id: string;
  description: string;
  room: {
    width: number; depth: number; height?: number;
    wallColor: string; trimColor?: string;
    floor: 'kayu' | 'keramik' | 'karpet' | 'vinil';
    floorColor?: string;
    rug?: { color: string; at: readonly [number, number]; size: readonly [number, number] };
  };
  props: PropPlacement[];
  spawns: Record<string, readonly [number, number]>;
  lighting: string;
}

export interface AnimEpisode {
  version: 1;
  kitVersion: string;
  /** language: ISO 639-1 untuk STT/TTS (default id). */
  meta: { title: string; fps: number; language?: string };
  style: StyleId;
  /** Suara narator untuk speaker NARRATOR (selalu TTS). */
  narrator?: { voice: TtsVoiceSpec };
  /** F0/F1: spesifikasi tokoh disematkan. F2+: rujukan ke pemeran milik akun. */
  characters: Record<string, CharacterSpec>;
  /** Lokasi kustom (milik akun / buatan AI). Lokasi bawaan kit dirujuk lewat id saja. */
  environments?: Record<string, EnvironmentSpec>;
  /** Teks overlay yang berlaku untuk seluruh episode; overrides overlay legacy per-scene. */
  overlay?: OverlaySpec;
  scenes: SceneSpec[];
  /** Musik latar sepanjang episode (id dari pustaka audio kit). */
  bgm?: { id: string; volume?: number };
  /** Untuk uji pembanding di lab: matikan solver (pose mentah, tanpa spring/idle). */
  debug?: { rawMotion?: boolean };
}
