// Episode script → timeline absolut (overview §5.1 "Aturan waktu"). Fungsi murni: durasi beat dari audio (atau
// perkiraan), durasi scene = jumlah beat + jeda. Tidak ada angka durasi yang ditulis AI.
import { estimateSpeechMs, visemesFromText } from './lipsync';
import { gestureById } from './motion/library';
import type { AnimEpisode, BeatSpec, CameraSpec, Expression, SceneSpec } from './types';
import { EXPRESSIONS } from './types';

export const DEFAULT_BEAT_GAP_MS = 250;
export const DEFAULT_SCENE_PAD_MS = 400;

export interface CompiledBeat {
  scene: number;
  index: number;
  startMs: number;
  endMs: number;
  /** Akhir ucapan (tanpa jeda). */
  speechEndMs: number;
  speaker: string;
  line: string;
  audio?: string;
  visemes: string;
}

export interface CompiledShot { startMs: number; endMs: number; camera: CameraSpec }

export interface CompiledActor {
  character: string;
  spawn: string;
  facing?: string;
  /** Detik relatif awal scene. */
  gestures: { gesture: string; start: number }[];
  expressions: { at: number; expression: Expression }[];
  speech: { start: number; end: number; visemes: string }[];
  look: { start: number; target: string }[];
}

export interface CompiledScene {
  index: number;
  id: string;
  environment: string;
  startMs: number;
  endMs: number;
  beats: CompiledBeat[];
  shots: CompiledShot[];
  actors: CompiledActor[];
}

export interface CompiledEpisode {
  fps: number;
  durationMs: number;
  scenes: CompiledScene[];
  voice: { input: string; startMs: number; endMs: number }[];
}

export class AnimError extends Error {
  constructor(readonly issues: string[]) { super(`Episode tidak valid: ${issues.join('; ')}`); this.name = 'AnimError'; }
}

const beatDuration = (b: BeatSpec) => Math.max(200, Math.round(b.durationMs ?? estimateSpeechMs(b.line)));

/** Cek rujukan yang bisa dicek tanpa lokasi (tokoh, gesture, ekspresi). Spawn dicek saat panggung dibangun. */
export function checkEpisode(ep: AnimEpisode): string[] {
  const issues: string[] = [];
  if (ep.version !== 1) issues.push('version harus 1');
  if (!(ep.meta.fps > 0 && ep.meta.fps <= 60)) issues.push('meta.fps harus 1–60');
  if (!ep.scenes.length) issues.push('Episode tanpa scene');
  const chars = new Set(Object.keys(ep.characters));
  const expr = new Set<string>(EXPRESSIONS);
  ep.scenes.forEach((s, si) => {
    const p = `scenes[${si}]`;
    const cast = new Set(s.actors.map((a) => a.character));
    s.actors.forEach((a, ai) => {
      if (!chars.has(a.character)) issues.push(`${p}.actors[${ai}]: tokoh "${a.character}" tidak ada`);
      if (a.expression && !expr.has(a.expression)) issues.push(`${p}.actors[${ai}]: ekspresi "${a.expression}" tidak dikenal`);
    });
    if (s.camera.target && !cast.has(s.camera.target)) issues.push(`${p}.camera.target: "${s.camera.target}" tidak ada di scene`);
    if (!s.beats.length) issues.push(`${p}: scene tanpa beat`);
    s.beats.forEach((b, bi) => {
      const q = `${p}.beats[${bi}]`;
      if (!cast.has(b.speaker)) issues.push(`${q}.speaker: "${b.speaker}" tidak ada di scene`);
      if (b.expression && !expr.has(b.expression)) issues.push(`${q}.expression: "${b.expression}" tidak dikenal`);
      if (b.lookAt && b.lookAt !== 'kamera' && !cast.has(b.lookAt)) issues.push(`${q}.lookAt: "${b.lookAt}" tidak ada di scene`);
      if (b.camera?.target && !cast.has(b.camera.target)) issues.push(`${q}.camera.target: "${b.camera.target}" tidak ada di scene`);
      b.gestures?.forEach((g, gi) => {
        if (!gestureById.has(g.gesture)) issues.push(`${q}.gestures[${gi}]: gesture "${g.gesture}" tidak ada`);
        if (g.actor && !cast.has(g.actor)) issues.push(`${q}.gestures[${gi}].actor: "${g.actor}" tidak ada di scene`);
        if (!(g.at >= 0)) issues.push(`${q}.gestures[${gi}].at harus ≥ 0`);
      });
      b.reactions?.forEach((r, ri) => {
        if (!cast.has(r.character)) issues.push(`${q}.reactions[${ri}]: "${r.character}" tidak ada di scene`);
        if (r.gesture && !gestureById.has(r.gesture)) issues.push(`${q}.reactions[${ri}]: gesture "${r.gesture}" tidak ada`);
        if (r.expression && !expr.has(r.expression)) issues.push(`${q}.reactions[${ri}]: ekspresi "${r.expression}" tidak dikenal`);
      });
      if (b.visemes && b.durationMs && Math.abs(b.visemes.length - Math.round((b.durationMs * ep.meta.fps) / 1000)) > 2) {
        issues.push(`${q}.visemes: panjang tidak cocok dengan durasi`);
      }
    });
  });
  return issues;
}

