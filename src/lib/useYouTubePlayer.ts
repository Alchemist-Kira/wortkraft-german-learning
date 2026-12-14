import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { stopSpeaking } from './speech';

export type YouTubePlayerLifecycleState =
  | 'idle'
  | 'unstarted'
  | 'ended'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'cued';

interface YTPlayerVars {
  autoplay?: 0 | 1;
  controls?: 0 | 1;
  rel?: 0 | 1;
  modestbranding?: 0 | 1;
  playsinline?: 0 | 1;
  enablejsapi?: 0 | 1;
  cc_load_policy?: 0 | 1;
  iv_load_policy?: 1 | 3;
  start?: number;
  origin?: string;
}

interface YTPlayerEvent<T = unknown> {
  target: YTPlayerInstance;
  data: T;
}

interface YTPlayerOptions {
  videoId: string;
  width?: string | number;
  height?: string | number;
  playerVars?: YTPlayerVars;
  events?: {
    onReady?: (event: YTPlayerEvent<void>) => void;
    onStateChange?: (event: YTPlayerEvent<number>) => void;
    onPlaybackRateChange?: (event: YTPlayerEvent<number>) => void;
    onError?: (event: YTPlayerEvent<number>) => void;
  };
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getPlaybackRate: () => number;
  setPlaybackRate: (suggestedRate: number) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (element: HTMLElement | string, options: YTPlayerOptions) => YTPlayerInstance;
  PlayerState?: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YT_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';
const API_LOAD_TIMEOUT_MS = 12000;
const SEEK_COOLDOWN_MS = 350;

let apiLoadPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('YouTube player requires a browser environment.'));
  }

  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }

  if (apiLoadPromise) {
    return apiLoadPromise;
  }

  apiLoadPromise = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;
    let timeoutId: number | null = null;

    const cleanup = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      apiLoadPromise = null;
      reject(new Error(message));
    };

    const succeed = () => {
      if (settled) return;
      if (window.YT && typeof window.YT.Player === 'function') {
        settled = true;
        cleanup();
        resolve(window.YT);
      }
    };

    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousReady === 'function') {
        try {
          previousReady();
        } catch {
          // Ignore errors from pre-existing third-party callbacks
        }
      }
      succeed();
    };

    let injectedScript: HTMLScriptElement | null = null;
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src^="${YT_IFRAME_API_SRC}"]`,
    );

    timeoutId = window.setTimeout(() => {
      if (injectedScript && (!window.YT || typeof window.YT.Player !== 'function')) {
        injectedScript.remove();
      }
      fail('YouTube player timed out while loading. Check your connection or ad blocker and retry.');
    }, API_LOAD_TIMEOUT_MS);

    if (existingScript) {
      if (window.YT && typeof window.YT.Player === 'function') {
        succeed();
        return;
      }
      existingScript.addEventListener(
        'error',
        () => {
          existingScript.remove();
          fail('Failed to load the YouTube player script.');
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    injectedScript = script;
    script.src = YT_IFRAME_API_SRC;
    script.async = true;
    script.onerror = () => {
      script.remove();
      fail('Failed to load the YouTube player script. Check your connection or ad blocker.');
    };
    document.head.appendChild(script);
  });

  return apiLoadPromise;
}

function mapYouTubeErrorCode(code: number): string {
  switch (code) {
    case 2:
      return 'YouTube rejected this video ID or playback parameter.';
    case 5:
      return 'The YouTube HTML5 player encountered a playback error in this browser.';
    case 100:
      return 'This YouTube video is unavailable, private, or has been removed.';
    case 101:
    case 150:
      return 'The video owner has disabled embedded playback on external sites. Open it directly on YouTube or choose another video.';
    default:
      return 'YouTube player could not play this video.';
  }
}

function mapPlayerState(code: number): YouTubePlayerLifecycleState {
  switch (code) {
    case -1:
      return 'unstarted';
    case 0:
      return 'ended';
    case 1:
      return 'playing';
    case 2:
      return 'paused';
    case 3:
      return 'buffering';
    case 5:
      return 'cued';
    default:
      return 'idle';
  }
}

export interface UseYouTubePlayerOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  videoId: string | null;
  startSeconds?: number;
  initialPlaybackRate?: number;
  onPlaybackStart?: () => void;
  onRateChange?: (rate: number) => void;
}

export interface SeekOptions {
  autoPlay?: boolean;
}

export interface UseYouTubePlayerResult {
  playerState: YouTubePlayerLifecycleState;
  isPlaying: boolean;
  playerReady: boolean;
  error: string | null;
  currentTimeMs: number;
  durationMs: number;
  playbackRate: number;
  lastSeekPerfRef: React.RefObject<number>;
  seekToMs: (ms: number, options?: SeekOptions) => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  setPlaybackRate: (rate: number) => void;
  playSegment: (startMs: number, endMs?: number) => void;
  clearSegmentStop: () => void;
}

export function useYouTubePlayer({
  containerRef,
  videoId,
  startSeconds,
  initialPlaybackRate = 1.0,
  onPlaybackStart,
  onRateChange,
}: UseYouTubePlayerOptions): UseYouTubePlayerResult {
  const [playerState, setPlayerState] = useState<YouTubePlayerLifecycleState>('idle');
  const [playerReady, setPlayerReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTimeMs, setCurrentTimeMs] = useState(() =>
    startSeconds && startSeconds > 0 ? Math.round(startSeconds * 1000) : 0,
  );
  const [durationMs, setDurationMs] = useState(0);
  const [playbackRate, setPlaybackRateState] = useState(initialPlaybackRate);

  const playerRef = useRef<YTPlayerInstance | null>(null);
  const playerReadyRef = useRef(false);
  const playerStateRef = useRef<YouTubePlayerLifecycleState>('idle');
  const playbackRateRef = useRef(initialPlaybackRate);
  const startSecondsRef = useRef(startSeconds);
  startSecondsRef.current = startSeconds;
  const rafIdRef = useRef<number | null>(null);
  const lastSampleMsRef = useRef(
    startSeconds && startSeconds > 0 ? Math.round(startSeconds * 1000) : 0,
  );
  const lastSamplePerfRef = useRef(0);
  const lastSeekPerfRef = useRef(0);
  const segmentEndMsRef = useRef<number | null>(null);
  const pendingAutoPlayRef = useRef(false);

  const onPlaybackStartRef = useRef(onPlaybackStart);
  onPlaybackStartRef.current = onPlaybackStart;
  const onRateChangeRef = useRef(onRateChange);
  onRateChangeRef.current = onRateChange;

  const stopRafLoop = useCallback(() => {
    if (rafIdRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const syncSampleAnchor = useCallback((ms: number) => {
    const safeMs = Math.max(0, Math.round(ms));
    lastSampleMsRef.current = safeMs;
    lastSamplePerfRef.current = typeof performance !== 'undefined' ? performance.now() : 0;
    setCurrentTimeMs(safeMs);
  }, []);

  const startRafLoop = useCallback(() => {
    stopRafLoop();
    if (typeof window === 'undefined') return;

    const tick = (now: number) => {
      const player = playerRef.current;
      if (!player || playerStateRef.current !== 'playing') {
        rafIdRef.current = null;
        return;
      }

      let rawSec = 0;
      try {
        rawSec = player.getCurrentTime();
      } catch {
        rafIdRef.current = window.requestAnimationFrame(tick);
        return;
      }

      const sampledMs = Number.isFinite(rawSec) ? Math.max(0, Math.round(rawSec * 1000)) : 0;
      const rate = playbackRateRef.current;

      if (
        Math.abs(sampledMs - lastSampleMsRef.current) >= 15 ||
        sampledMs < lastSampleMsRef.current
      ) {
        lastSampleMsRef.current = sampledMs;
        lastSamplePerfRef.current = now;
      }

      const elapsed = Math.max(0, now - lastSamplePerfRef.current);
      const maxAhead = 400 * rate;
      const interpDelta = Math.min(elapsed * rate, maxAhead);
      const effectiveMs = Math.round(lastSampleMsRef.current + interpDelta);

      setCurrentTimeMs(effectiveMs);

      const segEnd = segmentEndMsRef.current;
      if (
        segEnd !== null &&
        now - lastSeekPerfRef.current >= SEEK_COOLDOWN_MS &&
        effectiveMs >= segEnd
      ) {
        segmentEndMsRef.current = null;
        try {
          player.pauseVideo();
        } catch {
          // Ignore transient player call errors
        }
        syncSampleAnchor(segEnd);
        playerStateRef.current = 'paused';
        setPlayerState('paused');
        rafIdRef.current = null;
        return;
      }

      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [stopRafLoop, syncSampleAnchor]);

  useEffect(() => {
    stopRafLoop();
    segmentEndMsRef.current = null;
    pendingAutoPlayRef.current = false;
    playerReadyRef.current = false;
    playerStateRef.current = 'idle';
    setPlayerState('idle');
    setPlayerReady(false);
    setError(null);
    setDurationMs(0);

    const initialStartSec = startSecondsRef.current;
    const initialMs =
      initialStartSec && initialStartSec > 0 ? Math.round(initialStartSec * 1000) : 0;
    syncSampleAnchor(initialMs);

    const container = containerRef.current;
    if (!videoId || !container) {
      return;
    }

    let cancelled = false;
    const mountNode = document.createElement('div');
    mountNode.className = 'h-full w-full';
    container.innerHTML = '';
    container.appendChild(mountNode);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !mountNode.isConnected) return;

        const origin =
          typeof window !== 'undefined' &&
          window.location?.origin &&
          window.location.origin !== 'null'
            ? window.location.origin
            : undefined;

        const mountStartSec = startSecondsRef.current;
        const playerVars: YTPlayerVars = {
          autoplay: 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          cc_load_policy: 0,
          iv_load_policy: 3,
          ...(origin ? { origin } : {}),
          ...(mountStartSec && mountStartSec > 0
            ? { start: Math.floor(mountStartSec) }
            : {}),
        };

        const instance = new YT.Player(mountNode, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars,
          events: {
            onReady: (event) => {
              if (cancelled) return;
              playerRef.current = event.target;
              playerReadyRef.current = true;
              setPlayerReady(true);
              setError(null);

              try {
                const dur = event.target.getDuration();
                if (Number.isFinite(dur) && dur > 0) {
                  setDurationMs(Math.round(dur * 1000));
                }
              } catch {
                // Ignore
              }

              try {
                if (Math.abs(playbackRateRef.current - 1.0) > 0.01) {
                  event.target.setPlaybackRate(playbackRateRef.current);
                }
              } catch {
                // Ignore unsupported rate on unready buffer
              }

              const readyStartSec = startSecondsRef.current;
              if (readyStartSec && readyStartSec > 0) {
                try {
                  event.target.seekTo(readyStartSec, true);
                  syncSampleAnchor(readyStartSec * 1000);
                } catch {
                  // Ignore
                }
              }

              if (pendingAutoPlayRef.current) {
                pendingAutoPlayRef.current = false;
                try {
                  event.target.playVideo();
                } catch {
                  // Ignore
                }
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const nextState = mapPlayerState(event.data);
              playerStateRef.current = nextState;
              setPlayerState(nextState);

              try {
                const dur = event.target.getDuration();
                if (Number.isFinite(dur) && dur > 0) {
                  setDurationMs(Math.round(dur * 1000));
                }
              } catch {
                // Ignore
              }

              if (nextState === 'playing') {
                stopSpeaking();
                onPlaybackStartRef.current?.();

                try {
                  const curSec = event.target.getCurrentTime();
                  if (Number.isFinite(curSec) && curSec >= 0) {
                    syncSampleAnchor(curSec * 1000);
                  }
                } catch {
                  // Ignore
                }

                startRafLoop();
              } else {
                stopRafLoop();
                try {
                  const curSec = event.target.getCurrentTime();
                  if (Number.isFinite(curSec) && curSec >= 0) {
                    // Preserve instant seek anchor during immediate post-seek buffering
                    const sinceSeek =
                      typeof performance !== 'undefined'
                        ? performance.now() - lastSeekPerfRef.current
                        : SEEK_COOLDOWN_MS;
                    if (sinceSeek >= SEEK_COOLDOWN_MS) {
                      syncSampleAnchor(curSec * 1000);
                    } else {
                      lastSamplePerfRef.current =
                        typeof performance !== 'undefined' ? performance.now() : 0;
                    }
                  }
                } catch {
                  // Ignore
                }
              }
            },
            onPlaybackRateChange: (event) => {
              if (cancelled) return;
              const nextRate = event.data;
              if (typeof nextRate === 'number' && Number.isFinite(nextRate) && nextRate > 0) {
                playbackRateRef.current = nextRate;
                setPlaybackRateState(nextRate);
                try {
                  const curSec = event.target.getCurrentTime();
                  if (Number.isFinite(curSec) && curSec >= 0) {
                    syncSampleAnchor(curSec * 1000);
                  }
                } catch {
                  // Ignore
                }
                onRateChangeRef.current?.(nextRate);
              }
            },
            onError: (event) => {
              if (cancelled) return;
              stopRafLoop();
              segmentEndMsRef.current = null;
              playerStateRef.current = 'idle';
              setPlayerState('idle');
              setError(mapYouTubeErrorCode(event.data));
            },
          },
        });

        playerRef.current = instance;
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to initialize the YouTube player.',
        );
      });

    return () => {
      cancelled = true;
      stopRafLoop();
      segmentEndMsRef.current = null;
      playerReadyRef.current = false;
      const existingPlayer = playerRef.current;
      playerRef.current = null;
      if (existingPlayer) {
        try {
          existingPlayer.destroy();
        } catch {
          // Ignore destroy errors during StrictMode unmount
        }
      }
      if (mountNode.parentNode) {
        mountNode.parentNode.removeChild(mountNode);
      }
    };
  }, [containerRef, videoId, startRafLoop, stopRafLoop, syncSampleAnchor]);

  const prevSeekRef = useRef<{ videoId: string | null; startSeconds: number | undefined }>({
    videoId,
    startSeconds,
  });

  useEffect(() => {
    const prev = prevSeekRef.current;
    prevSeekRef.current = { videoId, startSeconds };
    if (
      videoId &&
      prev.videoId === videoId &&
      startSeconds !== undefined &&
      startSeconds !== prev.startSeconds
    ) {
      const clampedMs = Math.max(0, Math.round(startSeconds * 1000));
      lastSeekPerfRef.current =
        typeof performance !== 'undefined' ? performance.now() : 0;
      segmentEndMsRef.current = null;
      syncSampleAnchor(clampedMs);
      const player = playerRef.current;
      if (player && playerReadyRef.current) {
        try {
          player.seekTo(clampedMs / 1000, true);
        } catch {
          // Ignore
        }
      }
    }
  }, [videoId, startSeconds, syncSampleAnchor]);

  const seekToMs = useCallback(
    (ms: number, options?: SeekOptions) => {
      const clampedMs = Math.max(0, Math.round(ms));
      lastSeekPerfRef.current =
        typeof performance !== 'undefined' ? performance.now() : 0;
      segmentEndMsRef.current = null;
      syncSampleAnchor(clampedMs);

      const player = playerRef.current;
      if (!player || !playerReadyRef.current) {
        if (options?.autoPlay) {
          pendingAutoPlayRef.current = true;
        }
        return;
      }

      try {
        player.seekTo(clampedMs / 1000, true);
        if (options?.autoPlay === true) {
          stopSpeaking();
          player.playVideo();
        } else if (options?.autoPlay === false) {
          player.pauseVideo();
        }
      } catch {
        // Ignore transient seek errors
      }
    },
    [syncSampleAnchor],
  );

  const play = useCallback(() => {
    const player = playerRef.current;
    if (!player || !playerReadyRef.current) {
      pendingAutoPlayRef.current = true;
      return;
    }
    stopSpeaking();
    try {
      player.playVideo();
    } catch {
      // Ignore
    }
  }, []);

  const pause = useCallback(() => {
    segmentEndMsRef.current = null;
    pendingAutoPlayRef.current = false;
    stopRafLoop();
    const player = playerRef.current;
    if (!player || !playerReadyRef.current) return;
    try {
      player.pauseVideo();
      if (playerStateRef.current === 'playing' || playerStateRef.current === 'buffering') {
        playerStateRef.current = 'paused';
        setPlayerState('paused');
      }
    } catch {
      // Ignore
    }
  }, [stopRafLoop]);

  const togglePlay = useCallback(() => {
    if (playerStateRef.current === 'playing') {
      pause();
    } else {
      play();
    }
  }, [pause, play]);

  const setPlaybackRate = useCallback(
    (rate: number) => {
      const safeRate = Math.min(2.0, Math.max(0.5, rate));
      playbackRateRef.current = safeRate;
      setPlaybackRateState(safeRate);

      const player = playerRef.current;
      if (player && playerReadyRef.current) {
        try {
          const curSec = player.getCurrentTime();
          if (Number.isFinite(curSec) && curSec >= 0) {
            syncSampleAnchor(curSec * 1000);
          }
          player.setPlaybackRate(safeRate);
        } catch {
          // Ignore
        }
      }
      onRateChangeRef.current?.(safeRate);
    },
    [syncSampleAnchor],
  );

  const playSegment = useCallback(
    (startMs: number, endMs?: number) => {
      const clampedStart = Math.max(0, Math.round(startMs));
      lastSeekPerfRef.current =
        typeof performance !== 'undefined' ? performance.now() : 0;
      segmentEndMsRef.current =
        typeof endMs === 'number' && endMs > clampedStart ? Math.round(endMs) : null;
      syncSampleAnchor(clampedStart);

      const player = playerRef.current;
      if (!player || !playerReadyRef.current) {
        pendingAutoPlayRef.current = true;
        return;
      }

      stopSpeaking();
      try {
        player.seekTo(clampedStart / 1000, true);
        player.playVideo();
      } catch {
        // Ignore
      }
    },
    [syncSampleAnchor],
  );

  const clearSegmentStop = useCallback(() => {
    segmentEndMsRef.current = null;
  }, []);

  return useMemo(
    () => ({
      playerState,
      isPlaying: playerState === 'playing',
      playerReady,
      error,
      currentTimeMs,
      durationMs,
      playbackRate,
      lastSeekPerfRef,
      seekToMs,
      play,
      pause,
      togglePlay,
      setPlaybackRate,
      playSegment,
      clearSegmentStop,
    }),
    [
      playerState,
      playerReady,
      error,
      currentTimeMs,
      durationMs,
      playbackRate,
      seekToMs,
      play,
      pause,
      togglePlay,
      setPlaybackRate,
      playSegment,
      clearSegmentStop,
    ],
  );
}
