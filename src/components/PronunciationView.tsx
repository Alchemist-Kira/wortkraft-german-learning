import { Metronome, SpeakerHigh } from '@phosphor-icons/react';
import { PRONUNCIATION_RULES } from '../data/pronunciationRules';

interface PronunciationViewProps {
  speechSupported: boolean;
  speakingKey: string | null;
  onSpeak: (text: string, mode: 'normal' | 'slow', key: string) => void;
}

export function PronunciationView({
  speechSupported,
  speakingKey,
  onSpeak,
}: PronunciationViewProps) {
  return (
    <section aria-label="German pronunciation guide" className="space-y-4">
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-4 sm:p-5">
        <h1 className="text-base font-semibold text-[var(--text-primary)]">
          German Sound & Spelling Guide
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--text-secondary)]">
          German spelling is highly consistent: once you know these 14 letter combinations and umlaut rules, you can pronounce almost any German word accurately on sight. Tap any example below to hear it at normal or slow speed.
        </p>
      </div>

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
                        {ex.german}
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
    </section>
  );
}
