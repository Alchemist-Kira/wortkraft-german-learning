import { memo, useEffect, useState, type CSSProperties } from 'react';
import {
  BookmarkSimple,
  CaretDown,
  CaretUp,
  CheckCircle,
  Circle,
  Clock,
  Metronome,
  PuzzlePiece,
  SpeakerHigh,
} from '@phosphor-icons/react';
import { COMPOUND_PARTS } from '../data/compounds';
import type { SpeechBoundary } from '../lib/speech';
import type { WordEntry, WordProgress, WordStatus } from '../types/vocab';
import { ArticleBadge } from './ArticleBadge';
import { HighlightedText } from './HighlightedText';

interface WordCardProps {
  word: WordEntry;
  progress: WordProgress | undefined;
  defaultExpanded?: boolean;
  isSpeakingNormal: boolean;
  isSpeakingSlow: boolean;
  isSpeakingExample: boolean;
  wordBoundary: SpeechBoundary | null;
  exampleBoundary: SpeechBoundary | null;
  speechSupported: boolean;
  onSpeak: (
    text: string,
    mode: 'normal' | 'slow',
    key: string,
    onComplete?: () => void,
  ) => void;
  onToggleSave: (id: number) => void;
  onCycleStatus: (id: number) => void;
}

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

export const WordCard = memo(function WordCard({
  word,
  progress,
  defaultExpanded = false,
  isSpeakingNormal,
  isSpeakingSlow,
  isSpeakingExample,
  wordBoundary,
  exampleBoundary,
  speechSupported,
  onSpeak,
  onToggleSave,
  onCycleStatus,
}: WordCardProps) {
  const [showExample, setShowExample] = useState(defaultExpanded);

  useEffect(() => {
    setShowExample(defaultExpanded);
  }, [defaultExpanded]);

  const status: WordStatus = progress?.status ?? 'new';
  const saved = progress?.saved ?? false;
  const statusInfo = STATUS_META[status];
  const StatusIcon = statusInfo.Icon;
  const compoundParts = COMPOUND_PARTS[word.german];

  const fullSpeakText = word.article ? `${word.article} ${word.german}` : word.german;
  const wordNormalKey = `word-${word.id}-normal`;
  const wordSlowKey = `word-${word.id}-slow`;
  const exampleSpeakKey = `ex-${word.id}`;
  const isSpeakingWord = isSpeakingNormal || isSpeakingSlow;
  const isSpeakingArticle = Boolean(
    word.article &&
      isSpeakingWord &&
      wordBoundary &&
      wordBoundary.charIndex < word.article.length,
  );

  return (
    <article className="word-card-cv card-hover flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4">
      <div>
        {/* Top Row: Article + Word + Actions */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-1.5">
              {word.article ? (
                <span
                  className={
                    isSpeakingArticle
                      ? 'inline-flex rounded-md ring-2 ring-[var(--accent)] transition-shadow'
                      : 'inline-flex'
                  }
                >
                  <ArticleBadge article={word.article} size="sm" align="left" />
                </span>
              ) : null}
              <h3 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                <HighlightedText
                  text={word.german}
                  active={isSpeakingWord}
                  boundary={wordBoundary}
                  charOffset={word.article ? word.article.length + 1 : 0}
                />
              </h3>
              {word.plural ? (
                <span className="text-xs text-[var(--text-secondary)]">
                  pl. {word.plural}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-sm font-medium text-[var(--text-primary)]">
              {word.english}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleSave(word.id)}
              aria-label={saved ? `Remove ${word.german} from saved` : `Save ${word.german}`}
              aria-pressed={saved}
              className={`pressable flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg sm:min-h-[32px] sm:min-w-[32px] ${
                saved
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BookmarkSimple size={16} weight={saved ? 'fill' : 'regular'} />
            </button>
            <button
              type="button"
              onClick={() => onCycleStatus(word.id)}
              title="Click to cycle learning status"
              style={statusInfo.style}
              className="pressable inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium sm:min-h-[30px]"
            >
              <StatusIcon size={12} weight={status === 'mastered' ? 'fill' : 'regular'} />
              <span>{statusInfo.label}</span>
            </button>
          </div>
        </div>

        {/* Pronunciation Guide */}
        <div className="mt-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="text-xs font-medium text-[var(--text-primary)]">
              Say: <span className="text-[var(--accent-text)]">{word.phonetic}</span>
            </span>
            <span className="font-mono text-xs text-[var(--text-secondary)]">
              {word.ipa}
            </span>
          </div>
        </div>

        {/* Compound Word Breakdown (Komposita) */}
        {compoundParts ? (
          <div
            title="Compound word breakdown: the last noun determines the article"
            className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-[var(--text-secondary)]"
          >
            <PuzzlePiece size={12} className="shrink-0 text-[var(--accent-text)]" />
            {compoundParts.map((part, idx) => (
              <span key={`${part.part}-${idx}`} className="inline-flex items-center gap-1">
                {idx > 0 ? <span className="opacity-60">+</span> : null}
                <span className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5">
                  <strong className="font-medium text-[var(--text-primary)]">
                    {part.article ? `${part.article} ${part.part}` : part.part}
                  </strong>{' '}
                  <span className="opacity-80">({part.meaning})</span>
                </span>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {/* Audio & Metadata Controls */}
      <div className="mt-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!speechSupported}
              onClick={() => onSpeak(fullSpeakText, 'normal', wordNormalKey)}
              className={`pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px] ${
                isSpeakingNormal
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <SpeakerHigh size={14} weight={isSpeakingNormal ? 'fill' : 'regular'} />
              <span>Listen</span>
            </button>

            <button
              type="button"
              disabled={!speechSupported}
              onClick={() => onSpeak(fullSpeakText, 'slow', wordSlowKey)}
              title="Listen slowly"
              className={`pressable inline-flex min-h-[38px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px] ${
                isSpeakingSlow
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Metronome size={14} weight={isSpeakingSlow ? 'fill' : 'regular'} />
              <span>Slow</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-[var(--text-secondary)]">
              {word.pos} · {word.level}
            </span>
            <button
              type="button"
              onClick={() => setShowExample((prev) => !prev)}
              aria-expanded={showExample}
              className="pressable inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] sm:min-h-[32px]"
            >
              <span>Example</span>
              {showExample ? <CaretUp size={12} /> : <CaretDown size={12} />}
            </button>
          </div>
        </div>

        {showExample ? (
          <div className="mt-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-medium text-[var(--text-primary)]">
                  <HighlightedText
                    text={word.exampleDe}
                    active={isSpeakingExample}
                    boundary={exampleBoundary}
                  />
                </p>
                <p className="text-[var(--text-secondary)]">{word.exampleEn}</p>
              </div>
              <button
                type="button"
                disabled={!speechSupported}
                onClick={() => onSpeak(word.exampleDe, 'normal', exampleSpeakKey)}
                aria-label="Play example sentence"
                className={`pressable flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg border disabled:opacity-50 ${
                  isSpeakingExample
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                    : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <SpeakerHigh size={14} weight={isSpeakingExample ? 'fill' : 'regular'} />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
});
