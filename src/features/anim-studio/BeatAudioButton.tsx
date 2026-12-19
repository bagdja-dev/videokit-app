'use client';

// Tombol putar/henti suara satu beat (hasil konversi VC, TTS, atau suara sementara) dari videokit-api.
// Hanya satu suara diputar sekaligus di seluruh halaman.
import { useEffect, useState } from 'react';
import type { BeatAudio } from '@/core/anim/types';
import { loadAudio } from './voice-runner';

let current: { audio: HTMLAudioElement; stop: () => void } | null = null;

export default function BeatAudioButton({ audio, label = 'Putar suara beat', onError }: {
  audio: BeatAudio;
  label?: string;
  onError?: (message: string) => void;
}) {
  const [state, setState] = useState<'idle' | 'loading' | 'playing'>('idle');

  // Berhenti bila komponen hilang atau suara beat diganti.
  useEffect(() => () => { if (current?.audio.dataset.fileId === audio.fileId) current.stop(); }, [audio.fileId]);

  const play = async () => {
    if (state === 'playing') { current?.stop(); return; }
    current?.stop();
    setState('loading');
    try {
      const { blob } = await loadAudio(audio.fileId);
      const url = URL.createObjectURL(blob);
      const el = new Audio(url);
      el.dataset.fileId = audio.fileId;
      const stop = () => {
        el.pause();
        URL.revokeObjectURL(url);
        if (current?.audio === el) current = null;
        setState('idle');
      };
      el.onended = stop;
      current = { audio: el, stop };
      await el.play();
      setState('playing');
    } catch (e) {
      setState('idle');
      onError?.(`Suara tidak bisa diputar: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <button className="vk-btn vk-btn-ghost" onClick={() => void play()} disabled={state === 'loading'}
      aria-label={state === 'playing' ? 'Hentikan suara' : label} title={state === 'playing' ? 'Hentikan' : label}>
      {state === 'loading' ? '…' : state === 'playing' ? '■' : '▶'}
    </button>
  );
}
