export interface VadConfig {
  /** RMS amplitude threshold (0..1) above which audio counts as speech */
  threshold: number;
  /** Consecutive milliseconds of silence after speech to trigger end-of-speech */
  silenceMs: number;
  /** Minimum speech duration before accepting end-of-speech */
  minSpeechMs: number;
}

export interface VadEvent {
  type: 'speech_start' | 'speech_end' | 'barge_in' | 'silence';
  rms: number;
  speechDurationMs: number;
}

export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Pure energy-based VAD with end-of-speech detection and barge-in signaling.
 */
export class EnergyVad {
  private speaking = false;
  private speechMs = 0;
  private silenceMs = 0;

  constructor(private readonly config: VadConfig) {}

  processFrame(samples: Float32Array, frameDurationMs: number, assistantSpeaking = false): VadEvent {
    const rms = computeRms(samples);
    const isLoud = rms >= this.config.threshold;

    if (isLoud) {
      this.silenceMs = 0;
      if (!this.speaking) {
        this.speaking = true;
        this.speechMs = frameDurationMs;
        return {
          type: assistantSpeaking ? 'barge_in' : 'speech_start',
          rms,
          speechDurationMs: this.speechMs,
        };
      }
      this.speechMs += frameDurationMs;
      return { type: 'speech_start', rms, speechDurationMs: this.speechMs };
    }

    if (this.speaking) {
      this.silenceMs += frameDurationMs;
      this.speechMs += frameDurationMs;
      if (this.silenceMs >= this.config.silenceMs && this.speechMs >= this.config.minSpeechMs) {
        const total = this.speechMs;
        this.reset();
        return { type: 'speech_end', rms, speechDurationMs: total };
      }
    }

    return { type: 'silence', rms, speechDurationMs: this.speechMs };
  }

  reset(): void {
    this.speaking = false;
    this.speechMs = 0;
    this.silenceMs = 0;
  }
}
