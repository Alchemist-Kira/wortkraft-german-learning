export interface SpeechBoundary {
  charIndex: number;
  charLength: number;
}

export interface SpeakOptions {
  rate?: number;
  voiceURI?: string;
  onStart?: () => void;
  onBoundary?: (boundary: SpeechBoundary) => void;
  onEnd?: () => void;
  onError?: (reason?: string) => void;
}

const OTHER_NATIVE_VOICES = [
  'amala',
  'killian',
  'anna',
  'markus',
  'petra',
  'hedda',
  'stefan',
  'vicki',
];

export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function getVoiceTier(voice: SpeechSynthesisVoice): 'neural' | 'standard' {
  const name = voice.name.toLowerCase();
  if (
    name.includes('natural') ||
    name.includes('neural') ||
    name.includes('enhanced') ||
    name.includes('premium') ||
    name.includes('google')
  ) {
    return 'neural';
  }
  return 'standard';
}

function normalizeLang(lang: string): string {
  return lang.toLowerCase().replace('_', '-');
}

function scoreGermanVoice(voice: SpeechSynthesisVoice): number {
  let score = 0;
  const lang = normalizeLang(voice.lang);
  const name = voice.name.toLowerCase();

  if (lang === 'de-de') score += 50;
  else if (lang.startsWith('de')) score += 25;

  if (name.includes('microsoft')) score += 45;
  if (name.includes('natural') || name.includes('neural')) score += 35;
  if (name.includes('enhanced') || name.includes('premium')) score += 30;
  if (voice.localService) score += 10;

  if (name.includes('katja')) score += 25;
  else if (name.includes('conrad')) score += 20;
  else if (OTHER_NATIVE_VOICES.some((n) => name.includes(n))) score += 15;

  if (name.includes('mehrsprachig') || name.includes('multilingual')) {
    score -= 40;
  }

  return score;
}

export function getGermanVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSupported()) return [];
  const voices = window.speechSynthesis.getVoices();
  return voices
    .filter((v) => normalizeLang(v.lang).startsWith('de'))
    .sort((a, b) => scoreGermanVoice(b) - scoreGermanVoice(a));
}

export function pickBestGermanVoice(
  voices: SpeechSynthesisVoice[],
  preferredURI?: string,
): SpeechSynthesisVoice | undefined {
  if (voices.length === 0) return undefined;
  if (preferredURI) {
    const exact = voices.find((v) => v.voiceURI === preferredURI);
    if (exact) return exact;
  }
  return voices[0];
}

export function subscribeVoices(cb: (voices: SpeechSynthesisVoice[]) => void): () => void {
  if (!isSpeechSupported()) {
    cb([]);
    return () => {};
  }

  const update = () => {
    cb(getGermanVoices());
  };

  update();

  const synth = window.speechSynthesis;
  if (typeof synth.addEventListener === 'function') {
    synth.addEventListener('voiceschanged', update);
    return () => {
      synth.removeEventListener('voiceschanged', update);
    };
  }

  const prev = synth.onvoiceschanged;
  synth.onvoiceschanged = update;
  return () => {
    if (synth.onvoiceschanged === update) {
      synth.onvoiceschanged = prev ?? null;
    }
  };
}

let activeToken = 0;
let currentUtterance: SpeechSynthesisUtterance | null = null;
let pendingSpeakTimer: number | null = null;
let startWatchdogTimer: number | null = null;
let endWatchdogTimer: number | null = null;
let fallbackBoundaryTimer: number | null = null;

function clearTimers(): void {
  if (pendingSpeakTimer !== null) {
    window.clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
  if (startWatchdogTimer !== null) {
    window.clearTimeout(startWatchdogTimer);
    startWatchdogTimer = null;
  }
  if (endWatchdogTimer !== null) {
    window.clearTimeout(endWatchdogTimer);
    endWatchdogTimer = null;
  }
  if (fallbackBoundaryTimer !== null) {
    window.clearTimeout(fallbackBoundaryTimer);
    fallbackBoundaryTimer = null;
  }
}

interface WordToken {
  start: number;
  length: number;
  baseMs: number;
}

const paceByVoice = new Map<string, number>();

function tokenizeWords(text: string): WordToken[] {
  const tokens: WordToken[] = [];
  const regex = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const word = match[0];
    const lastChar = word[word.length - 1];
    let pauseMs = 0;
    if (lastChar === ',' || lastChar === ';' || lastChar === ':') {
      pauseMs = 160;
    } else if (lastChar === '.' || lastChar === '!' || lastChar === '?') {
      pauseMs = 280;
    }
    const syllables = (word.match(/[aeiouyäöü]+/gi) ?? []).length || 1;
    const baseMs = 95 + syllables * 145 + word.length * 22 + pauseMs;
    tokens.push({
      start: match.index,
      length: word.length,
      baseMs,
    });
  }
  return tokens;
}

export function stopSpeaking(): void {
  if (!isSpeechSupported()) return;
  activeToken += 1;
  clearTimers();
  currentUtterance = null;
  const synth = window.speechSynthesis;
  if (synth.speaking || synth.pending) {
    synth.cancel();
  }
}

