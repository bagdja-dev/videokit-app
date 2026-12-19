// Aset tidak ada (execution-plan F2c): id buatan LLM yang tidak ada di registry diganti ke aset terdekat
// (tag + deskripsi), lalu dicatat sebagai peringatan — bahan laporan "aset yang diminta" (F4).
import { BGM, SFX } from '../audio/library';
import { LOCATIONS, PROPS } from '../environment/catalog';
import { GESTURES } from '../motion/library';
import type { AnimEpisode } from '../types';
import { EXPRESSIONS } from '../types';

export type MissingKind = 'gesture' | 'expression' | 'sfx' | 'bgm' | 'environment' | 'item';

export interface MissingAsset {
  kind: MissingKind;
  path: string;
  requested: string;
  /** Pengganti; null = dibuang. */
  replacement: string | null;
}

interface Candidate { id: string; description?: string; tags?: readonly string[] }

const PREFIX = /^(gst|sfx|bgm|env|char|pose|prop)_/;
const tokens = (s: string) => s.toLowerCase().replace(PREFIX, '').split(/[^a-z0-9]+/).filter((t) => t.length > 1);

/** Kandidat dengan token paling banyak sama (awalan ≥ 4 huruf dihitung setengah). null bila tidak ada yang mirip. */
export function nearest(requested: string, candidates: readonly Candidate[]): string | null {
  const want = tokens(requested);
  if (!want.length) return null;
  let best: string | null = null, bestScore = 0;
  for (const c of candidates) {
    const have = new Set([...tokens(c.id), ...tokens(c.description ?? ''), ...(c.tags ?? []).flatMap(tokens)]);
    let score = 0;
    for (const w of want) {
      if (have.has(w)) score += 1;
      else if (w.length >= 4 && [...have].some((h) => h.length >= 4 && (h.startsWith(w.slice(0, 4)) || w.startsWith(h.slice(0, 4))))) score += 0.5;
    }
    if (score > bestScore) { bestScore = score; best = c.id; }
  }
  return best;
}

/**
 * Ganti id yang tidak dikenal di episode hasil LLM (salinan baru). Rujukan tokoh/titik tidak disentuh — itu
 * diperbaiki LLM lewat putaran validasi karena pilihannya bergantung pada scene. `scenes` = hanya scene itu yang
 * diproses (revisi scene: scene lain dan suaranya tidak disentuh).
 */
export function substituteMissing(ep: AnimEpisode, opts: { scenes?: readonly number[] } = {}): { episode: AnimEpisode; missing: MissingAsset[] } {
  const copy = structuredClone(ep);
  const missing: MissingAsset[] = [];
  const gestures = new Set(GESTURES.map((g) => g.id));
  const sfx = new Set(SFX.map((x) => x.id));
  const bgm = new Set(BGM.map((x) => x.id));
  const handheld = PROPS.filter((p) => p.handheld);
  const items = new Set(handheld.map((p) => p.id));
  const expressions = new Set<string>(EXPRESSIONS);
  const locations = new Set([...LOCATIONS.map((l) => l.id), ...Object.keys(copy.environments ?? {})]);
  const note = (kind: MissingKind, path: string, requested: string, replacement: string | null) => {
    missing.push({ kind, path, requested, replacement });
    return replacement;
  };
  const expr = <T extends string | undefined>(v: T, path: string): T => {
    if (!v || expressions.has(v)) return v;
    return note('expression', path, v, nearest(v, EXPRESSIONS.map((id) => ({ id }))) ?? 'netral') as T;
  };
  const item = (v: string | null | undefined, path: string): string | null | undefined => {
    if (!v || items.has(v)) return v;
    return note('item', path, v, nearest(v, handheld));
  };

  if (copy.bgm && !bgm.has(copy.bgm.id)) {
    const r = note('bgm', 'bgm.id', copy.bgm.id, nearest(copy.bgm.id, BGM));
    if (r) copy.bgm.id = r; else delete copy.bgm;
  }
  copy.scenes.forEach((s, si) => {
    if (opts.scenes && !opts.scenes.includes(si)) return;
    const p = `scenes[${si}]`;
    if (!locations.has(s.environment)) s.environment = note('environment', `${p}.environment`, s.environment, nearest(s.environment, LOCATIONS) ?? LOCATIONS[0]!.id)!;
    s.actors.forEach((a, ai) => {
      a.expression = expr(a.expression, `${p}.actors[${ai}].expression`);
      if (a.holding) {
        for (const h of ['R', 'L'] as const) {
          const v = item(a.holding[h], `${p}.actors[${ai}].holding.${h}`);
          if (v) a.holding[h] = v; else delete a.holding[h];
        }
      }
    });
    s.beats.forEach((b, bi) => {
      const q = `${p}.beats[${bi}]`;
      // Diisi sistem, bukan LLM.
      delete b.audio; delete b.durationMs; delete b.visemes;
      b.expression = expr(b.expression, `${q}.expression`);
      if (b.gestures) {
        b.gestures = b.gestures.flatMap((g, gi) => {
          if (gestures.has(g.gesture)) return [g];
          const r = note('gesture', `${q}.gestures[${gi}]`, g.gesture, nearest(g.gesture, GESTURES));
          return r ? [{ ...g, gesture: r }] : [];
        });
      }
      b.reactions?.forEach((r, ri) => {
        r.expression = expr(r.expression, `${q}.reactions[${ri}].expression`);
        if (r.gesture && !gestures.has(r.gesture)) {
          const g = note('gesture', `${q}.reactions[${ri}].gesture`, r.gesture, nearest(r.gesture, GESTURES));
          if (g) r.gesture = g; else delete r.gesture;
        }
      });
      if (b.items) {
        b.items = b.items.flatMap((it, ii) => {
          if (it.item === null || items.has(it.item)) return [it];
          const r = note('item', `${q}.items[${ii}].item`, it.item, nearest(it.item, handheld));
          return r ? [{ ...it, item: r }] : [];
        });
      }
      if (b.sfx) {
        b.sfx = b.sfx.flatMap((x, xi) => {
          if (sfx.has(x.id)) return [x];
          const r = note('sfx', `${q}.sfx[${xi}]`, x.id, nearest(x.id, SFX));
          return r ? [{ ...x, id: r }] : [];
        });
      }
    });
  });
  return { episode: copy, missing };
}
