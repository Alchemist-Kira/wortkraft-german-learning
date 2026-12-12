import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChatsCircle,
  Metronome,
  Play,
  SpeakerHigh,
  Stop,
  Waveform,
} from '@phosphor-icons/react';
import { DIALOGUES } from '../data/dialogues';
import { PRONUNCIATION_RULES } from '../data/pronunciationRules';
import type { SpeechBoundary } from '../lib/speech';
import { loadViewState, saveViewStatePatch } from '../lib/storage';
import type { DialogueEntry, SoundsTab } from '../types/vocab';
import { HighlightedText } from './HighlightedText';

interface PronunciationViewProps {
  speechSupported: boolean;
  speakingKey: string | null;
  speakingBoundary: SpeechBoundary | null;
  onSpeak: (
    text: string,
    mode: 'normal' | 'slow',
    key: string,
    onComplete?: () => void,
  ) => void;
  onStopSpeaking: () => void;
}

export function PronunciationView({
  speechSupported,
  speakingKey,
  speakingBoundary,
  onSpeak,
  onStopSpeaking,
}: PronunciationViewProps) {
  const [initialSounds] = useState(() => loadViewState().sounds);
  const [tab, setTab] = useState<SoundsTab>(initialSounds.tab);
  const [showEnglish, setShowEnglish] = useState(initialSounds.showEnglish);
  const [playingDialogueId, setPlayingDialogueId] = useState<string | null>(null);
  const runIdRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    saveViewStatePatch({
      sounds: {
        tab,
        showEnglish,
      },
    });
  }, [tab, showEnglish]);

  const stopDialogue = useCallback(() => {
    runIdRef.current += 1;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPlayingDialogueId(null);
    onStopSpeaking();
  }, [onStopSpeaking]);

  const playDialogueLine = useCallback(
    (dialogue: DialogueEntry, lineIdx: number, runId: number) => {
      if (runId !== runIdRef.current || lineIdx >= dialogue.lines.length) {
        if (runId === runIdRef.current) setPlayingDialogueId(null);
        return;
      }

      const line = dialogue.lines[lineIdx];
      const key = `dlg-${dialogue.id}-${lineIdx}-normal`;
      onSpeak(line.de, 'normal', key, () => {
        if (runId !== runIdRef.current) return;
        timerRef.current = window.setTimeout(() => {
          playDialogueLine(dialogue, lineIdx + 1, runId);
        }, 550);
      });
    },
    [onSpeak],
  );

  const startDialogue = (dialogue: DialogueEntry) => {
    if (!speechSupported) return;
    runIdRef.current += 1;
    const runId = runIdRef.current;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPlayingDialogueId(dialogue.id);
    playDialogueLine(dialogue, 0, runId);
  };

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <section aria-label="German pronunciation and dialogues" className="space-y-4">
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-base font-semibold text-[var(--text-primary)]">
              {tab === 'rules'
                ? 'German Sound & Spelling Guide'
                : 'Graded A1/A2 Micro-Dialogues'}
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--text-secondary)]">
              {tab === 'rules'
                ? 'German spelling is highly consistent: once you know these 14 letter combinations and umlaut rules, you can pronounce almost any German word accurately on sight.'
                : 'Short real-life conversations built from your core vocabulary. Play a full dialogue for comprehensible input or repeat line by line.'}
            </p>
          </div>

          <div className="grid shrink-0 grid-cols-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-0.5 sm:inline-flex">
            <button
              type="button"
              onClick={() => {
                if (playingDialogueId) stopDialogue();
                setTab('rules');
              }}
              className={`pressable inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === 'rules'
                  ? 'bg-[var(--bg-card)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Waveform size={14} />
              <span>Sound Rules ({PRONUNCIATION_RULES.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('dialogues')}
              className={`pressable inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === 'dialogues'
                  ? 'bg-[var(--bg-card)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ChatsCircle size={14} />
              <span>Dialogues ({DIALOGUES.length})</span>
            </button>
          </div>
        </div>
      </div>

      {tab === 'rules' ? (
        <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2">
          {PRONUNCIATION_RULES.map((rule) => (
            <article
              key={rule.id}
              className="card-hover flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex min-w-14 items-center justify-center rounded-lg border border-[var(--der-border)] bg-[var(--der-bg)] px-2.5 py-1 text-sm font-bold text-[var(--der-text)]">
                      {rule.pattern}
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        {rule.title}
                      </h2>
                      <span className="font-mono text-xs text-[var(--text-secondary)]">
                        {rule.ipa}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {rule.tip}
                </p>
              </div>

              <div className="mt-4 space-y-1.5 border-t border-[var(--border-default)] pt-3">
                {rule.examples.map((ex) => {
                  const normalKey = `rule-${rule.id}-${ex.german}-normal`;
                  const slowKey = `rule-${rule.id}-${ex.german}-slow`;
                  const isSpeakingNormal = speakingKey === normalKey;
                  const isSpeakingSlow = speakingKey === slowKey;
                  return (
                    <div
                      key={ex.german}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-[var(--text-primary)]">
                          <HighlightedText
                            text={ex.german}
                            active={isSpeakingNormal || isSpeakingSlow}
                            boundary={speakingBoundary}
                          />
                        </span>
                        <span className="mx-1.5 text-[var(--text-secondary)]">·</span>
                        <span className="font-medium text-[var(--accent-text)]">
                          {ex.phonetic}
                        </span>
                        <span className="ml-1.5 text-[var(--text-secondary)]">
                          ({ex.english})
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!speechSupported}
                          onClick={() => onSpeak(ex.german, 'normal', normalKey)}
                          aria-label={`Listen to ${ex.german}`}
                          className={`pressable flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border disabled:opacity-50 sm:min-h-[30px] sm:min-w-[30px] ${
                            isSpeakingNormal
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <SpeakerHigh
                            size={14}
                            weight={isSpeakingNormal ? 'fill' : 'regular'}
                          />
                        </button>
                        <button
                          type="button"
                          disabled={!speechSupported}
                          onClick={() => onSpeak(ex.german, 'slow', slowKey)}
                          aria-label={`Listen slowly to ${ex.german}`}
                          className={`pressable flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border disabled:opacity-50 sm:min-h-[30px] sm:min-w-[30px] ${
                            isSpeakingSlow
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Metronome size={14} weight={isSpeakingSlow ? 'fill' : 'regular'} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-end px-1">
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={showEnglish}
                onChange={(e) => setShowEnglish(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent)]"
              />
              <span>Show English &amp; phonetics</span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {DIALOGUES.map((dialogue) => {
              const isPlayingThis = playingDialogueId === dialogue.id;
              return (
                <article
                  key={dialogue.id}
                  className="card-hover rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4 sm:p-5"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-[var(--border-default)] pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                          {dialogue.title}
                        </h2>
                        <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                          {dialogue.level}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {dialogue.situation}
                      </p>
                    </div>

                    {speechSupported ? (
                      !isPlayingThis ? (
                        <button
                          type="button"
                          onClick={() => startDialogue(dialogue)}
                          className="pressable inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                        >
                          <Play size={13} weight="fill" />
                          <span>Play All</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={stopDialogue}
                          className="pressable inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent-text)]"
                        >
                          <Stop size={13} weight="fill" />
                          <span>Stop</span>
                        </button>
                      )
                    ) : null}
                  </div>

                  <div className="mt-3 space-y-2">
                    {dialogue.lines.map((line, lineIdx) => {
                      const normalKey = `dlg-${dialogue.id}-${lineIdx}-normal`;
                      const slowKey = `dlg-${dialogue.id}-${lineIdx}-slow`;
                      const activeNormal = speakingKey === normalKey;
                      const activeSlow = speakingKey === slowKey;

                      return (
                        <div
                          key={`${dialogue.id}-${lineIdx}`}
                          className={`rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                            activeNormal || activeSlow
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border-default)] bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <span className="font-mono text-[11px] font-medium text-[var(--accent-text)]">
                                {line.speaker}
                              </span>
                              <p className="text-sm font-medium text-[var(--text-primary)]">
                                <HighlightedText
                                  text={line.de}
                                  active={activeNormal || activeSlow}
                                  boundary={speakingBoundary}
                                />
                              </p>
                              {showEnglish ? (
                                <>
                                  <p className="text-[var(--text-secondary)]">
                                    {line.en}
                                  </p>
                                  <p className="text-[11px] text-[var(--accent-text)] opacity-90">
                                    {line.phonetic}
                                  </p>
                                </>
                              ) : null}
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={!speechSupported}
                                onClick={() => onSpeak(line.de, 'normal', normalKey)}
                                aria-label={`Listen to line ${lineIdx + 1}`}
                                className={`pressable flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border disabled:opacity-50 ${
                                  activeNormal
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                    : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                                }`}
                              >
                                <SpeakerHigh
                                  size={13}
                                  weight={activeNormal ? 'fill' : 'regular'}
                                />
                              </button>
                              <button
                                type="button"
                                disabled={!speechSupported}
                                onClick={() => onSpeak(line.de, 'slow', slowKey)}
                                aria-label={`Listen slowly to line ${lineIdx + 1}`}
                                className={`pressable flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border disabled:opacity-50 ${
                                  activeSlow
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                    : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <Metronome
                                  size={13}
                                  weight={activeSlow ? 'fill' : 'regular'}
                                />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
