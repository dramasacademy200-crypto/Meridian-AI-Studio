import { getMemorySessionToken } from '../api/client';

export interface DownloadProgress {
  loaded: number;
  total: number | null;
  percent: number | null;
}

export function formatAudioClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const totalSec = Math.floor(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const rem = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function extensionFromMimeType(mimeType?: string | null): string | null {
  if (!mimeType) return null;
  const clean = mimeType.toLowerCase().split(';')[0].trim();
  switch (clean) {
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'mp3';
    case 'audio/wav':
    case 'audio/x-wav':
    case 'audio/wave':
      return 'wav';
    case 'audio/ogg':
    case 'audio/opus':
      return mimeType.toLowerCase().includes('opus') ? 'opus' : 'ogg';
    case 'audio/aac':
      return 'aac';
    case 'audio/flac':
    case 'audio/x-flac':
      return 'flac';
    case 'audio/mp4':
    case 'audio/x-m4a':
      return 'm4a';
    case 'audio/webm':
      return 'webm';
    default:
      return null;
  }
}

export function buildMeaningfulAudioFilename(params: {
  filename?: string | null;
  title?: string | null;
  voiceName?: string | null;
  provider?: string | null;
  mimeType?: string | null;
}): string {
  const mimeExt = extensionFromMimeType(params.mimeType);
  const existingExt = params.filename?.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase() || null;
  const ext = mimeExt || existingExt || 'wav';

  const baseParts = [params.title, params.voiceName]
    .map((p) => (p || '').trim())
    .filter(Boolean);

  const rawStem = baseParts.length > 0 ? baseParts.join(' ') : params.filename || 'meridian_audio';
  const cleanStem = rawStem
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);

  return `${cleanStem || 'meridian_audio'}.${ext}`;
}

export function isSameOriginApiUrl(rawUrl: string): boolean {
  if (rawUrl.startsWith('/api/')) return true;
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

function parseFilenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      // ignore
    }
  }
  const basicMatch = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  return basicMatch?.[1]?.trim() || null;
}

export async function fetchAudioBlobWithProgress(
  url: string,
  options?: {
    signal?: AbortSignal;
    forceDownloadParam?: boolean;
    requestedFilename?: string;
    onProgress?: (progress: DownloadProgress) => void;
  }
): Promise<{ blob: Blob; contentType: string; serverFilename: string | null }> {
  const sameOriginApi = isSameOriginApiUrl(url);
  let targetUrl = url;

  if (sameOriginApi && options?.forceDownloadParam) {
    const u = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    u.searchParams.set('download', '1');
    if (options.requestedFilename) {
      u.searchParams.set('filename', options.requestedFilename);
    }
    targetUrl = `${u.pathname}${u.search}`;
  }

  const headers = new Headers();
  if (sameOriginApi) {
    const token = getMemorySessionToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    headers.set('X-Requested-With', 'MeridianSPA');
  }

  const res = await fetch(targetUrl, {
    method: 'GET',
    headers,
    credentials: sameOriginApi ? 'include' : 'omit',
    signal: options?.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let parsedMsg = '';
    try {
      const parsed = JSON.parse(errText) as { error?: string; message?: string };
      parsedMsg = parsed.error || parsed.message || '';
    } catch {
      parsedMsg = errText.slice(0, 140);
    }
    throw new Error(parsedMsg || `Audio request failed (${res.status}).`);
  }

  const contentType = (res.headers.get('content-type') || 'audio/wav').split(';')[0].trim();
  if (contentType.includes('application/json') || contentType.includes('text/html')) {
    throw new Error('Server returned an unexpected response instead of audio data.');
  }

  const serverFilename = parseFilenameFromDisposition(res.headers.get('content-disposition'));
  const totalHeader = res.headers.get('content-length');
  const total = totalHeader && Number.isFinite(Number(totalHeader)) ? Number(totalHeader) : null;

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        loaded += value.byteLength;
        options?.onProgress?.({
          loaded,
          total,
          percent: total && total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null,
        });
      }
    }

    if (loaded === 0) {
      throw new Error('Downloaded audio file is empty (0 bytes).');
    }

    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return {
      blob: new Blob([merged], { type: contentType || 'audio/wav' }),
      contentType,
      serverFilename,
    };
  }

  const ab = await res.arrayBuffer();
  if (ab.byteLength === 0) {
    throw new Error('Downloaded audio file is empty (0 bytes).');
  }
  options?.onProgress?.({ loaded: ab.byteLength, total: ab.byteLength, percent: 100 });
  return {
    blob: new Blob([ab], { type: contentType || 'audio/wav' }),
    contentType,
    serverFilename,
  };
}

export async function downloadAudioFile(params: {
  url: string;
  filename?: string | null;
  title?: string | null;
  voiceName?: string | null;
  provider?: string | null;
  mimeType?: string | null;
  onProgress?: (progress: DownloadProgress) => void;
}): Promise<{ filename: string; bytes: number; mimeType: string }> {
  const desiredFilename = buildMeaningfulAudioFilename({
    filename: params.filename,
    title: params.title,
    voiceName: params.voiceName,
    provider: params.provider,
    mimeType: params.mimeType,
  });

  const { blob, contentType, serverFilename } = await fetchAudioBlobWithProgress(params.url, {
    forceDownloadParam: true,
    requestedFilename: desiredFilename,
    onProgress: params.onProgress,
  });

  const finalFilename = buildMeaningfulAudioFilename({
    filename: serverFilename || desiredFilename,
    title: params.title,
    voiceName: params.voiceName,
    provider: params.provider,
    mimeType: contentType || params.mimeType,
  });

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = finalFilename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1500);
  }

  return {
    filename: finalFilename,
    bytes: blob.size,
    mimeType: contentType,
  };
}
