import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import {
  ArrowCounterClockwise,
  ArrowRight,
  BookmarkSimple,
  Books,
  CheckCircle,
  Circle,
  Clock,
  Crosshair,
  Exam,
  Eye,
  LinkSimple,
  Metronome,
  Pause,
  Play,
  PlayCircle,
  PuzzlePiece,
  Repeat,
  SkipBack,
  SkipForward,
  SpeakerHigh,
  TextAlignLeft,
  Timer,
  Translate,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type {
  LocalVocabMatch,
  RecentVideoEntry,
  TranscriptErrorCode,
  TranscriptPayload,
  TranscriptSegment,
  TranscriptWord,
  VideoWordbookEntry,
  WordLookupResult,
} from '../types/youtube';
import type { WatchTab, WordProgress, WordStatus } from '../types/vocab';
import {
  loadRecentVideos,
  loadVideoWordbook,
  loadViewState,
  saveRecentVideos,
  saveVideoWordbook,
  saveViewStatePatch,
} from '../lib/storage';
import { useYouTubePlayer } from '../lib/useYouTubePlayer';
import { extractVideoVocabulary, generateVideoClozeQuestions } from '../lib/videoLearning';
import { findLocalVocabMatch } from '../lib/wordMatcher';
import { fetchYouTubeTranscript, lookupWordMeaning, YouTubeApiError } from '../lib/youtubeApi';
import { findActivePlaybackPosition, type ActivePlaybackPosition } from '../lib/youtubeTiming';
import { parseYouTubeUrl } from '../lib/youtubeUrl';
import { ArticleBadge } from './ArticleBadge';

interface WatchViewProps {
  progress: Record<number, WordProgress>;
  speakingKey: string | null;
  speechSupported: boolean;
  onSpeak: (
    text: string,
    mode: 'normal' | 'slow',
    key: string,
    onComplete?: () => void,
  ) => void;
  onStopSpeaking: () => void;
  onToggleSave: (id: number) => void;
  onCycleStatus: (id: number) => void;
  onRegisterPause?: (pauseFn: (() => void) | null) => void;
}

interface StarterVideo {
  videoId: string;
  url: string;
  title: string;
  author: string;
  badge: string;
  level: string;
  description: string;
}

const STARTER_VIDEOS: StarterVideo[] = [
  {
    videoId: 'HldJZwfcGbQ',
    url: 'https://youtu.be/HldJZwfcGbQ',
    title: 'Alle lernen Deutsch falsch',
    author: 'Deutsch Hub',
    badge: 'Word-timed ASR',
    level: 'B1-B2 Listening',
    description: 'Natural German speech with per-word timing synchronization.',
  },
  {
    videoId: '4-eDoThe6qo',
    url: 'https://www.youtube.com/watch?v=4-eDoThe6qo',
    title: 'Nicos Weg — A1 Folge 1',
    author: 'DW Deutsch lernen',
    badge: 'Manual DE + EN',
    level: 'A1 Beginner',
    description: 'Clear beginner dialogue with aligned English subtitles.',
  },
];

const SPEED_PRESETS = [0.6, 0.75, 0.85, 1.0, 1.25] as const;
const SHADOW_PAUSE_SECONDS = 3;
const BOUNDARY_COOLDOWN_MS = 350;

const STATUS_META: Record<
  WordStatus,
  { label: string; style: CSSProperties; Icon: typeof Circle }
> = {
  new: {
    label: 'New',
    style: {
      backgroundColor: 'var(--bg-subtle)',
      color: 'var(--text-secondary)',
      borderColor: 'var(--border-default)',
    },
    Icon: Circle,
  },
  learning: {
    label: 'Learning',
    style: {
      backgroundColor: 'var(--learning-bg)',
      color: 'var(--learning-text)',
      borderColor: 'var(--learning-border)',
    },
    Icon: Clock,
  },
  mastered: {
    label: 'Mastered',
    style: {
      backgroundColor: 'var(--mastered-bg)',
      color: 'var(--mastered-text)',
      borderColor: 'var(--mastered-border)',
    },
    Icon: CheckCircle,
  },
};

function formatTimestamp(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface TranscriptLoadError {
  message: string;
  code: TranscriptErrorCode | 'INVALID_QUERY' | 'LOOKUP_FAILED';
  availableLanguages?: string[];
  retryable: boolean;
}

interface WordInspectorLookupState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  localMatch: LocalVocabMatch | null;
  result: WordLookupResult | null;
  error: string | null;
}

interface LineTranslationState {
  status: 'loading' | 'ready' | 'error';
  text?: string;
  error?: string;
}

type VocabTabFilter = 'all' | 'eszett' | 'saved';

export function WatchView({
  progress,
  speakingKey,
  speechSupported,
  onSpeak,
  onStopSpeaking,
  onToggleSave,
  onCycleStatus,
  onRegisterPause,
}: WatchViewProps) {
  const [initialWatch] = useState(() => loadViewState().watch);

  const [urlInput, setUrlInput] = useState(initialWatch.lastVideoUrl);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [activeStartSeconds, setActiveStartSeconds] = useState<number | undefined>(
    undefined,
  );

  const [transcript, setTranscript] = useState<TranscriptPayload | null>(null);
  const [loadingTranscript, setLoadingTranscript] = useState(false);
  const [transcriptError, setTranscriptError] = useState<TranscriptLoadError | null>(
    null,
  );

  const [recentVideos, setRecentVideos] = useState<RecentVideoEntry[]>(() =>
    loadRecentVideos(),
  );
  const [wordbook, setWordbook] = useState<VideoWordbookEntry[]>(() =>
    loadVideoWordbook(),
  );

  // Persisted Watch preferences
  const [activeTab, setActiveTab] = useState<WatchTab>(initialWatch.activeTab);
  const [showEnglish, setShowEnglish] = useState(initialWatch.showEnglish);
  const [followPlayback, setFollowPlayback] = useState(initialWatch.followPlayback);
  const [highlightVocab, setHighlightVocab] = useState(initialWatch.highlightVocab);
  const [autoPauseOnWordClick, setAutoPauseOnWordClick] = useState(
    initialWatch.autoPauseOnWordClick,
  );
  const [preferredRate, setPreferredRate] = useState(initialWatch.playbackRate);

  // Intensive listening & shadowing state
  const [loopSegmentIndex, setLoopSegmentIndex] = useState<number | null>(null);
  const [shadowMode, setShadowMode] = useState(false);
  const [shadowCountdown, setShadowCountdown] = useState<number | null>(null);
  const shadowTargetSegIdxRef = useRef<number | null>(null);
  const lastLoopSeekPerfRef = useRef(0);
  const lastShadowTriggerPerfRef = useRef(0);

  // Word inspector state
  const [selectedWord, setSelectedWord] = useState<{
    word: TranscriptWord;
    segment: TranscriptSegment;
  } | null>(null);
  const [lookupState, setLookupState] = useState<WordInspectorLookupState>({
    status: 'idle',
    localMatch: null,
    result: null,
    error: null,
  });
  const lookupReqIdRef = useRef(0);
  const loadReqIdRef = useRef(0);

  // Segment on-demand English translations
  const [lineTranslations, setLineTranslations] = useState<
    Record<number, LineTranslationState>
  >({});

  // Vocab tab filter
  const [vocabFilter, setVocabFilter] = useState<VocabTabFilter>('all');

  // Cloze tab state
  const [clozeSeed, setClozeSeed] = useState(42);
  const [clozeIndex, setClozeIndex] = useState(0);
  const [clozeSelectedOption, setClozeSelectedOption] = useState<number | null>(null);
  const [clozeCorrectCount, setClozeCorrectCount] = useState(0);
  const [clozeAnsweredCount, setClozeAnsweredCount] = useState(0);
  const [clozeShowEnglishHint, setClozeShowEnglishHint] = useState(true);

  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
  const segmentRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const activePosRef = useRef<ActivePlaybackPosition>({
    segmentIndex: -1,
    wordIndex: -1,
  });

  const player = useYouTubePlayer({
    containerRef: playerContainerRef,
    videoId: activeVideoId,
    startSeconds: activeStartSeconds,
    initialPlaybackRate: preferredRate,
    onPlaybackStart: onStopSpeaking,
    onRateChange: (rate) => {
      setPreferredRate(rate);
      saveViewStatePatch({ watch: { playbackRate: rate } });
    },
  });

  const {
    seekToMs,
    pause: pausePlayer,
    playSegment: playPlayerSegment,
    togglePlay,
    setPlaybackRate: setPlayerRate,
    lastSeekPerfRef,
  } = player;

  useEffect(() => {
    if (!onRegisterPause) return;
    onRegisterPause(pausePlayer);
    return () => {
      onRegisterPause(null);
    };
  }, [onRegisterPause, pausePlayer]);

  useEffect(() => {
    saveViewStatePatch({
      watch: {
        activeTab,
        showEnglish,
        followPlayback,
        highlightVocab,
        autoPauseOnWordClick,
        playbackRate: preferredRate,
      },
    });
  }, [
    activeTab,
    showEnglish,
    followPlayback,
    highlightVocab,
    autoPauseOnWordClick,
    preferredRate,
  ]);

  const cancelShadowCountdown = useCallback(() => {
    setShadowCountdown(null);
  }, []);

  const clearListeningModes = useCallback(() => {
    setLoopSegmentIndex(null);
    setShadowMode(false);
    setShadowCountdown(null);
    shadowTargetSegIdxRef.current = null;
  }, []);

  const handleSelectTab = useCallback(
    (nextTab: WatchTab) => {
      if (nextTab !== 'transcript') {
        clearListeningModes();
      }
      setActiveTab(nextTab);
    },
    [clearListeningModes],
  );

  const loadVideoByUrlOrId = useCallback(
    async (rawInput: string, overrideStartSeconds?: number) => {
      const parsed = parseYouTubeUrl(rawInput);
      if (!parsed.ok) {
        setTranscriptError({
          message: parsed.error,
          code: parsed.code,
          retryable: false,
        });
        return;
      }

      const startSec =
        overrideStartSeconds !== undefined ? overrideStartSeconds : parsed.startSeconds;

      setUrlInput(rawInput.trim());
      saveViewStatePatch({ watch: { lastVideoUrl: rawInput.trim() } });

      // Reset transient per-video state
      setTranscriptError(null);
      clearListeningModes();
      setSelectedWord(null);
      setLookupState({
        status: 'idle',
        localMatch: null,
        result: null,
        error: null,
      });
      setLineTranslations({});
      setClozeIndex(0);
      setClozeSelectedOption(null);
      setClozeCorrectCount(0);
      setClozeAnsweredCount(0);

      const isSameVideo = parsed.videoId === activeVideoId;
      setActiveVideoId(parsed.videoId);
      setActiveStartSeconds(startSec);

      if (isSameVideo && startSec !== undefined) {
        seekToMs(startSec * 1000, { autoPlay: false });
      }

      const reqId = ++loadReqIdRef.current;
      setLoadingTranscript(true);
      if (!isSameVideo) {
        setTranscript(null);
      }

      try {
        const data = await fetchYouTubeTranscript(parsed.videoId);
        if (reqId !== loadReqIdRef.current) return;

        setTranscript(data);
        setLoadingTranscript(false);

        const nextRecent: RecentVideoEntry = {
          videoId: data.videoId,
          title: data.title,
          author: data.author,
          timingSource: data.timingSource,
          languageCode: data.languageCode,
          loadedAt: Date.now(),
        };
        setRecentVideos((prev) => {
          const updated = [
            nextRecent,
            ...prev.filter((item) => item.videoId !== data.videoId),
          ].slice(0, 12);
          saveRecentVideos(updated);
          return updated;
        });
      } catch (err: unknown) {
        if (reqId !== loadReqIdRef.current) return;
        setLoadingTranscript(false);
        setTranscript(null);

        if (err instanceof YouTubeApiError) {
          setTranscriptError({
            message: err.message,
            code: err.code,
            availableLanguages: err.availableLanguages,
            retryable: err.code === 'TRANSCRIPT_FETCH_FAILED',
          });
        } else {
          setTranscriptError({
            message: 'Unable to load German captions for this video.',
            code: 'TRANSCRIPT_FETCH_FAILED',
            retryable: true,
          });
        }
      }
    },
    [activeVideoId, clearListeningModes, seekToMs],
  );

  // Auto-load saved lastVideoUrl on initial mount if valid
  const autoLoadedRef = useRef(false);
  useEffect(() => {
    if (autoLoadedRef.current) return;
    autoLoadedRef.current = true;
    const savedUrl = initialWatch.lastVideoUrl.trim();
    if (savedUrl) {
      const parsed = parseYouTubeUrl(savedUrl);
      if (parsed.ok) {
        void loadVideoByUrlOrId(savedUrl);
      }
    }
  }, [initialWatch.lastVideoUrl, loadVideoByUrlOrId]);

  // Precompute ESZETT vocab matches per word index once per transcript load
  // so 60fps playback updates never allocate or re-scan the 535-word dictionary.
  const vocabMatchesByWordIndex = useMemo(() => {
    if (!transcript) return [] as Array<LocalVocabMatch | null>;
    const cache = new Map<string, LocalVocabMatch | null>();
    return transcript.flatWords.map((w) => {
      if (w.isPunctuationOnly || !w.cleanWord) return null;
      const key = w.cleanWord;
      if (cache.has(key)) return cache.get(key) ?? null;
      const match = findLocalVocabMatch(key);
      cache.set(key, match);
      return match;
    });
  }, [transcript]);

  // O(log N) binary search resolving current active segment & word
  const activePos = transcript
    ? findActivePlaybackPosition(
        transcript.segments,
        transcript.flatWords,
        player.currentTimeMs,
        activePosRef.current,
      )
    : { segmentIndex: -1, wordIndex: -1 };

  const activeSegmentIndex = activePos.segmentIndex;
  const activeWordIndex = activePos.wordIndex;

  // Auto-scroll active segment inside the transcript container
  useEffect(() => {
    if (!followPlayback || activeTab !== 'transcript' || activeSegmentIndex < 0) {
      return;
    }
    const container = transcriptScrollRef.current;
    const el = segmentRefs.current.get(activeSegmentIndex);
    if (!container || !el) return;

    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const margin = 48;

    if (
      elRect.top < containerRect.top + margin ||
      elRect.bottom > containerRect.bottom - margin
    ) {
      const targetTop =
        el.offsetTop - container.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    }
  }, [activeSegmentIndex, followPlayback, activeTab]);

  // Loop Line boundary enforcement with >= 350ms seek cooldown
  useEffect(() => {
    if (
      activeTab !== 'transcript' ||
      loopSegmentIndex === null ||
      !transcript ||
      !player.isPlaying
    ) {
      return;
    }
    const seg = transcript.segments[loopSegmentIndex];
    if (!seg) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (
      now - lastSeekPerfRef.current < BOUNDARY_COOLDOWN_MS ||
      now - lastLoopSeekPerfRef.current < BOUNDARY_COOLDOWN_MS
    ) {
      return;
    }

    if (player.currentTimeMs >= seg.endMs) {
      lastLoopSeekPerfRef.current = now;
      seekToMs(seg.startMs, { autoPlay: true });
    }
  }, [
    activeTab,
    loopSegmentIndex,
    transcript,
    player.isPlaying,
    player.currentTimeMs,
    lastSeekPerfRef,
    seekToMs,
  ]);

  // Keep shadow target segment aligned when starting or scrubbing inside the iframe
  useEffect(() => {
    if (
      activeTab === 'transcript' &&
      shadowMode &&
      player.isPlaying &&
      shadowCountdown === null &&
      activeSegmentIndex >= 0
    ) {
      const curTarget = shadowTargetSegIdxRef.current;
      if (
        curTarget === null ||
        activeSegmentIndex < curTarget ||
        activeSegmentIndex > curTarget + 1
      ) {
        shadowTargetSegIdxRef.current = activeSegmentIndex;
      }
    }
  }, [activeTab, shadowMode, player.isPlaying, shadowCountdown, activeSegmentIndex]);

  // Shadow Pause boundary trigger with >= 350ms seek/resume cooldown
  useEffect(() => {
    if (
      activeTab !== 'transcript' ||
      !shadowMode ||
      shadowCountdown !== null ||
      !transcript ||
      !player.isPlaying
    ) {
      return;
    }

    const targetIdx =
      shadowTargetSegIdxRef.current ??
      (activeSegmentIndex >= 0 ? activeSegmentIndex : 0);
    const seg = transcript.segments[targetIdx];
    if (!seg) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (
      now - lastSeekPerfRef.current < BOUNDARY_COOLDOWN_MS ||
      now - lastShadowTriggerPerfRef.current < BOUNDARY_COOLDOWN_MS
    ) {
      return;
    }

    if (player.currentTimeMs >= seg.endMs) {
      lastShadowTriggerPerfRef.current = now;
      shadowTargetSegIdxRef.current = targetIdx;
      pausePlayer();
      setShadowCountdown(SHADOW_PAUSE_SECONDS);
    }
  }, [
    activeTab,
    shadowMode,
    shadowCountdown,
    transcript,
    player.isPlaying,
    player.currentTimeMs,
    lastSeekPerfRef,
    pausePlayer,
    activeSegmentIndex,
  ]);

  // Shadow Pause 3-second countdown timer
  useEffect(() => {
    if (activeTab !== 'transcript' || !shadowMode || shadowCountdown === null) return;

    if (shadowCountdown <= 0) {
      setShadowCountdown(null);
      if (!transcript) return;
      const currentIdx = shadowTargetSegIdxRef.current ?? 0;
      let nextIdx = currentIdx + 1;
      while (
        nextIdx < transcript.segments.length &&
        transcript.segments[nextIdx].isNonSpeech
      ) {
        nextIdx += 1;
      }

      if (nextIdx < transcript.segments.length) {
        shadowTargetSegIdxRef.current = nextIdx;
        lastShadowTriggerPerfRef.current =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        seekToMs(transcript.segments[nextIdx].startMs, { autoPlay: true });
      } else {
        shadowTargetSegIdxRef.current = null;
        setShadowMode(false);
      }
      return;
    }

    const timer = window.setTimeout(() => {
      setShadowCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);

    return () => {
      window.clearTimeout(timer);
    };
  }, [activeTab, shadowMode, shadowCountdown, transcript, seekToMs]);

  const handleSubmitUrl = (e: FormEvent) => {
    e.preventDefault();
    void loadVideoByUrlOrId(urlInput);
  };

  const handleInspectWord = useCallback(
    async (
      word: TranscriptWord,
      segment: TranscriptSegment,
      options?: { seek?: boolean },
    ) => {
      cancelShadowCountdown();

      if (options?.seek) {
        if (loopSegmentIndex !== null) {
          setLoopSegmentIndex(segment.index);
        }
        if (shadowMode) {
          shadowTargetSegIdxRef.current = segment.index;
        }
        seekToMs(word.startMs, {
          autoPlay: autoPauseOnWordClick ? false : undefined,
        });
      }

      setSelectedWord({ word, segment });

      const clean = word.cleanWord.trim();
      if (!clean || word.isPunctuationOnly) {
        setLookupState({
          status: 'ready',
          localMatch: null,
          result: null,
          error: null,
        });
        return;
      }

      const localMatch = findLocalVocabMatch(clean);
      const reqId = ++lookupReqIdRef.current;
      setLookupState({
        status: 'loading',
        localMatch,
        result: null,
        error: null,
      });

      try {
        const result = await lookupWordMeaning(clean, 'word');
        if (reqId !== lookupReqIdRef.current) return;
        setLookupState({
          status: 'ready',
          localMatch: result.localMatch ?? localMatch,
          result,
          error: null,
        });
      } catch (err: unknown) {
        if (reqId !== lookupReqIdRef.current) return;
        setLookupState({
          status: localMatch ? 'ready' : 'error',
          localMatch,
          result: null,
          error:
            err instanceof Error
              ? err.message
              : 'Could not look up this word meaning right now.',
        });
      }
    },
    [
      autoPauseOnWordClick,
      cancelShadowCountdown,
      loopSegmentIndex,
      seekToMs,
      shadowMode,
    ],
  );

  const handleSpeakGerman = useCallback(
    (text: string, speed: 'normal' | 'slow', key: string) => {
      cancelShadowCountdown();
      pausePlayer();
      onSpeak(text, speed, key);
    },
    [cancelShadowCountdown, onSpeak, pausePlayer],
  );

  const handleSegmentSeek = useCallback(
    (segment: TranscriptSegment, autoPlay = true) => {
      cancelShadowCountdown();
      if (loopSegmentIndex !== null) {
        setLoopSegmentIndex(segment.index);
      }
      if (shadowMode) {
        shadowTargetSegIdxRef.current = segment.index;
      }
      seekToMs(segment.startMs, { autoPlay });
    },
    [cancelShadowCountdown, loopSegmentIndex, seekToMs, shadowMode],
  );

  const getCurrentOrFirstSegmentIndex = useCallback((): number => {
    if (!transcript || transcript.segments.length === 0) return -1;
    if (activeSegmentIndex >= 0) return activeSegmentIndex;
    const cur = player.currentTimeMs;
    for (let i = 0; i < transcript.segments.length; i += 1) {
      if (transcript.segments[i].endMs > cur) return i;
    }
    return transcript.segments.length - 1;
  }, [transcript, activeSegmentIndex, player.currentTimeMs]);

  const handlePrevLine = useCallback(() => {
    if (!transcript || transcript.segments.length === 0) return;
    const curIdx = getCurrentOrFirstSegmentIndex();
    const targetIdx = Math.max(0, curIdx - 1);
    handleSegmentSeek(transcript.segments[targetIdx], true);
  }, [transcript, getCurrentOrFirstSegmentIndex, handleSegmentSeek]);

  const handleReplayLine = useCallback(() => {
    if (!transcript || transcript.segments.length === 0) return;
    const curIdx = getCurrentOrFirstSegmentIndex();
    if (curIdx >= 0) {
      handleSegmentSeek(transcript.segments[curIdx], true);
    }
  }, [transcript, getCurrentOrFirstSegmentIndex, handleSegmentSeek]);

  const handleNextLine = useCallback(() => {
    if (!transcript || transcript.segments.length === 0) return;
    const curIdx = getCurrentOrFirstSegmentIndex();
    const targetIdx = Math.min(transcript.segments.length - 1, curIdx + 1);
    handleSegmentSeek(transcript.segments[targetIdx], true);
  }, [transcript, getCurrentOrFirstSegmentIndex, handleSegmentSeek]);

  const handleToggleLoopLine = useCallback(() => {
    if (!transcript || transcript.segments.length === 0) return;
    if (loopSegmentIndex !== null) {
      setLoopSegmentIndex(null);
      return;
    }
    setActiveTab('transcript');
    setShadowMode(false);
    cancelShadowCountdown();
    shadowTargetSegIdxRef.current = null;

    const targetIdx = Math.max(0, getCurrentOrFirstSegmentIndex());
    setLoopSegmentIndex(targetIdx);
    seekToMs(transcript.segments[targetIdx].startMs, { autoPlay: true });
  }, [
    cancelShadowCountdown,
    getCurrentOrFirstSegmentIndex,
    loopSegmentIndex,
    seekToMs,
    transcript,
  ]);

  const handleToggleShadowMode = useCallback(() => {
    if (!transcript || transcript.segments.length === 0) return;
    if (shadowMode) {
      setShadowMode(false);
      cancelShadowCountdown();
      shadowTargetSegIdxRef.current = null;
      return;
    }
    setActiveTab('transcript');
    setLoopSegmentIndex(null);
    const targetIdx = Math.max(0, getCurrentOrFirstSegmentIndex());
    shadowTargetSegIdxRef.current = targetIdx;
    setShadowMode(true);
    setShadowCountdown(null);
    seekToMs(transcript.segments[targetIdx].startMs, { autoPlay: true });
  }, [
    cancelShadowCountdown,
    getCurrentOrFirstSegmentIndex,
    seekToMs,
    shadowMode,
    transcript,
  ]);

function renderSyncedTranslation(
  text: string,
  activeWordInSegIdx: number,
  totalWordsInSegment: number,
) {
  if (activeWordInSegIdx < 0 || totalWordsInSegment <= 0) {
    return text;
  }
  const tokens = text.split(/(\s+)/);
  const wordTokenPositions: number[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i] && !/^\s+$/.test(tokens[i])) {
      wordTokenPositions.push(i);
    }
  }
  if (wordTokenPositions.length === 0) return text;
  const ratio = activeWordInSegIdx / Math.max(1, totalWordsInSegment);
  const targetPos =
    wordTokenPositions[
      Math.min(
        wordTokenPositions.length - 1,
        Math.floor(ratio * wordTokenPositions.length),
      )
    ];
  return tokens.map((tok, idx) =>
    idx === targetPos ? (
      <span key={idx} className="speech-word-active px-0.5">
        {tok}
      </span>
    ) : (
      <span key={idx}>{tok}</span>
    ),
  );
}

  const autoTranslatedKeysRef = useRef<Set<string>>(new Set());

  const handleTranslateLine = useCallback(async (segment: TranscriptSegment) => {
    setLineTranslations((prev) => ({
      ...prev,
      [segment.index]: { status: 'loading' },
    }));
    try {
      const res = await lookupWordMeaning(segment.text, 'sentence');
      const translated =
        res.translation ||
        res.entries[0]?.definitions[0] ||
        'No translation available for this line.';
      setLineTranslations((prev) => ({
        ...prev,
        [segment.index]: { status: 'ready', text: translated },
      }));
    } catch {
      setLineTranslations((prev) => ({
        ...prev,
        [segment.index]: {
          status: 'error',
          error: 'Could not translate this line right now.',
        },
      }));
    }
  }, []);

  // Auto-translate the active line and next 2 upcoming lines when English is enabled
  useEffect(() => {
    if (!showEnglish || !transcript || transcript.segments.length === 0) return;
    const activeSegIdx =
      activeWordIndex >= 0
        ? (transcript.flatWords[activeWordIndex]?.segmentIndex ?? 0)
        : 0;
    const windowEnd = Math.min(transcript.segments.length - 1, activeSegIdx + 2);
    for (let idx = activeSegIdx; idx <= windowEnd; idx += 1) {
      const seg = transcript.segments[idx];
      if (!seg || seg.isNonSpeech || seg.englishText) continue;
      const cacheKey = `${transcript.videoId}:${seg.index}`;
      if (autoTranslatedKeysRef.current.has(cacheKey)) continue;
      autoTranslatedKeysRef.current.add(cacheKey);
      void handleTranslateLine(seg);
    }
  }, [showEnglish, transcript, activeWordIndex, handleTranslateLine]);

  // Video Wordbook helpers
  const wordbookKeySet = useMemo(
    () => new Set(wordbook.map((entry) => entry.key)),
    [wordbook],
  );

  const toggleWordbookEntry = useCallback(
    (entry: Omit<VideoWordbookEntry, 'savedAt'>) => {
      setWordbook((prev) => {
        const exists = prev.some((item) => item.key === entry.key);
        const next = exists
          ? prev.filter((item) => item.key !== entry.key)
          : [{ ...entry, savedAt: Date.now() }, ...prev].slice(0, 500);
        saveVideoWordbook(next);
        return next;
      });
    },
    [],
  );

  const removeWordbookEntry = useCallback((key: string) => {
    setWordbook((prev) => {
      const next = prev.filter((item) => item.key !== key);
      saveVideoWordbook(next);
      return next;
    });
  }, []);

  // Extracted Vocabulary for Vocab Tab
  const extractedVocab = useMemo(() => {
    if (!transcript) return [];
    return extractVideoVocabulary(transcript);
  }, [transcript]);

  const filteredExtractedVocab = useMemo(() => {
    return extractedVocab.filter((item) => {
      if (vocabFilter === 'eszett') return Boolean(item.localMatch);
      if (vocabFilter === 'saved') {
        if (item.localMatch) {
          return Boolean(progress[item.localMatch.wordId]?.saved);
        }
        if (transcript) {
          return wordbookKeySet.has(
            `${transcript.videoId}:${item.cleanWord.toLowerCase()}`,
          );
        }
        return false;
      }
      return true;
    });
  }, [extractedVocab, vocabFilter, progress, transcript, wordbookKeySet]);

  // Cloze Quiz Questions for Cloze Tab
  const clozeQuestions = useMemo(() => {
    if (!transcript) return [];
    return generateVideoClozeQuestions(transcript, {
      maxQuestions: 10,
      seed: clozeSeed,
    });
  }, [transcript, clozeSeed]);

  const currentCloze = clozeQuestions[clozeIndex] ?? null;

  const handleSelectClozeOption = (idx: number) => {
    if (!currentCloze || clozeSelectedOption !== null) return;
    setClozeSelectedOption(idx);
    setClozeAnsweredCount((c) => c + 1);
    if (idx === currentCloze.correctIndex) {
      setClozeCorrectCount((c) => c + 1);
    }
  };

  const handleNextCloze = () => {
    if (clozeIndex + 1 < clozeQuestions.length) {
      const nextIdx = clozeIndex + 1;
      setClozeIndex(nextIdx);
      setClozeSelectedOption(null);
      const nextQ = clozeQuestions[nextIdx];
      if (nextQ) {
        clearListeningModes();
        playPlayerSegment(nextQ.startMs, nextQ.endMs);
      }
    }
  };

  const handleRestartCloze = () => {
    setClozeSeed((s) => s + 1);
    setClozeIndex(0);
    setClozeSelectedOption(null);
    setClozeCorrectCount(0);
    setClozeAnsweredCount(0);
  };

  const selectedWordbookKey =
    selectedWord && transcript
      ? `${transcript.videoId}:${selectedWord.word.cleanWord.toLowerCase()}`
      : null;
  const isSelectedInWordbook = selectedWordbookKey
    ? wordbookKeySet.has(selectedWordbookKey)
    : false;

  const selectedInspectorMeaning = useMemo(() => {
    if (lookupState.result?.entries?.length) {
      const first = lookupState.result.entries[0];
      if (first.definitions[0]) return first.definitions[0];
    }
    if (lookupState.result?.translation) return lookupState.result.translation;
    if (lookupState.localMatch) return lookupState.localMatch.english;
    return '';
  }, [lookupState]);

  const activeWordSegment =
    activeSegmentIndex >= 0 && transcript
      ? transcript.segments[activeSegmentIndex]
      : null;

  return (
    <section aria-label="Watch German YouTube videos" className="space-y-4">
      {/* URL Loader Bar */}
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-3 sm:p-4">
        <form onSubmit={handleSubmitUrl} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <label htmlFor="youtube-url-input" className="sr-only">
              German YouTube video URL or ID
            </label>
            <LinkSimple
              size={16}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-secondary)]"
            />
            <input
              id="youtube-url-input"
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Paste German YouTube URL or video ID (e.g. youtu.be/HldJZwfcGbQ)..."
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] py-2.5 pr-9 pl-9 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:bg-[var(--bg-card)] focus:outline-none sm:text-sm"
            />
            {urlInput ? (
              <button
                type="button"
                onClick={() => setUrlInput('')}
                aria-label="Clear URL input"
                className="pressable absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={loadingTranscript}
            className="pressable inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <PlayCircle size={17} weight="fill" />
            <span>{loadingTranscript ? 'Loading...' : 'Load Video'}</span>
          </button>
        </form>

        {/* Transcript Error Banner */}
        {transcriptError ? (
          <div
            role="alert"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger-border)',
              color: 'var(--danger-text)',
            }}
            className="mt-3 flex flex-col gap-2 rounded-xl border p-3 text-xs sm:flex-row sm:items-start sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p className="font-medium leading-relaxed">{transcriptError.message}</p>
                {transcriptError.availableLanguages &&
                transcriptError.availableLanguages.length > 0 ? (
                  <p className="opacity-90">
                    Available caption languages:{' '}
                    <span className="font-mono">
                      {transcriptError.availableLanguages.join(', ')}
                    </span>
                  </p>
                ) : null}
              </div>
            </div>
            {transcriptError.retryable ? (
              <button
                type="button"
                onClick={() => void loadVideoByUrlOrId(urlInput)}
                className="pressable inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-[var(--danger-border)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-semibold text-[var(--danger-text)]"
              >
                <ArrowCounterClockwise size={13} />
                <span>Retry</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Starter Videos & Recent Videos when no video is active yet (or compact strip above) */}
      {!activeVideoId ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Recommended German Videos
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Click any starter video to practice live word-synced listening, lookup, shadowing, and cloze quizzes.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {STARTER_VIDEOS.map((starter) => (
                <button
                  key={starter.videoId}
                  type="button"
                  onClick={() => void loadVideoByUrlOrId(starter.url)}
                  className="card-hover pressable flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-left hover:bg-[var(--bg-hover)]"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-text)]">
                        {starter.badge}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {starter.level}
                      </span>
                    </div>
                    <h3 className="mt-2.5 text-sm font-semibold text-[var(--text-primary)]">
                      {starter.title}
                    </h3>
                    <p className="mt-0.5 text-xs font-medium text-[var(--text-secondary)]">
                      {starter.author}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {starter.description}
                    </p>
                  </div>

                  <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)]">
                    <PlayCircle size={15} weight="fill" />
                    <span>Open in Watch Mode</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {recentVideos.length > 0 ? (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4">
              <h2 className="mb-2.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                Recent Videos
              </h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {recentVideos.map((item) => (
                  <button
                    key={item.videoId}
                    type="button"
                    onClick={() =>
                      void loadVideoByUrlOrId(
                        `https://www.youtube.com/watch?v=${item.videoId}`,
                      )
                    }
                    className="pressable flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5 text-left hover:bg-[var(--bg-hover)]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-secondary)]">
                        {item.author} ·{' '}
                        {item.timingSource === 'word' ? 'Word-timed' : 'Estimated'}
                      </p>
                    </div>
                    <ArrowRight size={14} className="shrink-0 text-[var(--text-secondary)]" />
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        /* Active Player + Transcript/Learning Workspace */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left Column: Player, Intensive Controls, Word Inspector */}
          <div className="space-y-4 lg:col-span-5">
            {/* Video Player Card */}
            <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)]">
              <div className="relative aspect-video w-full bg-black">
                <div ref={playerContainerRef} className="h-full w-full" />
              </div>

              {player.error ? (
                <div
                  role="alert"
                  style={{
                    backgroundColor: 'var(--danger-bg)',
                    borderColor: 'var(--danger-border)',
                    color: 'var(--danger-text)',
                  }}
                  className="flex items-start gap-2 border-t px-3.5 py-2.5 text-xs"
                >
                  <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0" />
                  <p className="leading-relaxed">{player.error}</p>
                </div>
              ) : null}

              {/* Video Metadata & Timing Badges */}
              {transcript ? (
                <div className="border-t border-[var(--border-default)] px-3.5 py-3">
                  <h2 className="text-sm font-bold leading-snug text-[var(--text-primary)]">
                    {transcript.title}
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-medium text-[var(--text-secondary)]">
                      {transcript.author}
                    </span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[var(--accent-text)]">
                      {transcript.timingSource === 'word'
                        ? 'Word-timed'
                        : 'Estimated timing'}
                    </span>
                    <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--text-secondary)]">
                      {transcript.isAutoGenerated ? 'Auto-generated' : 'Manual captions'}
                    </span>
                    <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[var(--text-secondary)]">
                      {transcript.languageCode}
                      {transcript.hasEnglishTrack ? ' + EN' : ''}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Intensive Listening & Shadowing Controls */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-3.5 space-y-3">
              {/* Primary transport + line navigation */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    disabled={!player.playerReady}
                    className="pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    {player.isPlaying ? (
                      <>
                        <Pause size={14} weight="fill" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play size={14} weight="fill" />
                        <span>Play</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handlePrevLine}
                    disabled={!transcript || transcript.segments.length === 0}
                    title="Previous line"
                    className="pressable inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  >
                    <SkipBack size={13} weight="fill" />
                    <span>Prev</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleReplayLine}
                    disabled={!transcript || transcript.segments.length === 0}
                    title="Replay active line"
                    className="pressable inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  >
                    <ArrowCounterClockwise size={13} />
                    <span>Replay</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleNextLine}
                    disabled={!transcript || transcript.segments.length === 0}
                    title="Next line"
                    className="pressable inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  >
                    <span>Next</span>
                    <SkipForward size={13} weight="fill" />
                  </button>
                </div>

                <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                  {formatTimestamp(player.currentTimeMs)}
                  {player.durationMs > 0
                    ? ` / ${formatTimestamp(player.durationMs)}`
                    : ''}
                </span>
              </div>

              {/* Speed Presets + Loop Line + Shadow Pause */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5">
                <div className="flex flex-wrap items-center gap-1">
                  {SPEED_PRESETS.map((rate) => {
                    const active = Math.abs(player.playbackRate - rate) < 0.03;
                    return (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => {
                          setPreferredRate(rate);
                          setPlayerRate(rate);
                        }}
                        className={`pressable rounded-md border px-2 py-1 font-mono text-[11px] font-medium ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {rate}x
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleToggleLoopLine}
                    disabled={!transcript || transcript.segments.length === 0}
                    aria-pressed={loopSegmentIndex !== null}
                    className={`pressable inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium disabled:opacity-40 ${
                      loopSegmentIndex !== null
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Repeat size={13} weight={loopSegmentIndex !== null ? 'bold' : 'regular'} />
                    <span>Loop Line</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleShadowMode}
                    disabled={!transcript || transcript.segments.length === 0}
                    aria-pressed={shadowMode}
                    className={`pressable inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium disabled:opacity-40 ${
                      shadowMode
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Timer size={13} weight={shadowMode ? 'fill' : 'regular'} />
                    <span>Shadow Pause</span>
                  </button>
                </div>
              </div>

              {/* Shadow Pause Countdown Banner */}
              {shadowMode && shadowCountdown !== null ? (
                <div
                  style={{
                    backgroundColor: 'var(--learning-bg)',
                    borderColor: 'var(--learning-border)',
                    color: 'var(--learning-text)',
                  }}
                  className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                >
                  <span className="font-medium">
                    Repeat aloud now — next line in{' '}
                    <strong className="font-mono">{shadowCountdown}s</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShadowCountdown(0)}
                    className="pressable rounded-md border border-[var(--learning-border)] bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-semibold"
                  >
                    Next now
                  </button>
                </div>
              ) : null}

              {/* Active line preview bar on smaller viewports */}
              {activeWordSegment ? (() => {
                const activeWordInSegIdx = activeWordSegment.words.findIndex(
                  (w) => w.index === activeWordIndex,
                );
                const previewEnglish =
                  activeWordSegment.englishText ||
                  (lineTranslations[activeWordSegment.index]?.status === 'ready'
                    ? lineTranslations[activeWordSegment.index]?.text
                    : undefined);
                return (
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs lg:hidden">
                    <p className="font-medium leading-relaxed text-[var(--text-primary)]">
                      {activeWordSegment.words.map((word, wIdx) => (
                        <span key={word.id}>
                          {wIdx > 0 ? ' ' : ''}
                          <span
                            className={
                              word.index === activeWordIndex
                                ? 'speech-word-active px-0.5'
                                : undefined
                            }
                          >
                            {word.text}
                          </span>
                        </span>
                      ))}
                    </p>
                    {showEnglish && previewEnglish ? (
                      <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">
                        {renderSyncedTranslation(
                          previewEnglish,
                          activeWordInSegIdx,
                          activeWordSegment.words.length,
                        )}
                      </p>
                    ) : null}
                  </div>
                );
              })() : null}
            </div>

            {/* Word Meaning Inspector */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4">
              {!selectedWord ? (
                <div className="py-3 text-center">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    Word Meaning Inspector
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    Click any German word in the transcript to jump to that moment, view ESZETT grammar & Wiktionary meanings, hear isolated pronunciation, or save it to your deck.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Inspector Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {lookupState.localMatch?.article ? (
                          <ArticleBadge
                            article={lookupState.localMatch.article}
                            size="sm"
                            align="left"
                          />
                        ) : null}
                        <h3 className="text-lg font-bold text-[var(--text-primary)]">
                          {lookupState.localMatch?.german ??
                            selectedWord.word.cleanWord}
                        </h3>
                        {lookupState.localMatch?.plural ? (
                          <span className="text-xs text-[var(--text-secondary)]">
                            pl. {lookupState.localMatch.plural}
                          </span>
                        ) : null}
                        {selectedWord.word.cleanWord !==
                          lookupState.localMatch?.german &&
                        lookupState.localMatch ? (
                          <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                            in text: {selectedWord.word.cleanWord}
                          </span>
                        ) : null}
                      </div>

                      {lookupState.result?.lemma &&
                      lookupState.result.lemma.toLowerCase() !==
                        selectedWord.word.cleanWord.toLowerCase() ? (
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          Lemma:{' '}
                          <strong className="font-medium text-[var(--text-primary)]">
                            {lookupState.result.lemma}
                          </strong>
                          {lookupState.result.inflectionNote
                            ? ` (${lookupState.result.inflectionNote})`
                            : ''}
                        </p>
                      ) : lookupState.result?.inflectionNote ? (
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          {lookupState.result.inflectionNote}
                        </p>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        clearListeningModes();
                        seekToMs(selectedWord.word.startMs, { autoPlay: true });
                      }}
                      className="pressable shrink-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--accent-text)] hover:bg-[var(--bg-hover)]"
                    >
                      {formatTimestamp(selectedWord.word.startMs)}
                    </button>
                  </div>

                  {/* Listen / Save Actions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!speechSupported}
                      onClick={() => {
                        const speakTarget = lookupState.localMatch?.article
                          ? `${lookupState.localMatch.article} ${lookupState.localMatch.german}`
                          : selectedWord.word.cleanWord;
                        handleSpeakGerman(
                          speakTarget,
                          'normal',
                          `watch-word-${selectedWord.word.id}-normal`,
                        );
                      }}
                      className={`pressable inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
                        speakingKey === `watch-word-${selectedWord.word.id}-normal`
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <SpeakerHigh size={14} weight="fill" />
                      <span>Listen</span>
                    </button>

                    <button
                      type="button"
                      disabled={!speechSupported}
                      onClick={() => {
                        const speakTarget = lookupState.localMatch?.article
                          ? `${lookupState.localMatch.article} ${lookupState.localMatch.german}`
                          : selectedWord.word.cleanWord;
                        handleSpeakGerman(
                          speakTarget,
                          'slow',
                          `watch-word-${selectedWord.word.id}-slow`,
                        );
                      }}
                      className={`pressable inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium disabled:opacity-50 ${
                        speakingKey === `watch-word-${selectedWord.word.id}-slow`
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Metronome size={14} />
                      <span>Slow</span>
                    </button>

                    {lookupState.localMatch ? (
                      <>
                        {(() => {
                          const lm = lookupState.localMatch;
                          const wp = progress[lm.wordId];
                          const saved = wp?.saved ?? false;
                          const status: WordStatus = wp?.status ?? 'new';
                          const statusInfo = STATUS_META[status];
                          const StatusIcon = statusInfo.Icon;
                          return (
                            <>
                              <button
                                type="button"
                                onClick={() => onToggleSave(lm.wordId)}
                                aria-pressed={saved}
                                className={`pressable inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                                  saved
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                    : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <BookmarkSimple
                                  size={14}
                                  weight={saved ? 'fill' : 'regular'}
                                />
                                <span>{saved ? 'Saved' : 'Save'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => onCycleStatus(lm.wordId)}
                                style={statusInfo.style}
                                className="pressable inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium"
                              >
                                <StatusIcon
                                  size={12}
                                  weight={status === 'mastered' ? 'fill' : 'regular'}
                                />
                                <span>{statusInfo.label}</span>
                              </button>
                            </>
                          );
                        })()}
                      </>
                    ) : transcript && selectedWordbookKey ? (
                      <button
                        type="button"
                        onClick={() =>
                          toggleWordbookEntry({
                            key: selectedWordbookKey,
                            word: selectedWord.word.cleanWord,
                            meaning:
                              selectedInspectorMeaning ||
                              selectedWord.segment.text,
                            partOfSpeech:
                              lookupState.result?.entries[0]?.partOfSpeech,
                            videoId: transcript.videoId,
                            videoTitle: transcript.title,
                            timestampMs: selectedWord.word.startMs,
                            contextLine: selectedWord.segment.text,
                          })
                        }
                        className={`pressable inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                          isSelectedInWordbook
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <BookmarkSimple
                          size={14}
                          weight={isSelectedInWordbook ? 'fill' : 'regular'}
                        />
                        <span>
                          {isSelectedInWordbook
                            ? 'In Video Wordbook'
                            : 'Save to Wordbook'}
                        </span>
                      </button>
                    ) : null}
                  </div>

                  {/* ESZETT Dictionary Card Details */}
                  {lookupState.localMatch ? (
                    <div className="space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          {lookupState.localMatch.english}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          ESZETT {lookupState.localMatch.level} ·{' '}
                          {lookupState.localMatch.pos}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2">
                        <span>
                          Say:{' '}
                          <strong className="font-medium text-[var(--accent-text)]">
                            {lookupState.localMatch.phonetic}
                          </strong>
                        </span>
                        <span className="font-mono text-[var(--text-secondary)]">
                          {lookupState.localMatch.ipa}
                        </span>
                      </div>

                      {lookupState.localMatch.compoundParts ? (
                        <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border-default)] pt-2 text-[11px]">
                          <PuzzlePiece
                            size={12}
                            className="shrink-0 text-[var(--accent-text)]"
                          />
                          {lookupState.localMatch.compoundParts.map((part, idx) => (
                            <span
                              key={`${part.part}-${idx}`}
                              className="inline-flex items-center gap-1"
                            >
                              {idx > 0 ? <span className="opacity-60">+</span> : null}
                              <span className="rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-1.5 py-0.5">
                                <strong className="font-medium text-[var(--text-primary)]">
                                  {part.article
                                    ? `${part.article} ${part.part}`
                                    : part.part}
                                </strong>{' '}
                                <span className="opacity-80">({part.meaning})</span>
                              </span>
                            </span>
                          ))}
                        </div>
                      ) : null}

                      <div className="border-t border-[var(--border-default)] pt-2">
                        <p className="font-medium text-[var(--text-primary)]">
                          {lookupState.localMatch.exampleDe}
                        </p>
                        <p className="text-[var(--text-secondary)]">
                          {lookupState.localMatch.exampleEn}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  {/* Wiktionary & MyMemory Meanings */}
                  {lookupState.status === 'loading' ? (
                    <div className="space-y-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
                      <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--bg-hover)]" />
                      <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--bg-hover)]" />
                    </div>
                  ) : lookupState.result ? (
                    <div className="space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs">
                      {lookupState.result.entries.length > 0 ? (
                        lookupState.result.entries.map((entry, idx) => (
                          <div key={`${entry.partOfSpeech}-${idx}`}>
                            <span className="font-mono text-[11px] font-semibold uppercase text-[var(--accent-text)]">
                              {entry.partOfSpeech}
                            </span>
                            <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--text-primary)]">
                              {entry.definitions.map((def, defIdx) => (
                                <li key={defIdx}>{def}</li>
                              ))}
                            </ul>
                          </div>
                        ))
                      ) : lookupState.result.translation ? (
                        <div>
                          <span className="font-mono text-[11px] font-semibold uppercase text-[var(--accent-text)]">
                            Translation
                          </span>
                          <p className="mt-1 text-sm font-medium text-[var(--text-primary)]">
                            {lookupState.result.translation}
                          </p>
                        </div>
                      ) : (
                        <p className="text-[var(--text-secondary)]">
                          No remote dictionary entry found for this form.
                        </p>
                      )}

                      {lookupState.result.translation &&
                      lookupState.result.entries.length > 0 ? (
                        <p className="border-t border-[var(--border-default)] pt-1.5 text-[var(--text-secondary)]">
                          Quick translation:{' '}
                          <span className="font-medium text-[var(--text-primary)]">
                            {lookupState.result.translation}
                          </span>
                        </p>
                      ) : null}

                      <p className="text-[11px] text-[var(--text-muted)]">
                        Source: {lookupState.result.source}
                      </p>
                    </div>
                  ) : lookupState.error ? (
                    <p className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 text-xs text-[var(--text-secondary)]">
                      {lookupState.error}
                    </p>
                  ) : null}

                  {/* Context Line */}
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-2 text-xs">
                    <span className="text-[11px] font-medium text-[var(--text-muted)] uppercase">
                      Context in video
                    </span>
                    <p className="mt-0.5 text-[var(--text-primary)]">
                      {selectedWord.segment.text}
                    </p>
                    {selectedWord.segment.englishText ? (
                      <p className="mt-0.5 text-[var(--text-secondary)]">
                        {selectedWord.segment.englishText}
                      </p>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Tabs (Transcript / Vocab / Cloze) */}
          <div className="flex flex-col rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] lg:col-span-7">
            {/* Tab Bar + Switch Video */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] p-3">
              <div className="flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-0.5">
                {(
                  [
                    { id: 'transcript', label: 'Transcript', Icon: TextAlignLeft },
                    { id: 'vocab', label: 'Vocab', Icon: Books },
                    { id: 'cloze', label: 'Cloze Quiz', Icon: Exam },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectTab(id)}
                      className={`pressable inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                        active
                          ? 'bg-[var(--bg-card)] text-[var(--accent-text)] shadow-xs'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon size={14} weight={active ? 'fill' : 'regular'} />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  loadReqIdRef.current += 1;
                  clearListeningModes();
                  pausePlayer();
                  setLoadingTranscript(false);
                  setActiveVideoId(null);
                  setTranscript(null);
                  setTranscriptError(null);
                }}
                className="pressable rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                All Videos
              </button>
            </div>

            {/* Loading Skeleton */}
            {loadingTranscript ? (
              <div className="space-y-3 p-4">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
                  >
                    <div className="h-3 w-16 animate-pulse rounded bg-[var(--bg-hover)]" />
                    <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--bg-hover)]" />
                    <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--bg-hover)]" />
                  </div>
                ))}
              </div>
            ) : !transcript ? (
              <div className="p-6 text-center text-xs text-[var(--text-secondary)]">
                {transcriptError
                  ? 'Fix or change the YouTube URL above to load synchronized German captions.'
                  : 'Waiting for transcript data...'}
              </div>
            ) : activeTab === 'transcript' ? (
              <>
                {/* Transcript Options Bar */}
                <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={followPlayback}
                      onChange={(e) => setFollowPlayback(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--accent)]"
                    />
                    <Crosshair size={13} className="text-[var(--accent-text)]" />
                    <span>Follow playback</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={showEnglish}
                      onChange={(e) => setShowEnglish(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--accent)]"
                    />
                    <Translate size={13} className="text-[var(--accent-text)]" />
                    <span>English</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={highlightVocab}
                      onChange={(e) => setHighlightVocab(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--accent)]"
                    />
                    <Eye size={13} className="text-[var(--accent-text)]" />
                    <span>Vocab overlay</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={autoPauseOnWordClick}
                      onChange={(e) => setAutoPauseOnWordClick(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--accent)]"
                    />
                    <span>Pause on word click</span>
                  </label>
                </div>

                {/* Scrollable Synced Transcript */}
                <div
                  ref={transcriptScrollRef}
                  className="max-h-[58dvh] space-y-2 overflow-y-auto p-3 sm:p-4 lg:max-h-[68vh]"
                >
                  {transcript.segments.map((segment) => {
                    const isSegActive = segment.index === activeSegmentIndex;
                    const isSegLooped = segment.index === loopSegmentIndex;
                    const lineTrans = lineTranslations[segment.index];

                    return (
                      <div
                        key={segment.index}
                        ref={(el) => {
                          if (el) segmentRefs.current.set(segment.index, el);
                          else segmentRefs.current.delete(segment.index);
                        }}
                        className={`rounded-xl border p-3 transition-colors ${
                          isSegActive
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleSegmentSeek(segment, true)}
                            title="Jump to this line"
                            className={`pressable mt-0.5 shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                              isSegActive
                                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {formatTimestamp(segment.startMs)}
                          </button>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm leading-relaxed ${
                                segment.isNonSpeech
                                  ? 'italic text-[var(--text-muted)]'
                                  : 'font-medium text-[var(--text-primary)]'
                              }`}
                            >
                              {segment.words.map((word, wIdx) => {
                                const isActiveWord = word.index === activeWordIndex;
                                const isSelected = selectedWord?.word.id === word.id;
                                const match = vocabMatchesByWordIndex[word.index];
                                const wp = match ? progress[match.wordId] : undefined;

                                let overlayClass = '';
                                if (!isActiveWord && highlightVocab && match) {
                                  if (wp?.status === 'mastered') {
                                    overlayClass =
                                      'underline decoration-[var(--mastered-text)] decoration-2 underline-offset-4';
                                  } else if (wp?.status === 'learning' || wp?.saved) {
                                    overlayClass =
                                      'underline decoration-[var(--learning-text)] decoration-2 underline-offset-4';
                                  } else {
                                    overlayClass =
                                      'underline decoration-dotted decoration-[var(--accent)] underline-offset-4';
                                  }
                                }

                                return (
                                  <span key={word.id}>
                                    {wIdx > 0 ? ' ' : ''}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleInspectWord(word, segment, {
                                          seek: true,
                                        })
                                      }
                                      className={`inline cursor-pointer rounded px-0.5 text-left transition-colors hover:bg-[var(--bg-hover)] ${
                                        isActiveWord
                                          ? 'speech-word-active'
                                          : isSelected
                                            ? 'ring-1 ring-[var(--accent)] bg-[var(--bg-card)]'
                                            : overlayClass
                                      }`}
                                    >
                                      {word.text}
                                    </button>
                                  </span>
                                );
                              })}
                            </p>

                            {/* English Subtitle or Auto-Translated Line with Synced Highlight */}
                            {showEnglish && !segment.isNonSpeech ? (() => {
                              const activeWordInSegIdx = segment.words.findIndex(
                                (w) => w.index === activeWordIndex,
                              );
                              const resolvedEnglish =
                                segment.englishText ||
                                (lineTrans?.status === 'ready' ? lineTrans.text : undefined);
                              if (resolvedEnglish) {
                                return (
                                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                                    {renderSyncedTranslation(
                                      resolvedEnglish,
                                      activeWordInSegIdx,
                                      segment.words.length,
                                    )}
                                  </p>
                                );
                              }
                              if (lineTrans?.status === 'error') {
                                return (
                                  <p className="mt-1 text-[11px] text-[var(--danger-text)]">
                                    {lineTrans.error}
                                  </p>
                                );
                              }
                              return (
                                <button
                                  type="button"
                                  disabled={lineTrans?.status === 'loading'}
                                  onClick={() => void handleTranslateLine(segment)}
                                  className="pressable mt-1.5 inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                                >
                                  <Translate size={11} />
                                  <span>
                                    {lineTrans?.status === 'loading'
                                      ? 'Translating...'
                                      : 'Translate line'}
                                  </span>
                                </button>
                              );
                            })() : null}
                          </div>

                          {isSegLooped ? (
                            <span
                              title="Looping this line"
                              className="shrink-0 rounded-full bg-[var(--accent)] p-1 text-white"
                            >
                              <Repeat size={11} weight="bold" />
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : activeTab === 'vocab' ? (
              /* Vocab Tab */
              <div className="max-h-[68vh] space-y-5 overflow-y-auto p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      Video Vocabulary ({filteredExtractedVocab.length})
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Unique German words from this video, ranked by ESZETT core relevance and frequency.
                    </p>
                  </div>

                  <div className="flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-0.5 text-xs">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'eszett', label: 'ESZETT Core' },
                        { id: 'saved', label: 'Saved' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setVocabFilter(f.id)}
                        className={`pressable rounded-md px-2.5 py-1 font-medium ${
                          vocabFilter === f.id
                            ? 'bg-[var(--bg-card)] text-[var(--accent-text)] shadow-xs'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredExtractedVocab.length === 0 ? (
                  <p className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-center text-xs text-[var(--text-secondary)]">
                    No vocabulary items match this filter yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {filteredExtractedVocab.slice(0, 80).map((item) => {
                      const lm = item.localMatch;
                      const wp = lm ? progress[lm.wordId] : undefined;
                      const isSavedEszett = Boolean(wp?.saved);
                      const wbKey = `${transcript.videoId}:${item.cleanWord.toLowerCase()}`;
                      const isSavedWb = wordbookKeySet.has(wbKey);
                      const targetSegment =
                        transcript.segments[item.firstSegmentIndex] ??
                        transcript.segments[0];

                      return (
                        <div
                          key={item.key}
                          className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {lm?.article ? (
                                <ArticleBadge article={lm.article} size="sm" />
                              ) : null}
                              <span className="text-sm font-semibold text-[var(--text-primary)]">
                                {item.word}
                              </span>
                              <span className="rounded bg-[var(--bg-card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                                {item.count}x
                              </span>
                              {lm ? (
                                <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-card)] px-2 py-0.5 font-mono text-[10px] text-[var(--accent-text)]">
                                  {lm.level} · {lm.pos}
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                              {lm ? lm.english : item.contextText}
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                clearListeningModes();
                                setActiveTab('transcript');
                                seekToMs(item.firstTimestampMs, {
                                  autoPlay: true,
                                });
                              }}
                              className="pressable rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-2 py-1 font-mono text-[11px] text-[var(--accent-text)] hover:bg-[var(--bg-hover)]"
                            >
                              {formatTimestamp(item.firstTimestampMs)}
                            </button>

                            <button
                              type="button"
                              disabled={!speechSupported}
                              onClick={() =>
                                handleSpeakGerman(
                                  lm?.article ? `${lm.article} ${lm.german}` : item.word,
                                  'normal',
                                  `vocab-list-${item.key}`,
                                )
                              }
                              aria-label={`Listen to ${item.word}`}
                              className="pressable rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                            >
                              <SpeakerHigh size={14} />
                            </button>

                            {targetSegment ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const w =
                                    targetSegment.words.find(
                                      (tw) =>
                                        tw.cleanWord.toLowerCase() ===
                                        item.cleanWord.toLowerCase(),
                                    ) ?? targetSegment.words[0];
                                  if (w) {
                                    void handleInspectWord(w, targetSegment, {
                                      seek: false,
                                    });
                                  }
                                }}
                                className="pressable rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                              >
                                Inspect
                              </button>
                            ) : null}

                            {lm ? (
                              <button
                                type="button"
                                onClick={() => onToggleSave(lm.wordId)}
                                aria-pressed={isSavedEszett}
                                className={`pressable rounded-lg border p-1.5 ${
                                  isSavedEszett
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                    : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                                aria-label={
                                  isSavedEszett ? 'Remove bookmark' : 'Save word'
                                }
                              >
                                <BookmarkSimple
                                  size={14}
                                  weight={isSavedEszett ? 'fill' : 'regular'}
                                />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  toggleWordbookEntry({
                                    key: wbKey,
                                    word: item.cleanWord,
                                    meaning: item.contextText,
                                    videoId: transcript.videoId,
                                    videoTitle: transcript.title,
                                    timestampMs: item.firstTimestampMs,
                                    contextLine: item.contextText,
                                  })
                                }
                                aria-pressed={isSavedWb}
                                className={`pressable rounded-lg border p-1.5 ${
                                  isSavedWb
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                    : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                                aria-label={
                                  isSavedWb
                                    ? 'Remove from Video Wordbook'
                                    : 'Save to Video Wordbook'
                                }
                              >
                                <BookmarkSimple
                                  size={14}
                                  weight={isSavedWb ? 'fill' : 'regular'}
                                />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Saved Video Wordbook Section */}
                <div className="border-t border-[var(--border-default)] pt-4">
                  <h4 className="mb-2 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                    Saved Video Wordbook ({wordbook.length})
                  </h4>
                  {wordbook.length === 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Words saved from outside the core ESZETT deck appear here with their video timestamp.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {wordbook.map((entry) => (
                        <div
                          key={entry.key}
                          className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <strong className="font-semibold text-[var(--text-primary)]">
                                {entry.word}
                              </strong>
                              {entry.partOfSpeech ? (
                                <span className="font-mono text-[10px] text-[var(--accent-text)] uppercase">
                                  {entry.partOfSpeech}
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-[var(--text-primary)]">
                              {entry.meaning}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                              {entry.videoTitle} · {formatTimestamp(entry.timestampMs)}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (entry.videoId === transcript.videoId) {
                                  clearListeningModes();
                                  setActiveTab('transcript');
                                  seekToMs(entry.timestampMs, { autoPlay: true });
                                } else {
                                  void loadVideoByUrlOrId(
                                    `https://www.youtube.com/watch?v=${entry.videoId}`,
                                    Math.floor(entry.timestampMs / 1000),
                                  );
                                }
                              }}
                              className="pressable rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-2 py-1 font-mono text-[11px] text-[var(--accent-text)]"
                            >
                              Jump
                            </button>
                            <button
                              type="button"
                              onClick={() => removeWordbookEntry(entry.key)}
                              aria-label={`Remove ${entry.word} from wordbook`}
                              className="pressable rounded border border-[var(--border-default)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--danger-text)]"
                            >
                              <Trash size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Cloze Quiz Tab */
              <div className="space-y-4 p-4">
                {clozeQuestions.length === 0 || !currentCloze ? (
                  <p className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-center text-xs text-[var(--text-secondary)]">
                    This transcript does not have enough multi-word German lines for a listening cloze quiz.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-[var(--text-primary)]">
                        Round {clozeIndex + 1} / {clozeQuestions.length}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-[var(--text-secondary)]">
                          Score:{' '}
                          <strong className="text-[var(--text-primary)]">
                            {clozeCorrectCount}
                          </strong>{' '}
                          / {clozeAnsweredCount}
                        </span>
                        <button
                          type="button"
                          onClick={handleRestartCloze}
                          className="pressable inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <ArrowCounterClockwise size={12} />
                          <span>New Round</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            clearListeningModes();
                            playPlayerSegment(currentCloze.startMs, currentCloze.endMs);
                          }}
                          className="pressable inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                        >
                          <Play size={14} weight="fill" />
                          <span>Play Video Clip</span>
                        </button>

                        {currentCloze.englishText ? (
                          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                            <input
                              type="checkbox"
                              checked={clozeShowEnglishHint}
                              onChange={(e) => setClozeShowEnglishHint(e.target.checked)}
                              className="h-3.5 w-3.5 accent-[var(--accent)]"
                            />
                            <span>English hint</span>
                          </label>
                        ) : null}
                      </div>

                      <p className="text-base font-semibold leading-relaxed text-[var(--text-primary)]">
                        {clozeSelectedOption === null
                          ? currentCloze.promptText
                          : currentCloze.fullText}
                      </p>

                      {clozeShowEnglishHint && currentCloze.englishText ? (
                        <p className="text-xs text-[var(--text-secondary)]">
                          {currentCloze.englishText}
                        </p>
                      ) : null}

                      <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                        {currentCloze.options.map((opt, idx) => {
                          const answered = clozeSelectedOption !== null;
                          const isCorrectOpt = idx === currentCloze.correctIndex;
                          const isChosen = idx === clozeSelectedOption;

                          let styleObj: CSSProperties | undefined;
                          let extraClass =
                            'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]';

                          if (answered) {
                            if (isCorrectOpt) {
                              styleObj = {
                                backgroundColor: 'var(--mastered-bg)',
                                borderColor: 'var(--mastered-border)',
                                color: 'var(--mastered-text)',
                              };
                              extraClass = '';
                            } else if (isChosen) {
                              styleObj = {
                                backgroundColor: 'var(--danger-bg)',
                                borderColor: 'var(--danger-border)',
                                color: 'var(--danger-text)',
                              };
                              extraClass = '';
                            }
                          }

                          return (
                            <button
                              key={`${currentCloze.id}-${opt}-${idx}`}
                              type="button"
                              disabled={answered}
                              onClick={() => handleSelectClozeOption(idx)}
                              style={styleObj}
                              className={`pressable rounded-lg border px-3 py-2.5 text-left text-sm font-semibold disabled:cursor-default ${extraClass}`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>

                      {clozeSelectedOption !== null ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3 text-xs">
                          <span
                            className="font-semibold"
                            style={{
                              color:
                                clozeSelectedOption === currentCloze.correctIndex
                                  ? 'var(--mastered-text)'
                                  : 'var(--danger-text)',
                            }}
                          >
                            {clozeSelectedOption === currentCloze.correctIndex
                              ? 'Correct'
                              : `Answer: ${currentCloze.targetWord}`}
                          </span>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                clearListeningModes();
                                setActiveTab('transcript');
                                seekToMs(currentCloze.startMs, {
                                  autoPlay: true,
                                });
                              }}
                              className="pressable rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--accent-text)]"
                            >
                              Jump to {formatTimestamp(currentCloze.startMs)}
                            </button>

                            {clozeIndex + 1 < clozeQuestions.length ? (
                              <button
                                type="button"
                                onClick={handleNextCloze}
                                className="pressable inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--accent-hover)]"
                              >
                                <span>Next Clip</span>
                                <ArrowRight size={13} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={handleRestartCloze}
                                className="pressable inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--accent-hover)]"
                              >
                                <ArrowCounterClockwise size={13} />
                                <span>Play Again</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
