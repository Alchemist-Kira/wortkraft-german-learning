import { CATEGORIES } from '../data/categories';
import type {
  CategoryId,
  CefrLevel,
  ExploreStatusFilter,
  FlashcardDeckScope,
  QuizModeType,
  SavedViewState,
  SoundsTab,
  StudyMode,
  UserPrefs,
  WatchTab,
  WordProgress,
} from '../types/vocab';
import type { RecentVideoEntry, VideoWordbookEntry } from '../types/youtube';

const PROGRESS_KEY = 'wortkraft_v1_progress';
const PREFS_KEY = 'wortkraft_v4_prefs';
const VIEW_STATE_KEY = 'wortkraft_v1_view_state';
const VIDEO_WORDBOOK_KEY = 'wortkraft_v1_video_vocab';
const RECENT_VIDEOS_KEY = 'wortkraft_v1_recent_videos';
const LEGACY_PREFS_KEYS = ['wortkraft_v3_prefs', 'wortkraft_v2_prefs'];
const MAX_VIDEO_WORDBOOK = 500;
const MAX_RECENT_VIDEOS = 12;

export const DEFAULT_PREFS: UserPrefs = {
  theme: 'cream',
  voiceURI: '',
  autoSpeak: false,
  slowRate: 0.62,
  normalRate: 1.0,
  expandExamples: false,
};

export function loadProgress(): Record<number, WordProgress> {
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<number, WordProgress>;
  } catch {
    return {};
  }
}

