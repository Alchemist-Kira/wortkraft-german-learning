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

export interface CompoundPart {
  part: string;
  meaning: string;
  article?: Gender;
}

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
  nextReviewAt?: number;
}

export interface UserPrefs {
  theme: 'cream' | 'dark';
  voiceURI: string;
  autoSpeak: boolean;
  slowRate: number;
  normalRate: number;
  expandExamples: boolean;
}

export interface DialogueLine {
  speaker: string;
  de: string;
  en: string;
  phonetic: string;
}

export interface DialogueEntry {
  id: string;
  title: string;
  level: CefrLevel;
  situation: string;
  lines: DialogueLine[];
}

export type StudyMode = 'explore' | 'flashcards' | 'quiz' | 'sounds' | 'watch';

export type ExploreStatusFilter = 'all' | WordStatus | 'saved';
export type FlashcardDeckScope = 'all' | 'due' | 'saved' | CategoryId;
export type QuizModeType = 'meaning' | 'listening' | 'cloze';
export type SoundsTab = 'rules' | 'dialogues';
export type WatchTab = 'transcript' | 'vocab' | 'cloze';

export interface SavedViewState {
  mode: StudyMode;
  explore: {
    query: string;
    category: 'all' | CategoryId;
    level: 'all' | CefrLevel;
    statusFilter: ExploreStatusFilter;
    visibleLimit: number;
    includeExampleInPlaylist: boolean;
  };
  flashcards: {
    scope: FlashcardDeckScope;
    level: 'all' | CefrLevel;
    showPhoneticFront: boolean;
    shadowMode: boolean;
    index: number;
  };
  quiz: {
    quizType: QuizModeType;
    category: 'all' | CategoryId;
    level: 'all' | CefrLevel;
  };
  sounds: {
    tab: SoundsTab;
    showEnglish: boolean;
  };
  watch: {
    lastVideoUrl: string;
    playbackRate: number;
    showEnglish: boolean;
    followPlayback: boolean;
    highlightVocab: boolean;
    autoPauseOnWordClick: boolean;
    activeTab: WatchTab;
  };
}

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
