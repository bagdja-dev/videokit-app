// Menjalankan pekerjaan suara beat (core/anim/voice.ts) lewat videokit-api: TTS, VC, rekam → unggah → STT → VC.
// Hasil = BeatAudio (fileId, durasi, viseme, waktu per kata) untuk disimpan di beat.
import { peakLimit, trimSilence } from '@/core/audio/clean';
import { encodeWav, mixToMono } from '@/core/audio/wav';
import { mouthOpenFrames, visemesFromAudio, visemesFromWords } from '@/core/anim/lipsync';
import type { BeatAudio, BeatSpec, VcVoiceSpec, WordTiming } from '@/core/anim/types';
import { NARRATOR } from '@/core/anim/types';
import { ORIGINAL_VOICE_KEY, SCRIPT_MISMATCH_THRESHOLD, scriptDistance, voiceKey, type VoiceJob } from '@/core/anim/voice';
import { audioAccessUrl, convertVoice, synthesizeSpeech, transcribe, uploadTake, type VoiceAudioResponseDto } from './api';

export interface DecodedAudio { samples: Float32Array; sampleRate: number; durationMs: number; blob: Blob }

/** Batas rekaman per beat (= batas VC aitools). */
export const MAX_TAKE_MS = 60_000;

const decodedCache = new Map<string, Promise<DecodedAudio>>();

async function decode(blob: Blob): Promise<Omit<DecodedAudio, 'blob'>> {
  const ctx = new AudioContext();
  try {
    const a = await ctx.decodeAudioData(await blob.arrayBuffer());
    const channels = Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i));
    return { samples: mixToMono(channels), sampleRate: a.sampleRate, durationMs: Math.round(a.duration * 1000) };
  } finally {
    void ctx.close().catch(() => undefined);
  }
}

