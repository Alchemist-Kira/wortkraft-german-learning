import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import wordLookupHandler from '../word-lookup';
import youtubeTranscriptHandler from '../youtube-transcript';

function attachApiRoutes(middlewares: Connect.Server): void {
  middlewares.use((req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
    const rawUrl = req.url ?? '';
    let pathname = '';
    try {
      pathname = new URL(rawUrl, 'http://localhost').pathname;
    } catch {
      next();
      return;
    }

    if (pathname === '/api/youtube-transcript') {
      void youtubeTranscriptHandler(req, res).catch((err: unknown) => {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Internal server error',
              code: 'TRANSCRIPT_FETCH_FAILED',
            }),
          );
        }
      });
      return;
    }

    if (pathname === '/api/word-lookup') {
      void wordLookupHandler(req, res).catch((err: unknown) => {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Internal server error',
              code: 'LOOKUP_FAILED',
            }),
          );
        }
      });
      return;
    }

    next();
  });
}

export function devApiPlugin(): Plugin {
  return {
    name: 'wortkraft-dev-api-middleware',
    configureServer(server) {
      attachApiRoutes(server.middlewares);
    },
    configurePreviewServer(server) {
      attachApiRoutes(server.middlewares);
    },
  };
}
