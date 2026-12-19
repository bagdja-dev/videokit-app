// Suara episode (overview §7, AS-D13/D16): sumber suara per speaker, status per beat, dan pekerjaan suara yang
// perlu dijalankan (TTS / VC / rekam). Fungsi murni — pemanggilan API ada di features/anim-studio.
import type { AnimEpisode, BeatAudio, BeatSpec, TtsVoiceSpec, VcVoiceSpec, VoiceSpec } from './types';
import { NARRATOR } from './types';

/** Model & suara bawaan App (dipilih dari daftar model aitools; disimpan di pengaturan, bukan di kode). */
export interface VoiceDefaults {
  /** Narator bila episode tidak punya narrator.voice. */
  narrator: TtsVoiceSpec;
  /** Suara sementara netral untuk dialog tokoh vc yang belum direkam (AS-D16). */
  temp: TtsVoiceSpec;
  /** Model VC untuk tokoh tanpa voice. */
  vcModel: string;
}

export type BeatVoiceStatus = 'none' | 'temp' | 'recorded' | 'tts' | 'stale';

export const VOICE_STATUS_LABEL: Record<BeatVoiceStatus, string> = {
  none: 'Belum ada suara',
  temp: 'Suara sementara',
  recorded: 'Rekaman',
  tts: 'TTS',
  stale: 'Usang',
};

/** Suara speaker: narator → TTS narator; tokoh → voice tokoh (default vc dengan target default model). */
export function speakerVoice(ep: AnimEpisode, speaker: string, d: VoiceDefaults): VoiceSpec {
  if (speaker === NARRATOR) return ep.narrator?.voice ?? d.narrator;
  return ep.characters[speaker]?.voice ?? { mode: 'vc', model: d.vcModel };
}

/** Kunci identitas suara: beda kunci = audio lama usang. */
export function voiceKey(v: VoiceSpec): string {
  if (v.mode === 'tts') return ['tts', v.model, v.voice ?? '', v.speed ?? 1, v.instructions ?? ''].join('|');
  return ['vc', v.model, v.voiceRef ? `own:${v.voiceRef}` : v.character ? `lib:${v.character}` : 'default'].join('|');
}

const beatAudio = (b: BeatSpec): BeatAudio | undefined => (typeof b.audio === 'object' ? b.audio : undefined);

/** Status suara beat (overview §7.3). */
export function beatVoiceStatus(ep: AnimEpisode, b: BeatSpec, d: VoiceDefaults): BeatVoiceStatus {
  if (typeof b.audio === 'string') return 'tts';
  const a = beatAudio(b);
  if (!a) return 'none';
  // Suara asli: tidak bergantung pada suara tokoh, hanya usang bila kalimatnya berubah.
  if (a.source === 'asli') return a.line === b.line ? 'recorded' : 'stale';
  const v = speakerVoice(ep, b.speaker, d);
  const expectedKey = a.source === 'temp' ? voiceKey(d.temp) : voiceKey(v);
  if (a.line !== b.line || a.voiceKey !== expectedKey) return 'stale';
  // Tokoh beralih mode (vc ↔ tts) juga membuat audio lama usang.
  if ((a.source === 'vc' && v.mode !== 'vc') || (a.source === 'tts' && v.mode !== 'tts')) return 'stale';
  return a.source === 'vc' ? 'recorded' : a.source;
}

/** Label status untuk UI: rekaman suara asli dibedakan dari rekaman yang dikonversi. */
export function beatVoiceLabel(status: BeatVoiceStatus, b: BeatSpec): string {
  return status === 'recorded' && typeof b.audio === 'object' && b.audio.source === 'asli' ? 'Suara asli' : VOICE_STATUS_LABEL[status];
}

/** Kunci suara untuk audio sumber `asli`. */
export const ORIGINAL_VOICE_KEY = 'asli';

/** Pekerjaan suara untuk satu beat. */
export type VoiceJob =
  | { kind: 'speech'; source: 'tts' | 'temp'; voice: TtsVoiceSpec; text: string; voiceKey: string }
  | { kind: 'convert'; voice: VcVoiceSpec; takeFileId: string; voiceKey: string }
  | { kind: 'record'; voice: VcVoiceSpec };

/**
 * Apa yang perlu dilakukan agar beat punya suara terbaru:
 * - narator / tokoh tts → TTS;
 * - tokoh vc dengan rekaman → konversi ulang dari rekaman (bila target berubah, tanpa rekam ulang);
 * - tokoh vc tanpa rekaman → rekam (dan sementara: suara TTS netral bila `allowTemp`).
 * null = sudah terbaru.
 */
export function voiceJob(ep: AnimEpisode, b: BeatSpec, d: VoiceDefaults, opts: { allowTemp?: boolean } = {}): VoiceJob | null {
  const status = beatVoiceStatus(ep, b, d);
  if (status === 'recorded' || status === 'tts') return null;
  const v = speakerVoice(ep, b.speaker, d);
  if (v.mode === 'tts') return { kind: 'speech', source: 'tts', voice: v, text: b.line, voiceKey: voiceKey(v) };
  const a = beatAudio(b);
  // Rekaman masih untuk kalimat yang sama → cukup konversi ulang ke target baru.
  if (a?.takeFileId && a.line === b.line) return { kind: 'convert', voice: v, takeFileId: a.takeFileId, voiceKey: voiceKey(v) };
  if (opts.allowTemp && status !== 'temp') return { kind: 'speech', source: 'temp', voice: d.temp, text: b.line, voiceKey: voiceKey(d.temp) };
  return { kind: 'record', voice: v };
}

/** Semua beat yang perlu suara sementara/TTS setelah storyboard (AS-D16): [sceneIndex, beatIndex, job]. */
export function autoVoiceJobs(ep: AnimEpisode, d: VoiceDefaults): { scene: number; beat: number; job: Extract<VoiceJob, { kind: 'speech' | 'convert' }> }[] {
  const out: { scene: number; beat: number; job: Extract<VoiceJob, { kind: 'speech' | 'convert' }> }[] = [];
  ep.scenes.forEach((s, si) => s.beats.forEach((b, bi) => {
    const job = voiceJob(ep, b, d, { allowTemp: true });
    if (job && job.kind !== 'record') out.push({ scene: si, beat: bi, job });
  }));
  return out;
}

/** Ringkasan status suara episode (checklist render P6). */
export function voiceSummary(ep: AnimEpisode, d: VoiceDefaults): Record<BeatVoiceStatus, number> {
  const out: Record<BeatVoiceStatus, number> = { none: 0, temp: 0, recorded: 0, tts: 0, stale: 0 };
  for (const s of ep.scenes) for (const b of s.beats) out[beatVoiceStatus(ep, b, d)]++;
  return out;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

/** Proporsi kata berbeda (jarak edit kata / panjang naskah). 0 = sama persis. */
export function scriptDistance(expected: string, spoken: string): number {
  const a = norm(expected), b = norm(spoken);
  if (!a.length) return b.length ? 1 : 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return Math.min(1, prev[b.length]! / a.length);
}

/** Ambang peringatan cek naskah: ≥ 30% kata berbeda. */
export const SCRIPT_MISMATCH_THRESHOLD = 0.3;
