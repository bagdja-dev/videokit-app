'use client';

// Anim Lab — Studio Animasi F0/F1 (plan/videokit/animation-studio/execution-plan.md): karakter dari kode,
// wajah 2.5D, pose + solver, lokasi dari data, scene JSON → pratinjau (+SFX/BGM/overlay) → uji determinisme → MP4.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ANIM_LOUDNESS, audioUrl, BGM_GAIN, SFX_GAIN } from '@/core/anim/audio/library';
import { episodeAudio } from '@/core/anim/audio/tracks';
import { visemesFromAudio } from '@/core/anim/lipsync';
import { GESTURES } from '@/core/anim/motion/library';
import { drawOverlay, loadOverlayFont } from '@/core/anim/overlay';
import { KIT_VERSION } from '@/core/anim/registry';
import { SAMPLE_LINES, sampleEpisode } from '@/core/anim/samples/f0-office';
import { F1_CHARACTERS, F1_LINES, f1Episode } from '@/core/anim/samples/f1-satire';
import { AnimStage } from '@/core/anim/stage';
import type { CompiledEpisode } from '@/core/anim/timeline';
import type { AnimEpisode, StyleId } from '@/core/anim/types';
import { renderVideo, type AudioTrack, type RenderProgress, type RenderSpecV1, type VoiceFx } from '@/core/render';
import styles from './anim-lab.module.css';

const FPS = 30;
const PREVIEW = { width: 540, height: 960 };
const OUTPUT = { width: 1080, height: 1920 };
/** Suara contoh memakai satu suara TTS; tokoh dibedakan dengan nada & formant (overview §7). */
const VOICE_FX: Record<string, VoiceFx> = {
  char_pak_bowo: { pitch_semitones: -5, formant: 0.5, warmth_db: 2 },
  char_mbak_sari: { pitch_semitones: 1 },
  char_dimas: { pitch_semitones: -3, formant: 0.25 },
};
const ALL_LINES = [...SAMPLE_LINES, ...F1_LINES];

type Mode = 'f1' | 'f0' | 'gesture';
interface LineAudio { blob: Blob; buffer: AudioBuffer; durationMs: number; visemes: string }
interface HashResult { ok: boolean; hashes?: Record<number, string>; loadMs?: number; msPerFrame?: number; error?: string }

const e2ePost = (path: string, body: BodyInit, type: string) =>
  fetch(path, { method: 'POST', headers: { 'Content-Type': type }, body }).catch(() => undefined);

