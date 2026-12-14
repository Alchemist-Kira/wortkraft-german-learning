import {
  alignEnglishCues,
  parseEnglishCues,
  parseYouTubeCaptions,
} from '../../src/lib/youtubeTiming.js';
import { parseYouTubeUrl } from '../../src/lib/youtubeUrl.js';
import type {
  ApiErrorResponse,
  TranscriptPayload,
} from '../../src/types/youtube';

const MAX_CACHE_ENTRIES = 50;
const CACHE_TTL_MS = 15 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 7000;

const WATCH_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
const IOS_USER_AGENT =
  'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_1 like Mac OS X)';
const ANDROID_USER_AGENT =
  'com.google.android.youtube/20.10.38 (Linux; U; Android 14; en_US; Pixel 8) gzip';

interface CaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
  name?: {
    simpleText?: string;
    runs?: Array<{ text?: string }>;
  };
}

interface PlayerResponse {
  playabilityStatus?: {
    status?: string;
    reason?: string;
    messages?: string[];
  };
  videoDetails?: {
    videoId?: string;
    title?: string;
    author?: string;
    lengthSeconds?: string | number;
  };
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: CaptionTrack[];
    };
  };
}

interface CacheRecord {
  payload: TranscriptPayload;
  expiresAt: number;
}

export type TranscriptServiceResult =
  | { ok: true; status: 200; data: TranscriptPayload }
  | { ok: false; status: 400 | 404 | 502; error: ApiErrorResponse };

export interface TranscriptFetchOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  bypassCache?: boolean;
}

const transcriptCache = new Map<string, CacheRecord>();

export function clearTranscriptCache(): void {
  transcriptCache.clear();
}

function getCachedTranscript(videoId: string, nowMs: number): TranscriptPayload | null {
  const entry = transcriptCache.get(videoId);
  if (!entry) return null;

  if (entry.expiresAt <= nowMs) {
    transcriptCache.delete(videoId);
    return null;
  }

  // Refresh LRU order
  transcriptCache.delete(videoId);
  transcriptCache.set(videoId, entry);
  return entry.payload;
}

function setCachedTranscript(
  videoId: string,
  payload: TranscriptPayload,
  nowMs: number,
): void {
  if (transcriptCache.has(videoId)) {
    transcriptCache.delete(videoId);
  } else if (transcriptCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = transcriptCache.keys().next().value;
    if (oldestKey !== undefined) {
      transcriptCache.delete(oldestKey);
    }
  }

  transcriptCache.set(videoId, {
    payload,
    expiresAt: nowMs + CACHE_TTL_MS,
  });
}

function extractBalancedJson(source: string, marker: string): string | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;

  const braceStart = source.indexOf('{', idx + marker.length);
  if (braceStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = braceStart; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(braceStart, i + 1);
      }
    }
  }

  return null;
}

