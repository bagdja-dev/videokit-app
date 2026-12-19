// Ambil objek JSON dari jawaban LLM (kadang dibungkus ```json … ``` atau diberi kalimat pembuka).

export type JsonResult = { ok: true; value: unknown } | { ok: false; error: string };

export function extractJson(content: string): JsonResult {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(content);
  const text = (fenced ? fenced[1]! : content).trim();
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return { ok: false, error: 'jawaban tidak berisi objek JSON' };
  try {
    return { ok: true, value: JSON.parse(text.slice(a, b + 1)) };
  } catch (e) {
    return { ok: false, error: `JSON tidak valid: ${(e as Error).message}` };
  }
}