function runHashWorker(payload: object): Promise<HashResult> {
  return new Promise((resolve) => {
    const w = new Worker(new URL('./anim-hash.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => { resolve(e.data); w.terminate(); };
    w.onerror = (e) => { resolve({ ok: false, error: e.message }); w.terminate(); };
    w.postMessage(payload);
  });
}

/** Isi durasi & viseme beat dari audio yang sudah dianalisis (tanpa audio: perkiraan dari teks). */
function withAudio(ep: AnimEpisode, audio: Record<string, LineAudio> | null): AnimEpisode {
  const copy = structuredClone(ep);
  for (const s of copy.scenes) for (const b of s.beats) {
    const a = typeof b.audio === 'string' ? audio?.[b.audio] : undefined;
    if (a) { b.durationMs = a.durationMs; b.visemes = a.visemes; } else delete b.audio;
  }
  return copy;
}

function gestureEpisode(style: StyleId, raw: boolean, character: string, gesture: string): AnimEpisode {
  const dur = 3600;
  return {
    version: 1, kitVersion: KIT_VERSION, meta: { title: `Uji ${gesture}`, fps: FPS }, style,
    characters: { [character]: F1_CHARACTERS[character]! },
    debug: raw ? { rawMotion: true } : undefined,
    scenes: [{
      id: 'uji', environment: 'env_studio',
      camera: { preset: 'medium', target: character },
      actors: [{ character, spawn: 'tengah', facing: 'kamera' }],
      beats: [{ speaker: character, line: '', durationMs: dur, visemes: '-'.repeat((dur * FPS) / 1000), gestures: [{ gesture, at: 0.4 }], lookAt: 'kamera', gapAfterMs: 0 }],
      padAfterMs: 0,
    }],
  };
}

type Playback = { startCtx: number; fromMs: number; sources: AudioBufferSourceNode[] } | null;
function stopSources(ref: { current: Playback }): void {
  ref.current?.sources.forEach((s) => { try { s.stop(); } catch { /* sudah berhenti */ } });
  ref.current = null;
}

const urlParam = (k: string): string | null => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(k));

const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, '0')}`;

export default function AnimLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const kitAudio = useRef<Record<string, { blob: Blob; buffer: AudioBuffer }>>({});
  const stageRef = useRef<AnimStage | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const play = useRef<Playback>(null);
  const timeRef = useRef(0);
  const dirty = useRef(true);

  // Parameter URL (uji otomatis): ?style=flat&raw=1. Halaman hanya dirender di klien (di balik RequireAuth).
  const [style, setStyle] = useState<StyleId>(() => (urlParam('style') === 'flat' ? 'flat' : 'toy'));
  const [raw, setRaw] = useState(() => urlParam('raw') !== null);
  const [mode, setMode] = useState<Mode>(() => (urlParam('ep') === 'f0' ? 'f0' : 'f1'));
  const [gesture, setGesture] = useState(GESTURES[0]!.id);
  const [character, setCharacter] = useState('char_pak_bowo');
  const [audio, setAudio] = useState<Record<string, LineAudio> | null>(null);
  const [audioReady, setAudioReady] = useState(false);
  const [compiled, setCompiled] = useState<CompiledEpisode | null>(null);
  const [timeMs, setTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [det, setDet] = useState<string | null>(null);
  const [progress, setProgress] = useState<RenderProgress | null>(null);
  const [result, setResult] = useState<{ url: string; text: string } | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const autoStarted = useRef(false);
  const say = useCallback((m: string) => setLog((l) => [...l.slice(-30), `${new Date().toLocaleTimeString()} ${m}`]), []);

  const episode = useMemo<AnimEpisode>(() => (mode === 'gesture'
    ? gestureEpisode(style, raw, character, gesture)
    : withAudio(mode === 'f0' ? sampleEpisode(style, raw) : f1Episode(style, raw), audio)), [mode, style, raw, audio, character, gesture]);

  // --- panggung pratinjau
  useEffect(() => {
    const c = canvasRef.current!;
    stageRef.current = new AnimStage(c, PREVIEW);
    return () => { stageRef.current?.dispose(); stageRef.current = null; };
  }, []);

  // --- audio contoh: durasi + viseme dari audio sebenarnya
  useEffect(() => {
    (async () => {
      const ctx = new AudioContext();
      ctxRef.current = ctx;
      const out: Record<string, LineAudio> = {};
      for (const l of ALL_LINES) {
        try {
          const res = await fetch(`/dev-samples/anim/${l.id}.m4a`);
          if (!res.ok) throw new Error(`${res.status}`);
          const blob = await res.blob();
          const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
          out[l.id] = { blob, buffer, durationMs: Math.round(buffer.duration * 1000), visemes: visemesFromAudio(buffer.getChannelData(0), buffer.sampleRate, FPS, l.text) };
        } catch (e) { say(`Audio ${l.id} tidak ada (${String(e)}) — pakai perkiraan teks. Jalankan: node scripts/make-anim-samples.mjs`); }
      }
      if (Object.keys(out).length) { setAudio(out); say(`Audio contoh: ${Object.keys(out).length} kalimat dianalisis`); }
      // Pustaka SFX/BGM kit (scripts/make-anim-audio.mjs).
      const { SFX, BGM } = await import('@/core/anim/audio/library');
      let n = 0;
      for (const a of [...SFX, ...BGM]) {
        try {
          const res = await fetch(audioUrl(a.id));
          if (!res.ok) throw new Error(`${res.status}`);
          const blob = await res.blob();
          kitAudio.current[a.id] = { blob, buffer: await ctx.decodeAudioData(await blob.arrayBuffer()) };
          n++;
        } catch { say(`Audio kit ${a.id} tidak ada — jalankan: node scripts/make-anim-audio.mjs`); }
      }
      say(`Audio kit: ${n} berkas`);
      await loadOverlayFont();
      setAudioReady(true);
    })();
    return () => { void ctxRef.current?.close(); };
  }, [say]);

  // --- muat episode ke panggung
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stopSources(play);
    setPlaying(false);
    try {
      const t0 = performance.now();
      const c = stage.load(episode);
      setCompiled(c);
      timeRef.current = Math.min(timeRef.current, c.durationMs - 1);
      setTimeMs(timeRef.current);
      dirty.current = true;
      say(`Episode dimuat (${(c.durationMs / 1000).toFixed(1)} dtk, ${c.scenes.reduce((n, s) => n + s.beats.length, 0)} beat) dalam ${Math.round(performance.now() - t0)} ms`);
    } catch (e) {
      setCompiled(null);
      say(`Episode ditolak: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [episode, say]);

  const startPlayback = useCallback(async (fromMs: number) => {
    const ctx = ctxRef.current;
    if (!ctx || !compiled) return;
    await ctx.resume();
    stopSources(play);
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
    for (const v of compiled.voice) schedule(audio?.[v.input]?.buffer, v.startMs, v.endMs);
    // Pratinjau: SFX & BGM tanpa ducking (ducking & normalisasi hanya di render akhir).
    for (const x of compiled.sfx) { const b = kitAudio.current[x.id]?.buffer; if (b) schedule(b, x.startMs, x.startMs + b.duration * 1000, SFX_GAIN * (x.volume ?? 1)); }
    if (compiled.bgm) schedule(kitAudio.current[compiled.bgm.id]?.buffer, 0, compiled.durationMs, BGM_GAIN * 0.6 * (compiled.bgm.volume ?? 1), true);
    play.current = { startCtx: now, fromMs, sources };
    setPlaying(true);
  }, [compiled, audio]);

  const pause = () => { stopSources(play); setPlaying(false); };

  // --- loop pratinjau
  useEffect(() => {
    let raf = 0, lastUi = 0;
    const loop = () => {
      const stage = stageRef.current, ctx = ctxRef.current;
      if (stage && compiled) {
        const p = play.current;
        if (p && ctx) {
          let t = p.fromMs + Math.max(0, ctx.currentTime - p.startCtx) * 1000;
          if (t >= compiled.durationMs) {
            if (mode === 'gesture') { t = 0; void startPlayback(0); } else { t = compiled.durationMs - 1; stopSources(play); setPlaying(false); }
          }
          timeRef.current = t;
          dirty.current = true;
        }
        if (dirty.current) {
          stage.renderAt(timeRef.current);
          const oc = overlayRef.current?.getContext('2d');
          if (oc) { oc.clearRect(0, 0, PREVIEW.width, PREVIEW.height); drawOverlay(oc, compiled, timeRef.current, PREVIEW.width, PREVIEW.height); }
          dirty.current = false;
          const now = performance.now();
          if (now - lastUi > 80) { setTimeMs(timeRef.current); lastUi = now; }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [compiled, mode, startPlayback]);

  const seek = (ms: number) => {
    timeRef.current = ms;
    setTimeMs(ms);
    dirty.current = true;
    if (play.current) void startPlayback(ms);
  };

  // --- determinisme
  const testDeterminism = useCallback(async (): Promise<{ ok: boolean; text: string }> => {
    if (!compiled) return { ok: false, text: 'Episode belum dimuat' };
    const total = Math.round((compiled.durationMs * FPS) / 1000);
    const step = Math.max(1, Math.floor(total / 90));
    const frames = Array.from({ length: Math.min(90, total) }, (_, i) => i * step);
    // urutan acak tetap: mundur & lompat → solver harus simulasi ulang dengan hasil sama
    const shuffled = [...frames].sort((a, b) => ((a * 7919) % 97) - ((b * 7919) % 97));
    const payload = (f: number[]) => ({ episode, W: PREVIEW.width, H: PREVIEW.height, fps: FPS, frames: f });
    const [a, b, c] = await Promise.all([runHashWorker(payload(frames)), runHashWorker(payload(frames)), runHashWorker(payload(shuffled))]);
    if (!a.ok || !b.ok || !c.ok) return { ok: false, text: `Worker gagal: ${a.error ?? b.error ?? c.error}` };
    const diffAB = frames.filter((f) => a.hashes![f] !== b.hashes![f]).length;
    const diffAC = frames.filter((f) => a.hashes![f] !== c.hashes![f]).length;
    const uniq = new Set(Object.values(a.hashes!)).size;
    const ok = diffAB === 0 && diffAC === 0 && uniq > frames.length * 0.5;
    const text = `${ok ? 'IDENTIK' : 'GAGAL'} · ${frames.length} frame · beda antar-worker ${diffAB} · beda urutan acak ${diffAC} · ${uniq} frame unik · muat ${Math.round(a.loadMs!)} ms · ${a.msPerFrame!.toFixed(1)} ms/frame (${PREVIEW.width}×${PREVIEW.height})`;
    return { ok, text };
  }, [compiled, episode]);

  // --- render MP4
  const render = useCallback(async (auto = false) => {
    if (!compiled) return;
    setBusy(true); setProgress(null); setResult(null);
    try {
      const duration = compiled.durationMs;
      const speakerOf = new Map(compiled.scenes.flatMap((s) => s.beats.filter((b) => b.audio).map((b) => [b.audio!, b.speaker] as const)));
      const voice = compiled.voice.filter((v) => audio?.[v.input]);
      const kit = episodeAudio(compiled);
      const kitInputs = kit.inputs.filter((id) => kitAudio.current[id]);
      const tracks: AudioTrack[] = [
        ...voice.map((v): AudioTrack => ({ input: v.input, role: 'voice', start_ms: v.startMs, volume: 1, fx: VOICE_FX[speakerOf.get(v.input) ?? ''] })),
        ...kit.tracks.filter((t) => kitAudio.current[t.input]),
      ];
      const spec: RenderSpecV1 = {
        spec_version: 1,
        output: { ...OUTPUT, fps: FPS, duration_ms: duration, background_color: '#000000', loudness: { ...ANIM_LOUDNESS } },
        inputs: { episode: { kind: 'anim' }, ...Object.fromEntries([...voice.map((v) => v.input), ...kitInputs].map((id) => [id, { kind: 'audio' as const }])) },
        video_track: [{ color: '#000000', start_ms: 0, end_ms: duration }],
        audio_tracks: tracks,
        anim_scene: { input: 'episode', start_ms: 0, end_ms: duration },
      };
      const sources = {
        episode: new Blob([JSON.stringify(episode)], { type: 'application/json' }),
        ...Object.fromEntries(voice.map((v) => [v.input, audio![v.input]!.blob])),
        ...Object.fromEntries(kitInputs.map((id) => [id, kitAudio.current[id]!.blob])),
      };
      const r = await renderVideo(spec, sources, { onProgress: setProgress, fileName: `anim-${Date.now()}.mp4` });
      const frames = Math.round((duration * FPS) / 1000);
      const ld = r.stats.loudness;
      const loudText = ld ? ` · audio ${ld.inputLufs.toFixed(1)} → ${ld.outputLufs.toFixed(1)} LUFS (gain ${ld.gainDb >= 0 ? '+' : ''}${ld.gainDb.toFixed(1)} dB, limiter ${ld.limiterDb.toFixed(1)} dB, puncak ${ld.peakDb.toFixed(1)} dBFS)` : '';
      const text = `${(duration / 1000).toFixed(1)} dtk dirender dalam ${(r.stats.totalMs / 1000).toFixed(1)} dtk (${r.stats.realtimeFactor.toFixed(2)}× realtime) · ${(r.stats.videoMs / frames).toFixed(1)} ms/frame ${OUTPUT.width}×${OUTPUT.height} · ${(r.stats.bytes / 1e6).toFixed(1)} MB${loudText}`;
      setResult({ url: URL.createObjectURL(r.file), text });
      say(`Render selesai: ${text}`);
      if (auto) await e2ePost('/__e2e/upload', r.file, 'video/mp4');
      return { ...r.stats, msPerFrame: r.stats.videoMs / frames, frames };
    } catch (e) {
      const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
      say(`Render gagal: ${msg}`);
      if (auto) throw e;
    } finally { setBusy(false); setProgress(null); }
  }, [compiled, episode, audio, say]);

  // --- mode otomatis (E2E headless)
  useEffect(() => {
    if (autoStarted.current || !audioReady || !compiled || mode === 'gesture' || !new URLSearchParams(location.search).has('auto')) return;
    autoStarted.current = true;
    (async () => {
      const report: Record<string, unknown> = { userAgent: navigator.userAgent, episode: mode, style, raw, durationMs: compiled.durationMs, audioLines: Object.keys(audio ?? {}).length, sfx: compiled.sfx.length, bgm: compiled.bgm?.id ?? null };
      try {
        const d = await testDeterminism();
        report.determinism = d;
        const r = await render(true);
        report.render = r;
        report.ok = d.ok && !!r;
      } catch (e) {
        report.ok = false;
        report.error = e instanceof Error ? e.message : String(e);
      }
      await e2ePost('/__e2e/report', JSON.stringify(report), 'application/json');
    })();
  }, [audioReady, compiled, mode, style, raw, audio, testDeterminism, render]);

  const beats = compiled?.scenes.flatMap((s) => s.beats) ?? [];
  const pct = progress ? Math.round(progress.progress * 100) : 0;
  return (
    <main className="vk-container">
      <h1 className={styles.title}>Anim Lab</h1>
      <p className="vk-muted">Studio Animasi F0/F1 — karakter, gerak, dan lokasi dibangun dari kode three.js, digerakkan oleh scene JSON. Galeri kit: <a href="/dev/anim-kit/">/dev/anim-kit/</a>.</p>

      <div className={styles.grid}>
        <section className={`vk-card ${styles.stage}`}>
          <div className={styles.canvasWrap}>
            <canvas ref={canvasRef} width={PREVIEW.width} height={PREVIEW.height} className={styles.preview} aria-label="Pratinjau adegan" />
            <canvas ref={overlayRef} width={PREVIEW.width} height={PREVIEW.height} className={styles.overlay} aria-hidden="true" />
          </div>
          <div className={styles.transport}>
            {playing
              ? <button className="vk-btn" onClick={pause} aria-label="Jeda">❚❚</button>
              : <button className="vk-btn" disabled={!compiled} onClick={() => void startPlayback(timeRef.current >= (compiled?.durationMs ?? 0) - 50 ? 0 : timeRef.current)} aria-label="Putar">▶</button>}
            <input type="range" min={0} max={compiled?.durationMs ?? 1} step={1000 / FPS} value={timeMs}
              onChange={(e) => seek(+e.target.value)} aria-label="Posisi waktu" className={styles.scrub} />
            <span className={styles.mono}>{fmt(timeMs)} / {fmt(compiled?.durationMs ?? 0)}</span>
          </div>
        </section>

        <div className={styles.side}>
          <section className="vk-card">
            <h2 className={styles.h2}>1. Gaya &amp; solver</h2>
            <div className={styles.row}>
              <span>Gaya:</span>
              <div className={styles.seg} role="group" aria-label="Gaya visual">
                <button className={style === 'toy' ? styles.on : ''} onClick={() => setStyle('toy')}>Mainan halus</button>
                <button className={style === 'flat' ? styles.on : ''} onClick={() => setStyle('flat')}>Low-poly flat</button>
              </div>
            </div>
            <div className={styles.row}>
              <span>Solver:</span>
              <div className={styles.seg} role="group" aria-label="Solver gerak">
                <button className={!raw ? styles.on : ''} onClick={() => setRaw(false)}>Nyala (spring + idle)</button>
                <button className={raw ? styles.on : ''} onClick={() => setRaw(true)}>Mati (pose mentah)</button>
              </div>
            </div>
            <p className="vk-muted">Bandingkan solver nyala vs mati untuk melihat efek antisipasi, overshoot, follow-through, napas, dan kedip.</p>
          </section>

          <section className="vk-card">
            <h2 className={styles.h2}>2. Yang diputar</h2>
            <div className={styles.row}>
              <div className={styles.seg} role="group" aria-label="Mode">
                <button className={mode === 'f1' ? styles.on : ''} onClick={() => setMode('f1')}>Episode F1 (30 dtk)</button>
                <button className={mode === 'f0' ? styles.on : ''} onClick={() => setMode('f0')}>Episode F0</button>
                <button className={mode === 'gesture' ? styles.on : ''} onClick={() => setMode('gesture')}>Uji satu gerakan</button>
              </div>
            </div>
            {mode === 'gesture' ? (
              <div className={styles.row}>
                <select value={character} onChange={(e) => setCharacter(e.target.value)} aria-label="Tokoh">
                  {Object.values(F1_CHARACTERS).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={gesture} onChange={(e) => setGesture(e.target.value)} aria-label="Gerakan">
                  {GESTURES.map((g) => <option key={g.id} value={g.id}>{g.id.replace('gst_', '')} — {g.description}</option>)}
                </select>
              </div>
            ) : (
              <ol className={styles.beats}>
                {beats.map((b) => (
                  <li key={`${b.scene}-${b.index}`}>
                    <button className={timeMs >= b.startMs && timeMs < b.endMs ? styles.activeBeat : ''} onClick={() => seek(b.startMs)}>
                      <strong>{F1_CHARACTERS[b.speaker]?.name}:</strong> {b.line} <span className="vk-muted">{fmt(b.startMs)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <details>
              <summary>Scene JSON</summary>
              <pre className={styles.json}>{JSON.stringify(episode, (k, v) => (k === 'visemes' && typeof v === 'string' ? `${v.slice(0, 24)}… (${v.length})` : v), 2)}</pre>
            </details>
          </section>

          <section className="vk-card">
            <h2 className={styles.h2}>3. Uji &amp; render</h2>
            <div className={styles.row}>
              <button className="vk-btn vk-btn-ghost" disabled={!compiled || busy} onClick={async () => { setBusy(true); const d = await testDeterminism(); setDet(d.text); say(`Determinisme: ${d.text}`); setBusy(false); }}>Uji determinisme</button>
              <button className="vk-btn" disabled={!compiled || busy} onClick={() => void render()}>Render MP4 1080×1920</button>
            </div>
            {det && <p className={styles.mono}>{det}</p>}
            {progress && <div className="vk-progress" aria-label={`Progres ${pct}%`}><span style={{ width: `${pct}%` }} /></div>}
            {result && (
              <div className={styles.result}>
                <video src={result.url} controls playsInline className={styles.video} />
                <p className="vk-muted">{result.text}</p>
                <a className="vk-btn" href={result.url} download={`anim-${style}${raw ? '-raw' : ''}.mp4`}>Unduh MP4</a>
              </div>
            )}
          </section>
        </div>
      </div>

      <section className="vk-card" style={{ marginTop: 16 }}>
        <h2 className={styles.h2}>Log</h2>
        <pre className={styles.log}>{log.join('\n') || '—'}</pre>
      </section>
    </main>
  );
}
