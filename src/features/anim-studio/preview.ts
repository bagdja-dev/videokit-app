'use client';

// Pratinjau & render episode Studio Animasi dengan suara dari videokit-api (beat.audio.fileId). Dipakai lab
// sutradara (F2c) dan editor (F3). Pola sama dengan /dev/anim-lab, tetapi sumber suara = file milik akun.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ANIM_LOUDNESS, audioUrl, BGM, BGM_GAIN, SFX, SFX_GAIN } from '@/core/anim/audio/library';
import { episodeAudio } from '@/core/anim/audio/tracks';
import { drawOverlay, loadOverlayFont } from '@/core/anim/overlay';
import { AnimStage } from '@/core/anim/stage';
import type { CompiledEpisode } from '@/core/anim/timeline';
import type { AnimEpisode } from '@/core/anim/types';
import { pitchShift } from '@/core/audio/pitch';
import { renderVideo, type AudioTrack, type RenderProgress, type RenderSpecV1 } from '@/core/render';
import { OUTPUT_PRESETS } from '@/features/subtitle-video/model';
import { loadAudio } from './voice-runner';

export const ANIM_OUTPUT_FORMATS = ['9x16', '16x9', '1x1'] as const;
export type AnimOutputPreset = typeof ANIM_OUTPUT_FORMATS[number];

export const ANIM_OUTPUT_PRESETS = {
  '9x16': OUTPUT_PRESETS['9x16'],
  '16x9': OUTPUT_PRESETS['16x9'],
  '1x1': OUTPUT_PRESETS['1x1'],
} satisfies Record<AnimOutputPreset, (typeof OUTPUT_PRESETS)[keyof typeof OUTPUT_PRESETS]>;

const PREVIEW_SIZES: Record<AnimOutputPreset, { width: number; height: number }> = {
  '9x16': { width: 540, height: 960 },
  '16x9': { width: 960, height: 540 },
  '1x1': { width: 540, height: 540 },
};

export const PREVIEW_SIZE = PREVIEW_SIZES['9x16'];

interface Clip { blob: Blob; buffer: AudioBuffer }
type Playback = { startCtx: number; fromMs: number; sources: AudioBufferSourceNode[] } | null;

/** Sentuhan nada per input suara (beat tokoh vc dengan voice.pitch). */
function pitchByInput(ep: AnimEpisode): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of ep.scenes) for (const b of s.beats) {
    if (typeof b.audio !== 'object' || b.audio.source !== 'vc') continue;
    const v = ep.characters[b.speaker]?.voice;
    if (v?.mode === 'vc' && v.pitch) out.set(b.audio.fileId, v.pitch);
  }
  return out;
}

export interface RenderResult { url: string; text: string }

