import type { TranscriptErrorCode } from '../types/youtube';

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const TOKEN_LIKE_REGEX = /^[A-Za-z0-9_-]+$/;

export const ALLOWED_YOUTUBE_HOSTS = new Set<string>([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
]);

export interface ParsedYouTubeUrl {
  ok: true;
  videoId: string;
  startSeconds?: number;
  canonicalUrl: string;
}

export interface YouTubeUrlParseError {
  ok: false;
  code: Extract<TranscriptErrorCode, 'EMPTY_URL' | 'INVALID_YOUTUBE_URL' | 'INVALID_VIDEO_ID'>;
  error: string;
}

export type YouTubeUrlResult = ParsedYouTubeUrl | YouTubeUrlParseError;

/**
 * Parses YouTube timestamp query/hash values such as:
 * "95", "95s", "1m35s", "1h2m3s", "2m", "1h30s".
 */
export function parseYouTubeTimestamp(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const value = raw.trim().toLowerCase();
  if (!value) return undefined;

  if (/^\d+(?:\.\d+)?s?$/.test(value)) {
    const seconds = Math.floor(Number.parseFloat(value));
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
  }

  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s?)?$/.exec(value);
  if (!match) return undefined;

  const [, hoursStr, minutesStr, secondsStr] = match;
  if (!hoursStr && !minutesStr && !secondsStr) return undefined;

  const hours = hoursStr ? Number.parseInt(hoursStr, 10) : 0;
  const minutes = minutesStr ? Number.parseInt(minutesStr, 10) : 0;
  const seconds = secondsStr ? Math.floor(Number.parseFloat(secondsStr)) : 0;

  const total = hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(total) && total >= 0 ? total : undefined;
}

function extractTimestampFromUrl(url: URL): number | undefined {
  const fromQuery =
    parseYouTubeTimestamp(url.searchParams.get('t')) ??
    parseYouTubeTimestamp(url.searchParams.get('start'));
  if (fromQuery !== undefined) return fromQuery;

  if (url.hash && url.hash.length > 1) {
    const rawHash = url.hash.slice(1);
    const hashParams = new URLSearchParams(rawHash);
    const fromHashParam =
      parseYouTubeTimestamp(hashParams.get('t')) ??
      parseYouTubeTimestamp(hashParams.get('start'));
    if (fromHashParam !== undefined) return fromHashParam;

    if (rawHash.startsWith('t=')) {
      return parseYouTubeTimestamp(rawHash.slice(2));
    }
  }

  return undefined;
}

function buildCanonicalUrl(videoId: string, startSeconds?: number): string {
  const base = `https://www.youtube.com/watch?v=${videoId}`;
  return startSeconds !== undefined && startSeconds > 0
    ? `${base}&t=${startSeconds}s`
    : base;
}

export function isValidYouTubeVideoId(id: string | null | undefined): id is string {
  return typeof id === 'string' && VIDEO_ID_REGEX.test(id);
}

/**
 * Parses a YouTube URL (standard watch, youtu.be, shorts, embed, live, scheme-less)
 * or raw 11-character YouTube video ID.
 */
export function parseYouTubeUrl(input: string): YouTubeUrlResult {
  const trimmed = typeof input === 'string' ? input.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      code: 'EMPTY_URL',
      error: 'Please paste a YouTube URL or 11-character video ID.',
    };
  }

  // Raw ID or malformed standalone ID token (no URL punctuation)
  if (VIDEO_ID_REGEX.test(trimmed)) {
    return {
      ok: true,
      videoId: trimmed,
      canonicalUrl: buildCanonicalUrl(trimmed),
    };
  }

  if (TOKEN_LIKE_REGEX.test(trimmed)) {
    return {
      ok: false,
      code: 'INVALID_VIDEO_ID',
      error: 'Invalid YouTube video ID. Expected 11 characters.',
    };
  }

  // Reject clearly non-HTTP schemes (e.g., javascript:, ftp:, data:)
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  let normalizedUrl = trimmed;
  if (trimmed.startsWith('//')) {
    normalizedUrl = `https:${trimmed}`;
  } else if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return {
        ok: false,
        code: 'INVALID_YOUTUBE_URL',
        error: 'Please enter a valid http(s) YouTube URL.',
      };
    }
  } else {
    normalizedUrl = `https://${trimmed}`;
  }

  let url: URL;
  try {
    url = new URL(normalizedUrl);
  } catch {
    return {
      ok: false,
      code: 'INVALID_YOUTUBE_URL',
      error: 'Could not parse that YouTube URL.',
    };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      ok: false,
      code: 'INVALID_YOUTUBE_URL',
      error: 'Please enter a valid http(s) YouTube URL.',
    };
  }

  const host = url.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      ok: false,
      code: 'INVALID_YOUTUBE_URL',
      error: 'Only official YouTube links (youtube.com or youtu.be) are supported.',
    };
  }

  const segments = url.pathname.split('/').filter(Boolean);
  let rawId: string | null = null;

  if (host === 'youtu.be') {
    rawId = segments[0] ?? null;
  } else {
    const first = segments[0]?.toLowerCase() ?? '';
    if (first === 'watch' || first === '') {
      rawId = url.searchParams.get('v');
      if (!rawId && first === 'watch' && segments[1]) {
        rawId = segments[1];
      }
    } else if (first === 'shorts' || first === 'embed' || first === 'live' || first === 'v') {
      rawId = segments[1] ?? null;
    } else if (url.searchParams.has('v')) {
      rawId = url.searchParams.get('v');
    } else {
      return {
        ok: false,
        code: 'INVALID_VIDEO_ID',
        error: 'Could not find a YouTube video ID in this URL.',
      };
    }
  }

  if (!rawId || !VIDEO_ID_REGEX.test(rawId)) {
    return {
      ok: false,
      code: 'INVALID_VIDEO_ID',
      error: 'Could not find a valid 11-character YouTube video ID.',
    };
  }

  const startSeconds = extractTimestampFromUrl(url);
  return {
    ok: true,
    videoId: rawId,
    ...(startSeconds !== undefined ? { startSeconds } : {}),
    canonicalUrl: buildCanonicalUrl(rawId, startSeconds),
  };
}
