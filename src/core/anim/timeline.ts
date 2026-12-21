// Episode script → timeline absolut (overview §5.1 "Aturan waktu"). Fungsi murni: durasi beat dari audio (atau
// perkiraan), durasi scene = jumlah beat + jeda. Tidak ada angka durasi yang ditulis AI.
import { bgmById, sfxById } from './audio/library';
import { propById, resolveLocation, spawnsOf, type SpawnInfo } from './environment/catalog';
import { estimateSpeechMs, visemesFromText } from './lipsync';
import { gestureById } from './motion/library';
import type { AnimEpisode, BeatSpec, CameraSpec, Expression, ObjectAction, OverlaySpec, SceneSpec } from './types';
import { EXPRESSIONS, NARRATOR } from './types';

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
  /** Kunci input audio render (fileId untuk audio dari API). */
  audio?: string;
  /** Kosong untuk narator (tidak ada mulut yang bergerak). */
  visemes: string;
}

export interface CompiledShot { startMs: number; endMs: number; camera: CameraSpec }

export interface CompiledGesture { gesture: string; start: number; target?: string }
export type CompiledObjectAction =
  | { animationId: string; start: number }
  | { action: ObjectAction; start: number };

export interface CompiledActor {
  character: string;
  spawn: string;
  pose: 'berdiri' | 'duduk';
  facing?: string;
  headRotate?: number;
  /** Geser halus dari titik muncul [x, z] (m). */
  offset?: [number, number];
  /**
   * Arah hadap badan dari waktu ke waktu (detik scene): id tokoh / 'kamera', atau angka = putar manual (derajat,
   * 0 = kamera, + = kanan layar). Entri pertama = awal scene.
   */
  facings: { start: number; target: string | number }[];
  /** Detik relatif awal scene. */
  gestures: CompiledGesture[];
  objectActions: CompiledObjectAction[];
  expressions: { at: number; expression: Expression }[];
  speech: { start: number; end: number; visemes: string }[];
  look: { start: number; target: string }[];
  moves: { start: number; to: string; speed?: number }[];
  /** Barang di tangan; entri pertama tiap tangan = keadaan awal (at 0). */
  items: { at: number; hand: 'R' | 'L'; item: string | null }[];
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
  overlay?: OverlaySpec;
}

export interface CompiledEpisode {
  fps: number;
  durationMs: number;
  scenes: CompiledScene[];
  voice: { input: string; startMs: number; endMs: number }[];
  sfx: { id: string; startMs: number; volume?: number }[];
  bgm?: { id: string; volume?: number };
}

export class AnimError extends Error {
  constructor(readonly issues: string[]) { super(`Episode tidak valid: ${issues.join('; ')}`); this.name = 'AnimError'; }
}

/** Kunci input audio render: string apa adanya (sampel), atau fileId audio dari API. */
export const audioInput = (b: BeatSpec): string | undefined => (typeof b.audio === 'string' ? b.audio : b.audio?.fileId);

const beatDuration = (b: BeatSpec) => {
  const fromAudio = typeof b.audio === 'object' ? b.audio.durationMs : undefined;
  return Math.max(200, Math.round(fromAudio ?? b.durationMs ?? estimateSpeechMs(b.line)));
};

const beatVisemes = (b: BeatSpec) => (typeof b.audio === 'object' ? b.audio.visemes : undefined) ?? b.visemes;

const list = (xs: Iterable<string>, max = 12) => { const a = [...xs]; return a.length > max ? `${a.slice(0, max).join(', ')}, …` : a.join(', '); };

/**
 * Cek rujukan antar-bagian (tokoh, lokasi, titik, gesture, barang, audio). Bentuk data dicek zod (schema.ts);
 * fungsi ini tetap berdiri sendiri agar panggung aman dari JSON yang tidak lewat validator.
 */
