import type { WordProgress } from '../types/vocab';

export type ReviewRating = 'again' | 'good' | 'mastered';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function computeNextReview(
  rating: ReviewRating,
  prevReviewCount: number,
  now = Date.now(),
): number {
  if (rating === 'again') {
    return now + 10 * MINUTE_MS;
  }

  if (rating === 'good') {
    const days = prevReviewCount >= 2 ? 3 : 1;
    return now + days * DAY_MS;
  }

  // Mastered intervals: 7d -> 14d -> 30d
  const days = prevReviewCount >= 4 ? 30 : prevReviewCount >= 2 ? 14 : 7;
  return now + days * DAY_MS;
}

export function getIntervalHint(
  rating: ReviewRating,
  prevReviewCount: number,
): string {
  if (rating === 'again') return '10m';
  if (rating === 'good') return prevReviewCount >= 2 ? '3d' : '1d';
  return prevReviewCount >= 4 ? '30d' : prevReviewCount >= 2 ? '14d' : '7d';
}

export function isWordDue(
  progress: WordProgress | undefined,
  now = Date.now(),
): boolean {
  if (!progress) return true;
  if (typeof progress.nextReviewAt === 'number') {
    return progress.nextReviewAt <= now;
  }
  return progress.status !== 'mastered';
}
