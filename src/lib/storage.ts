import type { UserPrefs, WordProgress } from '../types/vocab';

const PROGRESS_KEY = 'wortkraft_v1_progress';
const PREFS_KEY = 'wortkraft_v4_prefs';
const LEGACY_PREFS_KEYS = ['wortkraft_v3_prefs', 'wortkraft_v2_prefs'];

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
