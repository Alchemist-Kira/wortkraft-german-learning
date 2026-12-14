import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleWordLookupRequest } from './_lib/wordLookup.js';

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  cacheControl: string,
): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.end(JSON.stringify(body));
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method && req.method !== 'GET') {
    sendJson(
      res,
      405,
      {
        error: 'Method not allowed. Use GET.',
        code: 'LOOKUP_FAILED',
      },
      'no-store',
    );
    return;
  }

  let wordParam: string | null = null;
  let modeParam: string | null = null;
  try {
    const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
    wordParam = parsedUrl.searchParams.get('word');
    modeParam = parsedUrl.searchParams.get('mode');
  } catch {
    wordParam = null;
    modeParam = null;
  }

  try {
    const result = await handleWordLookupRequest(wordParam, modeParam, {
      includeUserAgent: true,
    });
    if (result.ok) {
      sendJson(
        res,
        200,
        result.data,
        'public, max-age=300, s-maxage=900',
      );
      return;
    }

    sendJson(res, result.status, result.error, 'no-store');
  } catch {
    sendJson(
      res,
      502,
      {
        error: 'Unexpected error while looking up word meaning.',
        code: 'LOOKUP_FAILED',
      },
      'no-store',
    );
  }
}
