// Rapikan bentuk jawaban LLM yang jelas maksudnya sebelum divalidasi, supaya tidak menghabiskan ronde perbaikan:
// banyak model mengisi field opsional dengan null ("tidak ada") atau menulis objek kecil sebagai teks.

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Hapus key bernilai null di objek ini (tidak rekursif). `keep` = key yang null-nya bermakna. */
function dropNulls(o: Json, keep: readonly string[] = []): void {
  for (const k of Object.keys(o)) if (o[k] === null && !keep.includes(k)) delete o[k];
}

/** camera: "close_up" → { preset: "close_up" }; null/bentuk lain → dihapus bila opsional. */
function normalizeCamera(o: Json, required: boolean): void {
  const c = o.camera;
  if (typeof c === 'string' && c.trim()) o.camera = { preset: c.trim() };
  else if (isObject(c)) dropNulls(c);
  else if (!required) delete o.camera;
}

/** holding: "laptop" → { R: "laptop" }; null/array/kosong → dihapus. */
function normalizeHolding(actor: Json): void {
  const h = actor.holding;
  if (typeof h === 'string' && h.trim()) {
    actor.holding = { R: h.trim() };
    return;
  }
  if (!isObject(h)) {
    delete actor.holding;
    return;
  }
  dropNulls(h);
  for (const k of Object.keys(h)) if (h[k] === '') delete h[k];
  if (!Object.keys(h).length) delete actor.holding;
}

function normalizeList(v: unknown, keep: readonly string[] = []): void {
  if (Array.isArray(v)) for (const x of v) if (isObject(x)) dropNulls(x, keep);
}

/** Ubah satu scene mentah dari LLM di tempat. Bentuk yang tidak dikenali dibiarkan untuk validator. */
export function normalizeLlmScene(raw: unknown): void {
  if (!isObject(raw)) return;
  dropNulls(raw);
  normalizeCamera(raw, true);
  if (isObject(raw.overlay)) dropNulls(raw.overlay);
  if (Array.isArray(raw.actors)) {
    for (const a of raw.actors) {
      if (!isObject(a)) continue;
      dropNulls(a, ['holding']);
      normalizeHolding(a);
    }
  }
  if (Array.isArray(raw.beats)) {
    for (const b of raw.beats) {
      if (!isObject(b)) continue;
      dropNulls(b, ['camera']);
      normalizeCamera(b, false);
      normalizeList(b.gestures);
      normalizeList(b.reactions);
      normalizeList(b.moves);
      normalizeList(b.items, ['item']); // item: null = lepaskan barang
      normalizeList(b.sfx);
    }
  }
}