export function useAnimPreview(episode: AnimEpisode | null, onLog: (m: string) => void, outputPreset: AnimOutputPreset = '9x16') {
  const previewSize = PREVIEW_SIZES[outputPreset];
  const previewSizeRef = useRef(previewSize);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<AnimStage | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const kit = useRef<Record<string, Clip>>({});
  const voice = useRef<Record<string, Clip>>({});
  const play = useRef<Playback>(null);
  const timeRef = useRef(0);
  const dirty = useRef(true);
  const log = useRef(onLog);
  useEffect(() => { log.current = onLog; }, [onLog]);

  const [compiled, setCompiled] = useState<CompiledEpisode | null>(null);
  const [timeMs, setTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voiceVersion, setVoiceVersion] = useState(0);
  const [progress, setProgress] = useState<RenderProgress | null>(null);
  /** Naik tiap panggung dibuat ulang (konteks WebGL hilang lalu pulih), supaya episode dimuat lagi. */
  const [stageVersion, setStageVersion] = useState(0);

  const stop = () => {
    play.current?.sources.forEach((s) => { try { s.stop(); } catch { /* sudah berhenti */ } });
    play.current = null;
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    stageRef.current = new AnimStage(canvas, previewSizeRef.current);
    // Browser membatasi jumlah konteks WebGL (render MP4, hot reload, tab lain): yang tertua dicabut dan
    // pratinjau jadi kosong walau render tetap jalan. Minta dipulihkan lalu bangun ulang panggungnya.
    const onLost = (e: Event) => {
      e.preventDefault();
      log.current('Pratinjau kehilangan konteks WebGL; menunggu dipulihkan browser…');
    };
    const onRestored = () => {
      stageRef.current?.dispose();
      stageRef.current = new AnimStage(canvas, previewSizeRef.current);
      setStageVersion((v) => v + 1);
      log.current('Konteks WebGL pulih; pratinjau dimuat ulang');
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    const ctx = new AudioContext();
    ctxRef.current = ctx;
    void (async () => {
      for (const a of [...SFX, ...BGM]) {
        try {
          const res = await fetch(audioUrl(a.id));
          if (!res.ok) throw new Error(String(res.status));
          const blob = await res.blob();
          kit.current[a.id] = { blob, buffer: await ctx.decodeAudioData(await blob.arrayBuffer()) };
        } catch { /* audio kit belum dibuat (scripts/make-anim-audio.mjs) */ }
      }
      await loadOverlayFont();
    })();
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      stop(); stageRef.current?.dispose(); stageRef.current = null; void ctx.close();
    };
  }, []);

  useEffect(() => {
    previewSizeRef.current = previewSize;
    stageRef.current?.setSize(previewSize.width, previewSize.height);
    dirty.current = true;
  }, [previewSize]);

  // Muat episode ke panggung.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !episode) return;
    stop();
    setPlaying(false);
    try {
      const c = stage.load(episode);
      setCompiled(c);
      timeRef.current = Math.min(timeRef.current, c.durationMs - 1);
      setTimeMs(timeRef.current);
      dirty.current = true;
    } catch (e) {
      setCompiled(null);
      log.current(`Pratinjau gagal: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [episode, stageVersion]);

  // Suara beat dari API (di-cache per fileId); nada disentuh di sini untuk pratinjau, di render lewat fx.
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx || !episode) return;
    const pitch = pitchByInput(episode);
    const ids = new Set(episode.scenes.flatMap((s) => s.beats.flatMap((b) => (typeof b.audio === 'object' ? [b.audio.fileId] : []))));
    let cancelled = false;
    void (async () => {
      let added = 0;
      for (const id of ids) {
        const key = `${id}@${pitch.get(id) ?? 0}`;
        if (voice.current[key]) continue;
        try {
          const a = await loadAudio(id);
          const samples = pitch.get(id) ? pitchShift(a.samples, a.sampleRate, pitch.get(id)!) : a.samples;
          const buffer = ctx.createBuffer(1, samples.length, a.sampleRate);
          buffer.copyToChannel(Float32Array.from(samples), 0);
          voice.current[key] = { blob: a.blob, buffer };
          added++;
        } catch (e) {
          log.current(`Audio ${id} gagal dimuat: ${e instanceof Error ? e.message : String(e)}`);
        }
        if (cancelled) return;
      }
      if (added) setVoiceVersion((v) => v + 1);
    })();
    return () => { cancelled = true; };
  }, [episode]);

  const clipOf = useCallback((input: string): Clip | undefined => {
    const pitch = episode ? pitchByInput(episode).get(input) ?? 0 : 0;
    return voice.current[`${input}@${pitch}`];
  }, [episode]);

  const start = useCallback(async (fromMs: number) => {
    const ctx = ctxRef.current;
    if (!ctx || !compiled) return;
    await ctx.resume();
    stop();
    const sources: AudioBufferSourceNode[] = [];
    const now = ctx.currentTime + 0.05;
    const schedule = (buf: AudioBuffer | undefined, startMs: number, endMs: number, gain = 1, loop = false) => {
      if (!buf || endMs <= fromMs) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = loop;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(g).connect(ctx.destination);
      const offset = Math.max(0, (fromMs - startMs) / 1000);
      src.start(now + Math.max(0, (startMs - fromMs) / 1000), loop ? offset % buf.duration : offset);
      if (loop) src.stop(now + (endMs - Math.max(fromMs, startMs)) / 1000 + Math.max(0, (startMs - fromMs) / 1000));
      sources.push(src);
    };
    for (const v of compiled.voice) schedule(clipOf(v.input)?.buffer, v.startMs, v.endMs);
    for (const x of compiled.sfx) { const b = kit.current[x.id]?.buffer; if (b) schedule(b, x.startMs, x.startMs + b.duration * 1000, SFX_GAIN * (x.volume ?? 1)); }
    if (compiled.bgm) schedule(kit.current[compiled.bgm.id]?.buffer, 0, compiled.durationMs, BGM_GAIN * 0.6 * (compiled.bgm.volume ?? 1), true);
    play.current = { startCtx: now, fromMs, sources };
    setPlaying(true);
    // voiceVersion: putar ulang memakai suara terbaru.
  }, [compiled, clipOf, voiceVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const pause = useCallback(() => { stop(); setPlaying(false); }, []);

  const seek = useCallback((ms: number) => {
    timeRef.current = ms;
    setTimeMs(ms);
    dirty.current = true;
    if (play.current) void start(ms);
  }, [start]);

  useEffect(() => {
    let raf = 0, lastUi = 0;
    const loop = () => {
      const stage = stageRef.current, ctx = ctxRef.current;
      if (stage && compiled) {
        const p = play.current;
        if (p && ctx) {
          let t = p.fromMs + Math.max(0, ctx.currentTime - p.startCtx) * 1000;
          if (t >= compiled.durationMs) { t = compiled.durationMs - 1; stop(); setPlaying(false); }
          timeRef.current = t;
          dirty.current = true;
        }
        if (dirty.current) {
          stage.renderAt(timeRef.current);
          const oc = overlayRef.current?.getContext('2d');
          if (oc) { oc.clearRect(0, 0, previewSize.width, previewSize.height); drawOverlay(oc, compiled, timeRef.current, previewSize.width, previewSize.height); }
          dirty.current = false;
          const now = performance.now();
          if (now - lastUi > 80) { setTimeMs(timeRef.current); lastUi = now; }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [compiled, previewSize]);

  /** Render ke dimensi terpilih; normalisasi −14 LUFS sekali di mix akhir. */
  const render = useCallback(async (): Promise<RenderResult | null> => {
    if (!compiled || !episode) return null;
    const pitch = pitchByInput(episode);
    const duration = compiled.durationMs;
    const voiceTracks = compiled.voice.filter((v) => clipOf(v.input));
    const missing = compiled.voice.length - voiceTracks.length;
    if (missing) log.current(`${missing} suara beat belum termuat — dirender tanpa suara itu`);
    const k = episodeAudio(compiled);
    const kitInputs = k.inputs.filter((id) => kit.current[id]);
    const tracks: AudioTrack[] = [
      ...voiceTracks.map((v): AudioTrack => ({
        input: v.input, role: 'voice', start_ms: v.startMs, volume: 1,
        ...(pitch.get(v.input) ? { fx: { pitch_semitones: pitch.get(v.input) } } : {}),
      })),
      ...k.tracks.filter((t) => kit.current[t.input]),
    ];
    const output = ANIM_OUTPUT_PRESETS[outputPreset];
    const spec: RenderSpecV1 = {
      spec_version: 1,
      output: { width: output.width, height: output.height, fps: compiled.fps, duration_ms: duration, background_color: '#000000', loudness: { ...ANIM_LOUDNESS } },
      inputs: { episode: { kind: 'anim' }, ...Object.fromEntries([...voiceTracks.map((v) => v.input), ...kitInputs].map((id) => [id, { kind: 'audio' as const }])) },
      video_track: [{ color: '#000000', start_ms: 0, end_ms: duration }],
      audio_tracks: tracks,
      anim_scene: { input: 'episode', start_ms: 0, end_ms: duration },
    };
    const sources = {
      episode: new Blob([JSON.stringify(episode)], { type: 'application/json' }),
      // Render memakai file asli (nada lewat fx), bukan buffer pratinjau yang sudah digeser.
      ...Object.fromEntries(voiceTracks.map((v) => [v.input, clipOf(v.input)!.blob])),
      ...Object.fromEntries(kitInputs.map((id) => [id, kit.current[id]!.blob])),
    };
    try {
      const r = await renderVideo(spec, sources, { onProgress: setProgress, fileName: `anim-${Date.now()}.mp4` });
      const text = `${(duration / 1000).toFixed(1)} dtk dirender dalam ${(r.stats.totalMs / 1000).toFixed(1)} dtk · ${(r.stats.bytes / 1e6).toFixed(1)} MB`;
      return { url: URL.createObjectURL(r.file), text };
    } finally {
      setProgress(null);
    }
  }, [compiled, episode, clipOf, outputPreset]);

  return { canvasRef, overlayRef, size: previewSize, compiled, timeMs, playing, progress, start, pause, seek, render, timeRef };
}
