'use client';

// Perekam per beat (act as character, overview §7.4): teleprompter + hitung mundur + rekam/putar/ulang/simpan.
// Bisa juga unggah berkas audio, dan simpan sebagai suara asli (voice over) tanpa konversi.
import { useEffect, useRef, useState } from 'react';
import type { BeatAudio, BeatSpec } from '@/core/anim/types';
import BeatAudioButton from '@/features/anim-studio/BeatAudioButton';
import { MAX_TAKE_MS } from '@/features/anim-studio/voice-runner';
import { micSupported, useMicRecorder, type Recording } from '@/features/subtitle-video/mic';
import styles from './anim-director.module.css';

interface Props {
  beat: BeatSpec;
  speakerName: string;
  /** Durasi suara sementara/perkiraan sebagai patokan tempo. */
  guideMs: number;
  busy: boolean;
  /** Tokoh mode VC: tombol "Simpan & konversi" tersedia. Narator/tokoh TTS hanya bisa disimpan sebagai suara asli. */
  canConvert: boolean;
  /** Suara beat saat ini (hasil konversi / suara asli) untuk diputar. */
  converted?: BeatAudio;
  onError?: (message: string) => void;
  /** convert = false: simpan apa adanya (voice over suara asli). */
  onSave: (audio: ArrayBuffer, convert: boolean) => void;
  /** Kosong = tanpa tombol Tutup (perekam di dalam tab Suara). */
  onClose?: () => void;
}

/** Batas ukuran berkas unggahan (sebelum dibersihkan jadi WAV mono). */
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export default function BeatRecorder({ beat, speakerName, guideMs, busy, canConvert, converted, onError, onSave, onClose }: Props) {
  const [take, setTake] = useState<(Recording & { url: string; name?: string }) | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Unggah berkas audio: dicek bisa di-decode & durasinya, lalu diperlakukan sama seperti hasil rekam.
  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) { onError?.('Berkas lebih dari 25 MB'); return; }
    const bytes = await file.arrayBuffer();
    const ctx = new AudioContext();
    try {
      const decoded = await ctx.decodeAudioData(bytes.slice(0));
      setTake({ wav: bytes, durationMs: Math.round(decoded.duration * 1000), url: URL.createObjectURL(file), name: file.name });
    } catch {
      onError?.(`"${file.name}" bukan berkas audio yang bisa dibaca browser (pakai wav, mp3, m4a, atau ogg)`);
    } finally {
      void ctx.close().catch(() => undefined);
    }
  };
  const [count, setCount] = useState(0);
  const timer = useRef<number | null>(null);
  const mic = useMicRecorder({
    maxMs: MAX_TAKE_MS,
    onDone: (r) => setTake({ ...r, url: URL.createObjectURL(new Blob([r.wav], { type: 'audio/wav' })) }),
  });

  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); }, []);
  // URL take lama dilepas saat diganti take baru / komponen ditutup.
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  // Efek samping (mulai rekam) di luar updater setState: React StrictMode memanggil updater dua kali, dulu ini
  // membuka dua sesi mikrofon sekaligus.
  const countdownThenRecord = () => {
    if (timer.current) return;
    let n = 3;
    setCount(n);
    timer.current = window.setInterval(() => {
      n -= 1;
      if (n > 0) { setCount(n); return; }
      window.clearInterval(timer.current!);
      timer.current = null;
      setCount(0);
      void mic.start();
    }, 700);
  };

  const recording = mic.state === 'recording';
  return (
    <div className={styles.recorder} role="dialog" aria-label={`Rekam kalimat ${speakerName}`}>
      <p className={styles.recWho}>{speakerName}{beat.expression ? ` · ${beat.expression}` : ''} · patokan ±{(guideMs / 1000).toFixed(1)} dtk</p>
      <p className={styles.prompter}>{beat.line}</p>
      {!micSupported() && <p className={styles.warn}>Browser ini tidak mendukung perekaman mikrofon.</p>}
      {mic.error && <p className={styles.warn}>{mic.error}</p>}
      {count > 0 && <p className={styles.countdown} aria-live="assertive">{count}</p>}
      {recording && (
        <div className={styles.meter} aria-label="Level mikrofon">
          <span style={{ width: `${Math.min(100, mic.level * 100)}%` }} className={mic.clipped ? styles.clip : ''} />
        </div>
      )}
      {recording && <p className="vk-muted">{(mic.elapsed / 1000).toFixed(1)} dtk {mic.clipped ? '· terlalu keras, mundurkan sedikit dari mikrofon' : ''}</p>}
      {take && !recording && (
        <>
          <p className="vk-muted">{take.name ? `Berkas: ${take.name}` : 'Rekaman'} · {(take.durationMs / 1000).toFixed(1)} dtk</p>
          <audio src={take.url} controls className={styles.audio} />
        </>
      )}
      {converted && !recording && (
        <p className={styles.row}>
          <BeatAudioButton audio={converted} label={`Putar hasil konversi ${speakerName}`} onError={onError} />
          <span>{converted.source === 'asli' ? 'Suara asli tersimpan' : `Hasil konversi suara ${speakerName}`} · {(converted.durationMs / 1000).toFixed(1)} dtk</span>
        </p>
      )}
      <div className={styles.row}>
        {recording
          ? <button className="vk-btn" onClick={mic.stop}>■ Selesai</button>
          : <button className="vk-btn" disabled={busy || count > 0 || mic.state !== 'idle' || !micSupported()} onClick={countdownThenRecord}>{take ? '↻ Rekam ulang' : '🎙 Rekam'}</button>}
        <button className="vk-btn vk-btn-ghost" disabled={busy || recording || count > 0} onClick={() => fileRef.current?.click()}>⤒ Unggah audio</button>
        <input ref={fileRef} type="file" accept="audio/*" hidden onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} />
        {canConvert && <button className="vk-btn" disabled={!take || busy || recording} onClick={() => take && onSave(take.wav, true)}>Simpan &amp; konversi</button>}
        <button className={canConvert ? 'vk-btn vk-btn-ghost' : 'vk-btn'} disabled={!take || busy || recording} onClick={() => take && onSave(take.wav, false)}
          title="Pakai rekaman apa adanya sebagai voice over, tanpa diubah ke suara tokoh">Simpan suara asli</button>
        {onClose && <button className="vk-btn vk-btn-ghost" disabled={recording} onClick={onClose}>Tutup</button>}
      </div>
    </div>
  );
}
