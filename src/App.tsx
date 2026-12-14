import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { ExploreView } from './components/ExploreView';
import { FlashcardView } from './components/FlashcardView';
import { Header } from './components/Header';
import { PronunciationView } from './components/PronunciationView';
import { QuizView } from './components/QuizView';
import { WatchView } from './components/WatchView';
import { WORDS } from './data/words';
import {
  isSpeechSupported,
  speakGerman,
  stopSpeaking,
  subscribeVoices,
  type SpeechBoundary,
} from './lib/speech';
import { computeNextReview, type ReviewRating } from './lib/srs';
import {
  loadPrefs,
  loadProgress,
  loadViewState,
  savePrefs,
  saveProgress,
  saveViewStatePatch,
} from './lib/storage';
import type { StudyMode, UserPrefs, WordProgress, WordStatus } from './types/vocab';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const NEXT_STATUS: Record<WordStatus, WordStatus> = {
  new: 'learning',
  learning: 'mastered',
  mastered: 'new',
};

function formatSpeechError(reason?: string): string {
  switch (reason) {
    case 'not-allowed':
      return 'Browser blocked audio playback. Interact with the page or allow sound permissions, then tap Listen again.';
    case 'network':
      return 'German voice could not reach the speech service. Try selecting another German voice in Voice settings.';
    case 'language-unavailable':
    case 'voice-unavailable':
      return 'No German speech voice is available in this browser. Open Voice settings or install a German (de-DE) voice in system settings.';
    default:
      return 'Could not play German audio with the selected voice. Try picking another German voice in Voice settings.';
  }
}

