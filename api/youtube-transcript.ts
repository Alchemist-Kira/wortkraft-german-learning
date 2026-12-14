import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleYouTubeTranscriptRequest } from './_lib/youtubeTranscript.js';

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
        code: 'TRANSCRIPT_FETCH_FAILED',
      },
      'no-store',
    );
    return;
  }

  let videoParam: string | null = null;
  try {
    const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
    videoParam = parsedUrl.searchParams.get('v');
  } catch {
    videoParam = null;
  }

  try {
    const result = await handleYouTubeTranscriptRequest(videoParam);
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
        error: 'Unexpected error while fetching YouTube transcript.',
        code: 'TRANSCRIPT_FETCH_FAILED',
      },
      'no-store',
    );
  }
}