export function saveProgress(progress: Record<number, WordProgress>): void {
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function loadPrefs(): UserPrefs {
  try {
    const rawV4 = window.localStorage.getItem(PREFS_KEY);
    let raw = rawV4;
    if (!raw) {
      for (const key of LEGACY_PREFS_KEYS) {
        const legacy = window.localStorage.getItem(key);
        if (legacy) {
          raw = legacy;
          break;
        }
      }
    }
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserPrefs> | null;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_PREFS;
    return {
      theme: parsed.theme === 'dark' || parsed.theme === 'cream' ? parsed.theme : 'cream',
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : false,
      slowRate:
        typeof parsed.slowRate === 'number' && parsed.slowRate >= 0.4 && parsed.slowRate <= 0.9
          ? parsed.slowRate
          : DEFAULT_PREFS.slowRate,
      normalRate:
        rawV4 &&
        typeof parsed.normalRate === 'number' &&
        parsed.normalRate >= 0.85 &&
        parsed.normalRate <= 1.4
          ? parsed.normalRate
          : DEFAULT_PREFS.normalRate,
      expandExamples:
        typeof parsed.expandExamples === 'boolean'
          ? parsed.expandExamples
          : DEFAULT_PREFS.expandExamples,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: UserPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export const DEFAULT_VIEW_STATE: SavedViewState = {
  mode: 'explore',
  explore: {
    query: '',
    category: 'all',
    level: 'all',
    statusFilter: 'all',
    visibleLimit: 60,
    includeExampleInPlaylist: true,
  },
  flashcards: {
    scope: 'due',
    level: 'all',
    showPhoneticFront: true,
    shadowMode: false,
    index: 0,
  },
  quiz: {
    quizType: 'meaning',
    category: 'all',
    level: 'all',
  },
  sounds: {
    tab: 'rules',
    showEnglish: true,
  },
  watch: {
    lastVideoUrl: '',
    playbackRate: 1.0,
    showEnglish: true,
    followPlayback: true,
    highlightVocab: true,
    autoPauseOnWordClick: false,
    activeTab: 'transcript',
  },
};

const VALID_MODES = new Set<StudyMode>([
  'explore',
  'flashcards',
  'quiz',
  'sounds',
  'watch',
]);
const VALID_LEVELS = new Set<'all' | CefrLevel>(['all', 'A1', 'A2', 'B1']);
const VALID_CATEGORIES = new Set<'all' | CategoryId>([
  'all',
  ...CATEGORIES.map((c) => c.id),
]);
const VALID_EXPLORE_STATUS = new Set<ExploreStatusFilter>([
  'all',
  'new',
  'learning',
  'mastered',
  'saved',
]);
const VALID_FLASHCARD_SCOPES = new Set<FlashcardDeckScope>([
  'all',
  'due',
  'saved',
  ...CATEGORIES.map((c) => c.id),
]);
const VALID_QUIZ_TYPES = new Set<QuizModeType>(['meaning', 'listening', 'cloze']);
const VALID_SOUNDS_TABS = new Set<SoundsTab>(['rules', 'dialogues']);
const VALID_WATCH_TABS = new Set<WatchTab>(['transcript', 'vocab', 'cloze']);

let cachedViewState: SavedViewState | null = null;

function cloneViewState(state: SavedViewState): SavedViewState {
  return {
    mode: state.mode,
    explore: { ...state.explore },
    flashcards: { ...state.flashcards },
    quiz: { ...state.quiz },
    sounds: { ...state.sounds },
    watch: { ...state.watch },
  };
}

function sanitizeViewState(raw: unknown): SavedViewState {
  const base = cloneViewState(DEFAULT_VIEW_STATE);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<SavedViewState>;

  if (obj.mode && VALID_MODES.has(obj.mode)) {
    base.mode = obj.mode;
  }

  if (obj.explore && typeof obj.explore === 'object') {
    const ex = obj.explore;
    if (typeof ex.query === 'string') base.explore.query = ex.query;
    if (ex.category && VALID_CATEGORIES.has(ex.category)) {
      base.explore.category = ex.category;
    }
    if (ex.level && VALID_LEVELS.has(ex.level)) {
      base.explore.level = ex.level;
    }
    if (ex.statusFilter && VALID_EXPLORE_STATUS.has(ex.statusFilter)) {
      base.explore.statusFilter = ex.statusFilter;
    }
    if (
      typeof ex.visibleLimit === 'number' &&
      Number.isInteger(ex.visibleLimit) &&
      ex.visibleLimit >= 60
    ) {
      base.explore.visibleLimit = ex.visibleLimit;
    }
    if (typeof ex.includeExampleInPlaylist === 'boolean') {
      base.explore.includeExampleInPlaylist = ex.includeExampleInPlaylist;
    }
  }

  if (obj.flashcards && typeof obj.flashcards === 'object') {
    const fc = obj.flashcards;
    if (fc.scope && VALID_FLASHCARD_SCOPES.has(fc.scope)) {
      base.flashcards.scope = fc.scope;
    }
    if (fc.level && VALID_LEVELS.has(fc.level)) {
      base.flashcards.level = fc.level;
    }
    if (typeof fc.showPhoneticFront === 'boolean') {
      base.flashcards.showPhoneticFront = fc.showPhoneticFront;
    }
    if (typeof fc.shadowMode === 'boolean') {
      base.flashcards.shadowMode = fc.shadowMode;
    }
    if (typeof fc.index === 'number' && Number.isInteger(fc.index) && fc.index >= 0) {
      base.flashcards.index = fc.index;
    }
  }

  if (obj.quiz && typeof obj.quiz === 'object') {
    const q = obj.quiz;
    if (q.quizType && VALID_QUIZ_TYPES.has(q.quizType)) {
      base.quiz.quizType = q.quizType;
    }
    if (q.category && VALID_CATEGORIES.has(q.category)) {
      base.quiz.category = q.category;
    }
    if (q.level && VALID_LEVELS.has(q.level)) {
      base.quiz.level = q.level;
    }
  }

  if (obj.sounds && typeof obj.sounds === 'object') {
    const s = obj.sounds;
    if (s.tab && VALID_SOUNDS_TABS.has(s.tab)) {
      base.sounds.tab = s.tab;
    }
    if (typeof s.showEnglish === 'boolean') {
      base.sounds.showEnglish = s.showEnglish;
    }
  }

  if (obj.watch && typeof obj.watch === 'object') {
    const w = obj.watch;
    if (typeof w.lastVideoUrl === 'string') {
      base.watch.lastVideoUrl = w.lastVideoUrl.slice(0, 500);
    }
    if (
      typeof w.playbackRate === 'number' &&
      Number.isFinite(w.playbackRate) &&
      w.playbackRate >= 0.5 &&
      w.playbackRate <= 2.0
    ) {
      base.watch.playbackRate = w.playbackRate;
    }
    if (typeof w.showEnglish === 'boolean') {
      base.watch.showEnglish = w.showEnglish;
    }
    if (typeof w.followPlayback === 'boolean') {
      base.watch.followPlayback = w.followPlayback;
    }
    if (typeof w.highlightVocab === 'boolean') {
      base.watch.highlightVocab = w.highlightVocab;
    }
    if (typeof w.autoPauseOnWordClick === 'boolean') {
      base.watch.autoPauseOnWordClick = w.autoPauseOnWordClick;
    }
    if (w.activeTab && VALID_WATCH_TABS.has(w.activeTab)) {
      base.watch.activeTab = w.activeTab;
    }
  }

  return base;
}

export function loadViewState(): SavedViewState {
  if (cachedViewState) return cloneViewState(cachedViewState);
  try {
    const raw = window.localStorage.getItem(VIEW_STATE_KEY);
    if (!raw) {
      cachedViewState = cloneViewState(DEFAULT_VIEW_STATE);
      return cloneViewState(cachedViewState);
    }
    cachedViewState = sanitizeViewState(JSON.parse(raw));
    return cloneViewState(cachedViewState);
  } catch {
    cachedViewState = cloneViewState(DEFAULT_VIEW_STATE);
    return cloneViewState(cachedViewState);
  }
}

export type ViewStatePatch = {
  mode?: StudyMode;
  explore?: Partial<SavedViewState['explore']>;
  flashcards?: Partial<SavedViewState['flashcards']>;
  quiz?: Partial<SavedViewState['quiz']>;
  sounds?: Partial<SavedViewState['sounds']>;
  watch?: Partial<SavedViewState['watch']>;
};

export function saveViewStatePatch(patch: ViewStatePatch): void {
  const current = loadViewState();
  const next = sanitizeViewState({
    ...current,
    ...patch,
    explore: patch.explore ? { ...current.explore, ...patch.explore } : current.explore,
    flashcards: patch.flashcards
      ? { ...current.flashcards, ...patch.flashcards }
      : current.flashcards,
    quiz: patch.quiz ? { ...current.quiz, ...patch.quiz } : current.quiz,
    sounds: patch.sounds ? { ...current.sounds, ...patch.sounds } : current.sounds,
    watch: patch.watch ? { ...current.watch, ...patch.watch } : current.watch,
  });
  cachedViewState = next;
  try {
    window.localStorage.setItem(VIEW_STATE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function loadVideoWordbook(): VideoWordbookEntry[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(VIDEO_WORDBOOK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is VideoWordbookEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as VideoWordbookEntry).key === 'string' &&
          typeof (item as VideoWordbookEntry).word === 'string' &&
          typeof (item as VideoWordbookEntry).meaning === 'string' &&
          typeof (item as VideoWordbookEntry).videoId === 'string' &&
          typeof (item as VideoWordbookEntry).timestampMs === 'number' &&
          typeof (item as VideoWordbookEntry).savedAt === 'number',
      )
      .slice(0, MAX_VIDEO_WORDBOOK);
  } catch {
    return [];
  }
}

export function saveVideoWordbook(entries: VideoWordbookEntry[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const bounded = entries.slice(0, MAX_VIDEO_WORDBOOK);
    window.localStorage.setItem(VIDEO_WORDBOOK_KEY, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function loadRecentVideos(): RecentVideoEntry[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(RECENT_VIDEOS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentVideoEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as RecentVideoEntry).videoId === 'string' &&
          typeof (item as RecentVideoEntry).title === 'string' &&
          typeof (item as RecentVideoEntry).loadedAt === 'number',
      )
      .slice(0, MAX_RECENT_VIDEOS);
  } catch {
    return [];
  }
}

export function saveRecentVideos(entries: RecentVideoEntry[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const bounded = entries.slice(0, MAX_RECENT_VIDEOS);
    window.localStorage.setItem(RECENT_VIDEOS_KEY, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