export default function App() {
  const [mode, setMode] = useState<StudyMode>(() => loadViewState().mode);
  const [progress, setProgress] = useState<Record<number, WordProgress>>(() =>
    loadProgress(),
  );
  const [prefs, setPrefs] = useState<UserPrefs>(() => loadPrefs());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voicesLoaded, setVoicesLoaded] = useState(false);
  const [voiceBannerDismissed, setVoiceBannerDismissed] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  });
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [speakingBoundary, setSpeakingBoundary] = useState<SpeechBoundary | null>(
    null,
  );
  const speakingKeyRef = useRef<string | null>(null);
  speakingKeyRef.current = speakingKey;
  const pauseWatchVideoRef = useRef<(() => void) | null>(null);
  const handleRegisterWatchPause = useCallback((pauseFn: (() => void) | null) => {
    pauseWatchVideoRef.current = pauseFn;
  }, []);
  const speechSupported = useMemo(() => isSpeechSupported(), []);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        prefs.theme === 'dark' ? '#171411' : '#F2ECE1',
      );
    }
  }, [prefs.theme]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    let settled = false;
    const unsubscribe = subscribeVoices((list) => {
      setVoices(list);
      if (list.length > 0) {
        settled = true;
        setVoicesLoaded(true);
      }
    });
    const timer = window.setTimeout(() => {
      if (!settled) setVoicesLoaded(true);
    }, 1200);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    saveViewStatePatch({ mode });
  }, [mode]);

  const masteredCount = useMemo(() => {
    let count = 0;
    for (const id in progress) {
      if (progress[id]?.status === 'mastered') count += 1;
    }
    return count;
  }, [progress]);

  const handleModeChange = useCallback((nextMode: StudyMode) => {
    pauseWatchVideoRef.current?.();
    stopSpeaking();
    setSpeakingKey(null);
    setSpeakingBoundary(null);
    setMode(nextMode);
  }, []);

  const handleUpdatePrefs = useCallback((patch: Partial<UserPrefs>) => {
    setSpeechError(null);
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleStopSpeaking = useCallback(() => {
    stopSpeaking();
    setSpeakingKey(null);
    setSpeakingBoundary(null);
  }, []);

  const handleSpeak = useCallback(
    (
      text: string,
      speed: 'normal' | 'slow',
      key: string,
      onComplete?: () => void,
    ) => {
      if (!speechSupported) return;
      setSpeechError(null);
      if (speakingKeyRef.current === key && !onComplete) {
        stopSpeaking();
        setSpeakingKey(null);
        setSpeakingBoundary(null);
        return;
      }
      setSpeakingBoundary(null);
      pauseWatchVideoRef.current?.();
      const rate = speed === 'slow' ? prefs.slowRate : prefs.normalRate;
      speakGerman(text, {
        rate,
        voiceURI: prefs.voiceURI || undefined,
        onStart: () => setSpeakingKey(key),
        onBoundary: (b) => setSpeakingBoundary(b),
        onEnd: () => {
          setSpeakingKey((cur) => {
            if (cur === key) {
              setSpeakingBoundary(null);
              return null;
            }
            return cur;
          });
          onComplete?.();
        },
        onError: (reason) => {
          setSpeakingKey((cur) => {
            if (cur === key) {
              setSpeakingBoundary(null);
              return null;
            }
            return cur;
          });
          setSpeechError(formatSpeechError(reason));
        },
      });
    },
    [speechSupported, prefs.slowRate, prefs.normalRate, prefs.voiceURI],
  );

  const handleTestVoice = useCallback(() => {
    handleSpeak(
      'Guten Tag! So klingt die natürliche deutsche Aussprache.',
      'normal',
      'test-voice',
    );
  }, [handleSpeak]);

  const handleToggleSave = useCallback((id: number) => {
    setProgress((prev) => {
      const existing = prev[id] ?? {
        status: 'new' as WordStatus,
        saved: false,
        reviewCount: 0,
      };
      return {
        ...prev,
        [id]: {
          ...existing,
          saved: !existing.saved,
        },
      };
    });
  }, []);

  const handleCycleStatus = useCallback((id: number) => {
    setProgress((prev) => {
      const existing = prev[id] ?? {
        status: 'new' as WordStatus,
        saved: false,
        reviewCount: 0,
      };
      const nextStatus = NEXT_STATUS[existing.status];
      const now = Date.now();
      const nextReviewAt =
        nextStatus === 'mastered'
          ? computeNextReview('mastered', existing.reviewCount, now)
          : nextStatus === 'learning'
            ? computeNextReview('good', existing.reviewCount, now)
            : undefined;
      return {
        ...prev,
        [id]: {
          ...existing,
          status: nextStatus,
          reviewCount: existing.reviewCount + 1,
          lastReviewed: now,
          nextReviewAt,
        },
      };
    });
  }, []);

  const handleRateWord = useCallback((id: number, rating: ReviewRating) => {
    setProgress((prev) => {
      const existing = prev[id] ?? {
        status: 'new' as WordStatus,
        saved: false,
        reviewCount: 0,
      };
      const now = Date.now();
      const nextStatus: WordStatus = rating === 'mastered' ? 'mastered' : 'learning';
      return {
        ...prev,
        [id]: {
          ...existing,
          status: nextStatus,
          reviewCount: existing.reviewCount + 1,
          lastReviewed: now,
          nextReviewAt: computeNextReview(rating, existing.reviewCount, now),
        },
      };
    });
  }, []);

  const handleRecordQuizAnswer = useCallback((id: number, correct: boolean) => {
    setProgress((prev) => {
      const existing = prev[id] ?? {
        status: 'new' as WordStatus,
        saved: false,
        reviewCount: 0,
      };
      const now = Date.now();
      const nextStatus: WordStatus =
        existing.status === 'mastered' && correct ? 'mastered' : 'learning';
      return {
        ...prev,
        [id]: {
          ...existing,
          status: nextStatus,
          reviewCount: existing.reviewCount + 1,
          lastReviewed: now,
          nextReviewAt: computeNextReview(
            correct ? 'good' : 'again',
            existing.reviewCount,
            now,
          ),
        },
      };
    });
  }, []);

  const handleResetProgress = useCallback(() => {
    setProgress({});
  }, []);

  const handleInstallApp = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const result = await installPrompt.userChoice;
    if (result.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  }, [installPrompt]);

  const showNoGermanVoiceNotice =
    speechSupported && voicesLoaded && voices.length === 0 && !voiceBannerDismissed;

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-[var(--bg-page)] text-[var(--text-primary)]">
      <Header
        mode={mode}
        onModeChange={handleModeChange}
        masteredCount={masteredCount}
        totalCount={WORDS.length}
        voices={voices}
        speechSupported={speechSupported}
        speechError={speechError}
        prefs={prefs}
        onUpdatePrefs={handleUpdatePrefs}
        onTestVoice={handleTestVoice}
        onResetProgress={handleResetProgress}
        canInstall={Boolean(installPrompt) && !isStandalone}
        isStandalone={isStandalone}
        onInstallApp={handleInstallApp}
      />

      <main className="mx-auto max-w-7xl px-3 pt-4 pb-24 sm:px-6 sm:pt-6 md:pb-8">
        {speechError ? (
          <div
            role="alert"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger-border)',
              color: 'var(--danger-text)',
            }}
            className="mb-4 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
          >
            <p className="leading-relaxed">{speechError}</p>
            <button
              type="button"
              onClick={() => setSpeechError(null)}
              aria-label="Dismiss audio error"
              className="pressable shrink-0 rounded-md p-1 opacity-80 hover:opacity-100"
            >
              <X size={15} />
            </button>
          </div>
        ) : null}

        {showNoGermanVoiceNotice ? (
          <div
            style={{
              backgroundColor: 'var(--learning-bg)',
              borderColor: 'var(--learning-border)',
              color: 'var(--learning-text)',
            }}
            className="mb-4 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
          >
            <p className="leading-relaxed">
              No German speech voice was found in this browser yet. Open ESZETT in Microsoft Edge or Chrome, or install a German (de-DE) voice in your device Speech settings.
            </p>
            <button
              type="button"
              onClick={() => setVoiceBannerDismissed(true)}
              aria-label="Dismiss voice notice"
              className="pressable shrink-0 rounded-md p-1 opacity-80 hover:opacity-100"
            >
              <X size={15} />
            </button>
          </div>
        ) : null}

        {mode === 'explore' ? (
          <ExploreView
            progress={progress}
            speakingKey={speakingKey}
            speakingBoundary={speakingBoundary}
            speechSupported={speechSupported}
            expandExamples={prefs.expandExamples}
            onToggleExpandExamples={(val) =>
              handleUpdatePrefs({ expandExamples: val })
            }
            onSpeak={handleSpeak}
            onStopSpeaking={handleStopSpeaking}
            onToggleSave={handleToggleSave}
            onCycleStatus={handleCycleStatus}
          />
        ) : null}

        {mode === 'flashcards' ? (
          <FlashcardView
            progress={progress}
            speakingKey={speakingKey}
            speakingBoundary={speakingBoundary}
            speechSupported={speechSupported}
            autoSpeak={prefs.autoSpeak}
            expandExamples={prefs.expandExamples}
            onToggleAutoSpeak={(val) => handleUpdatePrefs({ autoSpeak: val })}
            onSpeak={handleSpeak}
            onStopSpeaking={handleStopSpeaking}
            onRateWord={handleRateWord}
            onToggleSave={handleToggleSave}
          />
        ) : null}

        {mode === 'quiz' ? (
          <QuizView
            speechSupported={speechSupported}
            speakingKey={speakingKey}
            speakingBoundary={speakingBoundary}
            onSpeak={handleSpeak}
            onRecordAnswer={handleRecordQuizAnswer}
          />
        ) : null}

        {mode === 'sounds' ? (
          <PronunciationView
            speechSupported={speechSupported}
            speakingKey={speakingKey}
            speakingBoundary={speakingBoundary}
            onSpeak={handleSpeak}
            onStopSpeaking={handleStopSpeaking}
          />
        ) : null}

        {mode === 'watch' ? (
          <WatchView
            progress={progress}
            speakingKey={speakingKey}
            speechSupported={speechSupported}
            onSpeak={handleSpeak}
            onStopSpeaking={handleStopSpeaking}
            onToggleSave={handleToggleSave}
            onCycleStatus={handleCycleStatus}
            onRegisterPause={handleRegisterWatchPause}
          />
        ) : null}
      </main>
    </div>
  );
}
