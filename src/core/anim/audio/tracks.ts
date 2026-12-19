// Episode → jalur audio render spec (SFX + BGM). Suara tokoh ditambahkan pemanggil (sumbernya TTS/rekaman).
// Musik latar di-loop sepanjang episode dan ditekan (ducking) oleh semua track `voice` (dialog & SFX);
// normalisasi keras hanya sekali di mix akhir (audio.ts), bukan per klip.
import type { AudioTrack } from '@/core/render/types';
import type { CompiledEpisode } from '../timeline';
import { BGM_DUCK_GAIN, BGM_GAIN, SFX_GAIN } from './library';

export function episodeAudio(ep: CompiledEpisode): { tracks: AudioTrack[]; inputs: string[] } {
  const tracks: AudioTrack[] = ep.sfx.map((x) => ({ input: x.id, role: 'voice', start_ms: x.startMs, volume: SFX_GAIN * (x.volume ?? 1) }));
  if (ep.bgm) {
    const v = BGM_GAIN * (ep.bgm.volume ?? 1);
    tracks.push({
      input: ep.bgm.id, role: 'background', start_ms: 0, end_ms: ep.durationMs, loop: true, volume: v,
      fade_in_ms: 400, fade_out_ms: 1200,
      ducking: { level: Math.min(1, BGM_DUCK_GAIN / BGM_GAIN), attack_ms: 120, release_ms: 500 },
    });
  }
  return { tracks, inputs: [...new Set(tracks.map((t) => t.input))] };
}
