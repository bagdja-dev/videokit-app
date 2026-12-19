// Putaran sutradara (execution-plan F2c): LLM → JSON → ganti aset tidak ada → validasi zod + rujukan →
// bila gagal, galat dikirim balik untuk perbaikan (≤ 2×) → bila tetap gagal, dikembalikan ke pengguna.
// Pemanggilan LLM disuntikkan (features/anim-studio memakai POST /anim/llm), jadi modul ini murni & teruji.
import { KIT_VERSION } from '../registry';
import type { Issue } from '../schema';
import { validateEpisode } from '../schema';
import type { AnimEpisode, BeatSpec, CharacterSpec, EnvironmentSpec, SceneSpec, StyleId, TtsVoiceSpec } from '../types';
import { extractJson } from './json';
import { normalizeLlmScene } from './normalize';
import {
  type AnimScript, type LlmMessage, repairMessages, reviseSceneMessages, type ReviseSceneInput, scriptMessages, type ScriptInput,
  storyboardMessages, type StoryboardInput, validateScript,
} from './prompt';
import { type MissingAsset, substituteMissing } from './substitute';

export type DirectorRole = 'director' | 'script' | 'character' | 'motion' | 'environment';

export interface LlmRequest {
  role: DirectorRole;
  task: string;
  messages: LlmMessage[];
  response_format?: Record<string, unknown>;
  /** Paksa model (uji AS-D7); kosong = model peran. */
  model?: string;
  episodeId?: string;
}

export interface LlmReply { content: string; model: string; logId?: string; totalTokens?: number }
export type LlmCall = (req: LlmRequest) => Promise<LlmReply>;

export interface DirectorAttempt { content: string; model: string; logId?: string; issues: Issue[] }

export type DirectorResult<T> =
  | { ok: true; value: T; missing: MissingAsset[]; attempts: DirectorAttempt[]; repairs: number; tokens: number }
  | { ok: false; issues: Issue[]; missing: MissingAsset[]; attempts: DirectorAttempt[]; repairs: number; tokens: number };

type Parsed<T> = { ok: true; value: T; missing?: MissingAsset[] } | { ok: false; issues: Issue[]; missing?: MissingAsset[] };

export const MAX_REPAIRS = 2;
export const ANIM_FPS = 30;
const JSON_OBJECT = { type: 'json_object' };

