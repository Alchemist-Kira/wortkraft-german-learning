import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkSimple,
  Check,
  Metronome,
  Repeat,
  Shuffle,
  SpeakerHigh,
} from '@phosphor-icons/react';
import { CATEGORIES, CATEGORY_BY_ID } from '../data/categories';
import { WORD_BY_ID, WORDS } from '../data/words';
import type { CategoryId, CefrLevel, Gender, WordEntry, WordProgress, WordStatus } from '../types/vocab';

interface FlashcardViewProps {
  progress: Record<number, WordProgress>;
  speakingKey: string | null;
  speechSupported: boolean;
  autoSpeak: boolean;
  onToggleAutoSpeak: (val: boolean) => void;
  onSpeak: (text: string, mode: 'normal' | 'slow', key: string) => void;
  onSetStatus: (id: number, status: WordStatus) => void;
  onToggleSave: (id: number) => void;
}

type DeckScope = 'all' | 'due' | 'saved' | CategoryId;

const GENDER_STYLE: Record<Gender, CSSProperties> = {
  der: {
    backgroundColor: 'var(--der-bg)',
    color: 'var(--der-text)',
    borderColor: 'var(--der-border)',
  },
  die: {
    backgroundColor: 'var(--die-bg)',
    color: 'var(--die-text)',
    borderColor: 'var(--die-border)',
  },
  das: {
    backgroundColor: 'var(--das-bg)',
    color: 'var(--das-text)',
    borderColor: 'var(--das-border)',
  },
};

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

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function FlashcardView({
  progress,
  speakingKey,
  speechSupported,
  autoSpeak,
  onToggleAutoSpeak,
  onSpeak,
  onSetStatus,
  onToggleSave,
}: FlashcardViewProps) {
  const [scope, setScope] = useState<DeckScope>('due');
  const [level, setLevel] = useState<'all' | CefrLevel>('all');
  const [showPhoneticFront, setShowPhoneticFront] = useState(true);
  const [queueIds, setQueueIds] = useState<number[]>(() =>
    WORDS.filter((w) => (progress[w.id]?.status ?? 'new') !== 'mastered').map((w) => w.id),
  );
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const matchingIds = useMemo(() => {
    return WORDS.filter((word) => {
      if (level !== 'all' && word.level !== level) return false;
      const wp = progress[word.id];
      const st = wp?.status ?? 'new';
      if (scope === 'due') return st !== 'mastered';
      if (scope === 'saved') return Boolean(wp?.saved);
      if (scope !== 'all' && word.category !== scope) return false;
      return true;
    }).map((w) => w.id);
  }, [scope, level, progress]);

  const rebuildDeck = useCallback(
    (shouldShuffle: boolean) => {
      const next = shouldShuffle ? shuffleArray(matchingIds) : [...matchingIds];
      setQueueIds(next);
      setIndex(0);
      setFlipped(false);
    },
    [matchingIds],
  );

  const handleScopeChange = (nextScope: DeckScope) => {
    setScope(nextScope);
    const next = WORDS.filter((word) => {
      if (level !== 'all' && word.level !== level) return false;
      const wp = progress[word.id];
      const st = wp?.status ?? 'new';
      if (nextScope === 'due') return st !== 'mastered';
      if (nextScope === 'saved') return Boolean(wp?.saved);
      if (nextScope !== 'all' && word.category !== nextScope) return false;
      return true;
    }).map((w) => w.id);
    setQueueIds(next);
    setIndex(0);
    setFlipped(false);
  };

  const handleLevelChange = (nextLevel: 'all' | CefrLevel) => {
    setLevel(nextLevel);
    const next = WORDS.filter((word) => {
      if (nextLevel !== 'all' && word.level !== nextLevel) return false;
      const wp = progress[word.id];
      const st = wp?.status ?? 'new';
      if (scope === 'due') return st !== 'mastered';
      if (scope === 'saved') return Boolean(wp?.saved);
      if (scope !== 'all' && word.category !== scope) return false;
      return true;
    }).map((w) => w.id);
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
    if (!autoSpeak || !speechSupported || !currentWord) return;
    onSpeak(currentSpeakText, 'normal', `fc-word-${currentWord.id}-normal`);
  }, [autoSpeak, speechSupported, currentWord?.id, index, currentSpeakText, onSpeak]);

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
    (rating: 'again' | 'good' | 'mastered') => {
      if (!currentWord) return;

      if (rating === 'again') {
        onSetStatus(currentWord.id, 'learning');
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

      if (rating === 'mastered') {
        onSetStatus(currentWord.id, 'mastered');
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
        return;
      }

      onSetStatus(currentWord.id, 'learning');
      setFlipped(false);
      setIndex((prev) => (prev + 1 < queueIds.length ? prev + 1 : 0));
    },
    [currentWord, index, queueIds.length, scope, onSetStatus],
  );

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

  const currentStatus: WordStatus = currentWord
    ? progress[currentWord.id]?.status ?? 'new'
    : 'new';
  const statusBadge = STATUS_BADGE_STYLE[currentStatus];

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
              <option value="due">Due / Unmastered</option>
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
            <div className="flex items-center gap-3">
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
            No cards in this deck selection.
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {scope === 'due'
              ? 'You have mastered every word matching this filter.'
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
              <div className="flex flex-wrap items-center justify-center gap-2">
                {currentWord.article ? (
                  <span
                    style={GENDER_STYLE[currentWord.article]}
                    className="rounded-full border px-2.5 py-0.5 text-sm font-medium"
                  >
                    {currentWord.article}
                  </span>
                ) : null}
                <h2 className="text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-4xl">
                  {currentWord.german}
                </h2>
              </div>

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

                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 text-xs">
                      <p className="font-medium text-[var(--text-primary)]">
                        {currentWord.exampleDe}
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

                {/* Rating actions */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleRate('again')}
                    style={{
                      backgroundColor: 'var(--danger-bg)',
                      borderColor: 'var(--danger-border)',
                      color: 'var(--danger-text)',
                    }}
                    className="pressable min-h-[44px] rounded-lg border px-2 py-2.5 text-xs font-medium"
                  >
                    Again <span className="hidden sm:inline">(1)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate('good')}
                    style={{
                      backgroundColor: 'var(--learning-bg)',
                      borderColor: 'var(--learning-border)',
                      color: 'var(--learning-text)',
                    }}
                    className="pressable min-h-[44px] rounded-lg border px-2 py-2.5 text-xs font-medium"
                  >
                    Learning <span className="hidden sm:inline">(2)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate('mastered')}
                    style={{
                      backgroundColor: 'var(--mastered-bg)',
                      borderColor: 'var(--mastered-border)',
                      color: 'var(--mastered-text)',
                    }}
                    className="pressable inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border px-2 py-2.5 text-xs font-medium"
                  >
                    <Check size={14} weight="bold" />
                    <span>
                      Mastered <span className="hidden sm:inline">(3)</span>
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