export function extractInnertubeApiKey(watchHtml: string): string | null {
  const match = /["']INNERTUBE_API_KEY["']\s*:\s*["']([^"']+)["']/.exec(watchHtml);
  return match?.[1] ?? null;
}

export function extractWatchPlayerResponse(watchHtml: string): PlayerResponse | null {
  const markers = [
    'var ytInitialPlayerResponse =',
    'ytInitialPlayerResponse =',
    '"ytInitialPlayerResponse":',
  ];

  for (const marker of markers) {
    const jsonText = extractBalancedJson(watchHtml, marker);
    if (!jsonText) continue;
    try {
      return JSON.parse(jsonText) as PlayerResponse;
    } catch {
      // Try next marker
    }
  }

  return null;
}

function isBotOrLoginBlock(status: string | undefined, reason: string | undefined): boolean {
  const upperStatus = (status ?? '').toUpperCase();
  if (upperStatus === 'LOGIN_REQUIRED') return true;

  const lowerReason = (reason ?? '').toLowerCase();
  if (
    lowerReason.includes('sign in') ||
    lowerReason.includes('not a bot') ||
    lowerReason.includes('confirm you') ||
    lowerReason.includes('anmelden') ||
    lowerReason.includes('kein bot') ||
    lowerReason.includes('unusual traffic') ||
    lowerReason.includes('consent') ||
    lowerReason.includes('rate limit')
  ) {
    return true;
  }

  return false;
}

function classifyPlayabilityFailure(
  player: PlayerResponse | null,
): { status: 404 | 502; error: ApiErrorResponse } {
  const playStatus = player?.playabilityStatus?.status;
  const reason =
    player?.playabilityStatus?.reason ??
    player?.playabilityStatus?.messages?.join(' ') ??
    '';

  if (isBotOrLoginBlock(playStatus, reason)) {
    return {
      status: 502,
      error: {
        error:
          'YouTube temporarily blocked caption retrieval for this video. Please retry shortly.',
        code: 'TRANSCRIPT_FETCH_FAILED',
      },
    };
  }

  const upperStatus = (playStatus ?? '').toUpperCase();
  if (upperStatus === 'ERROR' || upperStatus === 'UNPLAYABLE') {
    return {
      status: 404,
      error: {
        error: reason || 'This YouTube video is unavailable, private, or has been removed.',
        code: 'VIDEO_UNAVAILABLE',
      },
    };
  }

  return {
    status: 502,
    error: {
      error: 'Could not retrieve video metadata from YouTube.',
      code: 'TRANSCRIPT_FETCH_FAILED',
    },
  };
}

function rankGermanTrack(track: CaptionTrack): number {
  const lang = (track.languageCode ?? '').toLowerCase();
  const isAsr = track.kind === 'asr';
  const tierBase = isAsr ? 100 : 0;

  if (lang === 'de') return tierBase + 0;
  if (lang === 'de-de') return tierBase + 1;
  if (lang === 'de-at') return tierBase + 2;
  if (lang === 'de-ch') return tierBase + 3;
  if (lang.startsWith('de-')) return tierBase + 4;
  return 999;
}

function selectGermanTrack(tracks: CaptionTrack[]): CaptionTrack | null {
  const german = tracks.filter((t) => {
    const lang = (t.languageCode ?? '').toLowerCase();
    return Boolean(t.baseUrl) && (lang === 'de' || lang.startsWith('de-'));
  });
  if (german.length === 0) return null;

  german.sort((a, b) => rankGermanTrack(a) - rankGermanTrack(b));
  return german[0];
}

function selectEnglishTrack(tracks: CaptionTrack[]): CaptionTrack | null {
  const english = tracks.filter((t) => {
    const lang = (t.languageCode ?? '').toLowerCase();
    return Boolean(t.baseUrl) && (lang === 'en' || lang.startsWith('en-'));
  });
  if (english.length === 0) return null;

  english.sort((a, b) => {
    const aAsr = a.kind === 'asr' ? 10 : 0;
    const bAsr = b.kind === 'asr' ? 10 : 0;
    if (aAsr !== bAsr) return aAsr - bAsr;

    const order = (lang: string) => {
      if (lang === 'en') return 0;
      if (lang === 'en-us') return 1;
      if (lang === 'en-gb') return 2;
      return 3;
    };
    return (
      order((a.languageCode ?? '').toLowerCase()) -
      order((b.languageCode ?? '').toLowerCase())
    );
  });

  return english[0];
}

function collectAvailableLanguages(tracks: CaptionTrack[]): string[] {
  const seen = new Set<string>();
  const langs: string[] = [];
  for (const t of tracks) {
    const code = t.languageCode?.trim();
    if (code && !seen.has(code)) {
      seen.add(code);
      langs.push(code);
    }
  }
  return langs;
}

async function fetchInnertubePlayer(
  fetchImpl: typeof fetch,
  apiKey: string,
  videoId: string,
  client: 'IOS' | 'ANDROID',
): Promise<PlayerResponse | null> {
  const clientPayload =
    client === 'IOS'
      ? {
          clientName: 'IOS',
          clientVersion: '20.10.4',
          deviceMake: 'Apple',
          deviceModel: 'iPhone16,2',
          hl: 'de',
          gl: 'DE',
        }
      : {
          clientName: 'ANDROID',
          clientVersion: '20.10.38',
          androidSdkVersion: 34,
          hl: 'de',
          gl: 'DE',
        };

  const res = await fetchImpl(
    `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
        'User-Agent': client === 'IOS' ? IOS_USER_AGENT : ANDROID_USER_AGENT,
      },
      body: JSON.stringify({
        context: {
          client: clientPayload,
        },
        videoId,
        racyCheckOk: true,
        contentCheckOk: true,
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    },
  );

  if (!res.ok) return null;
  const text = await res.text();
  if (!text.trim()) return null;

  try {
    return JSON.parse(text) as PlayerResponse;
  } catch {
    return null;
  }
}

async function fetchCaptionPayloadText(
  fetchImpl: typeof fetch,
  baseUrl: string,
  userAgent: string,
): Promise<{ rawText: string; isJson3: boolean } | null> {
  const attempts: Array<{ fmt: 'json3' | 'srv3' | 'default'; isJson3: boolean }> = [
    { fmt: 'json3', isJson3: true },
    { fmt: 'srv3', isJson3: false },
    { fmt: 'default', isJson3: false },
  ];

  for (const attempt of attempts) {
    let targetUrl: string;
    try {
      const parsed = new URL(baseUrl);
      if (attempt.fmt === 'default') {
        parsed.searchParams.delete('fmt');
      } else {
        parsed.searchParams.set('fmt', attempt.fmt);
      }
      targetUrl = parsed.toString();
    } catch {
      continue;
    }

    try {
      const res = await fetchImpl(targetUrl, {
        headers: {
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
          'User-Agent': userAgent,
        },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });

      if (!res.ok) continue;
      const text = await res.text();
      if (text.trim().length === 0) continue;

      if (attempt.isJson3) {
        try {
          const parsed = JSON.parse(text) as { events?: unknown[] };
          if (!parsed || !Array.isArray(parsed.events) || parsed.events.length === 0) {
            continue;
          }
        } catch {
          continue;
        }
      }

      return { rawText: text, isJson3: attempt.isJson3 };
    } catch {
      // Try next format
    }
  }

  return null;
}

export async function handleYouTubeTranscriptRequest(
  rawVideoParam: string | null | undefined,
  options: TranscriptFetchOptions = {},
): Promise<TranscriptServiceResult> {
  const parsedInput = parseYouTubeUrl(rawVideoParam ?? '');
  if (!parsedInput.ok) {
    return {
      ok: false,
      status: 400,
      error: {
        error: parsedInput.error,
        code: 'INVALID_VIDEO_ID',
      },
    };
  }

  const videoId = parsedInput.videoId;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const nowFn = options.now ?? (() => Date.now());
  const nowMs = nowFn();

  if (!options.bypassCache) {
    const cached = getCachedTranscript(videoId, nowMs);
    if (cached) {
      return { ok: true, status: 200, data: cached };
    }
  }

  let watchHtml = '';
  try {
    const watchRes = await fetchImpl(
      `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=de`,
      {
        headers: {
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
          'User-Agent': WATCH_USER_AGENT,
        },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      },
    );

    if (watchRes.ok) {
      watchHtml = await watchRes.text();
    } else if (watchRes.status === 404) {
      return {
        ok: false,
        status: 404,
        error: {
          error: 'This YouTube video could not be found.',
          code: 'VIDEO_UNAVAILABLE',
        },
      };
    } else {
      return {
        ok: false,
        status: 502,
        error: {
          error: `YouTube returned status ${watchRes.status} while loading video metadata.`,
          code: 'TRANSCRIPT_FETCH_FAILED',
        },
      };
    }
  } catch {
    return {
      ok: false,
      status: 502,
      error: {
        error: 'Failed to reach YouTube while fetching video metadata.',
        code: 'TRANSCRIPT_FETCH_FAILED',
      },
    };
  }

  const apiKey = extractInnertubeApiKey(watchHtml);
  const watchPlayer = extractWatchPlayerResponse(watchHtml);

  const candidates: Array<{
    client: 'IOS' | 'ANDROID' | 'WEB';
    player: PlayerResponse;
    userAgent: string;
  }> = [];

  if (apiKey) {
    try {
      const iosPlayer = await fetchInnertubePlayer(fetchImpl, apiKey, videoId, 'IOS');
      if (iosPlayer) {
        candidates.push({ client: 'IOS', player: iosPlayer, userAgent: IOS_USER_AGENT });
      }
    } catch {
      // Fall through to ANDROID / watchPlayer
    }

    const firstPlayable = candidates[0]?.player;
    const firstTracks =
      firstPlayable?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    const firstStatus = (firstPlayable?.playabilityStatus?.status ?? '').toUpperCase();

    if (!firstPlayable || firstStatus !== 'OK' || firstTracks.length === 0) {
      try {
        const androidPlayer = await fetchInnertubePlayer(
          fetchImpl,
          apiKey,
          videoId,
          'ANDROID',
        );
        if (androidPlayer) {
          candidates.push({
            client: 'ANDROID',
            player: androidPlayer,
            userAgent: ANDROID_USER_AGENT,
          });
        }
      } catch {
        // Fall through
      }
    }
  }

  if (watchPlayer) {
    candidates.push({ client: 'WEB', player: watchPlayer, userAgent: WATCH_USER_AGENT });
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      status: 502,
      error: {
        error: 'Could not extract YouTube player configuration for this video.',
        code: 'TRANSCRIPT_FETCH_FAILED',
      },
    };
  }

  let sawPlayable = false;
  let lastNonPlayable: PlayerResponse | null = null;
  let availableLanguages: string[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const status = (candidate.player.playabilityStatus?.status ?? '').toUpperCase();
    const tracks =
      candidate.player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];

    if ((status && status !== 'OK') || (!status && tracks.length === 0)) {
      lastNonPlayable = candidate.player;
      continue;
    }

    sawPlayable = true;
    if (tracks.length > 0 && availableLanguages.length === 0) {
      availableLanguages = collectAvailableLanguages(tracks);
    }

    const germanTrack = selectGermanTrack(tracks);
    if (!germanTrack || !germanTrack.baseUrl) {
      continue;
    }

    const germanCaption = await fetchCaptionPayloadText(
      fetchImpl,
      germanTrack.baseUrl,
      candidate.userAgent,
    );

    if (!germanCaption) {
      // If IOS yielded an unfetchable/empty track, try ANDROID if not yet fetched
      if (candidate.client === 'IOS' && apiKey) {
        const alreadyHasAndroid = candidates.some((c) => c.client === 'ANDROID');
        if (!alreadyHasAndroid) {
          try {
            const androidPlayer = await fetchInnertubePlayer(
              fetchImpl,
              apiKey,
              videoId,
              'ANDROID',
            );
            if (androidPlayer) {
              candidates.push({
                client: 'ANDROID',
                player: androidPlayer,
                userAgent: ANDROID_USER_AGENT,
              });
            }
          } catch {
            // Ignore and continue
          }
        }
      }
      continue;
    }

    const englishTrack = selectEnglishTrack(tracks);
    let englishRaw: string | undefined;
    if (englishTrack?.baseUrl) {
      const enCaption = await fetchCaptionPayloadText(
        fetchImpl,
        englishTrack.baseUrl,
        candidate.userAgent,
      );
      if (enCaption) {
        englishRaw = enCaption.rawText;
      }
    }

    const isAutoGenerated = germanTrack.kind === 'asr';
    const parsedTiming = parseYouTubeCaptions(germanCaption.rawText, {
      isAutoGenerated,
    });

    if (parsedTiming.segments.length === 0 || parsedTiming.flatWords.length === 0) {
      continue;
    }

    let finalSegments = parsedTiming.segments;
    if (englishRaw) {
      try {
        const englishCues = parseEnglishCues(englishRaw);
        if (englishCues.length > 0) {
          finalSegments = alignEnglishCues(finalSegments, englishCues);
        }
      } catch {
        // Non-fatal: optional English cue parsing must never fail German transcript
      }
    }

    const details =
      candidate.player.videoDetails ?? watchPlayer?.videoDetails ?? {};
    const durationParsed = Number.parseInt(
      String(details.lengthSeconds ?? '0'),
      10,
    );

    const payload: TranscriptPayload = {
      videoId,
      title: details.title?.trim() || `YouTube Video (${videoId})`,
      author: details.author?.trim() || 'YouTube',
      durationSeconds: Number.isFinite(durationParsed) && durationParsed > 0 ? durationParsed : 0,
      languageCode: germanTrack.languageCode || 'de',
      isAutoGenerated,
      timingSource: parsedTiming.timingSource,
      hasEnglishTrack: finalSegments.some((s) => Boolean(s.englishText)),
      segments: finalSegments,
      flatWords: parsedTiming.flatWords,
    };

    setCachedTranscript(videoId, payload, nowMs);
    return {
      ok: true,
      status: 200,
      data: payload,
    };
  }

  if (sawPlayable) {
    if (availableLanguages.length === 0) {
      // Check if any candidate had tracks or if video simply has no German captions
      return {
        ok: false,
        status: 404,
        error: {
          error: 'No German captions are available for this video.',
          code: 'NO_GERMAN_CAPTIONS',
          availableLanguages: [],
        },
      };
    }

    const hadAnyGerman = candidates.some((c) =>
      selectGermanTrack(c.player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []),
    );
    if (hadAnyGerman) {
      return {
        ok: false,
        status: 502,
        error: {
          error: 'German caption tracks were listed, but downloading their content failed.',
          code: 'TRANSCRIPT_FETCH_FAILED',
        },
      };
    }

    return {
      ok: false,
      status: 404,
      error: {
        error: 'No German captions are available for this video.',
        code: 'NO_GERMAN_CAPTIONS',
        availableLanguages,
      },
    };
  }

  const supadataKey =
    typeof process !== 'undefined' ? process.env?.SUPADATA_API_KEY?.trim() : '';
  if (supadataKey) {
    const supadataResult = await fetchSupadataTranscript(
      videoId,
      supadataKey,
      fetchImpl,
      UPSTREAM_TIMEOUT_MS,
    );
    if (supadataResult) {
      if (supadataResult.ok) {
        setCachedTranscript(videoId, supadataResult.data, nowMs);
      }
      return supadataResult;
    }
  }

  const classified = classifyPlayabilityFailure(lastNonPlayable);
  return {
    ok: false,
    status: classified.status,
    error: classified.error,
  };
}

interface SupadataChunk {
  text?: string;
  offset?: number;
  duration?: number;
}

interface SupadataResponse {
  lang?: string;
  availableLangs?: string[];
  content?: SupadataChunk[] | string;
}

async function fetchOEmbedMeta(
  videoId: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ title?: string; author?: string }> {
  try {
    const res = await fetchImpl(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(Math.min(timeoutMs, 3500)),
      },
    );
    if (!res.ok) return {};
    const data = (await res.json()) as { title?: string; author_name?: string };
    return {
      title: typeof data.title === 'string' ? data.title.trim() : undefined,
      author: typeof data.author_name === 'string' ? data.author_name.trim() : undefined,
    };
  } catch {
    return {};
  }
}

async function fetchSupadataTranscript(
  videoId: string,
  apiKey: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<TranscriptServiceResult | null> {
  const url = `https://api.supadata.ai/v1/youtube/transcript?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`,
  )}&lang=de`;

  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return null;
  }

  if (res.status === 404) {
    return {
      ok: false,
      status: 404,
      error: {
        error: 'No German captions are available for this video.',
        code: 'NO_GERMAN_CAPTIONS',
        availableLanguages: [],
      },
    };
  }

  if (!res.ok) {
    return null;
  }

  let data: SupadataResponse;
  try {
    data = (await res.json()) as SupadataResponse;
  } catch {
    return null;
  }

  const lang = (data.lang || '').toLowerCase();
  const availableLangs = Array.isArray(data.availableLangs) ? data.availableLangs : [];
  if (lang && !lang.startsWith('de')) {
    return {
      ok: false,
      status: 404,
      error: {
        error: 'No German captions are available for this video.',
        code: 'NO_GERMAN_CAPTIONS',
        availableLanguages: availableLangs,
      },
    };
  }

  if (!Array.isArray(data.content) || data.content.length === 0) {
    return null;
  }

  const events = data.content
    .filter((c) => typeof c.text === 'string' && c.text.trim().length > 0)
    .map((c) => ({
      tStartMs: Math.max(0, Math.round(Number(c.offset ?? 0))),
      dDurationMs: Math.max(200, Math.round(Number(c.duration ?? 2000))),
      segs: [{ utf8: c.text ?? '' }],
    }));

  if (events.length === 0) return null;

  const parsedTiming = parseYouTubeCaptions(JSON.stringify({ events }), {
    isAutoGenerated: true,
  });
  if (parsedTiming.segments.length === 0 || parsedTiming.flatWords.length === 0) {
    return null;
  }

  const meta = await fetchOEmbedMeta(videoId, fetchImpl, timeoutMs);
  const lastSeg = parsedTiming.segments[parsedTiming.segments.length - 1];
  const durationSeconds = lastSeg ? Math.ceil(lastSeg.endMs / 1000) : 0;

  return {
    ok: true,
    status: 200,
    data: {
      videoId,
      title: meta.title || `YouTube Video (${videoId})`,
      author: meta.author || 'YouTube',
      durationSeconds,
      languageCode: data.lang || 'de',
      isAutoGenerated: true,
      timingSource: parsedTiming.timingSource,
      hasEnglishTrack: false,
      segments: parsedTiming.segments,
      flatWords: parsedTiming.flatWords,
    },
  };
}
