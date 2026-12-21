// Daftar pemeran sketsa: tambah / hapus tokoh. Murni (tanpa React) agar dipakai lab /dev/anim-director/ dan
// editor F3. Jumlah pemeran bebas 1–MAX_CAST; per scene tetap 1–4 tokoh (aturan storyboard).
import type { AnimScript } from './director/prompt';
import type { AnimEpisode, CharacterSpec } from './types';
import type { ObjectTemplate } from './object-template';
import { NARRATOR } from './types';

export const MIN_CAST = 1;
export const MAX_CAST = 8;

export const objectCastId = (documentId: string) => `object_${documentId.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 53)}`;

export function objectCharacterFromTemplate(
  base: CharacterSpec, documentId: string, name: string, template: ObjectTemplate,
): CharacterSpec {
  const character = structuredClone(base);
  delete character.voice;
  return {
    ...character,
    id: objectCastId(documentId),
    name: name.slice(0, 40),
    personality: `Template ${template.species}`,
    objectTemplate: structuredClone(template),
  };
}

/** Di mana tokoh dipakai: baris naskah dan scene storyboard (sebagai aktor atau pembicara). */
export interface CastUsage {
  lines: number;
  scenes: string[];
}

export function castUsage(id: string, script: AnimScript | null, episode: AnimEpisode | null): CastUsage {
  const lines = script?.lines.filter((l) => l.speaker === id).length ?? 0;
  const scenes = (episode?.scenes ?? [])
    .filter((s) => s.actors.some((a) => a.character === id) || s.beats.some((b) => b.speaker === id))
    .map((s) => s.id);
  return { lines, scenes };
}

/** Alasan tokoh belum boleh dihapus; null = boleh. */
export function removeBlocker(id: string, cast: Record<string, CharacterSpec>, usage: CastUsage): string | null {
  if (Object.keys(cast).length <= MIN_CAST) return 'Sketsa butuh minimal satu pemeran';
  if (usage.scenes.length) return `Masih tampil di storyboard (${usage.scenes.join(', ')}). Buat ulang storyboard atau mulai episode baru dulu`;
  if (usage.lines) return `Masih bicara di ${usage.lines} baris naskah. Tulis ulang naskah dulu`;
  return id === NARRATOR ? 'Narator bukan pemeran' : null;
}

/** Id tokoh dari nama: `char_<slug>`, unik terhadap pemeran yang ada (char_dimas_2, …). */
export function characterIdFor(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'tokoh';
  const base = `char_${slug}`;
  if (!used.has(base) && base !== `char_${NARRATOR}`) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}_${n}`)) return `${base}_${n}`;
}

/** Tokoh baru dari templat tampilan: id & nama baru, suara dikosongkan (ikut default). */
export function characterFrom(template: CharacterSpec, name: string, taken: Iterable<string>): CharacterSpec {
  const look = structuredClone(template);
  delete look.voice;
  return { ...look, id: characterIdFor(name, taken), name: name.trim(), personality: '' };
}

/** Tambah/ganti tokoh di pemeran dan (bila ada) di episode, agar storyboard & revisi scene ikut kenal. */
export function putCharacter(
  cast: Record<string, CharacterSpec>,
  episode: AnimEpisode | null,
  ch: CharacterSpec,
): { cast: Record<string, CharacterSpec>; episode: AnimEpisode | null } {
  return {
    cast: { ...cast, [ch.id]: ch },
    episode: episode ? { ...episode, characters: { ...episode.characters, [ch.id]: ch } } : null,
  };
}

export function dropCharacter(
  cast: Record<string, CharacterSpec>,
  episode: AnimEpisode | null,
  id: string,
): { cast: Record<string, CharacterSpec>; episode: AnimEpisode | null } {
  const without = (record: Record<string, CharacterSpec>) => Object.fromEntries(Object.entries(record).filter(([k]) => k !== id));
  return { cast: without(cast), episode: episode ? { ...episode, characters: without(episode.characters) } : null };
}
