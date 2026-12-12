import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkSimple,
  Check,
  Metronome,
  Microphone,
  Pause,
  Play,
  PuzzlePiece,
  Repeat,
  Shuffle,
  SpeakerHigh,
  Stop,
  Trash,
} from '@phosphor-icons/react';
import { CATEGORIES, CATEGORY_BY_ID } from '../data/categories';
import { COMPOUND_PARTS } from '../data/compounds';
import { WORD_BY_ID, WORDS } from '../data/words';
import {
  isRecordingSupported,
  startVoiceRecording,
  type ActiveRecording,
} from '../lib/recorder';
import { getIntervalHint, isWordDue, type ReviewRating } from '../lib/srs';
import type { SpeechBoundary } from '../lib/speech';
import { loadViewState, saveViewStatePatch } from '../lib/storage';
import type {
  CefrLevel,
  FlashcardDeckScope,
  WordEntry,
  WordProgress,
  WordStatus,
} from '../types/vocab';
import { ArticleBadge } from './ArticleBadge';
import { HighlightedText } from './HighlightedText';

interface FlashcardViewProps {
  progress: Record<number, WordProgress>;
  speakingKey: string | null;
  speakingBoundary: SpeechBoundary | null;
  speechSupported: boolean;
  autoSpeak: boolean;
  expandExamples: boolean;
  onToggleAutoSpeak: (val: boolean) => void;
  onSpeak: (
    text: string,
    mode: 'normal' | 'slow',
    key: string,
    onComplete?: () => void,
  ) => void;
  onStopSpeaking: () => void;
  onRateWord: (id: number, rating: ReviewRating) => void;
  onToggleSave: (id: number) => void;
}

type DeckScope = FlashcardDeckScope;
type ShadowPhase = 'idle' | 'listening' | 'speak' | 'done';

const STATUS_BADGE_STYLE: Record<WordStatus, { label: string; style: CSSProperties }> = {
  new: {
    label: 'New',
    style: {
      backgroundColor: 'var(--bg-subtle)',
      color: 'var(--text-secondary)',
      borderColor: 'var(--border-default)',
    },
  },
  learning: {
    label: 'Learning',
    style: {
      backgroundColor: 'var(--learning-bg)',
      color: 'var(--learning-text)',
      borderColor: 'var(--learning-border)',
    },
  },
  mastered: {
    label: 'Mastered',
    style: {
      backgroundColor: 'var(--mastered-bg)',
      color: 'var(--mastered-text)',
      borderColor: 'var(--mastered-border)',
    },
  },
};