export function checkEpisode(ep: AnimEpisode): string[] {
  const issues: string[] = [];
  if (ep.version !== 1) issues.push('version harus 1');
  if (!(ep.meta.fps > 0 && ep.meta.fps <= 60)) issues.push('meta.fps harus 1–60');
  if (!ep.scenes.length) issues.push('Episode tanpa scene');
  const chars = new Set(Object.keys(ep.characters));
  const expr = new Set<string>(EXPRESSIONS);
  if (ep.bgm && !bgmById.has(ep.bgm.id)) issues.push(`bgm.id: "${ep.bgm.id}" tidak ada (pilihan: ${list(bgmById.keys())})`);
  ep.scenes.forEach((s, si) => {
    const p = `scenes[${si}]`;
    const cast = new Set(s.actors.map((a) => a.character));
    const env = resolveLocation(s.environment, ep.environments);
    const spawns: Record<string, SpawnInfo> = env ? spawnsOf(env) : {};
    if (!env) issues.push(`${p}.environment: lokasi "${s.environment}" tidak ada`);
    const spawnOk = (name: string, where: string) => {
      if (env && !spawns[name]) issues.push(`${where}: titik "${name}" tidak ada di ${env.id} (pilihan: ${list(Object.keys(spawns))})`);
    };
    const castOk = (id: string | undefined, where: string, allowCamera = false) => {
      if (!id || cast.has(id) || (allowCamera && id === 'kamera')) return;
      issues.push(`${where}: "${id}" tidak ada di scene (pemeran: ${list(cast)}${allowCamera ? ', kamera' : ''})`);
    };
    const itemOk = (item: string | null | undefined, where: string) => {
      if (item && !propById.get(item)?.handheld) issues.push(`${where}: "${item}" bukan barang yang bisa dipegang`);
    };
    const objectActor = (id: string) => !!ep.characters[id]?.objectTemplate;
    const used = new Map<string, string>();
    s.actors.forEach((a, ai) => {
      const q = `${p}.actors[${ai}]`;
      if (!chars.has(a.character)) issues.push(`${q}: tokoh "${a.character}" tidak ada`);
      if (a.expression && !expr.has(a.expression)) issues.push(`${q}: ekspresi "${a.expression}" tidak dikenal`);
      if (objectActor(a.character) && a.pose === 'duduk') issues.push(`${q}.pose: template hewan memakai action "sit" di beat, bukan pose kursi manusia`);
      spawnOk(a.spawn, `${q}.spawn`);
      if (a.pose === 'duduk' && spawns[a.spawn] && !spawns[a.spawn]!.seat) issues.push(`${q}.pose: titik "${a.spawn}" bukan kursi — tidak bisa duduk`);
      if (used.has(a.spawn)) issues.push(`${q}.spawn: "${a.spawn}" sudah dipakai ${used.get(a.spawn)}`);
      used.set(a.spawn, a.character);
      if (a.facing) castOk(a.facing, `${q}.facing`, true);
      itemOk(a.holding?.R, `${q}.holding.R`);
      itemOk(a.holding?.L, `${q}.holding.L`);
      if (objectActor(a.character) && (a.holding?.R || a.holding?.L)) issues.push(`${q}.holding: template hewan belum mendukung barang di tangan`);
    });
    castOk(s.camera.target, `${p}.camera.target`);
    castOk(s.camera.from, `${p}.camera.from`);
    if (!s.beats.length) issues.push(`${p}: scene tanpa beat`);
    s.beats.forEach((b, bi) => {
      const q = `${p}.beats[${bi}]`;
      const narrator = b.speaker === NARRATOR;
      if (!narrator) castOk(b.speaker, `${q}.speaker`);
      if (narrator && b.lookAt) issues.push(`${q}.lookAt: narator tidak punya arah pandang`);
      if (b.expression && !expr.has(b.expression)) issues.push(`${q}.expression: "${b.expression}" tidak dikenal`);
      castOk(b.lookAt, `${q}.lookAt`, true);
      castOk(b.camera?.target, `${q}.camera.target`);
      castOk(b.camera?.from, `${q}.camera.from`);
      for (const who of Object.keys(b.rotate ?? {})) castOk(who, `${q}.rotate`);
      for (const [who, to] of Object.entries(b.facing ?? {})) {
        castOk(who, `${q}.facing`);
        if (to === who) issues.push(`${q}.facing.${who}: tokoh tidak bisa menghadap dirinya sendiri`);
        else castOk(to, `${q}.facing.${who}`, true);
      }
      b.gestures?.forEach((g, gi) => {
        if (narrator && !g.actor) issues.push(`${q}.gestures[${gi}].actor: wajib diisi pada beat narator`);
        if (!gestureById.has(g.gesture)) issues.push(`${q}.gestures[${gi}]: gesture "${g.gesture}" tidak ada`);
        castOk(g.actor, `${q}.gestures[${gi}].actor`);
        const who = g.actor ?? b.speaker;
        if (who !== NARRATOR && objectActor(who)) issues.push(`${q}.gestures[${gi}]: gunakan objectActions untuk template hewan/objek`);
        castOk(g.target, `${q}.gestures[${gi}].target`, true);
        if (!(g.at >= 0)) issues.push(`${q}.gestures[${gi}].at harus ≥ 0`);
      });
      b.objectActions?.forEach((cue, oi) => {
        const who = cue.actor ?? (narrator ? undefined : b.speaker);
        if (!who) {
          issues.push(`${q}.objectActions[${oi}].actor: wajib diisi pada beat narator`);
          return;
        }
        castOk(who, `${q}.objectActions[${oi}].actor`);
        const objectTemplate = ep.characters[who]?.objectTemplate;
        if (!objectTemplate) issues.push(`${q}.objectActions[${oi}].actor: "${who}" bukan template objek beranimasi`);
        else if ('animationId' in cue && !objectTemplate.animations.some((animation) => animation.id === cue.animationId)) {
          issues.push(`${q}.objectActions[${oi}].animationId: "${cue.animationId}" tidak ada di Galeri untuk "${ep.characters[who]?.name ?? who}"`);
        } else if ('action' in cue && !objectTemplate.availableActions.includes(cue.action)) {
          issues.push(`${q}.objectActions[${oi}].action: "${cue.action}" tidak diaktifkan di Galeri untuk "${ep.characters[who]?.name ?? who}"`);
        }
        if (!(cue.at >= 0)) issues.push(`${q}.objectActions[${oi}].at harus ≥ 0`);
        if (cue.at > beatDuration(b) / 1000) issues.push(`${q}.objectActions[${oi}].at melewati durasi beat`);
      });
      b.reactions?.forEach((r, ri) => {
        castOk(r.character, `${q}.reactions[${ri}].character`);
        if (r.gesture && !gestureById.has(r.gesture)) issues.push(`${q}.reactions[${ri}]: gesture "${r.gesture}" tidak ada`);
        if (r.gesture && objectActor(r.character)) issues.push(`${q}.reactions[${ri}]: gunakan objectActions untuk template hewan/objek`);
        if (r.expression && !expr.has(r.expression)) issues.push(`${q}.reactions[${ri}]: ekspresi "${r.expression}" tidak dikenal`);
        castOk(r.target, `${q}.reactions[${ri}].target`, true);
      });
      b.moves?.forEach((m, mi) => {
        if (narrator && !m.actor) issues.push(`${q}.moves[${mi}].actor: wajib diisi pada beat narator`);
        castOk(m.actor, `${q}.moves[${mi}].actor`); spawnOk(m.to, `${q}.moves[${mi}].to`); });
      b.items?.forEach((it, ii) => {
        if (narrator && !it.actor) issues.push(`${q}.items[${ii}].actor: wajib diisi pada beat narator`);
        castOk(it.actor, `${q}.items[${ii}].actor`);
        const who = it.actor ?? b.speaker;
        if (who !== NARRATOR && objectActor(who)) issues.push(`${q}.items[${ii}]: template hewan belum mendukung barang di tangan`);
        itemOk(it.item, `${q}.items[${ii}].item`); });
      b.sfx?.forEach((x, xi) => { if (!sfxById.has(x.id)) issues.push(`${q}.sfx[${xi}]: "${x.id}" tidak ada (pilihan: ${list(sfxById.keys())})`); });
      const vis = beatVisemes(b);
      const dur = typeof b.audio === 'object' ? b.audio.durationMs : b.durationMs;
      if (vis && dur && Math.abs(vis.length - Math.round((dur * ep.meta.fps) / 1000)) > 2) {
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
  const sfx: CompiledEpisode['sfx'] = [];
  let cursor = 0;

  ep.scenes.forEach((s, si) => {
    const sceneStart = cursor;
    const actors = new Map<string, CompiledActor>(s.actors.map((a) => {
      const items: CompiledActor['items'] = [];
      if (a.holding?.R) items.push({ at: 0, hand: 'R', item: a.holding.R });
      if (a.holding?.L) items.push({ at: 0, hand: 'L', item: a.holding.L });
      const others = s.actors.filter((o) => o.character !== a.character);
      // Awal scene: facing scene, lawan bicara bila berdua, atau pembicara pertama (otomatis).
      const firstSpeaker = s.beats.find((b) => b.speaker !== a.character && b.speaker !== NARRATOR && s.actors.some((o) => o.character === b.speaker))?.speaker;
      const initial = a.rotate ?? a.facing ?? (others.length === 1 ? others[0]!.character : firstSpeaker ?? 'kamera');
      return [a.character, {
        character: a.character, spawn: a.spawn, pose: a.pose ?? 'berdiri', facing: a.facing, headRotate: a.headRotate,
        ...(a.offset && (a.pose ?? 'berdiri') === 'berdiri' ? { offset: a.offset } : {}),
        facings: [{ start: 0, target: initial }],
        gestures: [], objectActions: [], expressions: [{ at: 0, expression: a.expression ?? 'netral' }], speech: [], look: [], moves: [], items,
      }];
    }));
    const beats: CompiledBeat[] = [];
    const shots: CompiledShot[] = [];
    let t = sceneStart;
    s.beats.forEach((b, bi) => {
      const dur = beatDuration(b);
      const gap = b.gapAfterMs ?? DEFAULT_BEAT_GAP_MS;
      const start = Math.max(sceneStart, t + (b.offsetMs ?? 0));
      const speechEnd = start + dur, end = speechEnd + gap;
      const rel = (ms: number) => (ms - sceneStart) / 1000;
      const r0 = rel(start);
      const narrator = b.speaker === NARRATOR;
      const visemes = narrator ? '' : beatVisemes(b) ?? visemesFromText(b.line, dur, fps);
      const input = audioInput(b);
      beats.push({ scene: si, index: bi, startMs: start, endMs: end, speechEndMs: speechEnd, speaker: b.speaker, line: b.line, audio: input, visemes });
      if (input) voice.push({ input, startMs: start, endMs: speechEnd });

      const look = narrator ? 'kamera' : defaultLook(s, b.speaker, b.lookAt);
      const sp = actors.get(b.speaker);
      // Sasaran bawaan gesture/reaksi tokoh lain: pembicara, atau kamera saat narator.
      const listener = narrator ? 'kamera' : b.speaker;
      if (sp) {
        sp.speech.push({ start: r0, end: rel(speechEnd), visemes });
        if (b.expression) sp.expressions.push({ at: r0, expression: b.expression });
      }
      for (const g of b.gestures ?? []) {
        const who = g.actor ?? b.speaker;
        actors.get(who)!.gestures.push({ gesture: g.gesture, start: r0 + g.at, target: g.target ?? (who === b.speaker ? look : listener) });
      }
      for (const cue of b.objectActions ?? []) {
        const who = cue.actor ?? b.speaker;
        actors.get(who)!.objectActions.push(
          'animationId' in cue
            ? { animationId: cue.animationId, start: r0 + cue.at }
            : { action: cue.action, start: r0 + cue.at },
        );
      }
      for (const r of b.reactions ?? []) {
        const a = actors.get(r.character)!;
        if (r.expression) a.expressions.push({ at: r0 + r.at, expression: r.expression });
        if (r.gesture) a.gestures.push({ gesture: r.gesture, start: r0 + r.at, target: r.target ?? listener });
      }
      for (const m of b.moves ?? []) actors.get(m.actor ?? b.speaker)!.moves.push({ start: r0 + m.at, to: m.to, speed: m.speed });
      for (const it of b.items ?? []) actors.get(it.actor ?? b.speaker)!.items.push({ at: r0 + it.at, hand: it.hand, item: it.item });
      for (const x of b.sfx ?? []) sfx.push({ id: x.id, startMs: start + Math.round(x.at * 1000), volume: x.volume });
      // Narator: tokoh tetap memandang arah sebelumnya.
      if (!narrator) for (const a of actors.values()) a.look.push({ start: r0, target: a.character === b.speaker ? look : b.speaker });
      // Arah hadap badan (AS-D20): putar/hadap beat → putar/hadap scene (tetap) → otomatis (pendengar → pembicara,
      // pembicara → arah pandangnya). Beat narator tidak mengubah arah kecuali diatur manual.
      for (const a of actors.values()) {
        const place = s.actors.find((x) => x.character === a.character);
        const manual = b.rotate?.[a.character] ?? b.facing?.[a.character];
        const scene = place?.rotate ?? place?.facing;
        const auto = narrator ? undefined : a.character === b.speaker ? (look !== 'kamera' ? look : undefined) : b.speaker;
        const target = manual ?? scene ?? auto;
        if (target && target !== a.character && target !== a.facings.at(-1)!.target) a.facings.push({ start: r0, target });
      }

      const cam = b.camera ?? s.camera;
      const prev = shots[shots.length - 1];
      if (prev && prev.camera === cam) prev.endMs = end;
      else {
        if (prev) prev.endMs = start;
        shots.push({ startMs: start, endMs: end, camera: cam });
      }
      t = end;
    });
    const sceneEnd = t + (s.padAfterMs ?? DEFAULT_SCENE_PAD_MS);
    shots[0]!.startMs = sceneStart;
    shots[shots.length - 1]!.endMs = sceneEnd;
    for (const a of actors.values()) {
      a.gestures.sort((x, y) => x.start - y.start);
      a.objectActions.sort((x, y) => x.start - y.start);
      a.expressions.sort((x, y) => x.at - y.at);
      a.moves.sort((x, y) => x.start - y.start);
      a.items.sort((x, y) => x.at - y.at);
    }
    scenes.push({
      index: si, id: s.id, environment: s.environment, startMs: sceneStart, endMs: sceneEnd, beats, shots,
      actors: [...actors.values()], overlay: ep.overlay ?? s.overlay,
    });
    cursor = sceneEnd;
  });

  sfx.sort((a, b) => a.startMs - b.startMs);
  return { fps, durationMs: cursor, scenes, voice, sfx, bgm: ep.bgm };
}

export function sceneAt(ep: CompiledEpisode, tMs: number): CompiledScene {
  for (const s of ep.scenes) if (tMs < s.endMs) return s;
  return ep.scenes[ep.scenes.length - 1]!;
}

export function shotAt(scene: CompiledScene, tMs: number): CompiledShot {
  for (const s of scene.shots) if (tMs < s.endMs) return s;
  return scene.shots[scene.shots.length - 1]!;
}

/** Barang di tangan pada t (detik scene). */
export function itemAt(actor: CompiledActor, hand: 'R' | 'L', t: number): string | null {
  let item: string | null = null;
  for (const it of actor.items) { if (it.hand !== hand) continue; if (it.at <= t) item = it.item; else break; }
  return item;
}
