// Tambah / hapus pemeran sketsa (jumlah pemeran bebas 1–MAX_CAST).
import { describe, expect, it } from 'vitest';
import { castUsage, characterFrom, characterIdFor, dropCharacter, objectCharacterFromTemplate, objectCastId, putCharacter, removeBlocker } from '../cast';
import type { AnimScript } from '../director/prompt';
import { f1Episode, F1_CHARACTERS } from '../samples/f1-satire';
import { validateCharacter, validateEpisode } from '../schema';
import { OBJECT_TEMPLATE_EXAMPLES } from '../object-template';

const script: AnimScript = {
  title: 'Uji',
  lines: [
    { speaker: 'char_dimas', line: 'Permisi.' },
    { speaker: 'char_mbak_sari', line: 'Ya?' },
  ],
};

describe('pemeran', () => {
  it('membuat id unik dari nama', () => {
    expect(characterIdFor('Bu Ratna', [])).toBe('char_bu_ratna');
    expect(characterIdFor('Dimas', ['char_dimas'])).toBe('char_dimas_2');
    expect(characterIdFor('Dimas', ['char_dimas', 'char_dimas_2'])).toBe('char_dimas_3');
    expect(characterIdFor('Ádè!!', [])).toBe('char_ade');
    expect(characterIdFor('???', [])).toBe('char_tokoh');
  });

  it('tokoh baru dari templat: tampilan ikut, suara tidak, lolos skema', () => {
    const tpl = { ...F1_CHARACTERS.char_dimas!, voice: { mode: 'vc' as const, model: 'onnx/x' } };
    const ch = characterFrom(tpl, ' Bu Ratna ', Object.keys(F1_CHARACTERS));
    expect(ch).toMatchObject({ id: 'char_bu_ratna', name: 'Bu Ratna', outfit: tpl.outfit });
    expect(ch.voice).toBeUndefined();
    expect(validateCharacter(ch).issues).toEqual([]);
  });

  it('membungkus template objek menjadi pemeran episode yang lolos skema', () => {
    const animal = objectCharacterFromTemplate(F1_CHARACTERS.char_dimas!, 'doc-123', 'Kucing', OBJECT_TEMPLATE_EXAMPLES.kucing);
    expect(animal.id).toBe(objectCastId('doc-123'));
    expect(animal.objectTemplate?.species).toBe('kucing');
    expect(validateCharacter(animal).ok).toBe(true);
  });

  it('menahan hapus tokoh yang masih dipakai naskah / storyboard atau pemeran terakhir', () => {
    const episode = f1Episode();
    const used = castUsage('char_pak_bowo', null, episode);
    expect(used.scenes.length).toBeGreaterThan(0);
    expect(removeBlocker('char_pak_bowo', F1_CHARACTERS, used)).toMatch(/storyboard/);
    expect(removeBlocker('char_dimas', F1_CHARACTERS, castUsage('char_dimas', script, null))).toMatch(/1 baris naskah/);
    expect(removeBlocker('char_pak_bowo', F1_CHARACTERS, castUsage('char_pak_bowo', script, null))).toBeNull();
    const one = { char_dimas: F1_CHARACTERS.char_dimas! };
    expect(removeBlocker('char_dimas', one, { lines: 0, scenes: [] })).toMatch(/minimal/);
  });

  it('tambah & hapus ikut ke episode, episode tetap valid', () => {
    const episode = f1Episode();
    const ch = characterFrom(F1_CHARACTERS.char_dimas!, 'Bu Ratna', Object.keys(episode.characters));
    const added = putCharacter(F1_CHARACTERS, episode, ch);
    expect(Object.keys(added.cast)).toHaveLength(Object.keys(F1_CHARACTERS).length + 1);
    expect(added.episode?.characters.char_bu_ratna).toEqual(ch);
    expect(validateEpisode(added.episode).issues).toEqual([]);

    const dropped = dropCharacter(added.cast, added.episode, 'char_bu_ratna');
    expect(dropped.cast).toEqual(F1_CHARACTERS);
    expect(dropped.episode?.characters).toEqual(episode.characters);
    expect(dropCharacter(F1_CHARACTERS, null, 'char_dimas').episode).toBeNull();
  });
});
