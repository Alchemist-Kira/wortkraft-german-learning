import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  CheckCircle,
  Ear,
  Metronome,
  PuzzlePiece,
  Repeat,
  SpeakerHigh,
  XCircle,
} from '@phosphor-icons/react';
import { CATEGORIES, CATEGORY_BY_ID } from '../data/categories';
import { WORDS } from '../data/words';
import type { SpeechBoundary } from '../lib/speech';
import { loadViewState, saveViewStatePatch } from '../lib/storage';
import type { CategoryId, CefrLevel, QuizModeType, WordEntry } from '../types/vocab';
import { HighlightedText } from './HighlightedText';

interface QuizViewProps {
  speechSupported: boolean;
  speakingKey: string | null;
  speakingBoundary: SpeechBoundary | null;
  onSpeak: (
    text: string,
    mode: 'normal' | 'slow',
    key: string,
    onComplete?: () => void,
  ) => void;
  onRecordAnswer: (id: number, correct: boolean) => void;
}

type QuizType = QuizModeType;

interface QuizQuestion {
  target: WordEntry;
  options: WordEntry[];
  clozeSentence?: string;
}

const ROUND_LENGTH = 10;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildClozeSentence(word: WordEntry): string | null {
  const candidates: string[] = [word.german];
  if (word.plural) candidates.push(word.plural);

  for (const term of candidates) {
    const exactRe = new RegExp(`(^|[^\\p{L}])(${escapeRegExp(term)})(?=$|[^\\p{L}])`, 'iu');
    if (exactRe.test(word.exampleDe)) {
      return word.exampleDe.replace(exactRe, '$1_____');
    }
  }

  // Try stem match for inflected verbs/adjectives/nouns (at least 4 chars)
  const clean = word.german.replace(/^(sich|zu)\s+/i, '');
  let stem = clean;
  if (word.pos === 'verb' && clean.endsWith('en') && clean.length >= 5) {
    stem = clean.slice(0, -2);
  } else if (clean.length >= 5) {
    stem = clean.slice(0, -1);
  }

  if (stem.length >= 3) {
    const stemRe = new RegExp(
      `(^|[^\\p{L}])(${escapeRegExp(stem)}[\\p{L}]*)(?=$|[^\\p{L}])`,
      'iu',
    );
    if (stemRe.test(word.exampleDe)) {
      return word.exampleDe.replace(stemRe, '$1_____');
    }
  }

  return null;
}