export function speakGerman(text: string, opts: SpeakOptions = {}): void {
  if (!isSpeechSupported() || !text.trim()) {
    opts.onError?.('synthesis-unavailable');
    return;
  }

  const synth = window.speechSynthesis;
  activeToken += 1;
  const token = activeToken;
  clearTimers();

  const germanVoices = getGermanVoices();
  const primaryVoice = pickBestGermanVoice(germanVoices, opts.voiceURI);

  const candidates: Array<SpeechSynthesisVoice | undefined> = primaryVoice
    ? [
        primaryVoice,
        ...germanVoices.filter((v) => v.voiceURI !== primaryVoice.voiceURI),
      ].slice(0, 3)
    : [undefined];

  const attemptSpeak = (candidateIdx: number): void => {
    if (token !== activeToken) return;
    const voice = candidates[candidateIdx];

    const utterance = new SpeechSynthesisUtterance(text);
    currentUtterance = utterance;
    utterance.rate = opts.rate ?? 1.0;
    utterance.pitch = 1;

    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'de-DE';
    }

    let started = false;
    let receivedNativeBoundary = false;
    let startTimeMs = 0;
    let estimatedTotalMs = 0;
    const voiceKey = voice?.voiceURI ?? 'default';
    let appliedPace = 1.0;

    const tryNextCandidate = (reason?: string): void => {
      if (token !== activeToken) return;
      if (candidateIdx + 1 < candidates.length) {
        if (synth.speaking || synth.pending) {
          synth.cancel();
        }
        pendingSpeakTimer = window.setTimeout(() => {
          if (token === activeToken) {
            attemptSpeak(candidateIdx + 1);
          }
        }, 50);
        return;
      }
      opts.onError?.(reason ?? 'synthesis-failed');
    };

    utterance.onboundary = (event: SpeechSynthesisEvent) => {
      if (token !== activeToken) return;
      if (event.name && event.name !== 'word') return;
      receivedNativeBoundary = true;
      if (fallbackBoundaryTimer !== null) {
        window.clearTimeout(fallbackBoundaryTimer);
        fallbackBoundaryTimer = null;
      }
      opts.onBoundary?.({
        charIndex: event.charIndex ?? 0,
        charLength:
          event.charLength && event.charLength > 0 ? event.charLength : 0,
      });
    };

    utterance.onstart = () => {
      if (token !== activeToken) return;
      started = true;
      if (startWatchdogTimer !== null) {
        window.clearTimeout(startWatchdogTimer);
        startWatchdogTimer = null;
      }
      opts.onStart?.();

      const tokens = tokenizeWords(text);
      if (tokens.length > 0) {
        startTimeMs = performance.now();
        const rateScale = Math.pow(Math.max(0.4, utterance.rate), 0.9);
        const pace = paceByVoice.get(voiceKey) ?? 1.0;
        appliedPace = pace;
        const delays = tokens.map((t) =>
          Math.max(140, Math.round((t.baseMs / rateScale) * pace)),
        );
        estimatedTotalMs = delays.reduce((sum, d) => sum + d, 0);

        const step = (idx: number) => {
          if (
            token !== activeToken ||
            receivedNativeBoundary ||
            idx >= tokens.length
          ) {
            return;
          }
          const current = tokens[idx];
          opts.onBoundary?.({
            charIndex: current.start,
            charLength: current.length,
          });
          if (idx + 1 < tokens.length) {
            fallbackBoundaryTimer = window.setTimeout(() => {
              step(idx + 1);
            }, delays[idx]);
          }
        };
        step(0);
      }

      const maxDurationMs = Math.max(5000, text.length * 180);
      endWatchdogTimer = window.setTimeout(() => {
        if (token === activeToken) {
          if (currentUtterance === utterance) currentUtterance = null;
          opts.onEnd?.();
        }
      }, maxDurationMs);
    };

    utterance.onend = () => {
      if (token !== activeToken) return;
      if (!receivedNativeBoundary && startTimeMs > 0 && estimatedTotalMs > 300) {
        const actualMs = performance.now() - startTimeMs;
        if (actualMs > 300) {
          const estimatedBaseTotalMs = estimatedTotalMs / appliedPace;
          const ratio = Math.min(
            1.55,
            Math.max(0.65, actualMs / estimatedBaseTotalMs),
          );
          const prev = paceByVoice.get(voiceKey) ?? 1.0;
          paceByVoice.set(voiceKey, prev * 0.55 + ratio * 0.45);
        }
      }
      clearTimers();
      if (currentUtterance === utterance) currentUtterance = null;
      opts.onEnd?.();
    };

    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      if (token !== activeToken) return;
      clearTimers();
      if (currentUtterance === utterance) currentUtterance = null;

      const reason = event?.error;
      if (reason === 'canceled' || reason === 'interrupted') {
        opts.onEnd?.();
        return;
      }

      tryNextCandidate(reason);
    };

    if (synth.paused) {
      synth.resume();
    }

    synth.speak(utterance);

    startWatchdogTimer = window.setTimeout(() => {
      if (token !== activeToken || started || synth.speaking || synth.pending) {
        return;
      }
      if (currentUtterance === utterance) currentUtterance = null;
      tryNextCandidate('synthesis-failed');
    }, 4000);
  };

  if (synth.speaking || synth.pending) {
    synth.cancel();
  }
  // Call speak() synchronously inside the user gesture so mobile/HTTPS origins never block playback
  attemptSpeak(0);
}
