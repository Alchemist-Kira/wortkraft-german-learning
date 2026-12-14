import { useEffect, useState } from 'react';
import {
  Books,
  Cards,
  CheckCircle,
  DownloadSimple,
  Exam,
  Moon,
  PlayCircle,
  SlidersHorizontal,
  SpeakerHigh,
  Sun,
  Trash,
  Waveform,
  X,
} from '@phosphor-icons/react';
import type { StudyMode, UserPrefs } from '../types/vocab';

interface HeaderProps {
  mode: StudyMode;
  onModeChange: (mode: StudyMode) => void;
  masteredCount: number;
  totalCount: number;
  voices: SpeechSynthesisVoice[];
  speechSupported: boolean;
  speechError: string | null;
  prefs: UserPrefs;
  onUpdatePrefs: (patch: Partial<UserPrefs>) => void;
  onTestVoice: () => void;
  onResetProgress: () => void;
  canInstall: boolean;
  isStandalone: boolean;
  onInstallApp: () => void;
}

const NAV_ITEMS: Array<{
  id: StudyMode;
  label: string;
  mobileLabel: string;
  Icon: typeof Books;
}> = [
  { id: 'explore', label: 'Explore', mobileLabel: 'Explore', Icon: Books },
  { id: 'flashcards', label: 'Flashcards', mobileLabel: 'Cards', Icon: Cards },
  { id: 'quiz', label: 'Quiz', mobileLabel: 'Quiz', Icon: Exam },
  { id: 'sounds', label: 'Sounds', mobileLabel: 'Sounds', Icon: Waveform },
  { id: 'watch', label: 'Watch', mobileLabel: 'Watch', Icon: PlayCircle },
];

const NORMAL_SPEED_PRESETS: Array<{ value: number; label: string }> = [
  { value: 0.85, label: '0.85x' },
  { value: 1.0, label: '1.0x Native' },
  { value: 1.15, label: '1.15x' },
];

