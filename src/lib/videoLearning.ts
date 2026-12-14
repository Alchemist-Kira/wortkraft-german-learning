import { WORDS } from '../data/words';
import type {
  LocalVocabMatch,
  TranscriptPayload,
  TranscriptSegment,
  TranscriptWord,
} from '../types/youtube';
import { findLocalVocabMatch } from './wordMatcher';

export interface ExtractedVideoVocabItem {
  key: string;
  word: string;
  cleanWord: string;
  count: number;
  firstTimestampMs: number;
  firstSegmentIndex: number;
  contextText: string;
  localMatch?: LocalVocabMatch;
  relevanceScore: number;
}

export interface ClozeQuestion {
  id: string;
  segmentIndex: number;
  startMs: number;
  endMs: number;
  promptText: string;
  fullText: string;
  englishText?: string;
  targetWord: string;
  targetDisplayText: string;
  targetWordIndexInSegment: number;
  options: string[];
  correctIndex: number;
  localMatch?: LocalVocabMatch;
}

export interface GenerateClozeOptions {
  maxQuestions?: number;
  seed?: number;
}

const GERMAN_ALPHA_REGEX = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/;

function isEligibleGermanWord(word: TranscriptWord, minLength: number): boolean {
  if (word.isPunctuationOnly) return false;
  const clean = word.cleanWord.trim();
  if (clean.length < minLength) return false;
  return GERMAN_ALPHA_REGEX.test(clean);
}

function getMatchedByScore(matchedBy: LocalVocabMatch['matchedBy']): number {
  if (matchedBy === 'exact') return 120;
  if (matchedBy === 'plural') return 90;
  return 70;
}

function getCefrScore(level: LocalVocabMatch['level']): number {
  if (level === 'A1') return 30;
  if (level === 'A2') return 20;
  return 10;
}

/**
 * Extracts unique German vocabulary items from a TranscriptPayload,
 * ranked by ESZETT vocabulary match relevance and occurrence frequency.
 */
export function extractVideoVocabulary(
  payload: TranscriptPayload,
): ExtractedVideoVocabItem[] {
  if (!payload || !Array.isArray(payload.segments)) return [];

  interface Accumulator {
    key: string;
    localMatch?: LocalVocabMatch;
    surfaceCounts: Map<string, number>;
    firstCleanWord: string;
    count: number;
    firstTimestampMs: number;
    firstSegmentIndex: number;
    contextText: string;
  }

  const map = new Map<string, Accumulator>();

  for (const segment of payload.segments) {
    if (segment.isNonSpeech) continue;

    for (const word of segment.words) {
      if (word.isPunctuationOnly) continue;
      const clean = word.cleanWord.trim();
      if (!clean || !GERMAN_ALPHA_REGEX.test(clean)) continue;

      const localMatch = findLocalVocabMatch(clean);
      if (clean.length < 2 && !localMatch) continue;

      const key = localMatch
        ? `eszett:${localMatch.wordId}`
        : `word:${clean.toLowerCase()}`;

      let acc = map.get(key);
      if (!acc) {
        acc = {
          key,
          ...(localMatch ? { localMatch } : {}),
          surfaceCounts: new Map([[clean, 1]]),
          firstCleanWord: clean,
          count: 1,
          firstTimestampMs: word.startMs,
          firstSegmentIndex: segment.index,
          contextText: segment.text,
        };
        map.set(key, acc);
      } else {
        acc.count += 1;
        acc.surfaceCounts.set(clean, (acc.surfaceCounts.get(clean) ?? 0) + 1);
      }
    }
  }

  const items: ExtractedVideoVocabItem[] = [];

  for (const acc of map.values()) {
    let bestSurface = acc.firstCleanWord;
    let bestSurfaceCount = 0;
    for (const [surface, surfaceCount] of acc.surfaceCounts.entries()) {
      if (surfaceCount > bestSurfaceCount) {
        bestSurfaceCount = surfaceCount;
        bestSurface = surface;
      }
    }

    const displayWord = acc.localMatch ? acc.localMatch.german : bestSurface;
    const relevanceScore = acc.localMatch
      ? 1000 +
        getMatchedByScore(acc.localMatch.matchedBy) +
        getCefrScore(acc.localMatch.level) +
        acc.count * 20
      : acc.count * 20 + Math.min(12, bestSurface.length);

    items.push({
      key: acc.key,
      word: displayWord,
      cleanWord: bestSurface,
      count: acc.count,
      firstTimestampMs: acc.firstTimestampMs,
      firstSegmentIndex: acc.firstSegmentIndex,
      contextText: acc.contextText,
      ...(acc.localMatch ? { localMatch: acc.localMatch } : {}),
      relevanceScore,
    });
  }

  items.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    return a.firstTimestampMs - b.firstTimestampMs;
  });

  return items;
}

