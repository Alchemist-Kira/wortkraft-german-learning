export type CategoryId =
  | 'essentials'
  | 'pronouns'
  | 'core-verbs'
  | 'daily-verbs'
  | 'people'
  | 'time-numbers'
  | 'food'
  | 'home'
  | 'travel'
  | 'work'
  | 'body-health'
  | 'nature'
  | 'adjectives'
  | 'shopping';

export type CefrLevel = 'A1' | 'A2' | 'B1';

export type PartOfSpeech =
  | 'noun'
  | 'verb'
  | 'adj'
  | 'adv'
  | 'phrase'
  | 'pronoun'
  | 'prep'
  | 'conj'
  | 'number';

export type Gender = 'der' | 'die' | 'das';

export type WordStatus = 'new' | 'learning' | 'mastered';

export interface WordEntry {
  id: number;
  rank: number;
  german: string;
  article?: Gender;
  plural?: string;
  english: string;
  ipa: string;
  phonetic: string;
  category: CategoryId;
  pos: PartOfSpeech;
  level: CefrLevel;
  exampleDe: string;
  exampleEn: string;
}

export type WordSeed = Omit<WordEntry, 'id' | 'rank'>;

export interface WordProgress {
  status: WordStatus;
  saved: boolean;
  reviewCount: number;
  lastReviewed?: number;
}

export interface UserPrefs {
  theme: 'cream' | 'dark';
  voiceURI: string;
  autoSpeak: boolean;
  slowRate: number;
  normalRate: number;
}

export type StudyMode = 'explore' | 'flashcards' | 'quiz' | 'sounds';

export interface CategoryMeta {
  id: CategoryId;
  label: string;
  germanLabel: string;
  description: string;
}

export interface PronunciationRule {
  id: string;
  pattern: string;
  title: string;
  ipa: string;
  tip: string;
  examples: Array<{
    german: string;
    phonetic: string;
    english: string;
  }>;
}
