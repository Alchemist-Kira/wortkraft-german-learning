import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  Funnel,
  Headphones,
  MagnifyingGlass,
  SkipForward,
  Stop,
  X,
} from '@phosphor-icons/react';
import { CATEGORIES } from '../data/categories';
import { CATEGORY_COUNTS, WORDS } from '../data/words';
import type { SpeechBoundary } from '../lib/speech';
import { loadViewState, saveViewStatePatch } from '../lib/storage';
import type {
  CategoryId,
  CefrLevel,
  ExploreStatusFilter,
  WordProgress,
  WordStatus,
} from '../types/vocab';
import { WordCard } from './WordCard';

interface ExploreViewProps {
  progress: Record<number, WordProgress>;
  speakingKey: string | null;
  speakingBoundary: SpeechBoundary | null;
  speechSupported: boolean;
  expandExamples: boolean;
  onToggleExpandExamples: (val: boolean) => void;
  onSpeak: (
    text: string,
    mode: 'normal' | 'slow',
    key: string,
    onComplete?: () => void,
  ) => void;
  onStopSpeaking: () => void;
  onToggleSave: (id: number) => void;
  onCycleStatus: (id: number) => void;
}

type StatusFilter = ExploreStatusFilter;
type LevelFilter = 'all' | CefrLevel;

const PAGE_SIZE = 60;