function maskTokenInSegment(words: TranscriptWord[], targetIndex: number): string {
  return words
    .map((w, idx) => {
      if (idx !== targetIndex) return w.text;
      const clean = w.cleanWord;
      if (!clean) return '_____';
      const pos = w.text.indexOf(clean);
      if (pos === -1) return '_____';
      return `${w.text.slice(0, pos)}_____${w.text.slice(pos + clean.length)}`;
    })
    .join(' ');
}

function isCapitalized(word: string): boolean {
  const first = word.charAt(0);
  return first !== '' && first === first.toUpperCase() && first !== first.toLowerCase();
}

function scoreClozeCandidate(
  word: TranscriptWord,
  localMatch: LocalVocabMatch | null,
  usedTargets: Set<string>,
): number {
  let score = 0;
  if (localMatch) {
    score += 100;
    if (
      localMatch.pos === 'noun' ||
      localMatch.pos === 'verb' ||
      localMatch.pos === 'adj' ||
      localMatch.pos === 'adv'
    ) {
      score += 40;
    }
  }
  score += Math.min(25, word.cleanWord.length * 3);
  if (word.cleanWord.length >= 4) score += 20;
  if (usedTargets.has(word.cleanWord.toLowerCase())) score -= 80;
  return score;
}

function selectClozeTargetWord(
  segment: TranscriptSegment,
  usedTargets: Set<string>,
): { wordIndex: number; word: TranscriptWord; localMatch: LocalVocabMatch | null } | null {
  const meaningfulCount = segment.words.filter((w) => !w.isPunctuationOnly).length;
  if (meaningfulCount < 2) return null;

  let bestIdx = -1;
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestMatch: LocalVocabMatch | null = null;

  for (let i = 0; i < segment.words.length; i += 1) {
    const w = segment.words[i];
    if (!isEligibleGermanWord(w, 3)) continue;

    const match = findLocalVocabMatch(w.cleanWord);
    const score = scoreClozeCandidate(w, match, usedTargets);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
      bestMatch = match;
    }
  }

  if (bestIdx === -1) return null;
  return {
    wordIndex: bestIdx,
    word: segment.words[bestIdx],
    localMatch: bestMatch,
  };
}

