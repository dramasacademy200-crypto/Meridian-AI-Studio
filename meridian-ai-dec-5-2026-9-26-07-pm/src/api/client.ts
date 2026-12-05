let memoryToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memoryToken = token;
}

export function getMemorySessionToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  payload: Record<string, unknown>;

  constructor(message: string, status: number, payload: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'MeridianSPA');

  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown> & {
      error?: string;
      message?: string;
    };
    throw new ApiError(errObj.error || errObj.message || `Request failed (${res.status})`, res.status, errObj);
  }

  return data as T;
}