function pickRandom<T>(arr: T[], count: number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

function resolveQuizPool(
  category: 'all' | CategoryId,
  level: 'all' | CefrLevel,
  quizType: QuizType,
): { pool: WordEntry[]; notice: string | null } {
  const supportsMode = (w: WordEntry) =>
    quizType !== 'cloze' || buildClozeSentence(w) !== null;

  const exact = WORDS.filter((w) => {
    if (category !== 'all' && w.category !== category) return false;
    if (level !== 'all' && w.level !== level) return false;
    return supportsMode(w);
  });

  if (exact.length >= 4) {
    return { pool: exact, notice: null };
  }

  if (category !== 'all') {
    const catAllLevels = WORDS.filter(
      (w) => w.category === category && supportsMode(w),
    );
    if (catAllLevels.length >= 4) {
      const catLabel = CATEGORY_BY_ID.get(category)?.label ?? category;
      return {
        pool: catAllLevels,
        notice: `Fewer than 4 ${level} words in ${catLabel}; expanded to all levels in ${catLabel}.`,
      };
    }
  }

  return {
    pool: WORDS.filter(supportsMode),
    notice: 'Fewer than 4 matching words in this filter; expanded to all words.',
  };
}

function buildQuestions(pool: WordEntry[], quizType: QuizType): QuizQuestion[] {
  const targets = pickRandom(pool, Math.min(ROUND_LENGTH, pool.length));
  return targets.map((target) => {
    const samePos = WORDS.filter((w) => w.id !== target.id && w.pos === target.pos);
    const fallback = WORDS.filter((w) => w.id !== target.id);
    const distractors = pickRandom(samePos.length >= 3 ? samePos : fallback, 3);
    const options = pickRandom([target, ...distractors], 4);
    const clozeSentence =
      quizType === 'cloze' ? buildClozeSentence(target) ?? target.exampleDe : undefined;
    return { target, options, clozeSentence };
  });
}

export function QuizView({
  speechSupported,
  speakingKey,
  speakingBoundary,
  onSpeak,
  onRecordAnswer,
}: QuizViewProps) {
  const [initialQuizSetup] = useState(() => {
    const saved = loadViewState().quiz;
    const resolved = resolveQuizPool(saved.category, saved.level, saved.quizType);
    return {
      saved,
      questions: buildQuestions(resolved.pool, saved.quizType),
      notice: resolved.notice,
    };
  });
  const [quizType, setQuizType] = useState<QuizType>(initialQuizSetup.saved.quizType);
  const [category, setCategory] = useState<'all' | CategoryId>(
    initialQuizSetup.saved.category,
  );
  const [level, setLevel] = useState<'all' | CefrLevel>(initialQuizSetup.saved.level);
  const [questions, setQuestions] = useState<QuizQuestion[]>(
    initialQuizSetup.questions,
  );
  const [poolNotice, setPoolNotice] = useState<string | null>(initialQuizSetup.notice);
  const [qIndex, setQIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [missedWords, setMissedWords] = useState<WordEntry[]>([]);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    saveViewStatePatch({
      quiz: {
        quizType,
        category,
        level,
      },
    });
  }, [quizType, category, level]);

  const resolvedPool = useMemo(
    () => resolveQuizPool(category, level, quizType),
    [category, level, quizType],
  );

  const startNewRound = useCallback(
    (
      nextCat: 'all' | CategoryId,
      nextLvl: 'all' | CefrLevel,
      nextType: QuizType,
    ) => {
      const { pool, notice } = resolveQuizPool(nextCat, nextLvl, nextType);
      setPoolNotice(notice);
      setQuestions(buildQuestions(pool, nextType));
      setQIndex(0);
      setSelectedId(null);
      setCorrectCount(0);
      setStreak(0);
      setBestStreak(0);
      setMissedWords([]);
      setFinished(false);
    },
    [],
  );

  const currentQuestion = questions[qIndex];

  useEffect(() => {
    if (quizType !== 'listening' || !speechSupported || finished || !currentQuestion) {
      return;
    }
    const target = currentQuestion.target;
    const text = target.article ? `${target.article} ${target.german}` : target.german;
    onSpeak(text, 'normal', `quiz-${target.id}-normal`);
  }, [quizType, speechSupported, finished, qIndex, currentQuestion, onSpeak]);

  const handleSelectOption = useCallback(
    (optionId: number) => {
      if (selectedId !== null || !currentQuestion) return;
      setSelectedId(optionId);

      const isCorrect = optionId === currentQuestion.target.id;
      onRecordAnswer(currentQuestion.target.id, isCorrect);

      if (isCorrect) {
        setCorrectCount((c) => c + 1);
        setStreak((s) => {
          const next = s + 1;
          setBestStreak((b) => Math.max(b, next));
          return next;
        });
      } else {
        setStreak(0);
        setMissedWords((prev) => [...prev, currentQuestion.target]);
      }
    },
    [selectedId, currentQuestion, onRecordAnswer],
  );

  const handleNextQuestion = useCallback(() => {
    if (qIndex + 1 >= questions.length) {
      setFinished(true);
      return;
    }
    setQIndex((prev) => prev + 1);
    setSelectedId(null);
  }, [qIndex, questions.length]);

  useEffect(() => {
    if (finished || !currentQuestion) return;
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

      if (e.key === 'r' || e.key === 'R') {
        if (speechSupported && (quizType !== 'cloze' || selectedId !== null)) {
          const t = currentQuestion.target;
          const text =
            quizType === 'cloze'
              ? t.exampleDe
              : t.article
                ? `${t.article} ${t.german}`
                : t.german;
          onSpeak(text, 'normal', `quiz-${t.id}-normal`);
        }
        return;
      }

      if (selectedId === null) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < currentQuestion.options.length) {
          handleSelectOption(currentQuestion.options[idx].id);
        }
      } else if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleNextQuestion();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    finished,
    currentQuestion,
    selectedId,
    quizType,
    speechSupported,
    onSpeak,
    handleSelectOption,
    handleNextQuestion,
  ]);

  const handleCategoryChange = (nextCategory: 'all' | CategoryId) => {
    setCategory(nextCategory);
    startNewRound(nextCategory, level, quizType);
  };

  const handleLevelChange = (nextLevel: 'all' | CefrLevel) => {
    setLevel(nextLevel);
    startNewRound(category, nextLevel, quizType);
  };

  const handleQuizTypeChange = (nextType: QuizType) => {
    setQuizType(nextType);
    startNewRound(category, level, nextType);
  };

  return (
    <section aria-label="German vocabulary quiz" className="mx-auto max-w-3xl space-y-4">
      {/* Quiz setup bar */}
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="grid w-full grid-cols-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-0.5 sm:inline-flex sm:w-auto">
            <button
              type="button"
              onClick={() => handleQuizTypeChange('meaning')}
              className={`pressable min-h-[36px] rounded-md px-2.5 py-1.5 text-xs font-medium ${
                quizType === 'meaning'
                  ? 'bg-[var(--bg-card)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Meaning
            </button>
            <button
              type="button"
              disabled={!speechSupported}
              onClick={() => handleQuizTypeChange('listening')}
              className={`pressable inline-flex min-h-[36px] items-center justify-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium disabled:opacity-50 ${
                quizType === 'listening'
                  ? 'bg-[var(--bg-card)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Ear size={13} />
              <span>Listening</span>
            </button>
            <button
              type="button"
              onClick={() => handleQuizTypeChange('cloze')}
              className={`pressable inline-flex min-h-[36px] items-center justify-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                quizType === 'cloze'
                  ? 'bg-[var(--bg-card)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <PuzzlePiece size={13} />
              <span>Cloze</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Quiz category"
              value={category}
              onChange={(e) => handleCategoryChange(e.target.value as 'all' | CategoryId)}
              className="min-h-[38px] flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none sm:min-h-[34px] sm:flex-initial sm:text-xs"
            >
              <option value="all">All Categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Quiz level"
              value={level}
              onChange={(e) => handleLevelChange(e.target.value as 'all' | CefrLevel)}
              className="min-h-[38px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none sm:min-h-[34px] sm:text-xs"
            >
              <option value="all">All Levels</option>
              <option value="A1">A1</option>
              <option value="A2">A2</option>
              <option value="B1">B1</option>
            </select>

            <button
              type="button"
              onClick={() => startNewRound(category, level, quizType)}
              className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] sm:min-h-[34px]"
            >
              <Repeat size={14} />
              <span>New Round</span>
            </button>
          </div>
        </div>

        {poolNotice ? (
          <p
            style={{
              backgroundColor: 'var(--learning-bg)',
              borderColor: 'var(--learning-border)',
              color: 'var(--learning-text)',
            }}
            className="mt-3 rounded-lg border px-3 py-2 text-xs"
          >
            {poolNotice}
          </p>
        ) : null}
      </div>

      {/* Round Finished Summary */}
      {finished ? (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-5 sm:p-8">
          <div className="text-center">
            <span className="inline-flex rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent-text)]">
              Round Complete
            </span>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              {correctCount} / {questions.length} Correct
            </h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Accuracy:{' '}
              <strong className="font-mono text-[var(--text-primary)]">
                {Math.round((correctCount / questions.length) * 100)}%
              </strong>{' '}
              · Best Streak:{' '}
              <strong className="font-mono text-[var(--text-primary)]">{bestStreak}</strong>
            </p>
          </div>

          {missedWords.length > 0 ? (
            <div className="mt-6 space-y-2 border-t border-[var(--border-default)] pt-5">
              <h3 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                Words to Review ({missedWords.length})
              </h3>
              <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]">
                {missedWords.map((word) => {
                  const text = word.article ? `${word.article} ${word.german}` : word.german;
                  const missedKey = `missed-${word.id}-normal`;
                  const isSpeakingMissed = speakingKey === missedKey;
                  return (
                    <div
                      key={word.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-[var(--text-primary)]">
                          <HighlightedText
                            text={text}
                            active={isSpeakingMissed}
                            boundary={speakingBoundary}
                          />
                        </span>
                        <span className="mx-2 text-[var(--text-secondary)]">—</span>
                        <span className="text-[var(--text-primary)]">{word.english}</span>
                        <span className="ml-2 text-[var(--accent-text)]">
                          ({word.phonetic})
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={!speechSupported}
                        onClick={() => onSpeak(text, 'normal', missedKey)}
                        aria-label={`Listen to ${word.german}`}
                        className={`pressable flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg border disabled:opacity-50 ${
                          isSpeakingMissed
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <SpeakerHigh size={14} weight={isSpeakingMissed ? 'fill' : 'regular'} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p
              style={{
                backgroundColor: 'var(--mastered-bg)',
                borderColor: 'var(--mastered-border)',
                color: 'var(--mastered-text)',
              }}
              className="mt-6 rounded-lg border p-3 text-center text-xs font-medium"
            >
              Clean sweep! You answered every word in this round correctly.
            </p>
          )}

          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={() => startNewRound(category, level, quizType)}
              className="pressable inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-hover)] sm:w-auto"
            >
              <Repeat size={15} />
              <span>Practice Again ({resolvedPool.pool.length} words)</span>
            </button>
          </div>
        </div>
      ) : currentQuestion ? (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-5 sm:p-8">
          {/* Header status */}
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>
              Question{' '}
              <strong className="font-mono text-[var(--text-primary)]">{qIndex + 1}</strong> /{' '}
              <strong className="font-mono text-[var(--text-primary)]">
                {questions.length}
              </strong>
            </span>
            <div className="flex items-center gap-3 font-mono">
              <span>Score: {correctCount}</span>
              <span>Streak: {streak}</span>
            </div>
          </div>

          {/* Prompt */}
          <div className="mt-5 text-center sm:mt-6">
            {quizType === 'meaning' ? (
              <>
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Choose the English meaning for:
                </span>
                <h2 className="mt-2 text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                  <HighlightedText
                    text={
                      currentQuestion.target.article
                        ? `${currentQuestion.target.article} ${currentQuestion.target.german}`
                        : currentQuestion.target.german
                    }
                    active={
                      speakingKey === `quiz-${currentQuestion.target.id}-normal` ||
                      speakingKey === `quiz-${currentQuestion.target.id}-slow`
                    }
                    boundary={speakingBoundary}
                  />
                </h2>
                <p className="mt-1.5 text-xs text-[var(--accent-text)]">
                  {currentQuestion.target.phonetic}{' '}
                  <span className="font-mono text-[var(--text-secondary)]">
                    {currentQuestion.target.ipa}
                  </span>
                </p>
              </>
            ) : quizType === 'listening' ? (
              <>
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Listen and choose the matching word:
                </span>
                {selectedId !== null ? (
                  <>
                    <h2 className="mt-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                      <HighlightedText
                        text={
                          currentQuestion.target.article
                            ? `${currentQuestion.target.article} ${currentQuestion.target.german}`
                            : currentQuestion.target.german
                        }
                        active={
                          speakingKey === `quiz-${currentQuestion.target.id}-normal` ||
                          speakingKey === `quiz-${currentQuestion.target.id}-slow`
                        }
                        boundary={speakingBoundary}
                      />{' '}
                      <span className="text-base font-normal text-[var(--text-secondary)]">
                        ({currentQuestion.target.english})
                      </span>
                    </h2>
                    <p className="mt-1.5 text-xs text-[var(--accent-text)]">
                      {currentQuestion.target.phonetic}{' '}
                      <span className="font-mono text-[var(--text-secondary)]">
                        {currentQuestion.target.ipa}
                      </span>
                    </p>
                  </>
                ) : (
                  <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">
                    Audio hidden until you answer
                  </p>
                )}
              </>
            ) : (
              <>
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Complete the German sentence:
                </span>
                <h2 className="mt-2 text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                  {selectedId !== null ? (
                    <HighlightedText
                      text={currentQuestion.target.exampleDe}
                      active={
                        speakingKey === `quiz-${currentQuestion.target.id}-normal` ||
                        speakingKey === `quiz-${currentQuestion.target.id}-slow`
                      }
                      boundary={speakingBoundary}
                    />
                  ) : (
                    currentQuestion.clozeSentence
                  )}
                </h2>
                <p className="mt-2 text-xs text-[var(--text-secondary)]">
                  {currentQuestion.target.exampleEn}
                </p>
              </>
            )}

            {/* Listen buttons (in Cloze mode, reveal after answering so audio doesn't spoil blank) */}
            {quizType !== 'cloze' || selectedId !== null ? (
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={!speechSupported}
                  onClick={() => {
                    const t = currentQuestion.target;
                    const text =
                      quizType === 'cloze'
                        ? t.exampleDe
                        : t.article
                          ? `${t.article} ${t.german}`
                          : t.german;
                    onSpeak(text, 'normal', `quiz-${t.id}-normal`);
                  }}
                  className={`pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-4 py-1.5 text-xs font-medium disabled:opacity-50 ${
                    speakingKey === `quiz-${currentQuestion.target.id}-normal`
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <SpeakerHigh size={14} weight="fill" />
                  <span>{quizType === 'cloze' ? 'Hear Sentence' : 'Play Audio'}</span>
                </button>
                <button
                  type="button"
                  disabled={!speechSupported}
                  onClick={() => {
                    const t = currentQuestion.target;
                    const text =
                      quizType === 'cloze'
                        ? t.exampleDe
                        : t.article
                          ? `${t.article} ${t.german}`
                          : t.german;
                    onSpeak(text, 'slow', `quiz-${t.id}-slow`);
                  }}
                  className={`pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-4 py-1.5 text-xs font-medium disabled:opacity-50 ${
                    speakingKey === `quiz-${currentQuestion.target.id}-slow`
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Metronome size={14} />
                  <span>Slow</span>
                </button>
              </div>
            ) : null}
          </div>

          {/* 4 Multiple Choice Options */}
          <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {currentQuestion.options.map((opt, idx) => {
              const answered = selectedId !== null;
              const isTarget = opt.id === currentQuestion.target.id;
              const isPicked = opt.id === selectedId;

              let btnClass =
                'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:bg-[var(--bg-hover)]';
              let inlineStyle: CSSProperties | undefined;

              if (answered) {
                if (isTarget) {
                  btnClass = '';
                  inlineStyle = {
                    backgroundColor: 'var(--mastered-bg)',
                    borderColor: 'var(--mastered-border)',
                    color: 'var(--mastered-text)',
                  };
                } else if (isPicked) {
                  btnClass = '';
                  inlineStyle = {
                    backgroundColor: 'var(--danger-bg)',
                    borderColor: 'var(--danger-border)',
                    color: 'var(--danger-text)',
                  };
                } else {
                  btnClass =
                    'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] opacity-55';
                }
              }

              const germanLabel = opt.article ? `${opt.article} ${opt.german}` : opt.german;

              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={answered}
                  onClick={() => handleSelectOption(opt.id)}
                  style={inlineStyle}
                  className={`pressable flex min-h-[48px] items-center justify-between gap-2 rounded-lg border px-4 py-3.5 text-left text-sm font-medium ${btnClass}`}
                >
                  <div className="flex items-start gap-2.5">
                    <span className="hidden font-mono text-xs opacity-50 sm:inline">
                      {idx + 1}.
                    </span>
                    <div>
                      <span className="block">
                        {quizType === 'cloze' ? germanLabel : opt.english}
                      </span>
                      {quizType === 'listening' && answered ? (
                        <span className="block text-xs opacity-80">{germanLabel}</span>
                      ) : null}
                      {quizType === 'cloze' && answered ? (
                        <span className="block text-xs opacity-80">{opt.english}</span>
                      ) : null}
                    </div>
                  </div>
                  {answered && isTarget ? (
                    <CheckCircle
                      size={18}
                      weight="fill"
                      className="shrink-0"
                      style={{ color: 'var(--mastered-text)' }}
                    />
                  ) : null}
                  {answered && isPicked && !isTarget ? (
                    <XCircle
                      size={18}
                      weight="fill"
                      className="shrink-0"
                      style={{ color: 'var(--danger-text)' }}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Feedback & Next */}
          {selectedId !== null ? (
            <div className="mt-5 flex flex-col items-stretch justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 sm:flex-row sm:items-center">
              <div className="text-xs">
                <p className="font-medium text-[var(--text-primary)]">
                  {currentQuestion.target.exampleDe}
                </p>
                <p className="mt-0.5 text-[var(--text-secondary)]">
                  {currentQuestion.target.exampleEn}
                </p>
              </div>
              <button
                type="button"
                onClick={handleNextQuestion}
                className="pressable inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
              >
                <span>
                  {qIndex + 1 >= questions.length ? 'View Results' : 'Next Word'}
                </span>
                <ArrowRight size={14} />
              </button>
            </div>
          ) : (
            <p className="mt-4 hidden text-center font-mono text-xs text-[var(--text-secondary)] sm:block">
              Keys 1-4: select answer
              {quizType !== 'cloze' ? ' · R: replay audio' : ''}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