function hashSeed(input: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function deterministicShuffle<T>(items: T[], seedValue: number): T[] {
  const arr = [...items];
  let state = seedValue || 1;
  for (let i = arr.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildClozeOptions(
  targetWord: string,
  targetMatch: LocalVocabMatch | null,
  transcriptPool: string[],
  seedValue: number,
): { options: string[]; correctIndex: number } {
  const seenLower = new Set<string>([targetWord.toLowerCase()]);
  const distractors: string[] = [];
  const targetCap = isCapitalized(targetWord);

  // Rank transcript pool candidates: prefer matching capitalization & similar length
  const orderedTranscript = [...transcriptPool].sort((a, b) => {
    const aCap = isCapitalized(a) === targetCap ? 0 : 1;
    const bCap = isCapitalized(b) === targetCap ? 0 : 1;
    if (aCap !== bCap) return aCap - bCap;
    return (
      Math.abs(a.length - targetWord.length) -
      Math.abs(b.length - targetWord.length)
    );
  });

  for (const candidate of orderedTranscript) {
    if (distractors.length >= 3) break;
    const lower = candidate.toLowerCase();
    if (seenLower.has(lower)) continue;
    seenLower.add(lower);
    distractors.push(candidate);
  }

  // Fill remaining distractor slots from ESZETT WORDS deck
  if (distractors.length < 3) {
    const eszettCandidates = WORDS.filter(
      (entry) =>
        !entry.german.includes(' ') &&
        entry.german.length >= 3 &&
        GERMAN_ALPHA_REGEX.test(entry.german) &&
        !seenLower.has(entry.german.toLowerCase()),
    ).sort((a, b) => {
      const aPos = targetMatch && a.pos === targetMatch.pos ? 0 : 1;
      const bPos = targetMatch && b.pos === targetMatch.pos ? 0 : 1;
      if (aPos !== bPos) return aPos - bPos;

      const aCap = isCapitalized(a.german) === targetCap ? 0 : 1;
      const bCap = isCapitalized(b.german) === targetCap ? 0 : 1;
      if (aCap !== bCap) return aCap - bCap;

      return (
        Math.abs(a.german.length - targetWord.length) -
        Math.abs(b.german.length - targetWord.length)
      );
    });

    const step = Math.max(1, Math.floor(eszettCandidates.length / 25));
    const startOffset = seedValue % Math.max(1, Math.min(10, eszettCandidates.length));
    for (
      let i = startOffset;
      i < eszettCandidates.length && distractors.length < 3;
      i += step
    ) {
      const cand = eszettCandidates[i].german;
      const lower = cand.toLowerCase();
      if (seenLower.has(lower)) continue;
      seenLower.add(lower);
      distractors.push(cand);
    }

    for (let i = 0; i < eszettCandidates.length && distractors.length < 3; i += 1) {
      const cand = eszettCandidates[i].german;
      const lower = cand.toLowerCase();
      if (seenLower.has(lower)) continue;
      seenLower.add(lower);
      distractors.push(cand);
    }
  }

  const combined = [targetWord, ...distractors.slice(0, 3)];
  const shuffled = deterministicShuffle(combined, seedValue);
  const correctIndex = shuffled.findIndex(
    (opt) => opt.toLowerCase() === targetWord.toLowerCase(),
  );

  return {
    options: shuffled,
    correctIndex: correctIndex === -1 ? 0 : correctIndex,
  };
}

/**
 * Generates listening cloze quiz questions from a TranscriptPayload's segments.
 */
export function generateVideoClozeQuestions(
  payload: TranscriptPayload,
  options: GenerateClozeOptions = {},
): ClozeQuestion[] {
  if (!payload || !Array.isArray(payload.segments)) return [];

  const maxQuestions = Math.max(1, options.maxQuestions ?? 10);
  const seed = options.seed ?? 42;

  // Build unique transcript word pool (cleanWord >= 3) for contextual distractors
  const poolSeen = new Set<string>();
  const transcriptPool: string[] = [];
  for (const w of payload.flatWords) {
    if (!isEligibleGermanWord(w, 3)) continue;
    const clean = w.cleanWord.trim();
    const lower = clean.toLowerCase();
    if (poolSeen.has(lower)) continue;
    poolSeen.add(lower);
    transcriptPool.push(clean);
  }

  const usedTargets = new Set<string>();
  const questions: ClozeQuestion[] = [];

  for (const segment of payload.segments) {
    if (questions.length >= maxQuestions) break;
    if (segment.isNonSpeech) continue;

    const selected = selectClozeTargetWord(segment, usedTargets);
    if (!selected) continue;

    const targetWord = selected.word.cleanWord.trim();
    usedTargets.add(targetWord.toLowerCase());

    const promptText = maskTokenInSegment(segment.words, selected.wordIndex);
    const seedValue = hashSeed(`${segment.index}:${targetWord}`, seed);
    const { options: quizOptions, correctIndex } = buildClozeOptions(
      targetWord,
      selected.localMatch,
      transcriptPool,
      seedValue,
    );

    questions.push({
      id: `cloze-${payload.videoId}-${segment.index}-${selected.wordIndex}`,
      segmentIndex: segment.index,
      startMs: segment.startMs,
      endMs: segment.endMs,
      promptText,
      fullText: segment.text,
      ...(segment.englishText ? { englishText: segment.englishText } : {}),
      targetWord,
      targetDisplayText: selected.word.text,
      targetWordIndexInSegment: selected.wordIndex,
      options: quizOptions,
      correctIndex,
      ...(selected.localMatch ? { localMatch: selected.localMatch } : {}),
    });
  }

  return questions;
}
