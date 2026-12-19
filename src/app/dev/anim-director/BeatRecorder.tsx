'use client';

// Perekam per beat (act as character, overview §7.4): teleprompter + hitung mundur + rekam/putar/ulang/simpan.
import { useEffect, useRef, useState } from 'react';
import type { BeatSpec } from '@/core/anim/types';
import { MAX_TAKE_MS } from '@/features/anim-studio/voice-runner';
import { micSupported, useMicRecorder, type Recording } from '@/features/subtitle-video/mic';
import styles from './anim-director.module.css';

interface Props {
  beat: BeatSpec;
  speakerName: string;
  /** Durasi suara sementara/perkiraan sebagai patokan tempo. */
  guideMs: number;
  busy: boolean;
  onSave: (wav: ArrayBuffer) => void;
  onClose: () => void;
}

export default function BeatRecorder({ beat, speakerName, guideMs, busy, onSave, onClose }: Props) {
  const [take, setTake] = useState<(Recording & { url: string }) | null>(null);
  const [count, setCount] = useState(0);
  const timer = useRef<number | null>(null);
  const mic = useMicRecorder({
    maxMs: MAX_TAKE_MS,
    onDone: (r) => setTake({ ...r, url: URL.createObjectURL(new Blob([r.wav], { type: 'audio/wav' })) }),
  });

  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); }, []);
  // URL take lama dilepas saat diganti take baru / komponen ditutup.
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  const countdownThenRecord = () => {
    setCount(3);
    timer.current = window.setInterval(() => {
      setCount((c) => {
        if (c <= 1) {
          window.clearInterval(timer.current!);
          timer.current = null;
          void mic.start();
          return 0;
        }
        return c - 1;
      });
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
      {take && !recording && <audio src={take.url} controls className={styles.audio} />}
      <div className={styles.row}>
        {recording
          ? <button className="vk-btn" onClick={mic.stop}>■ Selesai</button>
          : <button className="vk-btn" disabled={busy || count > 0 || mic.state !== 'idle' || !micSupported()} onClick={countdownThenRecord}>{take ? '↻ Rekam ulang' : '🎙 Rekam'}</button>}
        <button className="vk-btn" disabled={!take || busy || recording} onClick={() => take && onSave(take.wav)}>Simpan &amp; konversi</button>
        <button className="vk-btn vk-btn-ghost" disabled={recording} onClick={onClose}>Tutup</button>
      </div>
    </div>
  );
}
