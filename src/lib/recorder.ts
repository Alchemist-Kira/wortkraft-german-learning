export interface RecordingResult {
  url: string;
  durationSec: number;
  isSilent: boolean;
}

export interface ActiveRecording {
  stop: () => Promise<RecordingResult>;
  cancel: () => void;
}

interface WebkitAudioWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.AudioContext ?? (window as WebkitAudioWindow).webkitAudioContext;
}

export function isRecordingSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    Boolean(getAudioContextCtor())
  );
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function encodeWavPcm16(
  chunks: Float32Array[],
  sampleRate: number,
  gainMultiplier: number,
): Blob {
  let totalSamples = 0;
  for (const chunk of chunks) {
    totalSamples += chunk.length;
  }

  const dataByteLength = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1 (Mono)
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // ByteRate = SampleRate * 1 * 2
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i += 1) {
      const scaled = Math.max(-1, Math.min(1, chunk[i] * gainMultiplier));
      const pcm = scaled < 0 ? scaled * 0x8000 : scaled * 0x7fff;
      view.setInt16(offset, pcm, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function startVoiceRecording(
  onLevel?: (level: number) => void,
): Promise<ActiveRecording> {
  const AudioCtx = getAudioContextCtor();
  if (!AudioCtx || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone recording is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }

  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const silentGain = ctx.createGain();
  silentGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let totalSamples = 0;
  let peakAmplitude = 0;
  let closed = false;

  processor.onaudioprocess = (event) => {
    if (closed) return;
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    let sumSq = 0;
    for (let i = 0; i < input.length; i += 1) {
      const s = input[i];
      copy[i] = s;
      const abs = Math.abs(s);
      if (abs > peakAmplitude) peakAmplitude = abs;
      sumSq += s * s;
    }
    chunks.push(copy);
    totalSamples += copy.length;

    if (onLevel) {
      const rms = Math.sqrt(sumSq / input.length);
      onLevel(Math.min(1, rms * 6));
    }
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(ctx.destination);

  const cleanup = async () => {
    if (closed) return;
    closed = true;
    processor.onaudioprocess = null;
    try {
      source.disconnect();
      processor.disconnect();
      silentGain.disconnect();
    } catch {
      // Ignore already-disconnected node errors
    }
    stream.getTracks().forEach((track) => track.stop());
    if (ctx.state !== 'closed') {
      await ctx.close().catch(() => {});
    }
  };

  return {
    stop: async () => {
      const sampleRate = ctx.sampleRate || 44100;
      await cleanup();
      const durationSec = totalSamples / sampleRate;
      const isSilent = totalSamples === 0 || peakAmplitude < 0.005;
      // Gently boost quiet laptop microphones so playback volume matches TTS
      const gain =
        !isSilent && peakAmplitude < 0.65
          ? Math.min(6, 0.75 / peakAmplitude)
          : 1;
      const wavBlob = encodeWavPcm16(chunks, sampleRate, gain);
      const url = URL.createObjectURL(wavBlob);
      return { url, durationSec, isSilent };
    },
    cancel: () => {
      void cleanup();
    },
  };
}