function formatAudioSec(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function matchesScope(
  word: WordEntry,
  scope: DeckScope,
  level: 'all' | CefrLevel,
  progress: Record<number, WordProgress>,
): boolean {
  if (level !== 'all' && word.level !== level) return false;
  const wp = progress[word.id];
  if (scope === 'due') return isWordDue(wp);
  if (scope === 'saved') return Boolean(wp?.saved);
  if (scope !== 'all' && word.category !== scope) return false;
  return true;
}

export function FlashcardView({
  progress,
  speakingKey,
  speakingBoundary,
  speechSupported,
  autoSpeak,
  expandExamples,
  onToggleAutoSpeak,
  onSpeak,
  onStopSpeaking,
  onRateWord,
  onToggleSave,
}: FlashcardViewProps) {
  const [initialFlashcards] = useState(() => loadViewState().flashcards);
  const [scope, setScope] = useState<DeckScope>(initialFlashcards.scope);
  const [level, setLevel] = useState<'all' | CefrLevel>(initialFlashcards.level);
  const [showPhoneticFront, setShowPhoneticFront] = useState(
    initialFlashcards.showPhoneticFront,
  );
  const [shadowMode, setShadowMode] = useState(initialFlashcards.shadowMode);
  const [queueIds, setQueueIds] = useState<number[]>(() =>
    WORDS.filter((w) =>
      matchesScope(w, initialFlashcards.scope, initialFlashcards.level, progress),
    ).map((w) => w.id),
  );
  const [index, setIndex] = useState(() =>
    queueIds.length > 0 ? Math.min(initialFlashcards.index, queueIds.length - 1) : 0,
  );
  const [flipped, setFlipped] = useState(false);

  useEffect(() => {
    saveViewStatePatch({
      flashcards: {
        scope,
        level,
        showPhoneticFront,
        shadowMode,
        index,
      },
    });
  }, [scope, level, showPhoneticFront, shadowMode, index]);

  // Shadowing timer & local MediaRecorder state
  const [shadowPhase, setShadowPhase] = useState<ShadowPhase>('idle');
  const [speakPct, setSpeakPct] = useState(0);
  const shadowRunIdRef = useRef(0);
  const shadowTimerRef = useRef<number | null>(null);
  const shadowIntervalRef = useRef<number | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [recordingSec, setRecordingSec] = useState(0);
  const [isPlayingRecording, setIsPlayingRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [playbackTime, setPlaybackTime] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const activeRecordingRef = useRef<ActiveRecording | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const canRecord = useMemo(() => isRecordingSupported(), []);

  const clearShadowTimers = useCallback(() => {
    shadowRunIdRef.current += 1;
    if (shadowTimerRef.current !== null) {
      window.clearTimeout(shadowTimerRef.current);
      shadowTimerRef.current = null;
    }
    if (shadowIntervalRef.current !== null) {
      window.clearInterval(shadowIntervalRef.current);
      shadowIntervalRef.current = null;
    }
    setShadowPhase('idle');
    setSpeakPct(0);
  }, []);

  const clearRecording = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlayingRecording(false);
    setPlaybackTime(0);
    setRecordedDuration(0);
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (activeRecordingRef.current) {
      activeRecordingRef.current.cancel();
      activeRecordingRef.current = null;
    }
    setIsRecording(false);
    setMicLevel(0);
    setRecordingSec(0);
    setRecordedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setMicError(null);
  }, []);

  const matchingIds = useMemo(
    () => WORDS.filter((word) => matchesScope(word, scope, level, progress)).map((w) => w.id),
    [scope, level, progress],
  );

  const rebuildDeck = useCallback(
    (shouldShuffle: boolean) => {
      clearShadowTimers();
      clearRecording();
      const next = shouldShuffle ? shuffleArray(matchingIds) : [...matchingIds];
      setQueueIds(next);
      setIndex(0);
      setFlipped(false);
    },
    [matchingIds, clearShadowTimers, clearRecording],
  );

  const handleScopeChange = (nextScope: DeckScope) => {
    clearShadowTimers();
    clearRecording();
    setScope(nextScope);
    const next = WORDS.filter((word) =>
      matchesScope(word, nextScope, level, progress),
    ).map((w) => w.id);
    setQueueIds(next);
    setIndex(0);
    setFlipped(false);
  };

  const handleLevelChange = (nextLevel: 'all' | CefrLevel) => {
    clearShadowTimers();
    clearRecording();
    setLevel(nextLevel);
    const next = WORDS.filter((word) =>
      matchesScope(word, scope, nextLevel, progress),
    ).map((w) => w.id);
    setQueueIds(next);
    setIndex(0);
    setFlipped(false);
  };

  const currentWord: WordEntry | undefined =
    queueIds.length > 0 ? WORD_BY_ID.get(queueIds[index] ?? -1) : undefined;

  const currentSpeakText = currentWord
    ? currentWord.article
      ? `${currentWord.article} ${currentWord.german}`
      : currentWord.german
    : '';

  useEffect(() => {
    clearShadowTimers();
    clearRecording();
  }, [currentWord?.id, index, clearShadowTimers, clearRecording]);

  useEffect(() => {
    return () => {
      clearShadowTimers();
      clearRecording();
    };
  }, [clearShadowTimers, clearRecording]);

  useEffect(() => {
    if (!autoSpeak || shadowMode || !speechSupported || !currentWord) return;
    onSpeak(currentSpeakText, 'normal', `fc-word-${currentWord.id}-normal`);
  }, [
    autoSpeak,
    shadowMode,
    speechSupported,
    currentWord?.id,
    index,
    currentSpeakText,
    onSpeak,
  ]);

  const goNext = useCallback(() => {
    if (queueIds.length === 0) return;
    setFlipped(false);
    setIndex((prev) => (prev + 1 < queueIds.length ? prev + 1 : 0));
  }, [queueIds.length]);

  const goPrev = useCallback(() => {
    if (queueIds.length === 0) return;
    setFlipped(false);
    setIndex((prev) => (prev - 1 >= 0 ? prev - 1 : queueIds.length - 1));
  }, [queueIds.length]);

  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!currentWord) return;

      onRateWord(currentWord.id, rating);

      if (rating === 'again') {
        setQueueIds((prev) => {
          if (prev.length <= 1) return prev;
          const next = [...prev];
          const [removed] = next.splice(index, 1);
          const insertAt = Math.min(index + 3, next.length);
          next.splice(insertAt, 0, removed);
          return next;
        });
        setFlipped(false);
        setIndex((prev) => (prev >= queueIds.length - 1 ? 0 : prev));
        return;
      }

      setFlipped(false);
      if (scope === 'due') {
        setQueueIds((prev) => {
          const next = prev.filter((_, idx) => idx !== index);
          setIndex((curIdx) => (curIdx >= next.length ? 0 : curIdx));
          return next;
        });
        return;
      }

      setIndex((prev) => (prev + 1 < queueIds.length ? prev + 1 : 0));
    },
    [currentWord, index, queueIds.length, scope, onRateWord],
  );

  const startShadowCycle = () => {
    if (!currentWord || !speechSupported) return;
    clearShadowTimers();
    const runId = shadowRunIdRef.current;
    setShadowPhase('listening');

    const startSpeakCountdown = () => {
      if (runId !== shadowRunIdRef.current) return;
      setShadowPhase('speak');
      setSpeakPct(0);
      const duration = 3500;
      const startedAt = Date.now();
      shadowIntervalRef.current = window.setInterval(() => {
        if (runId !== shadowRunIdRef.current) return;
        const elapsed = Date.now() - startedAt;
        const pct = Math.min(100, Math.round((elapsed / duration) * 100));
        setSpeakPct(pct);
        if (elapsed >= duration) {
          if (shadowIntervalRef.current !== null) {
            window.clearInterval(shadowIntervalRef.current);
            shadowIntervalRef.current = null;
          }
          setShadowPhase('done');
        }
      }, 60);
    };

    onSpeak(currentSpeakText, 'normal', `fc-word-${currentWord.id}-normal`, () => {
      if (runId !== shadowRunIdRef.current) return;
      shadowTimerRef.current = window.setTimeout(() => {
        if (runId !== shadowRunIdRef.current) return;
        onSpeak(currentWord.exampleDe, 'normal', `fc-ex-${currentWord.id}`, () => {
          shadowTimerRef.current = window.setTimeout(startSpeakCountdown, 300);
        });
      }, 450);
    });
  };

  const stopShadowCycle = () => {
    clearShadowTimers();
    onStopSpeaking();
  };

  const toggleRecording = async () => {
    if (!canRecord) return;
    setMicError(null);

    if (isRecording && activeRecordingRef.current) {
      const active = activeRecordingRef.current;
      activeRecordingRef.current = null;
      if (recordingTimerRef.current !== null) {
        window.clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setIsRecording(false);
      setMicLevel(0);
      setRecordingSec(0);
      try {
        const result = await active.stop();
        if (result.isSilent) {
          URL.revokeObjectURL(result.url);
          setMicError(
            'No sound detected from your microphone. Check that your mic is not muted or select the right input in system settings.',
          );
          return;
        }
        setRecordedDuration(result.durationSec);
        setPlaybackTime(0);
        setRecordedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return result.url;
        });
      } catch {
        setMicError('Could not finalize audio recording.');
      }
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      setIsPlayingRecording(false);
      setPlaybackTime(0);
    }
    onStopSpeaking();

    try {
      const recording = await startVoiceRecording((level) => {
        setMicLevel(level);
      });
      activeRecordingRef.current = recording;
      setIsRecording(true);
      setRecordingSec(0);
      const startedAt = Date.now();
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSec((Date.now() - startedAt) / 1000);
      }, 250);
    } catch {
      setMicError('Microphone permission was denied or unavailable on this device.');
      setIsRecording(false);
      setMicLevel(0);
      setRecordingSec(0);
    }
  };

  const playRecordedVoice = () => {
    const audio = audioRef.current;
    if (!recordedUrl || !audio) return;
    setMicError(null);

    if (isPlayingRecording) {
      audio.pause();
      setIsPlayingRecording(false);
      return;
    }

    onStopSpeaking();
    if (audio.ended || audio.currentTime >= (audio.duration || recordedDuration)) {
      audio.currentTime = 0;
    }
    audio.volume = 1;
    audio.play().catch(() => {
      setIsPlayingRecording(false);
      setMicError('Could not play recorded audio in this browser.');
    });
  };

  const seekRecording = (e: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    const total = audio?.duration && Number.isFinite(audio.duration) ? audio.duration : recordedDuration;
    if (!audio || !total) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * total;
    setPlaybackTime(audio.currentTime);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((prev) => !prev);
      } else if (e.key === 'l' || e.key === 'L') {
        if (currentWord && speechSupported) {
          onSpeak(currentSpeakText, 'normal', `fc-word-${currentWord.id}-normal`);
        }
      } else if (e.key === 's' || e.key === 'S') {
        if (currentWord && speechSupported) {
          onSpeak(currentSpeakText, 'slow', `fc-word-${currentWord.id}-slow`);
        }
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (flipped && e.key === '1') {
        handleRate('again');
      } else if (flipped && e.key === '2') {
        handleRate('good');
      } else if (flipped && e.key === '3') {
        handleRate('mastered');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentWord,
    currentSpeakText,
    speechSupported,
    flipped,
    onSpeak,
    goNext,
    goPrev,
    handleRate,
  ]);

  const progressPct =
    queueIds.length > 0 ? Math.round(((index + 1) / queueIds.length) * 100) : 0;

  const currentProgress = currentWord ? progress[currentWord.id] : undefined;
  const currentStatus: WordStatus = currentProgress?.status ?? 'new';
  const prevReviews = currentProgress?.reviewCount ?? 0;
  const statusBadge = STATUS_BADGE_STYLE[currentStatus];
  const compoundParts = currentWord ? COMPOUND_PARTS[currentWord.german] : undefined;

  return (
    <section aria-label="Flashcard deck" className="mx-auto max-w-3xl space-y-4">
      {/* Deck controls */}
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <label htmlFor="fc-scope" className="sr-only">
              Deck scope
            </label>
            <select
              id="fc-scope"
              value={scope}
              onChange={(e) => handleScopeChange(e.target.value as DeckScope)}
              className="min-h-[38px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none sm:min-h-[34px] sm:text-xs"
            >
              <option value="due">Due for review</option>
              <option value="all">All Words ({WORDS.length})</option>
              <option value="saved">Saved Bookmarks</option>
              {CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>

            <label htmlFor="fc-level" className="sr-only">
              CEFR level
            </label>
            <select
              id="fc-level"
              value={level}
              onChange={(e) => handleLevelChange(e.target.value as 'all' | CefrLevel)}
              className="min-h-[38px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none sm:min-h-[34px] sm:text-xs"
            >
              <option value="all">All Levels</option>
              <option value="A1">A1 Beginner</option>
              <option value="A2">A2 Elementary</option>
              <option value="B1">B1 Intermediate</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={showPhoneticFront}
                  onChange={(e) => setShowPhoneticFront(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)] sm:h-3.5 sm:w-3.5"
                />
                <span>Phonetic</span>
              </label>

              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={autoSpeak}
                  onChange={(e) => onToggleAutoSpeak(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)] sm:h-3.5 sm:w-3.5"
                />
                <span>Auto-speak</span>
              </label>

              <label className="flex cursor-pointer items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={shadowMode}
                  onChange={(e) => setShadowMode(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)] sm:h-3.5 sm:w-3.5"
                />
                <span>Shadowing</span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => rebuildDeck(true)}
              className="pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] sm:min-h-[32px]"
            >
              <Shuffle size={14} />
              <span>Shuffle</span>
            </button>
          </div>
        </div>
      </div>

      {/* Empty deck state */}
      {!currentWord ? (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-8 text-center sm:p-10">
          <p className="text-base font-semibold text-[var(--text-primary)]">
            No cards due in this deck selection.
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {scope === 'due'
              ? 'All matching cards are scheduled for future spaced-repetition review.'
              : 'Try switching to All Words or bookmarking words in Explore first.'}
          </p>
          <button
            type="button"
            onClick={() => handleScopeChange('all')}
            className="pressable mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Repeat size={14} />
            <span>Study All Words</span>
          </button>
        </div>
      ) : (
        <>
          {/* Progress Bar */}
          <div className="space-y-1.5 px-1">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>
                Card{' '}
                <strong className="font-mono text-[var(--text-primary)]">{index + 1}</strong> of{' '}
                <strong className="font-mono text-[var(--text-primary)]">
                  {queueIds.length}
                </strong>
              </span>
              <span className="font-mono tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-default)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Study Card */}
          <div className="mx-auto max-w-xl rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-5 sm:p-8">
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {CATEGORY_BY_ID.get(currentWord.category)?.label} · {currentWord.pos} ·{' '}
                  {currentWord.level}
                </span>
                <span
                  style={statusBadge.style}
                  className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                >
                  {statusBadge.label}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onToggleSave(currentWord.id)}
                aria-label="Bookmark word"
                className={`pressable flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg ${
                  progress[currentWord.id]?.saved
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <BookmarkSimple
                  size={17}
                  weight={progress[currentWord.id]?.saved ? 'fill' : 'regular'}
                />
              </button>
            </div>

            {/* German Word Display */}
            <div className="mt-5 text-center sm:mt-6">
              {(() => {
                const isSpeakingWord =
                  speakingKey === `fc-word-${currentWord.id}-normal` ||
                  speakingKey === `fc-word-${currentWord.id}-slow`;
                const isSpeakingArticle = Boolean(
                  currentWord.article &&
                    isSpeakingWord &&
                    speakingBoundary &&
                    speakingBoundary.charIndex < currentWord.article.length,
                );
                return (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {currentWord.article ? (
                      <span
                        className={
                          isSpeakingArticle
                            ? 'inline-flex rounded-md ring-2 ring-[var(--accent)] transition-shadow'
                            : 'inline-flex'
                        }
                      >
                        <ArticleBadge
                          article={currentWord.article}
                          size="md"
                          align="center"
                        />
                      </span>
                    ) : null}
                    <h2 className="text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-4xl">
                      <HighlightedText
                        text={currentWord.german}
                        active={isSpeakingWord}
                        boundary={speakingBoundary}
                        charOffset={
                          currentWord.article
                            ? currentWord.article.length + 1
                            : 0
                        }
                      />
                    </h2>
                  </div>
                );
              })()}

              {flipped && currentWord.plural ? (
                <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                  Plural:{' '}
                  <span className="font-medium text-[var(--text-primary)]">
                    {currentWord.plural}
                  </span>
                </p>
              ) : null}

              {flipped || showPhoneticFront ? (
                <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs">
                  <span className="font-medium text-[var(--accent-text)]">
                    {currentWord.phonetic}
                  </span>
                  <span className="font-mono text-[var(--text-secondary)]">
                    {currentWord.ipa}
                  </span>
                </div>
              ) : null}

              {/* Front Example Preview when expandExamples is enabled */}
              {!flipped && expandExamples ? (
                <p className="mt-3 text-xs text-[var(--text-secondary)]">
                  <HighlightedText
                    text={currentWord.exampleDe}
                    active={speakingKey === `fc-ex-${currentWord.id}`}
                    boundary={speakingBoundary}
                  />
                </p>
              ) : null}

              {/* Audio Buttons */}
              <div className="mt-5 flex items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={!speechSupported}
                  onClick={() =>
                    onSpeak(currentSpeakText, 'normal', `fc-word-${currentWord.id}-normal`)
                  }
                  className={`pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-medium disabled:opacity-50 ${
                    speakingKey === `fc-word-${currentWord.id}-normal`
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <SpeakerHigh size={15} weight="fill" />
                  <span>
                    Listen <span className="hidden sm:inline">(L)</span>
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!speechSupported}
                  onClick={() =>
                    onSpeak(currentSpeakText, 'slow', `fc-word-${currentWord.id}-slow`)
                  }
                  className={`pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-medium disabled:opacity-50 ${
                    speakingKey === `fc-word-${currentWord.id}-slow`
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Metronome size={15} />
                  <span>
                    Slow <span className="hidden sm:inline">(S)</span>
                  </span>
                </button>
              </div>
            </div>

            {/* Shadowing Panel */}
            {shadowMode ? (
              <div className="mt-5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      Shadowing Drill
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Hear word + sentence, then repeat aloud during the countdown.
                    </p>
                  </div>

                  {shadowPhase === 'idle' || shadowPhase === 'done' ? (
                    <button
                      type="button"
                      disabled={!speechSupported}
                      onClick={startShadowCycle}
                      className="pressable inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      <Play size={13} weight="fill" />
                      <span>{shadowPhase === 'done' ? 'Repeat Drill' : 'Start Shadowing'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopShadowCycle}
                      className="pressable inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-2 text-xs font-medium text-[var(--text-primary)]"
                    >
                      <Stop size={13} weight="fill" />
                      <span>Stop</span>
                    </button>
                  )}
                </div>

                {shadowPhase === 'listening' ? (
                  <p className="mt-3 text-xs font-medium text-[var(--accent-text)]">
                    Listen carefully to the German cadence...
                  </p>
                ) : null}

                {shadowPhase === 'speak' ? (
                  <div className="mt-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-[var(--accent-text)]">
                      <span>Speak aloud now</span>
                      <span className="font-mono tabular-nums">{speakPct}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-default)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-75"
                        style={{ width: `${speakPct}%` }}
                      />
                    </div>
                  </div>
                ) : null}

                {shadowPhase === 'done' ? (
                  <p
                    style={{ color: 'var(--mastered-text)' }}
                    className="mt-3 text-xs font-medium"
                  >
                    Shadowing round complete.
                  </p>
                ) : null}

                {/* Optional Local Microphone Check */}
                {canRecord ? (
                  <div className="mt-3 space-y-2 border-t border-[var(--border-default)] pt-3">
                    {!isRecording && !recordedUrl ? (
                      <button
                        type="button"
                        onClick={toggleRecording}
                        className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        <Microphone size={14} />
                        <span>Record Yourself</span>
                      </button>
                    ) : null}

                    {isRecording ? (
                      <div className="flex items-center gap-3 rounded-lg border border-[var(--danger-border)] bg-[var(--bg-card)] px-3 py-2">
                        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--danger-text)]" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-[var(--text-primary)]">
                              Recording
                            </span>
                            <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                              {formatAudioSec(recordingSec)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                            <div
                              className="h-full rounded-full transition-[width] duration-75"
                              style={{
                                width: `${Math.max(4, Math.round(micLevel * 100))}%`,
                                backgroundColor: 'var(--accent)',
                              }}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={toggleRecording}
                          className="pressable inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1 text-xs font-medium text-[var(--danger-text)]"
                        >
                          <Stop size={12} weight="fill" />
                          <span>Stop</span>
                        </button>
                      </div>
                    ) : null}

                    {!isRecording && recordedUrl ? (
                      <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-2">
                        <button
                          type="button"
                          onClick={playRecordedVoice}
                          aria-label={isPlayingRecording ? 'Pause recording' : 'Play recording'}
                          className="pressable flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]"
                        >
                          {isPlayingRecording ? (
                            <Pause size={14} weight="fill" />
                          ) : (
                            <Play size={14} weight="fill" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-[var(--text-primary)]">
                              Your recording
                            </span>
                            <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                              {formatAudioSec(playbackTime)} / {formatAudioSec(recordedDuration)}
                            </span>
                          </div>
                          <div
                            role="slider"
                            tabIndex={0}
                            aria-label="Recording playback progress"
                            aria-valuemin={0}
                            aria-valuemax={Math.max(1, Math.round(recordedDuration))}
                            aria-valuenow={Math.round(playbackTime)}
                            onClick={seekRecording}
                            className="h-2 w-full cursor-pointer overflow-hidden rounded-full bg-[var(--bg-subtle)]"
                          >
                            <div
                              className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-75"
                              style={{
                                width: `${
                                  recordedDuration > 0
                                    ? Math.min(100, Math.round((playbackTime / recordedDuration) * 100))
                                    : 0
                                }%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={toggleRecording}
                            title="Record again"
                            aria-label="Record again"
                            className="pressable flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                          >
                            <Microphone size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={clearRecording}
                            title="Delete recording"
                            aria-label="Delete recording"
                            className="pressable flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger-text)]"
                          >
                            <Trash size={14} />
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <audio
                      ref={audioRef}
                      playsInline
                      preload="auto"
                      src={recordedUrl ?? undefined}
                      className="hidden"
                      onPlay={() => setIsPlayingRecording(true)}
                      onPause={() => setIsPlayingRecording(false)}
                      onTimeUpdate={(e) => {
                        setPlaybackTime(e.currentTarget.currentTime);
                      }}
                      onLoadedMetadata={(e) => {
                        const d = e.currentTarget.duration;
                        if (Number.isFinite(d) && d > 0) {
                          setRecordedDuration(d);
                        }
                      }}
                      onEnded={() => {
                        setIsPlayingRecording(false);
                        setPlaybackTime(0);
                      }}
                      onError={() => {
                        setIsPlayingRecording(false);
                        setMicError('Could not play recorded audio in this browser.');
                      }}
                    />

                    {micError ? (
                      <p className="text-[11px] text-[var(--danger-text)]">{micError}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Reveal / Answer Panel */}
            {!flipped ? (
              <div className="mt-7 border-t border-[var(--border-default)] pt-6 text-center">
                <button
                  type="button"
                  onClick={() => setFlipped(true)}
                  className="pressable min-h-[44px] w-full rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-hover)] sm:w-auto"
                >
                  Show Meaning <span className="hidden sm:inline">(Space)</span>
                </button>
              </div>
            ) : (
              <div className="mt-6 space-y-5 border-t border-[var(--border-default)] pt-6">
                <div className="text-center">
                  <span className="text-xs font-medium tracking-wide text-[var(--text-secondary)] uppercase">
                    English Meaning
                  </span>
                  <p className="mt-1 text-xl font-semibold text-[var(--text-primary)]">
                    {currentWord.english}
                  </p>
                </div>

                {compoundParts ? (
                  <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <PuzzlePiece size={14} className="text-[var(--accent-text)]" />
                    {compoundParts.map((part, idx) => (
                      <span
                        key={`${part.part}-${idx}`}
                        className="inline-flex items-center gap-1"
                      >
                        {idx > 0 ? <span>+</span> : null}
                        <span className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5">
                          <strong className="font-medium text-[var(--text-primary)]">
                            {part.article ? `${part.article} ${part.part}` : part.part}
                          </strong>{' '}
                          ({part.meaning})
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 text-xs">
                      <p className="font-medium text-[var(--text-primary)]">
                        <HighlightedText
                          text={currentWord.exampleDe}
                          active={speakingKey === `fc-ex-${currentWord.id}`}
                          boundary={speakingBoundary}
                        />
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        {currentWord.exampleEn}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!speechSupported}
                      onClick={() =>
                        onSpeak(currentWord.exampleDe, 'normal', `fc-ex-${currentWord.id}`)
                      }
                      aria-label="Play example sentence"
                      className={`pressable flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg border disabled:opacity-50 ${
                        speakingKey === `fc-ex-${currentWord.id}`
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <SpeakerHigh size={15} />
                    </button>
                  </div>
                </div>

                {/* SRS Rating actions */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleRate('again')}
                    style={{
                      backgroundColor: 'var(--danger-bg)',
                      borderColor: 'var(--danger-border)',
                      color: 'var(--danger-text)',
                    }}
                    className="pressable flex min-h-[48px] flex-col items-center justify-center rounded-lg border px-2 py-2 text-xs font-medium"
                  >
                    <span>
                      Again <span className="hidden sm:inline">(1)</span>
                    </span>
                    <span className="font-mono text-[10px] opacity-80">
                      {getIntervalHint('again', prevReviews)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate('good')}
                    style={{
                      backgroundColor: 'var(--learning-bg)',
                      borderColor: 'var(--learning-border)',
                      color: 'var(--learning-text)',
                    }}
                    className="pressable flex min-h-[48px] flex-col items-center justify-center rounded-lg border px-2 py-2 text-xs font-medium"
                  >
                    <span>
                      Learning <span className="hidden sm:inline">(2)</span>
                    </span>
                    <span className="font-mono text-[10px] opacity-80">
                      {getIntervalHint('good', prevReviews)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate('mastered')}
                    style={{
                      backgroundColor: 'var(--mastered-bg)',
                      borderColor: 'var(--mastered-border)',
                      color: 'var(--mastered-text)',
                    }}
                    className="pressable flex min-h-[48px] flex-col items-center justify-center rounded-lg border px-2 py-2 text-xs font-medium"
                  >
                    <span className="inline-flex items-center gap-1">
                      <Check size={13} weight="bold" />
                      <span>
                        Mastered <span className="hidden sm:inline">(3)</span>
                      </span>
                    </span>
                    <span className="font-mono text-[10px] opacity-80">
                      {getIntervalHint('mastered', prevReviews)}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* Navigation Footer */}
            <div className="mt-6 flex items-center justify-between border-t border-[var(--border-default)] pt-4">
              <button
                type="button"
                onClick={goPrev}
                className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft size={14} />
                <span>Previous</span>
              </button>

              <span className="hidden font-mono text-xs text-[var(--text-secondary)] sm:inline">
                Space: flip · L: listen · 1-3: rate
              </span>

              <button
                type="button"
                onClick={goNext}
                className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <span>Next</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
