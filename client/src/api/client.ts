import type {
  AnalysisListItem,
  AnalysisRecord,
  ApiErrorBody,
  CreateAnalysisRequest,
  DocumentDetail,
  DocumentSummary,
  HealthResponse,
  UploadResponse,
} from '../../../shared/types';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const error = (value as { error: unknown }).error;
  return typeof error === 'object' && error !== null && 'message' in error && 'code' in error;
}

function isUploadResponse(value: unknown): value is UploadResponse {
  return typeof value === 'object' && value !== null && 'documents' in value && 'rejected' in value;
}

async function send(path: string, init: RequestInit = {}): Promise<{ status: number; body: unknown; ok: boolean; statusText: string }> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: { Accept: 'application/json', ...init.headers },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check that the API is running.');
  }
  if (response.status === 204) return { status: 204, body: null, ok: true, statusText: response.statusText };
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: response.status, body, ok: response.ok, statusText: response.statusText };
}

function toError(status: number, body: unknown, statusText: string): ApiError {
  if (isApiErrorBody(body)) return new ApiError(status, body.error.code, body.error.message, body.error.details);
  return new ApiError(status, `HTTP_${status}`, statusText || 'The request failed.');
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const { ok, status, body, statusText } = await send(path, init);
  if (!ok) throw toError(status, body, statusText);
  return body as T;
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),

  listDocuments: async (): Promise<DocumentSummary[]> =>
    (await request<{ documents: DocumentSummary[] }>('/api/documents')).documents,

  getDocument: async (id: string, signal?: AbortSignal): Promise<DocumentDetail> =>
    (await request<{ document: DocumentDetail }>(`/api/documents/${encodeURIComponent(id)}`, signal ? { signal } : {})).document,

  deleteDocument: (id: string) => request<void>(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /** A 422 with an UploadResponse body means "every file was rejected": returned, not thrown. */
  uploadDocuments: async (files: File[]): Promise<UploadResponse> => {
    const form = new FormData();
    for (const file of files) form.append('files', file, file.name);
    const { ok, status, body, statusText } = await send('/api/documents', { method: 'POST', body: form });
    if (ok || (status === 422 && isUploadResponse(body))) return body as UploadResponse;
    throw toError(status, body, statusText);
  },

  startAnalysis: async (payload: CreateAnalysisRequest): Promise<AnalysisRecord> =>
    (
      await request<{ analysis: AnalysisRecord }>('/api/analyses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    ).analysis,

  getAnalysis: async (id: string, signal?: AbortSignal): Promise<AnalysisRecord> =>
    (await request<{ analysis: AnalysisRecord }>(`/api/analyses/${encodeURIComponent(id)}`, signal ? { signal } : {})).analysis,

  listAnalyses: async (): Promise<AnalysisListItem[]> =>
    (await request<{ analyses: AnalysisListItem[] }>('/api/analyses')).analyses,
};

export function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}
