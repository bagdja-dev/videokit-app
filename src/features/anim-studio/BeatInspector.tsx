'use client';

// Inspector beat (AS-D21): atur kamera, penempatan & arah hadap tokoh, dan gerak per beat. Tiap perubahan
// mengunci bagiannya (AS-D18). Dipakai lab /dev/anim-director/ dan nanti editor F3 ③ Poles.
import { type ReactNode, useMemo } from 'react';
import {
  beatCamera, bodyYawAt, setBeatCamera, setBeatFacing, setBeatGestures, setBeatObjectActions, setBeatRotate, setSceneActor, unlockBeat, unlockScene,
} from '@/core/anim/editor';
import { resolveLocation, spawnsOf } from '@/core/anim/environment/catalog';
import { OBJECT_ACTION_LABELS, objectTemplateMovementOptions, type ObjectMovementOption } from '@/core/anim/object-template';
import { CAMERA_DESCRIPTIONS, CAMERA_MOTION_DESCRIPTIONS, registry } from '@/core/anim/registry';
import type { AnimEpisode, BeatGesture, CameraSpec, ObjectActionCue } from '@/core/anim/types';
import { CAMERA_MOTIONS, CAMERA_PRESETS, NARRATOR } from '@/core/anim/types';
import styles from './BeatInspector.module.css';

export type InspectorTab = 'suara' | 'kamera' | 'aktor' | 'gerak';

const TABS: { id: InspectorTab; label: string }[] = [
  { id: 'suara', label: 'Suara' },
  { id: 'kamera', label: 'Kamera' },
  { id: 'aktor', label: 'Aktor' },
  { id: 'gerak', label: 'Gerak' },
];

export interface BeatInspectorProps {
  episode: AnimEpisode;
  scene: number;
  beat: number;
  /** Lama beat (detik), batas slider `at` gesture. */
  durationSec: number;
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  onChange: (next: AnimEpisode) => void;
  speakerName: (id: string) => string;
  onSave: () => void;
  saveLabel: string;
  saveDisabled: boolean;
  /** Isi tab Suara (perekam, buat ulang, cek naskah): disediakan halaman karena butuh layanan suara. */
  voice: ReactNode;
}

export default function BeatInspector({
  episode, scene: si, beat: bi, durationSec, tab, onTab, onChange, speakerName, onSave, saveLabel, saveDisabled, voice,
}: BeatInspectorProps) {
  const sc = episode.scenes[si]!;
  const b = sc.beats[bi]!;
  const cast = sc.actors.map((a) => a.character);
  const objectActors = cast.filter((id) => !!episode.characters[id]?.objectTemplate);
  const objectActionOptions: Record<string, readonly ObjectMovementOption[]> = {};
  for (const id of objectActors) {
    const template = episode.characters[id]?.objectTemplate;
    if (template) objectActionOptions[id] = objectTemplateMovementOptions(template);
  }

  return (
    <div className={styles.inspector}>
      <div className={styles.tabs} role="tablist" aria-label="Atur beat">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? styles.tabOn : styles.tab} onClick={() => onTab(t.id)}>
            {t.label}{lockMark(t.id, b.locked, sc.locked)}
          </button>
        ))}
      </div>
      {tab === 'suara' && <div className={styles.body}>{voice}</div>}
      {tab === 'kamera' && <CameraTab episode={episode} si={si} bi={bi} cast={cast} onChange={onChange} speakerName={speakerName} />}
      {tab === 'aktor' && <ActorTab episode={episode} si={si} bi={bi} onChange={onChange} speakerName={speakerName} />}
      {tab === 'gerak' && (
        <GestureTab
          gestures={b.gestures ?? []} speaker={b.speaker} cast={cast} durationSec={durationSec} locked={!!b.locked?.includes('gestures')}
          objectActions={b.objectActions ?? []} objectActors={objectActors} objectActionOptions={objectActionOptions}
          objectActionsLocked={!!b.locked?.includes('objectActions')}
          speakerName={speakerName}
          onChange={(g) => onChange(setBeatGestures(episode, si, bi, g))}
          onUnlock={() => onChange(unlockBeat(episode, si, bi, 'gestures'))}
          onObjectActionsChange={(actions) => onChange(setBeatObjectActions(episode, si, bi, actions))}
          onObjectActionsUnlock={() => onChange(unlockBeat(episode, si, bi, 'objectActions'))}
        />
      )}
      <div className={`${styles.body} ${styles.row}`}>
        <button className="vk-btn" disabled={saveDisabled} onClick={onSave}>{saveLabel}</button>
      </div>
    </div>
  );
}

