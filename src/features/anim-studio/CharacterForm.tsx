'use client';

// Form tokoh: tambah pemeran baru (dari templat tampilan) atau ubah tokoh yang ada. Dipakai lab
// /dev/anim-director/ dan nanti editor F3. Tampilan memakai pilihan kit yang sama dengan /dev/anim-kit/.
import { useMemo, useState } from 'react';
import { characterFrom } from '@/core/anim/cast';
import { registry } from '@/core/anim/registry';
import { formatIssues, validateCharacter } from '@/core/anim/schema';
import type { CharacterSpec } from '@/core/anim/types';
import styles from './CharacterForm.module.css';

export interface CharacterFormProps {
  /** Isi = ubah tokoh ini (id tetap); kosong = tambah tokoh baru. */
  editing?: CharacterSpec | null;
  /** Titik awal tampilan tokoh baru. */
  templates: CharacterSpec[];
  /** Id yang sudah dipakai, agar id tokoh baru unik. */
  takenIds: string[];
  onSave: (character: CharacterSpec) => void;
  onCancel: () => void;
}

export default function CharacterForm({ editing = null, templates, takenIds, onSave, onCancel }: CharacterFormProps) {
  const [ch, setCh] = useState<CharacterSpec>(() =>
    editing ? structuredClone(editing) : characterFrom(templates[0]!, '', takenIds),
  );
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? '');
  const r = registry.character;

  // Tokoh baru: id mengikuti nama. Tokoh lama: id tetap (dirujuk naskah, storyboard dan suara).
  const final = useMemo<CharacterSpec>(
    () => (editing ? ch : { ...ch, id: characterFrom(ch, ch.name || 'tokoh', takenIds).id }),
    [ch, editing, takenIds],
  );
  const issues = useMemo(() => (ch.name.trim() ? validateCharacter(final).issues : []), [final, ch.name]);
  const canSave = ch.name.trim().length > 0 && issues.length === 0;

  const set = <K extends keyof CharacterSpec>(k: K, v: CharacterSpec[K]) => setCh((c) => ({ ...c, [k]: v }));
  const pickTemplate = (id: string) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setTemplateId(id);
    setCh((c) => ({ ...characterFrom(t, c.name, takenIds), personality: c.personality }));
  };

  const sel = <T extends string>(label: string, value: T, options: readonly T[], on: (v: T) => void) => (
    <label>{label}
      <select value={value} onChange={(e) => on(e.target.value as T)}>
        {options.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
      </select>
    </label>
  );
  const color = (label: string, value: string, on: (v: string) => void) => (
    <label className={styles.color}>{label}<input type="color" value={value} onChange={(e) => on(e.target.value)} /></label>
  );

  return (
    <form className={styles.form} onSubmit={(e) => { e.preventDefault(); if (canSave) onSave({ ...final, name: final.name.trim() }); }}>
      <p className={styles.title}>{editing ? `Ubah ${editing.name}` : 'Pemeran baru'}</p>
      <div className={styles.grid}>
        <label>Nama
          <input value={ch.name} maxLength={40} required autoFocus onChange={(e) => set('name', e.target.value)} placeholder="mis. Bu Ratna" />
        </label>
        {!editing && templates.length > 0 && (
          <label>Mulai dari tampilan
            <select value={templateId} onChange={(e) => pickTemplate(e.target.value)}>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <label className={styles.wide}>Sifat (dibaca sutradara AI)
        <textarea rows={2} maxLength={300} value={ch.personality ?? ''} onChange={(e) => set('personality', e.target.value)}
          placeholder="mis. kepala bagian perfeksionis, suka rapat mendadak" />
      </label>

      <details className={styles.look} open={!editing}>
        <summary>Tampilan</summary>
        <div className={styles.grid}>
          {sel('Badan', ch.body.build, r.builds, (v) => set('body', { ...ch.body, build: v }))}
          <label>Tinggi {ch.body.height.toFixed(2)}
            <input type="range" min={0.8} max={1.25} step={0.01} value={ch.body.height} onChange={(e) => set('body', { ...ch.body, height: +e.target.value })} />
          </label>
          {sel('Rambut', ch.head.hair, r.hair, (v) => set('head', { ...ch.head, hair: v }))}
          {sel('Kumis/jenggot', ch.head.facialHair ?? 'tidak_ada', r.facialHair, (v) => set('head', { ...ch.head, facialHair: v }))}
          {sel('Atasan', ch.outfit.top, r.tops, (v) => set('outfit', { ...ch.outfit, top: v }))}
          {sel('Bawahan', ch.outfit.bottom ?? 'celana', r.bottoms, (v) => set('outfit', { ...ch.outfit, bottom: v }))}
          {sel('Alas kaki', ch.outfit.shoes ?? 'pantofel', r.shoes, (v) => set('outfit', { ...ch.outfit, shoes: v }))}
        </div>
        <div className={styles.colors}>
          {color('Kulit', ch.body.skin, (v) => set('body', { ...ch.body, skin: v }))}
          {color('Rambut', ch.head.hairColor, (v) => set('head', { ...ch.head, hairColor: v }))}
          {color('Atasan', ch.outfit.topColor, (v) => set('outfit', { ...ch.outfit, topColor: v }))}
          {color('Bawahan', ch.outfit.bottomColor, (v) => set('outfit', { ...ch.outfit, bottomColor: v }))}
          {color('Sepatu', ch.outfit.shoeColor, (v) => set('outfit', { ...ch.outfit, shoeColor: v }))}
        </div>
        <fieldset className={styles.accessories}>
          <legend>Aksesori (maks 4)</legend>
          {r.accessories.map((a) => {
            const on = !!ch.accessories?.includes(a);
            return (
              <label key={a}>
                <input type="checkbox" checked={on} disabled={!on && (ch.accessories?.length ?? 0) >= 4}
                  onChange={(e) => set('accessories', e.target.checked ? [...(ch.accessories ?? []), a] : (ch.accessories ?? []).filter((x) => x !== a))} />
                {a.replace(/_/g, ' ')}
              </label>
            );
          })}
        </fieldset>
        <p className="vk-muted">Pratinjau tampilan lengkap ada di <a href="/dev/anim-kit/">galeri kit</a>.</p>
      </details>

      {issues.length > 0 && <pre className={styles.issues} role="alert">{formatIssues(issues)}</pre>}
      <div className={styles.actions}>
        <button type="submit" className="vk-btn" disabled={!canSave}>{editing ? 'Simpan perubahan' : 'Tambah pemeran'}</button>
        <button type="button" className="vk-btn vk-btn-ghost" onClick={onCancel}>Batal</button>
        {!editing && ch.name.trim() && <span className="vk-muted">id: <code>{final.id}</code></span>}
      </div>
    </form>
  );
}