function defaultLook(s: SceneSpec, speaker: string, lookAt?: string): string {
  if (lookAt) return lookAt;
  const others = s.actors.filter((a) => a.character !== speaker);
  return others.length === 1 ? others[0]!.character : 'kamera';
}

export function compileEpisode(ep: AnimEpisode): CompiledEpisode {
  const issues = checkEpisode(ep);
  if (issues.length) throw new AnimError(issues);
  const fps = ep.meta.fps;
  const scenes: CompiledScene[] = [];
  const voice: CompiledEpisode['voice'] = [];
  let cursor = 0;

  ep.scenes.forEach((s, si) => {
    const sceneStart = cursor;
    const actors = new Map<string, CompiledActor>(s.actors.map((a) => [a.character, {
      character: a.character, spawn: a.spawn, facing: a.facing,
      gestures: [], expressions: [{ at: 0, expression: a.expression ?? 'netral' }], speech: [], look: [],
    }]));
    const beats: CompiledBeat[] = [];
    const shots: CompiledShot[] = [];
    let t = sceneStart;
    s.beats.forEach((b, bi) => {
      const dur = beatDuration(b);
      const gap = b.gapAfterMs ?? DEFAULT_BEAT_GAP_MS;
      const start = t, speechEnd = t + dur, end = speechEnd + gap;
      const rel = (ms: number) => (ms - sceneStart) / 1000;
      const visemes = b.visemes ?? visemesFromText(b.line, dur, fps);
      beats.push({ scene: si, index: bi, startMs: start, endMs: end, speechEndMs: speechEnd, speaker: b.speaker, line: b.line, audio: b.audio, visemes });
      if (b.audio) voice.push({ input: b.audio, startMs: start, endMs: speechEnd });

      const sp = actors.get(b.speaker)!;
      sp.speech.push({ start: rel(start), end: rel(speechEnd), visemes });
      if (b.expression) sp.expressions.push({ at: rel(start), expression: b.expression });
      for (const g of b.gestures ?? []) actors.get(g.actor ?? b.speaker)!.gestures.push({ gesture: g.gesture, start: rel(start) + g.at });
      for (const r of b.reactions ?? []) {
        const a = actors.get(r.character)!;
        if (r.expression) a.expressions.push({ at: rel(start) + r.at, expression: r.expression });
        if (r.gesture) a.gestures.push({ gesture: r.gesture, start: rel(start) + r.at });
      }
      const look = defaultLook(s, b.speaker, b.lookAt);
      for (const a of actors.values()) a.look.push({ start: rel(start), target: a.character === b.speaker ? look : b.speaker });

      const cam = b.camera ?? s.camera;
      const prev = shots[shots.length - 1];
      if (prev && prev.camera === cam) prev.endMs = end;
      else shots.push({ startMs: start, endMs: end, camera: cam });
      t = end;
    });
    const sceneEnd = t + (s.padAfterMs ?? DEFAULT_SCENE_PAD_MS);
    shots[shots.length - 1]!.endMs = sceneEnd;
    for (const a of actors.values()) {
      a.gestures.sort((x, y) => x.start - y.start);
      a.expressions.sort((x, y) => x.at - y.at);
    }
    scenes.push({ index: si, id: s.id, environment: s.environment, startMs: sceneStart, endMs: sceneEnd, beats, shots, actors: [...actors.values()] });
    cursor = sceneEnd;
  });

  return { fps, durationMs: cursor, scenes, voice };
}

export function sceneAt(ep: CompiledEpisode, tMs: number): CompiledScene {
  for (const s of ep.scenes) if (tMs < s.endMs) return s;
  return ep.scenes[ep.scenes.length - 1]!;
}

export function shotAt(scene: CompiledScene, tMs: number): CompiledShot {
  for (const s of scene.shots) if (tMs < s.endMs) return s;
  return scene.shots[scene.shots.length - 1]!;
}