function lockMark(tab: InspectorTab, beat?: string[], scene?: string[]): string {
  if (tab === 'suara') return '';
  const on = tab === 'kamera' ? beat?.includes('camera') : tab === 'aktor' ? beat?.includes('facing') || scene?.includes('actors')
    : beat?.includes('gestures') || beat?.includes('objectActions');
  return on ? ' 🔒' : '';
}

function LockNote({ text, onUnlock }: { text: string; onUnlock: () => void }) {
  return (
    <p className={styles.lock}>
      🔒 {text} — tidak ditimpa revisi sutradara.{' '}
      <button className="vk-btn vk-btn-ghost" onClick={onUnlock}>Lepas kunci</button>
    </p>
  );
}

// ── Kamera ───────────────────────────────────────────────────────────────────────────────────────────────

interface TabProps {
  episode: AnimEpisode;
  si: number;
  bi: number;
  onChange: (next: AnimEpisode) => void;
  speakerName: (id: string) => string;
}

function CameraTab({ episode, si, bi, cast, onChange, speakerName }: TabProps & { cast: string[] }) {
  const { camera: cam, own } = beatCamera(episode, si, bi);
  const b = episode.scenes[si]!.beats[bi]!;
  const set = (patch: Partial<CameraSpec>) => onChange(setBeatCamera(episode, si, bi, { ...cam, ...patch }));
  const needsTarget = cam.preset !== 'wide' && cam.preset !== 'top_down';

  return (
    <div className={styles.body}>
      <p className="vk-muted">
        {own ? 'Kamera khusus beat ini (cut di awal beat).' : 'Memakai kamera scene. Ubah apa pun di bawah untuk membuat kamera khusus beat ini.'}
        {' '}Seret di pratinjau: kiri-kanan = putar, atas-bawah = naik/turun, scroll = zoom.
      </p>
      {b.locked?.includes('camera') && <LockNote text="Kamera beat ini diatur manual" onUnlock={() => onChange(unlockBeat(episode, si, bi, 'camera'))} />}
      <div className={styles.grid}>
        <label>Shot
          <select value={cam.preset} onChange={(e) => set({ preset: e.target.value as CameraSpec['preset'] })}>
            {CAMERA_PRESETS.map((p) => <option key={p} value={p} title={CAMERA_DESCRIPTIONS[p]}>{p}</option>)}
          </select>
        </label>
        {needsTarget && (
          <label>Subjek
            <select value={cam.target ?? ''} onChange={(e) => set({ target: e.target.value || undefined })}>
              <option value="">(semua tokoh)</option>
              {cast.map((c) => <option key={c} value={c}>{speakerName(c)}</option>)}
            </select>
          </label>
        )}
        {cam.preset === 'over_shoulder' && (
          <label>Dari bahu
            <select value={cam.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })}>
              <option value="">(otomatis)</option>
              {cast.filter((c) => c !== cam.target).map((c) => <option key={c} value={c}>{speakerName(c)}</option>)}
            </select>
          </label>
        )}
        <label>Gerak
          <select value={cam.motion ?? 'static'} onChange={(e) => set({ motion: e.target.value as CameraSpec['motion'] })}>
            {CAMERA_MOTIONS.map((m) => <option key={m} value={m} title={CAMERA_MOTION_DESCRIPTIONS[m]}>{m}</option>)}
          </select>
        </label>
      </div>
      <Slider label="Putar" unit="°" min={-75} max={75} step={1} value={cam.orbit ?? 0} onChange={(v) => set({ orbit: v })} />
      <Slider label="Naik/turun" unit="°" min={-30} max={45} step={1} value={cam.tilt ?? 0} onChange={(v) => set({ tilt: v })} />
      <Slider label="Zoom" unit="×" min={0.5} max={2} step={0.05} value={cam.zoom ?? 1} onChange={(v) => set({ zoom: v })} />
      <Slider label="Geser kiri-kanan" min={-0.5} max={0.5} step={0.02} value={cam.shift?.[0] ?? 0} onChange={(v) => set({ shift: [v, cam.shift?.[1] ?? 0] })} />
      <Slider label="Geser atas-bawah" min={-0.5} max={0.5} step={0.02} value={cam.shift?.[1] ?? 0} onChange={(v) => set({ shift: [cam.shift?.[0] ?? 0, v] })} />
      <div className={styles.row}>
        <button className="vk-btn vk-btn-ghost" onClick={() => set({ orbit: 0, tilt: 0, zoom: 1, shift: [0, 0] })}>Reset penyetelan</button>
        {own && <button className="vk-btn vk-btn-ghost" onClick={() => onChange(setBeatCamera(episode, si, bi, undefined))}>Pakai kamera scene</button>}
      </div>
    </div>
  );
}

