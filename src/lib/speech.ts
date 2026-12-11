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

function hasWebSpeech(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && (typeof Audio !== 'undefined' || hasWebSpeech());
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
  if (!hasWebSpeech()) return [];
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
  if (!hasWebSpeech()) {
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

interface AudioManifestEntry {
  f: string;
  w: Array<[number, number, number, number]>;
}

type AudioManifest = Record<string, AudioManifestEntry>;

let audioManifest: AudioManifest | null = null;
let audioEl: HTMLAudioElement | null = null;
let audioRafId: number | null = null;
let audioSessionCleanup: (() => void) | null = null;

if (typeof window !== 'undefined' && typeof fetch === 'function') {
  fetch('/audio/manifest.json')
    .then((res) => (res.ok ? res.json() : null))
    .then((data: AudioManifest | null) => {
      if (data && typeof data === 'object') {
        audioManifest = data;
      }
    })
    .catch(() => {});
}

let activeToken = 0;
let currentUtterance: SpeechSynthesisUtterance | null = null;
let pendingSpeakTimer: number | null = null;
let startWatchdogTimer: number | null = null;
let endWatchdogTimer: number | null = null;
let fallbackBoundaryTimer: number | null = null;

function stopAudioPlayback(): void {
  if (audioRafId !== null && typeof window !== 'undefined') {
    window.cancelAnimationFrame(audioRafId);
    audioRafId = null;
  }
  if (audioSessionCleanup) {
    audioSessionCleanup();
    audioSessionCleanup = null;
  }
  if (audioEl) {
    audioEl.pause();
    if (audioEl.readyState > 0) {
      try {
        audioEl.currentTime = 0;
      } catch {
        // Ignore seek errors while media metadata is still loading
      }
    }
  }
}

function clearTimers(): void {
  stopAudioPlayback();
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
  if (typeof window === 'undefined') return;
  activeToken += 1;
  clearTimers();
  currentUtterance = null;
  if (hasWebSpeech()) {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) {
      synth.cancel();
    }
  }
}

export function speakGerman(text: string, opts: SpeakOptions = {}): void {
  const trimmed = text.trim();
  if (typeof window === 'undefined' || !trimmed) {
    opts.onError?.('synthesis-unavailable');
    return;
  }

  activeToken += 1;
  const token = activeToken;
  clearTimers();
  currentUtterance = null;

  if (hasWebSpeech()) {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) {
      synth.cancel();
    }
  }

  const startWebSpeechFallback = (): void => {
    if (token !== activeToken) return;
    if (!hasWebSpeech()) {
      opts.onError?.('synthesis-unavailable');
      return;
    }

    const synth = window.speechSynthesis;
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

    // Call speak() synchronously inside the user gesture so mobile/HTTPS origins never block playback
    attemptSpeak(0);
  };

  const entry = audioManifest?.[trimmed];
  if (entry && typeof Audio !== 'undefined') {
    const audio = audioEl ?? (audioEl = new Audio());
    const rate = opts.rate ?? 1.0;
    let started = false;
    let lastWordIdx = -1;
    let fallenBack = false;

    const emitWordForTime = (ms: number) => {
      if (entry.w.length === 0) return;
      let wordIdx = 0;
      for (let i = 0; i < entry.w.length; i += 1) {
        if (entry.w[i][0] <= ms) {
          wordIdx = i;
        } else {
          break;
        }
      }
      if (wordIdx !== lastWordIdx) {
        lastWordIdx = wordIdx;
        const w = entry.w[wordIdx];
        opts.onBoundary?.({ charIndex: w[2], charLength: w[3] });
      }
    };

    const syncLoop = () => {
      if (token !== activeToken || fallenBack || audioEl !== audio) return;
      emitWordForTime(audio.currentTime * 1000);
      if (!audio.paused && !audio.ended) {
        audioRafId = window.requestAnimationFrame(syncLoop);
      }
    };

    const onPlaying = () => {
      if (token !== activeToken || fallenBack) return;
      audio.playbackRate = rate;
      if (!started) {
        started = true;
        opts.onStart?.();
      }
      if (audioRafId !== null) {
        window.cancelAnimationFrame(audioRafId);
      }
      syncLoop();
    };

    const onEnded = () => {
      if (token !== activeToken || fallenBack) return;
      clearTimers();
      opts.onEnd?.();
    };

    const onError = () => {
      if (token !== activeToken || fallenBack) return;
      fallenBack = true;
      clearTimers();
      startWebSpeechFallback();
    };

    const cleanup = () => {
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };

    audioSessionCleanup = cleanup;
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    audio.src = `/audio/${entry.f}.mp3`;
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        onError();
      });
    }
    return;
  }

  startWebSpeechFallback();
}
