import type { CategoryId, WordEntry } from '../../types/vocab';
import { GROUP_1_WORDS } from './group1';
import { GROUP_2_WORDS } from './group2';
import { GROUP_3_WORDS } from './group3';

const ALL_SEEDS = [...GROUP_1_WORDS, ...GROUP_2_WORDS, ...GROUP_3_WORDS];

export const WORDS: WordEntry[] = ALL_SEEDS.map((seed, index) => ({
  ...seed,
  id: index + 1,
  rank: index + 1,
}));

export const WORD_BY_ID = new Map<number, WordEntry>(
  WORDS.map((word) => [word.id, word]),
);

export const CATEGORY_COUNTS = new Map<CategoryId, number>();
for (const word of WORDS) {
  CATEGORY_COUNTS.set(word.category, (CATEGORY_COUNTS.get(word.category) ?? 0) + 1);
}