function Slider({ label, unit = '', min, max, step, value, onChange }: {
  label: string; unit?: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void;
}) {
  return (
    <label className={styles.slider}>
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <output>{Number.isInteger(step) ? value : value.toFixed(2)}{unit}</output>
    </label>
  );
}

// ── Aktor ────────────────────────────────────────────────────────────────────────────────────────────────

function ActorTab({ episode, si, bi, onChange, speakerName }: TabProps) {
  const sc = episode.scenes[si]!;
  const b = sc.beats[bi]!;
  const spawns = useMemo(() => {
    const env = resolveLocation(sc.environment, episode.environments);
    return env ? spawnsOf(env) : {};
  }, [sc.environment, episode.environments]);
  const names = Object.keys(spawns);

  return (
    <div className={styles.body}>
      <p className="vk-muted">
        Posisi, pose, putar badan & kepala berlaku sepanjang scene; &quot;putar di beat ini&quot; hanya untuk kalimat ini.
        Tanpa diatur, tokoh otomatis menghadap pembicara.
      </p>
      {sc.locked?.includes('actors') && <LockNote text="Penempatan tokoh scene ini diatur manual" onUnlock={() => onChange(unlockScene(episode, si, 'actors'))} />}
      {b.locked?.includes('facing') && <LockNote text="Putar badan di beat ini diatur manual" onUnlock={() => onChange(unlockBeat(episode, si, bi, 'facing'))} />}
      <ul className={styles.actors}>
        {sc.actors.map((a) => {
          const seat = !!spawns[a.spawn]?.seat;
          const pose = a.pose ?? 'berdiri';
          return (
            <li key={a.character}>
              <strong>{speakerName(a.character)}</strong>{b.speaker === a.character ? ' (bicara)' : ''}
              <div className={styles.grid}>
                <label>Titik
                  <select value={a.spawn} onChange={(e) => {
                    const toSeat = !!spawns[e.target.value]?.seat;
                    onChange(setSceneActor(episode, si, a.character, { spawn: e.target.value, pose: toSeat ? pose : 'berdiri' }));
                  }}>
                    {names.map((n) => <option key={n} value={n}>{n}{spawns[n]!.seat ? ' (kursi)' : ''}{sc.actors.some((o) => o !== a && o.spawn === n) ? ' · tukar' : ''}</option>)}
                  </select>
                </label>
                <label>Pose
                  <select value={pose} onChange={(e) => onChange(setSceneActor(episode, si, a.character, { pose: e.target.value as 'berdiri' | 'duduk' }))}>
                    <option value="berdiri">berdiri</option>
                    <option value="duduk" disabled={!seat}>duduk{seat ? '' : ' (bukan kursi)'}</option>
                  </select>
                </label>
              </div>
              <Turn label="Putar (scene)" value={a.rotate} auto={bodyYawAt({ ...episode, scenes: episode.scenes.map((x, j) => (j === si ? { ...x, actors: x.actors.map((y) => (y === a ? { ...y, rotate: undefined } : y)) } : x)) }, si, bi, a.character)}
                seated={pose === 'duduk'}
                onChange={(v) => onChange(setSceneActor(episode, si, a.character, { rotate: v }))}
                onAuto={() => onChange(setSceneActor(episode, si, a.character, { rotate: undefined, facing: undefined }))} />
              <Slider label="Putar kepala" unit="°" min={-45} max={45} step={1} value={a.headRotate ?? 0}
                onChange={(v) => onChange(setSceneActor(episode, si, a.character, { headRotate: v }))} />
              <Turn label="Putar di beat ini" value={b.rotate?.[a.character]} auto={bodyYawAt(episode, si, bi, a.character)}
                seated={pose === 'duduk'} autoLabel="ikut scene"
                onChange={(v) => onChange(setBeatRotate(episode, si, bi, a.character, v))}
                onAuto={() => onChange(setBeatFacing(setBeatRotate(episode, si, bi, a.character, undefined), si, bi, a.character, undefined))} />
              {pose === 'berdiri' && (
                <>
                  <Slider label="Geser kiri-kanan (m)" min={-0.5} max={0.5} step={0.05} value={a.offset?.[0] ?? 0}
                    onChange={(v) => onChange(setSceneActor(episode, si, a.character, { offset: [v, a.offset?.[1] ?? 0] }))} />
                  <Slider label="Geser maju-mundur (m)" min={-0.5} max={0.5} step={0.05} value={a.offset?.[1] ?? 0}
                    onChange={(v) => onChange(setSceneActor(episode, si, a.character, { offset: [a.offset?.[0] ?? 0, v] }))} />
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Slider putar badan: belum diatur = menampilkan sudut otomatis; geser = sudut manual. */
function Turn({ label, value, auto, seated, autoLabel = 'otomatis', onChange, onAuto }: {
  label: string; value: number | undefined; auto: number; seated: boolean; autoLabel?: string;
  onChange: (v: number) => void; onAuto: () => void;
}) {
  const manual = value !== undefined;
  return (
    <div className={styles.turn}>
      <label className={styles.slider}>
        <span>{label}</span>
        <input type="range" min={-180} max={180} step={5} value={value ?? auto} onChange={(e) => onChange(+e.target.value)} />
        <output>{value ?? auto}°</output>
      </label>
      <span className="vk-muted">
        {manual ? 'manual' : autoLabel}{seated ? ' · duduk: berputar maks. 70° dari arah kursi' : ''}
        {manual && <> · <button className={styles.link} onClick={onAuto}>kembalikan {autoLabel}</button></>}
      </span>
    </div>
  );
}

// ── Gerak ────────────────────────────────────────────────────────────────────────────────────────────────

const GESTURES = registry.gestures;

function GestureTab({ gestures, speaker, cast, durationSec, locked, objectActions, objectActors, objectActionOptions, objectActionsLocked,
  onChange, onUnlock, onObjectActionsChange, onObjectActionsUnlock, speakerName }: {
  gestures: BeatGesture[]; speaker: string; cast: string[]; durationSec: number; locked: boolean;
  objectActions: ObjectActionCue[]; objectActors: string[]; objectActionOptions: Record<string, readonly ObjectMovementOption[]>; objectActionsLocked: boolean;
  onChange: (g: BeatGesture[]) => void; onUnlock: () => void;
  onObjectActionsChange: (actions: ObjectActionCue[]) => void; onObjectActionsUnlock: () => void;
  speakerName: (id: string) => string;
}) {
  const narrator = speaker === NARRATOR;
  const set = (i: number, patch: Partial<BeatGesture>) => onChange(gestures.map((g, j) => {
    if (j !== i) return g;
    const next: BeatGesture = { ...g, ...patch };
    if (!next.actor) delete next.actor;
    if (!next.target) delete next.target;
    return next;
  }));
  const max = Math.max(0.5, Math.round(durationSec * 10) / 10);

  return (
    <div className={styles.body}>
      {locked && <LockNote text="Gesture beat ini diatur manual" onUnlock={onUnlock} />}
      {!gestures.length && <p className="vk-muted">Belum ada gesture di beat ini.</p>}
      <ol className={styles.gestures}>
        {gestures.map((g, i) => (
          <li key={i}>
            <div className={styles.grid}>
              <label>Tokoh
                <select value={g.actor ?? ''} onChange={(e) => set(i, { actor: e.target.value || undefined })}>
                  {!narrator && <option value="">{speakerName(speaker)} (pembicara)</option>}
                  {narrator && !g.actor && <option value="">(pilih tokoh)</option>}
                  {cast.filter((c) => c !== speaker).map((c) => <option key={c} value={c}>{speakerName(c)}</option>)}
                </select>
              </label>
              <label>Gesture
                <select value={g.gesture} onChange={(e) => set(i, { gesture: e.target.value })}>
                  {GESTURES.map((x) => <option key={x.id} value={x.id} title={x.description}>{x.id}</option>)}
                </select>
              </label>
              <label>Ke arah
                <select value={g.target ?? ''} onChange={(e) => set(i, { target: e.target.value || undefined })}>
                  <option value="">(otomatis)</option>
                  {cast.map((c) => <option key={c} value={c}>{speakerName(c)}</option>)}
                  <option value="kamera">Kamera</option>
                </select>
              </label>
            </div>
            <Slider label="Mulai (dtk)" min={0} max={max} step={0.1} value={Math.min(g.at, max)} onChange={(v) => set(i, { at: v })} />
            <button className="vk-btn vk-btn-ghost" onClick={() => onChange(gestures.filter((_, j) => j !== i))}>Hapus gesture</button>
          </li>
        ))}
      </ol>
      <button className="vk-btn vk-btn-ghost" onClick={() => onChange([...gestures, {
        gesture: GESTURES[0]!.id, at: 0, ...(narrator ? { actor: cast[0] } : {}),
      }])}>+ Tambah gesture</button>
      {objectActors.length > 0 && (
        <ObjectActionEditor
          actions={objectActions}
          actors={objectActors}
          actionOptions={objectActionOptions}
          speaker={speaker}
          durationSec={durationSec}
          locked={objectActionsLocked}
          speakerName={speakerName}
          onChange={onObjectActionsChange}
          onUnlock={onObjectActionsUnlock}
        />
      )}
    </div>
  );
}

function ObjectActionEditor({ actions, actors, actionOptions, speaker, durationSec, locked, speakerName, onChange, onUnlock }: {
  actions: ObjectActionCue[]; actors: string[]; speaker: string; durationSec: number; locked: boolean;
  actionOptions: Record<string, readonly ObjectMovementOption[]>;
  speakerName: (id: string) => string; onChange: (actions: ObjectActionCue[]) => void; onUnlock: () => void;
}) {
  const max = Math.max(0.5, Math.round(durationSec * 10) / 10);
  const actionableActors = actors.filter((actor) => (actionOptions[actor]?.length ?? 0) > 0);
  const defaultActor = actionableActors.includes(speaker) ? speaker : actionableActors[0];
  const movementsFor = (actor: string) => actionOptions[actor] ?? [];
  const defaultMovement = defaultActor
    ? movementsFor(defaultActor).find((movement) => movement.kind === 'legacy' && movement.action === 'walk') ?? movementsFor(defaultActor)[0]
    : undefined;
  const selectMovement = (index: number, movement: ObjectMovementOption, actor: string) => onChange(actions.map((cue, i) => {
    if (i !== index) return cue;
    const base = { at: cue.at, ...(actor !== speaker ? { actor } : {}) };
    return movement.kind === 'animation'
      ? { ...base, animationId: movement.animationId }
      : { ...base, action: movement.action };
  }));
  const setTime = (index: number, at: number) => onChange(actions.map((cue, i) => i === index ? { ...cue, at } : cue));

  return (
    <section className={styles.body} aria-label="Gerakan hewan atau objek">
      <h3>Gerakan hewan / objek</h3>
      <p className="vk-muted">Pilih gerakan yang sudah disimpan di template Galeri. Gerakan dimulai pada waktu yang dipilih dan berlangsung sampai gerakan berikutnya.</p>
      {locked && <LockNote text="Action objek beat ini diatur manual" onUnlock={onUnlock} />}
      {!actions.length && <p className="vk-muted">Belum ada gerakan untuk hewan/objek pada beat ini.</p>}
      {!actionableActors.length && <p className="vk-muted">Belum ada gerakan tersimpan untuk pemeran hewan/objek di Galeri Kit.</p>}
      <ol className={styles.gestures}>
        {actions.map((cue, i) => {
          const actor = cue.actor ?? (actors.includes(speaker) ? speaker : actors[0] ?? '');
          const movements = movementsFor(actor);
          const currentValue = 'animationId' in cue ? `animation:${cue.animationId}` : `preset:${cue.action}`;
          const movementUnavailable = !movements.some((movement) => movement.value === currentValue);
          const currentLabel = 'animationId' in cue ? cue.animationId : OBJECT_ACTION_LABELS[cue.action];
          return (
            <li key={`${cue.actor ?? speaker}-${cue.at}-${i}`}>
              <div className={styles.grid}>
                <label>Tokoh
                  <select value={actor}
                    onChange={(e) => {
                      const nextActor = e.target.value;
                      const nextMovements = movementsFor(nextActor);
                      const nextMovement = nextMovements.find((movement) => movement.value === currentValue) ?? nextMovements[0];
                      if (nextMovement) selectMovement(i, nextMovement, nextActor);
                    }}>
                    {movementUnavailable && <option value={actor} disabled>{speakerName(actor)} · gerakan tidak tersedia</option>}
                    {actionableActors.map((candidate) => <option key={candidate} value={candidate}>{speakerName(candidate)}</option>)}
                  </select>
                </label>
                <label>Gerakan
                  <select value={currentValue} onChange={(e) => {
                    const selected = movements.find((movement) => movement.value === e.target.value);
                    if (selected) selectMovement(i, selected, actor);
                  }}>
                    {movementUnavailable && <option value={currentValue} disabled>{currentLabel} · tidak tersedia</option>}
                    {movements.map((movement) => <option key={movement.value} value={movement.value}>{movement.label}</option>)}
                  </select>
                </label>
              </div>
              {movementUnavailable && <p className="vk-muted">Gerakan ini tidak lagi ada di template Galeri. Pilih gerakan lain atau hapus cue ini.</p>}
              <Slider label="Mulai (dtk)" min={0} max={max} step={0.1} value={Math.min(cue.at, max)} onChange={(v) => setTime(i, v)} />
              <button className="vk-btn vk-btn-ghost" onClick={() => onChange(actions.filter((_, j) => j !== i))}>Hapus gerakan</button>
            </li>
          );
        })}
      </ol>
      <button className="vk-btn vk-btn-ghost" disabled={actions.length >= 8 || !defaultActor || !defaultMovement} onClick={() => {
        if (defaultMovement && defaultActor) {
          const base = { at: 0, ...(defaultActor !== speaker ? { actor: defaultActor } : {}) };
          onChange([...actions, defaultMovement.kind === 'animation'
            ? { ...base, animationId: defaultMovement.animationId }
            : { ...base, action: defaultMovement.action }]);
        }
      }}>+ Tambah gerakan</button>
    </section>
  );
}