export function Header({
  mode,
  onModeChange,
  masteredCount,
  totalCount,
  voices,
  speechSupported,
  speechError,
  prefs,
  onUpdatePrefs,
  onTestVoice,
  onResetProgress,
  canInstall,
  isStandalone,
  onInstallApp,
}: HeaderProps) {
  const [open, setOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const closeSettings = () => {
    setOpen(false);
    setConfirmReset(false);
  };

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setConfirmReset(false);
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const isDark = prefs.theme === 'dark';

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-header)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6">
          {/* Brand */}
          <div className="flex shrink-0 items-center gap-2.5">
            <img
              src="/icons/icon-192.png"
              alt=""
              className="h-8 w-8 rounded-lg shadow-xs"
            />
            <div className="leading-tight">
              <span className="block text-sm font-bold tracking-wide text-[var(--text-primary)]">
                ESZETT
              </span>
              <span className="hidden text-xs text-[var(--text-secondary)] lg:block">
                German Language App
              </span>
            </div>
          </div>

          {/* Desktop Navigation Tabs */}
          <nav
            aria-label="Study modes"
            className="hidden items-center gap-0.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1 md:flex lg:gap-1"
          >
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onModeChange(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`pressable flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium lg:px-3 lg:text-sm ${
                    active
                      ? 'bg-[var(--bg-card)] text-[var(--accent-text)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon size={16} weight={active ? 'fill' : 'regular'} />
                  <span className="whitespace-nowrap">{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Controls: Progress + Install + Theme Toggle + Voice Settings */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div
              className="flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]"
              title="Mastered words"
            >
              <CheckCircle
                size={14}
                weight="fill"
                style={{ color: 'var(--mastered-text)' }}
              />
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {masteredCount}
              </span>
              <span className="font-mono tabular-nums">/ {totalCount}</span>
              <span className="hidden lg:inline">mastered</span>
            </div>

            {canInstall ? (
              <button
                type="button"
                onClick={onInstallApp}
                aria-label="Install ESZETT app"
                title="Install ESZETT app"
                className="pressable flex h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-2.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] lg:px-3"
              >
                <DownloadSimple size={15} weight="bold" />
                <span className="hidden lg:inline">Install</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => onUpdatePrefs({ theme: isDark ? 'cream' : 'dark' })}
              aria-label={isDark ? 'Switch to cream theme' : 'Switch to dark theme'}
              title={isDark ? 'Switch to cream theme' : 'Switch to dark theme'}
              className="pressable flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              {isDark ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen((prev) => !prev);
                setConfirmReset(false);
              }}
              aria-expanded={open}
              aria-label="Voice and app settings"
              title="Voice and app settings"
              className={`pressable flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium lg:px-3 ${
                open
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <SlidersHorizontal size={16} />
              <span className="hidden lg:inline">Voice</span>
            </button>
          </div>
        </div>
      </header>

      {/* Settings Backdrop & Dialog rendered outside <header> so backdrop-blur never traps fixed positioning */}
      {open ? (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/40 sm:bg-transparent"
            onClick={closeSettings}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Voice Settings"
            className="popover-enter fixed inset-x-3 top-16 z-50 max-h-[82dvh] overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-4 shadow-xl sm:inset-x-auto sm:top-[68px] sm:right-6 sm:w-84"
          >
            <div className="mb-3 flex items-center justify-between border-b border-[var(--border-default)] pb-2.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Voice & Study Settings
              </h2>
              <button
                type="button"
                onClick={closeSettings}
                aria-label="Close voice settings"
                className="pressable rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X size={16} />
              </button>
            </div>

            {!speechSupported ? (
              <p
                className="rounded-lg border p-2.5 text-xs"
                style={{
                  backgroundColor: 'var(--learning-bg)',
                  borderColor: 'var(--learning-border)',
                  color: 'var(--learning-text)',
                }}
              >
                Browser speech synthesis is unavailable here. Written phonetic guides and IPA remain active on every word.
              </p>
            ) : (
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="german-voice-select"
                    className="mb-1.5 block text-xs font-medium text-[var(--text-primary)]"
                  >
                    German Voice
                  </label>
                  {voices.length > 0 ? (
                    <select
                      id="german-voice-select"
                      value={prefs.voiceURI}
                      onChange={(e) => onUpdatePrefs({ voiceURI: e.target.value })}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none sm:text-xs"
                    >
                      <option value="">Auto-select best German voice</option>
                      {voices.map((voice) => (
                        <option key={voice.voiceURI} value={voice.voiceURI}>
                          {voice.name}
                          {voice.localService ? ' (Offline)' : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 text-xs text-[var(--text-secondary)]">
                      No German voice detected in this browser. Open in Microsoft Edge/Chrome or install a German (de-DE) voice in system Speech settings.
                    </p>
                  )}
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5">
                  <div>
                    <span className="block text-xs font-medium text-[var(--text-primary)]">
                      Auto-speak flashcards
                    </span>
                    <span className="block text-xs text-[var(--text-secondary)]">
                      Play German audio when advancing cards
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.autoSpeak}
                    onChange={(e) => onUpdatePrefs({ autoSpeak: e.target.checked })}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">
                      Normal speed
                    </span>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                      {prefs.normalRate.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.4}
                    step={0.05}
                    value={prefs.normalRate}
                    onChange={(e) => onUpdatePrefs({ normalRate: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                    {NORMAL_SPEED_PRESETS.map((preset) => {
                      const active = Math.abs(prefs.normalRate - preset.value) < 0.01;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => onUpdatePrefs({ normalRate: preset.value })}
                          className={`pressable rounded-md border px-2 py-1 text-[11px] font-medium ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                              : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">
                      Slow speed
                    </span>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                      {prefs.slowRate.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.45}
                    max={0.85}
                    step={0.05}
                    value={prefs.slowRate}
                    onChange={(e) => onUpdatePrefs({ slowRate: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <button
                  type="button"
                  onClick={onTestVoice}
                  className="pressable flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <SpeakerHigh size={15} weight="fill" />
                  <span>Test Pronunciation</span>
                </button>

                {speechError ? (
                  <p
                    style={{
                      backgroundColor: 'var(--danger-bg)',
                      borderColor: 'var(--danger-border)',
                      color: 'var(--danger-text)',
                    }}
                    className="rounded-lg border p-2.5 text-xs leading-relaxed"
                  >
                    {speechError}
                  </p>
                ) : null}
              </div>
            )}

            {/* Install & Reset Learning Progress */}
            <div className="mt-4 space-y-2 border-t border-[var(--border-default)] pt-3">
              {canInstall ? (
                <button
                  type="button"
                  onClick={() => {
                    closeSettings();
                    onInstallApp();
                  }}
                  className="pressable flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-xs font-medium text-[var(--accent-text)]"
                >
                  <DownloadSimple size={15} weight="bold" />
                  <span>Install App on Device</span>
                </button>
              ) : !isStandalone ? (
                <p className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  To install on mobile: open your browser menu and select Add to Home Screen or Install App.
                </p>
              ) : null}

              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="pressable flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <Trash size={14} />
                  <span>Reset learning progress</span>
                </button>
              ) : (
                <div className="space-y-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2.5">
                  <p className="text-xs font-medium text-[var(--danger-text)]">
                    Clear all mastered, learning, and saved word marks?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="pressable rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onResetProgress();
                        setConfirmReset(false);
                        setOpen(false);
                      }}
                      className="pressable rounded-lg border border-[var(--danger-border)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs font-semibold text-[var(--danger-text)]"
                    >
                      Confirm reset
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-default)] bg-[var(--bg-header)] backdrop-blur-md md:hidden"
      >
        <div className="grid grid-cols-5">
          {NAV_ITEMS.map(({ id, mobileLabel, Icon }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onModeChange(id)}
                aria-current={active ? 'page' : undefined}
                className={`pressable relative flex min-h-[56px] flex-col items-center justify-center gap-1 text-xs font-medium ${
                  active ? 'text-[var(--accent-text)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                {active ? (
                  <span className="absolute top-0 h-0.5 w-10 rounded-full bg-[var(--accent)]" />
                ) : null}
                <Icon size={20} weight={active ? 'fill' : 'regular'} />
                <span>{mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
