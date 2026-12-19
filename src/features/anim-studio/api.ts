// Client videokit-api /anim/*. Tipe = cerminan DTO di API (bagdja-videokit-api/src/modules/anim/dto/*.ts) — jaga sinkron.
import { apiCall } from '@/core/api/client';

// ── Dokumen ──────────────────────────────────────────────────────────────────────────────────────────────────

export type AnimDocumentKind = 'episodes' | 'characters' | 'motions' | 'environments';

export interface AnimDocumentDto<T = Record<string, unknown>> {
  id: string;
  name: string;
  schema_version: number;
  kit_version: string;
  doc?: T;
  created_at: string;
  updated_at: string;
}
export interface AnimDocumentListResponseDto<T = Record<string, unknown>> { items: AnimDocumentDto<T>[]; limit: number }
export interface CreateAnimDocumentRequestDto<T> { name: string; schema_version: number; kit_version: string; doc: T }
export type UpdateAnimDocumentRequestDto<T> = Partial<CreateAnimDocumentRequestDto<T>>;

export const listAnimDocuments = <T>(kind: AnimDocumentKind, includeDoc = false) =>
  apiCall<AnimDocumentListResponseDto<T>>('GET', `/anim/${kind}${includeDoc ? '?include_doc=true' : ''}`);
export const getAnimDocument = <T>(kind: AnimDocumentKind, id: string) => apiCall<AnimDocumentDto<T>>('GET', `/anim/${kind}/${id}`);
export const createAnimDocument = <T>(kind: AnimDocumentKind, dto: CreateAnimDocumentRequestDto<T>) => apiCall<AnimDocumentDto<T>>('POST', `/anim/${kind}`, dto);
export const updateAnimDocument = <T>(kind: AnimDocumentKind, id: string, dto: UpdateAnimDocumentRequestDto<T>) =>
  apiCall<AnimDocumentDto<T>>('PATCH', `/anim/${kind}/${id}`, dto);
export const deleteAnimDocument = (kind: AnimDocumentKind, id: string) => apiCall<{ id: string; deleted: true }>('DELETE', `/anim/${kind}/${id}`);

// ── LLM ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type AnimLlmRoleName = 'director' | 'script' | 'character' | 'motion' | 'environment';

export interface AnimLlmRequestDto {
  role: AnimLlmRoleName;
  task?: string;
  episode_id?: string;
  model?: string;
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  response_format?: Record<string, unknown>;
  max_tokens?: number;
  temperature?: number;
}
export interface AnimLlmResponseDto {
  log_id: string;
  model: string;
  content: string;
  finish_reason: string | null;
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}
export interface AnimLlmModelDto { id: string; is_default: boolean; available: boolean; json_mode?: 'json_schema' | 'json_object' | 'none' }
export interface AnimLlmModelsResponseDto { data: AnimLlmModelDto[]; roles: { role: AnimLlmRoleName; model: string | null }[] }
export interface AnimUsageResponseDto { day: string; data: { unit: 'llm_tokens' | 'voice_seconds'; used: number; limit: number }[] }

export const animLlm = (dto: AnimLlmRequestDto) => apiCall<AnimLlmResponseDto>('POST', '/anim/llm', dto);
export const animLlmModels = () => apiCall<AnimLlmModelsResponseDto>('GET', '/anim/llm/models');
export const animUsage = () => apiCall<AnimUsageResponseDto>('GET', '/anim/usage');

// ── Suara ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface TakeUploadResponseDto { file_id: string; upload_url: string; method: 'PUT'; headers: Record<string, string>; expires_in: number }
export interface ConvertVoiceRequestDto { take_file_id: string; model: string; voice?: string; voice_id?: string }
export interface SpeechRequestDto { text: string; model: string; voice?: string; speed?: number; instructions?: string }
export interface VoiceAudioResponseDto { file_id: string; duration_ms: number; hash: string; model: string; voice: string; cached: boolean }
export interface TranscribeRequestDto { file_id: string; language?: string; model?: string }
export interface TranscriptResponseDto {
  text: string;
  language?: string;
  duration?: number;
  /** Detik. */
  words: { word: string; start: number; end: number }[];
  segments: { id: number; start: number; end: number; text: string }[];
  model: string;
}
export interface LibraryVoiceDto { name: string; label: string; model: string; source: 'default' | 'org' | 'app'; is_default: boolean }
export interface OwnVoiceDto { id: string; name: string; model: string; duration_ms: number; consent_at: string; created_at: string }
export interface VoiceListResponseDto { library: LibraryVoiceDto[]; own: OwnVoiceDto[]; own_limit: number }
export interface CreateOwnVoiceRequestDto { take_file_id: string; name: string; model: string; consent: true }

export const createTake = (sizeBytes: number) => apiCall<TakeUploadResponseDto>('POST', '/anim/voice/takes', { size_bytes: sizeBytes });
export const convertVoice = (dto: ConvertVoiceRequestDto) => apiCall<VoiceAudioResponseDto>('POST', '/anim/voice/convert', dto);
export const synthesizeSpeech = (dto: SpeechRequestDto) => apiCall<VoiceAudioResponseDto>('POST', '/anim/voice/speech', dto);
export const transcribe = (dto: TranscribeRequestDto) => apiCall<TranscriptResponseDto>('POST', '/anim/voice/transcribe', dto);
export const listVoices = () => apiCall<VoiceListResponseDto>('GET', '/anim/voice/voices');
export const createOwnVoice = (dto: CreateOwnVoiceRequestDto) => apiCall<OwnVoiceDto>('POST', '/anim/voice/voices', dto);
export const deleteOwnVoice = (id: string) => apiCall<{ id: string; deleted: true }>('DELETE', `/anim/voice/voices/${id}`);
export const audioAccessUrl = (fileId: string) => apiCall<{ url: string; expires_in: number }>('GET', `/anim/voice/audio/${encodeURIComponent(fileId)}/url`);

/** Unggah WAV rekaman langsung ke storage (presigned PUT) → file_id take. */
export async function uploadTake(wav: ArrayBuffer): Promise<string> {
  const up = await createTake(wav.byteLength);
  const res = await fetch(up.upload_url, { method: up.method, headers: { 'Content-Type': 'audio/wav', ...up.headers }, body: wav });
  if (!res.ok) throw new Error(`Unggah rekaman gagal (${res.status})`);
  return up.file_id;
}
