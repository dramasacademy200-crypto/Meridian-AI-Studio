import type { IncomingMessage, ServerResponse } from 'node:http';
import { getInitializedApp } from '../server/app';

export const config = {
  api: {
    bodyParser: false,
  },
};

export function normalizeVercelApiUrl(rawUrl?: string): string {
  const parsed = new URL(rawUrl || '/api', 'http://localhost');
  const vpath = parsed.searchParams.get('__vpath');
  parsed.searchParams.delete('__vpath');

  let pathname = parsed.pathname;
  if (vpath !== null) {
    const cleanPath = vpath.replace(/^\/+/, '');
    pathname = cleanPath ? `/api/${cleanPath}` : '/api';
  } else if (pathname === '/api/index') {
    pathname = '/api';
  }

  return `${pathname}${parsed.search}`;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    req.url = normalizeVercelApiUrl(req.url);

    // Guard against runtimes that pre-consume the request stream before Express runs
    const anyReq = req as IncomingMessage & { body?: unknown; _body?: boolean };
    if (anyReq.body !== undefined && req.readableEnded && anyReq._body === undefined) {
      anyReq._body = true;
    }

    const { app } = await getInitializedApp();
    app(req as never, res as never);
  } catch (err) {
    console.error('Vercel API handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Internal server error.',
        })
      );
    }
  }
}
