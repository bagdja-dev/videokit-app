import { describe, expect, it } from 'vitest';
import { estimateSpeechMs, visemesFromAudio, visemesFromText, vowelsOf } from '../lipsync';
import { GESTURES, POSES, poseById } from '../motion/library';
import { ActorMotion, buildTracks, seeded } from '../motion/solver';
import { sampleEpisode } from '../samples/f0-office';
import { AnimError, checkEpisode, compileEpisode, DEFAULT_BEAT_GAP_MS, sceneAt, shotAt } from '../timeline';
import { JOINTS } from '../types';
import { validateSpec } from '@/core/render/timeline';
import type { RenderSpecV1 } from '@/core/render/types';

const look = () => [0.3, -0.1] as [number, number];

describe('library', () => {
  it('gesture hanya merujuk pose yang ada, id unik', () => {
    for (const g of GESTURES) for (const k of g.keys) expect(poseById.has(k.pose), `${g.id} → ${k.pose}`).toBe(true);
    expect(new Set(POSES.map((p) => p.id)).size).toBe(POSES.length);
    for (const p of POSES) for (const j of Object.keys(p.joints)) expect(JOINTS).toContain(j);
  });
});

describe('timeline', () => {
  it('durasi beat dari audio + jeda, kamera beat menjadi shot terpisah', () => {
    const ep = sampleEpisode('toy');
    ep.scenes[0]!.beats.forEach((b, i) => { b.durationMs = 1000 * (i + 1); });
    const c = compileEpisode(ep);
    const s = c.scenes[0]!;
    expect(s.beats.map((b) => b.startMs)).toEqual([0, 1250, 3500, 6750]);
    expect(c.durationMs).toBe(6750 + 4000 + DEFAULT_BEAT_GAP_MS + 900);
    expect(s.shots.map((x) => x.camera.preset)).toEqual(['wide', 'closeup', 'medium', 'medium']);
    expect(shotAt(s, 2000).camera.preset).toBe('closeup');
    expect(sceneAt(c, c.durationMs + 10).id).toBe('s1');
    // tanpa audio: viseme dari teks, panjang = frame durasi
    expect(s.beats[0]!.visemes.length).toBe(30);
    // gesture reaksi masuk ke tokoh yang bereaksi
    const sari = s.actors.find((a) => a.character === 'char_mbak_sari')!;
    expect(sari.expressions.map((e) => e.expression)).toEqual(['senang', 'senang', 'senang']);
    expect(sari.look[1]!.target).toBe('char_pak_bowo');
  });

  it('rujukan salah ditolak dengan pesan jelas', () => {
    const ep = sampleEpisode('toy');
    ep.scenes[0]!.beats[0]!.gestures = [{ gesture: 'gst_salto', at: 0 }];
    ep.scenes[0]!.beats[1]!.speaker = 'char_tidak_ada';
    const issues = checkEpisode(ep);
    expect(issues.some((i) => i.includes('gst_salto'))).toBe(true);
    expect(issues.some((i) => i.includes('char_tidak_ada'))).toBe(true);
    expect(() => compileEpisode(ep)).toThrow(AnimError);
  });
});

describe('solver', () => {
  const actor = () => compileEpisode(sampleEpisode('toy')).scenes[0]!.actors[0]!;

  it('lintasan: gesture baru memotong yang lama, root kumulatif', () => {
    const { pose, root } = buildTracks([{ gesture: 'gst_kaget_mundur', start: 1 }, { gesture: 'gst_menunjuk', start: 1.5 }]);
    expect(pose.every((k, i) => i === 0 || k.t >= pose[i - 1]!.t)).toBe(true);
    expect(pose.filter((k) => k.t > 1 && k.t < 1.5).length).toBeGreaterThan(0);
    expect(root[root.length - 1]!.v[2]).toBeCloseTo(-0.14);
  });

  it('deterministik: berurutan = lompat/mundur = instance baru', () => {
    const opts = { fps: 30, durationSec: 12, look };
    const a = new ActorMotion(actor(), opts);
    const seq = Array.from({ length: 300 }, (_, i) => a.evaluate(i / 30));
    const b = new ActorMotion(actor(), opts);
    for (const i of [250, 12, 299, 0, 150, 151, 30]) expect(b.evaluate(i / 30)).toEqual(seq[i]);
  });

  it('spring menghasilkan overshoot & tidak meledak', () => {
    const m = new ActorMotion(actor(), { fps: 30, durationSec: 12, look });
    let maxAbs = 0;
    for (let i = 0; i < 360; i++) {
      const f = m.evaluate(i / 30);
      for (const r of Object.values(f.joints)) for (const v of r) maxAbs = Math.max(maxAbs, Math.abs(v));
      expect(Number.isFinite(f.stretch)).toBe(true);
    }
    expect(maxAbs).toBeLessThan(3.2);
  });

  it('mode mentah = pose kunci tanpa idle', () => {
    const m = new ActorMotion(actor(), { fps: 30, durationSec: 12, look, raw: true });
    const f = m.evaluate(0.5);
    expect(f.blink).toBe(0);
    expect(f.stretch).toBe(1);
    expect(f.joints.upperArmL).toEqual([0, 0, 0.12]);
  });

  it('seeded stabil', () => {
    const r1 = seeded('x'), r2 = seeded('x');
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);
  });
});

describe('lipsync', () => {
  it('vokal & perkiraan durasi', () => {
    expect(vowelsOf('Lho, ini')).toEqual(['O', 'I', 'I']);
    expect(estimateSpeechMs('Ya ampun.')).toBeGreaterThanOrEqual(900);
    const v = visemesFromText('Ya ampun.', 1000, 30);
    expect(v).toHaveLength(30);
    expect(v.endsWith('--')).toBe(true);
  });

  it('audio: hening = tutup, suara = vokal teks', () => {
    const sr = 48000;
    const s = new Float32Array(sr); // 1 dtk: 0.3 dtk hening, 0.4 dtk suara, 0.3 dtk hening
    for (let i = Math.round(0.3 * sr); i < Math.round(0.7 * sr); i++) s[i] = Math.sin(i / 8) * 0.5;
    const v = visemesFromAudio(s, sr, 30, 'aa');
    expect(v).toHaveLength(30);
    expect(v.slice(0, 8)).toBe('--------');
    expect(v.slice(10, 20)).toMatch(/^A+$/);
    expect(v.slice(-8)).toBe('--------');
  });
});

describe('render spec anim_scene', () => {
  it('lapisan divalidasi', () => {
    const spec: RenderSpecV1 = {
      spec_version: 1,
      output: { width: 1080, height: 1920, fps: 30, duration_ms: 5000, background_color: '#000000' },
      inputs: { ep: { kind: 'anim' } },
      video_track: [{ color: '#000000', start_ms: 0, end_ms: 5000 }],
      audio_tracks: [],
      anim_scene: { input: 'ep', start_ms: 0, end_ms: 5000 },
    };
    expect(validateSpec(spec)).toEqual([]);
    expect(validateSpec({ ...spec, anim_scene: { input: 'x', start_ms: 0, end_ms: 6000 } }).map((i) => i.path)).toEqual(['anim_scene.input', 'anim_scene']);
  });
});