export function ExploreView({
  progress,
  speakingKey,
  speakingBoundary,
  speechSupported,
  expandExamples,
  onToggleExpandExamples,
  onSpeak,
  onStopSpeaking,
  onToggleSave,
  onCycleStatus,
}: ExploreViewProps) {
  const [initialExplore] = useState(() => loadViewState().explore);
  const [query, setQuery] = useState(initialExplore.query);
  const deferredQuery = useDeferredValue(query);
  const [category, setCategory] = useState<'all' | CategoryId>(initialExplore.category);
  const [level, setLevel] = useState<LevelFilter>(initialExplore.level);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    initialExplore.statusFilter,
  );
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(initialExplore.visibleLimit);

  // Hands-free listening playlist state
  const [playlistActive, setPlaylistActive] = useState(false);
  const [playlistIndex, setPlaylistIndex] = useState(0);
  const [includeExampleInPlaylist, setIncludeExampleInPlaylist] = useState(
    initialExplore.includeExampleInPlaylist,
  );
  const playlistRunIdRef = useRef(0);
  const playlistTimerRef = useRef<number | null>(null);

  useEffect(() => {
    saveViewStatePatch({
      explore: {
        query,
        category,
        level,
        statusFilter,
        visibleLimit,
        includeExampleInPlaylist,
      },
    });
  }, [query, category, level, statusFilter, visibleLimit, includeExampleInPlaylist]);

  const filteredWords = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return WORDS.filter((word) => {
      if (category !== 'all' && word.category !== category) return false;
      if (level !== 'all' && word.level !== level) return false;

      const wp = progress[word.id];
      const wordStatus: WordStatus = wp?.status ?? 'new';

      if (statusFilter === 'saved' && !wp?.saved) return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'saved' &&
        wordStatus !== statusFilter
      ) {
        return false;
      }

      if (!q) return true;
      return (
        word.german.toLowerCase().includes(q) ||
        word.english.toLowerCase().includes(q) ||
        word.phonetic.toLowerCase().includes(q) ||
        word.exampleDe.toLowerCase().includes(q)
      );
    });
  }, [deferredQuery, category, level, statusFilter, progress]);

  const stopPlaylist = useCallback(() => {
    playlistRunIdRef.current += 1;
    if (playlistTimerRef.current !== null) {
      window.clearTimeout(playlistTimerRef.current);
      playlistTimerRef.current = null;
    }
    setPlaylistActive(false);
    onStopSpeaking();
  }, [onStopSpeaking]);

  const playPlaylistStep = useCallback(
    (idx: number, runId: number) => {
      if (runId !== playlistRunIdRef.current || filteredWords.length === 0) {
        setPlaylistActive(false);
        return;
      }
      const safeIdx = idx % filteredWords.length;
      setPlaylistIndex(safeIdx);
      const word = filteredWords[safeIdx];
      const wordText = word.article ? `${word.article} ${word.german}` : word.german;

      onSpeak(wordText, 'normal', `word-${word.id}-normal`, () => {
        if (runId !== playlistRunIdRef.current) return;

        if (includeExampleInPlaylist) {
          playlistTimerRef.current = window.setTimeout(() => {
            if (runId !== playlistRunIdRef.current) return;
            onSpeak(word.exampleDe, 'normal', `ex-${word.id}`, () => {
              if (runId !== playlistRunIdRef.current) return;
              playlistTimerRef.current = window.setTimeout(() => {
                playPlaylistStep(safeIdx + 1, runId);
              }, 750);
            });
          }, 500);
        } else {
          playlistTimerRef.current = window.setTimeout(() => {
            playPlaylistStep(safeIdx + 1, runId);
          }, 750);
        }
      });
    },
    [filteredWords, includeExampleInPlaylist, onSpeak],
  );

  const startPlaylist = () => {
    if (!speechSupported || filteredWords.length === 0) return;
    playlistRunIdRef.current += 1;
    const runId = playlistRunIdRef.current;
    if (playlistTimerRef.current !== null) {
      window.clearTimeout(playlistTimerRef.current);
      playlistTimerRef.current = null;
    }
    setPlaylistActive(true);
    playPlaylistStep(0, runId);
  };

  const nextPlaylistTrack = () => {
    if (!playlistActive || filteredWords.length === 0) return;
    playlistRunIdRef.current += 1;
    const runId = playlistRunIdRef.current;
    if (playlistTimerRef.current !== null) {
      window.clearTimeout(playlistTimerRef.current);
      playlistTimerRef.current = null;
    }
    playPlaylistStep(playlistIndex + 1, runId);
  };

  useEffect(() => {
    return () => {
      playlistRunIdRef.current += 1;
      if (playlistTimerRef.current !== null) {
        window.clearTimeout(playlistTimerRef.current);
      }
    };
  }, []);

  const visibleWords = useMemo(
    () => filteredWords.slice(0, visibleLimit),
    [filteredWords, visibleLimit],
  );

  const activeSubFilters = (level !== 'all' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0);

  const hasFilters =
    query.trim() !== '' ||
    category !== 'all' ||
    level !== 'all' ||
    statusFilter !== 'all';

  const resetFilters = () => {
    if (playlistActive) stopPlaylist();
    setQuery('');
    setCategory('all');
    setLevel('all');
    setStatusFilter('all');
    setVisibleLimit(PAGE_SIZE);
  };

  const activePlaylistWord = playlistActive ? filteredWords[playlistIndex] : undefined;

  return (
    <section aria-label="German vocabulary explorer" className="space-y-4">
      {/* Search and filter controls */}
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-3 sm:p-4">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          {/* Search row + Mobile Filter toggle */}
          <div className="flex flex-1 items-center gap-2">
            <div className="relative flex-1">
              <label htmlFor="vocab-search" className="sr-only">
                Search German or English words
              </label>
              <MagnifyingGlass
                size={16}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-secondary)]"
              />
              <input
                id="vocab-search"
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setVisibleLimit(PAGE_SIZE);
                }}
                placeholder="Search German, English, phonetic..."
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] py-2 pr-9 pl-9 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:bg-[var(--bg-card)] focus:outline-none sm:text-sm"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="pressable absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X size={14} />
                </button>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              aria-expanded={mobileFiltersOpen}
              className={`pressable flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium sm:hidden ${
                mobileFiltersOpen || activeSubFilters > 0
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
              }`}
            >
              <Funnel size={15} weight={activeSubFilters > 0 ? 'fill' : 'regular'} />
              <span>Filters</span>
              {activeSubFilters > 0 ? (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 font-mono text-[10px] text-white">
                  {activeSubFilters}
                </span>
              ) : null}
            </button>
          </div>

          {/* Level & Status Filters (collapsible on < sm, always visible on sm+) */}
          <div
            className={`${
              mobileFiltersOpen ? 'flex' : 'hidden'
            } flex-wrap items-center gap-2 sm:flex`}
          >
            <div className="flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-0.5">
              {(['all', 'A1', 'A2', 'B1'] as LevelFilter[]).map((lvl) => {
                const active = level === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => {
                      setLevel(lvl);
                      setVisibleLimit(PAGE_SIZE);
                    }}
                    className={`pressable min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium ${
                      active
                        ? 'bg-[var(--bg-card)] text-[var(--accent-text)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {lvl === 'all' ? 'All Levels' : lvl}
                  </button>
                );
              })}
            </div>

            <label htmlFor="status-filter" className="sr-only">
              Filter by learning status
            </label>
            <select
              id="status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="min-h-[36px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none sm:min-h-[34px] sm:text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="new">New</option>
              <option value="learning">Learning</option>
              <option value="mastered">Mastered</option>
              <option value="saved">Saved Bookmarks</option>
            </select>

            {hasFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="pressable inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] sm:min-h-[34px]"
              >
                <ArrowCounterClockwise size={13} />
                <span>Reset</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Horizontally scrollable category pills */}
        <div className="mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar border-t border-[var(--border-default)] pt-3">
          <button
            type="button"
            onClick={() => {
              setCategory('all');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={`pressable shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium ${
              category === 'all'
                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            All ({WORDS.length})
          </button>

          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            const count = CATEGORY_COUNTS.get(cat.id) ?? 0;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setCategory(cat.id);
                  setVisibleLimit(PAGE_SIZE);
                }}
                className={`pressable shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                    : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Results count + Context-First + Hands-Free Playlist controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--text-secondary)]">
        <span>
          Showing{' '}
          <strong className="font-mono font-semibold text-[var(--text-primary)]">
            {visibleWords.length}
          </strong>{' '}
          of{' '}
          <strong className="font-mono font-semibold text-[var(--text-primary)]">
            {filteredWords.length}
          </strong>{' '}
          words
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={expandExamples}
              onChange={(e) => onToggleExpandExamples(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            <span>Show examples</span>
          </label>

          {speechSupported && filteredWords.length > 0 ? (
            !playlistActive ? (
              <button
                type="button"
                onClick={startPlaylist}
                className="pressable inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <Headphones size={14} className="text-[var(--accent-text)]" />
                <span>Hands-Free Listen</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopPlaylist}
                className="pressable inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent)] bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white"
              >
                <Stop size={14} weight="fill" />
                <span>Stop Listening</span>
              </button>
            )
          ) : null}
        </div>
      </div>

      {/* Hands-Free Playlist Status Strip */}
      {playlistActive && activePlaylistWord ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-3 text-xs">
          <div className="min-w-0">
            <span className="font-mono text-[11px] font-medium text-[var(--accent-text)] uppercase">
              Playing {playlistIndex + 1} / {filteredWords.length}
            </span>
            <p className="mt-0.5 truncate text-sm font-semibold text-[var(--text-primary)]">
              {activePlaylistWord.article
                ? `${activePlaylistWord.article} ${activePlaylistWord.german}`
                : activePlaylistWord.german}{' '}
              <span className="font-normal text-[var(--text-secondary)]">
                — {activePlaylistWord.english}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={includeExampleInPlaylist}
                onChange={(e) => setIncludeExampleInPlaylist(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent)]"
              />
              <span>With sentence</span>
            </label>

            <button
              type="button"
              onClick={nextPlaylistTrack}
              className="pressable inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <SkipForward size={13} weight="fill" />
              <span>Next</span>
            </button>

            <button
              type="button"
              onClick={stopPlaylist}
              className="pressable inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <Stop size={13} weight="fill" />
              <span>Stop</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Word grid or empty state */}
      {filteredWords.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-8 text-center sm:p-10">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            No German words match your current filters.
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Try clearing the search query or switching to All Categories.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="pressable mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <ArrowCounterClockwise size={14} />
            <span>Reset Filters</span>
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleWords.map((word) => {
              const isSpeakingNormal = speakingKey === `word-${word.id}-normal`;
              const isSpeakingSlow = speakingKey === `word-${word.id}-slow`;
              const isSpeakingExample = speakingKey === `ex-${word.id}`;
              return (
                <WordCard
                  key={word.id}
                  word={word}
                  progress={progress[word.id]}
                  defaultExpanded={expandExamples}
                  isSpeakingNormal={isSpeakingNormal}
                  isSpeakingSlow={isSpeakingSlow}
                  isSpeakingExample={isSpeakingExample}
                  wordBoundary={
                    isSpeakingNormal || isSpeakingSlow ? speakingBoundary : null
                  }
                  exampleBoundary={isSpeakingExample ? speakingBoundary : null}
                  speechSupported={speechSupported}
                  onSpeak={onSpeak}
                  onToggleSave={onToggleSave}
                  onCycleStatus={onCycleStatus}
                />
              );
            })}
          </div>

          {visibleWords.length < filteredWords.length ? (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="pressable rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                Load {Math.min(PAGE_SIZE, filteredWords.length - visibleWords.length)} more words
              </button>
              <button
                type="button"
                onClick={() => setVisibleLimit(filteredWords.length)}
                className="pressable rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Show all ({filteredWords.length})
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