async function runWithRepair<T>(
  call: LlmCall, base: Omit<LlmRequest, 'messages'>, messages: LlmMessage[], parse: (raw: unknown) => Parsed<T>, maxRepairs = MAX_REPAIRS,
): Promise<DirectorResult<T>> {
  const attempts: DirectorAttempt[] = [];
  let tokens = 0;
  let convo = messages;
  for (let round = 0; ; round++) {
    const reply = await call({ ...base, messages: convo, response_format: JSON_OBJECT });
    tokens += reply.totalTokens ?? 0;
    const json = extractJson(reply.content);
    const parsed: Parsed<T> = json.ok ? parse(json.value) : { ok: false, issues: [{ path: '', message: json.error }] };
    attempts.push({ content: reply.content, model: reply.model, logId: reply.logId, issues: parsed.ok ? [] : parsed.issues });
    if (parsed.ok) return { ok: true, value: parsed.value, missing: parsed.missing ?? [], attempts, repairs: round, tokens };
    if (round >= maxRepairs) return { ok: false, issues: parsed.issues, missing: parsed.missing ?? [], attempts, repairs: round, tokens };
    convo = repairMessages(convo, reply.content, parsed.issues);
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

// ── Naskah ───────────────────────────────────────────────────────────────────────────────────────────────────

export function writeScript(call: LlmCall, input: ScriptInput, opts: { model?: string } = {}): Promise<DirectorResult<AnimScript>> {
  return runWithRepair(call, { role: 'script', task: 'script', model: opts.model }, scriptMessages(input), (raw) => validateScript(raw, input.cast, input.narrator ?? true));
}

// ── Storyboard ───────────────────────────────────────────────────────────────────────────────────────────────

export interface EpisodeSettings {
  style: StyleId;
  language?: string;
  narrator?: { voice: TtsVoiceSpec };
  title?: string;
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Kalimat beat harus sama & berurutan dengan naskah (rekaman/naskah tetap satu sumber). */
export function scriptMismatches(script: AnimScript, scenes: readonly SceneSpec[]): Issue[] {
  const beats = scenes.flatMap((s, si) => s.beats.map((b, bi) => ({ b, path: `scenes[${si}].beats[${bi}]` })));
  const issues: Issue[] = [];
  if (beats.length !== script.lines.length) issues.push({ path: 'scenes', message: `jumlah beat ${beats.length}, naskah ${script.lines.length} baris — satu baris naskah = satu beat` });
  script.lines.forEach((l, i) => {
    const got = beats[i];
    if (!got) return;
    if (got.b.speaker !== l.speaker || squash(got.b.line) !== squash(l.line)) {
      issues.push({ path: `${got.path}`, message: `harus baris naskah ke-${i + 1}: ${l.speaker}: "${l.line}"` });
    }
  });
  return issues.slice(0, 12);
}

export function assembleEpisode(raw: Record<string, unknown>, cast: Record<string, CharacterSpec>, settings: EpisodeSettings, environments?: Record<string, EnvironmentSpec>): AnimEpisode {
  return {
    version: 1,
    kitVersion: KIT_VERSION,
    meta: { title: settings.title ?? 'Episode baru', fps: ANIM_FPS, ...(settings.language ? { language: settings.language } : {}) },
    style: settings.style,
    ...(settings.narrator ? { narrator: settings.narrator } : {}),
    characters: cast,
    ...(environments && Object.keys(environments).length ? { environments } : {}),
    scenes: raw.scenes as SceneSpec[],
    ...(isObject(raw.bgm) ? { bgm: raw.bgm as AnimEpisode['bgm'] } : {}),
  };
}

export function makeStoryboard(
  call: LlmCall, input: StoryboardInput & { settings: EpisodeSettings }, opts: { model?: string; episodeId?: string } = {},
): Promise<DirectorResult<AnimEpisode>> {
  const settings = { ...input.settings, title: input.settings.title ?? input.script.title };
  return runWithRepair(call, { role: 'director', task: 'storyboard', model: opts.model, episodeId: opts.episodeId }, storyboardMessages(input), (raw) => {
    if (!isObject(raw) || !Array.isArray(raw.scenes)) return { ok: false, issues: [{ path: 'scenes', message: 'harus array scene' }] };
    raw.scenes.forEach(normalizeLlmScene);
    const { episode, missing } = substituteMissing(assembleEpisode(raw, input.cast, settings, input.environments));
    const v = validateEpisode(episode);
    const issues = [...(v.ok ? [] : v.issues), ...(v.ok ? scriptMismatches(input.script, v.value.scenes) : [])];
    return issues.length ? { ok: false, issues, missing } : { ok: true, value: episode, missing };
  });
}

// ── Revisi scene ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Bawa suara beat lama ke beat baru yang speaker & kalimatnya sama (rekaman tidak hilang karena revisi), beserta
 * bagian yang dikunci pengguna (AS-D18): kamera/arah hadap/gesture beat, kamera/aktor scene.
 */
export function carryAudio(oldScene: SceneSpec, newScene: SceneSpec): SceneSpec {
  const pool = oldScene.beats.filter((b) => b.audio || b.durationMs || b.visemes || b.locked?.length);
  const used = new Set<BeatSpec>();
  const beats = newScene.beats.map((b) => {
    const match = pool.find((o) => !used.has(o) && o.speaker === b.speaker && squash(o.line) === squash(b.line));
    if (!match) return b;
    used.add(match);
    const out: BeatSpec = { ...b };
    if (match.audio !== undefined) out.audio = match.audio;
    if (match.durationMs !== undefined) out.durationMs = match.durationMs;
    if (match.visemes !== undefined) out.visemes = match.visemes;
    if (match.locked?.length) {
      out.locked = match.locked;
      for (const part of match.locked) {
        if (match[part] !== undefined) (out as unknown as Record<string, unknown>)[part] = structuredClone(match[part]);
        else delete out[part];
      }
    }
    return out;
  });
  const scene: SceneSpec = { ...newScene, beats };
  if (oldScene.locked?.length) {
    scene.locked = oldScene.locked;
    if (oldScene.locked.includes('camera')) scene.camera = structuredClone(oldScene.camera);
    if (oldScene.locked.includes('actors')) scene.actors = structuredClone(oldScene.actors);
  }
  return scene;
}

export function reviseScene(call: LlmCall, input: ReviseSceneInput, opts: { model?: string; episodeId?: string } = {}): Promise<DirectorResult<AnimEpisode>> {
  const ep = input.episode;
  return runWithRepair(call, { role: 'director', task: 'revise-scene', model: opts.model, episodeId: opts.episodeId }, reviseSceneMessages(input), (raw) => {
    if (!isObject(raw) || !isObject(raw.scene)) return { ok: false, issues: [{ path: 'scene', message: 'harus objek scene' }] };
    normalizeLlmScene(raw.scene);
    const candidate = structuredClone(ep);
    candidate.scenes[input.sceneIndex] = raw.scene as unknown as SceneSpec;
    const { episode, missing } = substituteMissing(candidate, { scenes: [input.sceneIndex] });
    episode.scenes[input.sceneIndex] = carryAudio(ep.scenes[input.sceneIndex]!, episode.scenes[input.sceneIndex]!);
    const v = validateEpisode(episode);
    return v.ok ? { ok: true, value: episode, missing } : { ok: false, issues: v.issues, missing };
  });
}