/** Unduh & decode audio milik akun (di-cache per fileId selama halaman terbuka). */
export function loadAudio(fileId: string): Promise<DecodedAudio> {
  let p = decodedCache.get(fileId);
  if (!p) {
    p = (async () => {
      const { url } = await audioAccessUrl(fileId);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Audio tidak bisa diunduh (${res.status})`);
      const blob = await res.blob();
      return { ...(await decode(blob)), blob };
    })();
    p.catch(() => decodedCache.delete(fileId));
    decodedCache.set(fileId, p);
  }
  return p;
}

function visemesOf(a: DecodedAudio, fps: number, line: string, words?: WordTiming[]): string {
  if (words?.length) return visemesFromWords(words, a.durationMs, fps, mouthOpenFrames(a.samples, a.sampleRate, fps).open);
  return visemesFromAudio(a.samples, a.sampleRate, fps, line);
}

async function toBeatAudio(
  res: Pick<VoiceAudioResponseDto, 'file_id' | 'hash'>, base: { source: BeatAudio['source']; line: string; voiceKey: string; takeFileId?: string; words?: WordTiming[] },
  opts: { fps: number; lipSync: boolean },
): Promise<BeatAudio> {
  const a = await loadAudio(res.file_id);
  return {
    source: base.source,
    ...(base.takeFileId ? { takeFileId: base.takeFileId } : {}),
    fileId: res.file_id,
    durationMs: a.durationMs,
    hash: res.hash,
    line: base.line,
    voiceKey: base.voiceKey,
    ...(opts.lipSync ? { visemes: visemesOf(a, opts.fps, base.line, base.words) } : {}),
    ...(base.words?.length ? { words: base.words } : {}),
  };
}

const vcTarget = (v: VcVoiceSpec) => ({ model: v.model, ...(v.voiceRef ? { voice_id: v.voiceRef } : v.character ? { voice: v.character } : {}) });

/** TTS (narator / tokoh tts / suara sementara) atau konversi ulang dari rekaman yang ada. */
export async function runVoiceJob(job: Extract<VoiceJob, { kind: 'speech' | 'convert' }>, beat: BeatSpec, fps: number): Promise<BeatAudio> {
  const lipSync = beat.speaker !== NARRATOR;
  if (job.kind === 'speech') {
    const v = job.voice;
    const res = await synthesizeSpeech({ text: job.text, model: v.model, voice: v.voice, speed: v.speed, instructions: v.instructions });
    return toBeatAudio(res, { source: job.source, line: job.text, voiceKey: job.voiceKey }, { fps, lipSync });
  }
  const prev = typeof beat.audio === 'object' ? beat.audio : undefined;
  const res = await convertVoice({ take_file_id: job.takeFileId, ...vcTarget(job.voice) });
  return toBeatAudio(res, { source: 'vc', line: beat.line, voiceKey: job.voiceKey, takeFileId: job.takeFileId, words: prev?.words }, { fps, lipSync });
}

export interface ScriptCheck {
  /** Kalimat yang terdengar dari STT. */
  spoken: string;
  /** 0 = sama persis dengan naskah, 1 = berbeda total. */
  distance: number;
  mismatch: boolean;
}

export interface RecordResult { audio: BeatAudio; check: ScriptCheck }

/** Rekaman mikrofon (WAV) → bersihkan di browser → WAV mono 16-bit. */
export async function cleanTake(wav: ArrayBuffer): Promise<{ wav: ArrayBuffer; durationMs: number }> {
  const d = await decode(new Blob([wav], { type: 'audio/wav' }));
  const trimmed = trimSilence(d.samples, d.sampleRate);
  const limited = peakLimit(trimmed.samples);
  return { wav: encodeWav(limited, d.sampleRate), durationMs: Math.round((limited.length / d.sampleRate) * 1000) };
}

/**
 * Act as character (overview §7.4): rekaman/unggahan beat → bersihkan → unggah take → STT (waktu per kata + cek
 * naskah) → VC ke suara tokoh. `voice` kosong = voice over suara asli: take dipakai apa adanya (source `asli`).
 * STT gagal tidak menggagalkan rekaman (lip-sync jatuh ke energi + vokal teks). `wav` boleh berkas audio apa pun
 * yang bisa di-decode browser (wav/mp3/m4a/ogg).
 */
export async function recordBeat(
  wav: ArrayBuffer, beat: BeatSpec, voice: VcVoiceSpec | null, opts: { fps: number; language?: string },
): Promise<RecordResult> {
  const clean = await cleanTake(wav);
  if (clean.durationMs > MAX_TAKE_MS) throw new Error(`Rekaman ${Math.round(clean.durationMs / 1000)} dtk — maksimal 60 dtk per beat. Pecah kalimatnya jadi beberapa beat.`);
  const takeFileId = await uploadTake(clean.wav);
  let words: WordTiming[] | undefined;
  let check: ScriptCheck = { spoken: '', distance: 0, mismatch: false };
  try {
    const t = await transcribe({ file_id: takeFileId, language: opts.language ?? 'id' });
    words = t.words.map((w) => ({ word: w.word.trim(), startMs: Math.round(w.start * 1000), endMs: Math.round(w.end * 1000) }));
    const distance = scriptDistance(beat.line, t.text);
    check = { spoken: t.text.trim(), distance, mismatch: distance >= SCRIPT_MISMATCH_THRESHOLD };
  } catch {
    /* STT tidak tersedia → tanpa cek naskah & waktu per kata */
  }
  const lipSync = beat.speaker !== NARRATOR;
  if (!voice) {
    const audio = await toBeatAudio(
      { file_id: takeFileId, hash: `take:${takeFileId}` },
      { source: 'asli', line: beat.line, voiceKey: ORIGINAL_VOICE_KEY, takeFileId, words }, { fps: opts.fps, lipSync },
    );
    return { audio, check };
  }
  const res = await convertVoice({ take_file_id: takeFileId, ...vcTarget(voice) });
  const audio = await toBeatAudio(res, { source: 'vc', line: beat.line, voiceKey: voiceKey(voice), takeFileId, words }, { fps: opts.fps, lipSync });
  return { audio, check };
}

/** "Pakai kalimat yang diucapkan": kalimat beat diganti hasil STT, audio tetap (tidak jadi usang). */
export function acceptSpoken(beat: BeatSpec, spoken: string): BeatSpec {
  if (typeof beat.audio !== 'object' || !spoken) return beat;
  return { ...beat, line: spoken, audio: { ...beat.audio, line: spoken } };
}
