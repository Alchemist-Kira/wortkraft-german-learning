import { useDeferredValue, useMemo, useState } from 'react';
import {
  ArrowCounterClockwise,
  Funnel,
  MagnifyingGlass,
  X,
} from '@phosphor-icons/react';
import { CATEGORIES } from '../data/categories';
import { CATEGORY_COUNTS, WORDS } from '../data/words';
import type { CategoryId, CefrLevel, WordProgress, WordStatus } from '../types/vocab';
import { WordCard } from './WordCard';

interface ExploreViewProps {
  progress: Record<number, WordProgress>;
  speakingKey: string | null;
  speechSupported: boolean;
  onSpeak: (text: string, mode: 'normal' | 'slow', key: string) => void;
  onToggleSave: (id: number) => void;
  onCycleStatus: (id: number) => void;
}

type StatusFilter = 'all' | WordStatus | 'saved';
type LevelFilter = 'all' | CefrLevel;

const PAGE_SIZE = 60;

export function ExploreView({
  progress,
  speakingKey,
  speechSupported,
  onSpeak,
  onToggleSave,
  onCycleStatus,
}: ExploreViewProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [category, setCategory] = useState<'all' | CategoryId>('all');
  const [level, setLevel] = useState<LevelFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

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
    setQuery('');
    setCategory('all');
    setLevel('all');
    setStatusFilter('all');
    setVisibleLimit(PAGE_SIZE);
  };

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

      {/* Results count bar */}
      <div className="flex items-center justify-between px-1 text-xs text-[var(--text-secondary)]">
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
        <span className="hidden sm:inline">
          Click Listen for natural speed or Slow for clear syllable pacing
        </span>
      </div>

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
            {visibleWords.map((word) => (
              <WordCard
                key={word.id}
                word={word}
                progress={progress[word.id]}
                isSpeakingNormal={speakingKey === `word-${word.id}-normal`}
                isSpeakingSlow={speakingKey === `word-${word.id}-slow`}
                isSpeakingExample={speakingKey === `ex-${word.id}`}
                speechSupported={speechSupported}
                onSpeak={onSpeak}
                onToggleSave={onToggleSave}
                onCycleStatus={onCycleStatus}
              />
            ))}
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
