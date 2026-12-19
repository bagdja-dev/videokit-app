// Mode manual: prompt sutradara disalin ke chat web (ChatGPT, Gemini, dst.) lalu jawabannya ditempel balik.
// Chat web tidak punya peran "system" dan response_format, jadi pesan diratakan jadi satu teks berlabel.
import type { LlmMessage } from './prompt';

const JSON_ONLY = 'Jawab HANYA dengan satu objek JSON yang valid (boleh di dalam blok ```json), tanpa penjelasan lain.';

const LABEL: Record<LlmMessage['role'], string> = {
  system: 'INSTRUKSI',
  user: 'PERMINTAAN',
  assistant: 'JAWABANMU SEBELUMNYA',
};

export interface ChatPrompt {
  /** Seluruh percakapan dalam satu teks: untuk chat baru. */
  full: string;
  /** Hanya pesan terakhir: untuk putaran perbaikan di percakapan chat yang sama. Null di putaran pertama. */
  followUp: string | null;
}

export function chatPrompt(messages: readonly LlmMessage[]): ChatPrompt {
  const full = [...messages.map((m) => `### ${LABEL[m.role]}\n${m.content.trim()}`), JSON_ONLY].join('\n\n');
  const last = messages.at(-1);
  const followUp = messages.some((m) => m.role === 'assistant') && last?.role === 'user' ? `${last.content.trim()}\n\n${JSON_ONLY}` : null;
  return { full, followUp };
}
